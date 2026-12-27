import { type Page } from "@playwright/test";
import { expect, open, ready, test } from "./fixtures";

// The browser's own clock is faked, so a 25-minute round runs in a blink and nothing waits for real time.
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 2, 11, 9, 0, 0) });
});

const clockText = (page: Page) => page.getByRole("timer");
const start = (page: Page) => page.getByRole("button", { name: /^(Start|Resume)$/ });
const pause = (page: Page) => page.getByRole("button", { name: "Pause", exact: true });
const FIELD: Record<string, string> = {
  Focus: "work",
  "Short break": "shortBreak",
  "Long break": "longBreak",
};
const minutes = (page: Page, label: string) => page.locator(`#minutes-${FIELD[label]}`);

/** Sets a round length and leaves the field, as a person would. */
async function setMinutes(page: Page, label: string, value: string) {
  const field = minutes(page, label);
  await field.fill(value);
  await field.blur();
}

test("a focus round counts down, pauses, resumes and ends with a clear signal", async ({
  page,
}) => {
  await open(page);
  await expect(clockText(page)).toHaveText("25:00");
  await start(page).click();
  await page.clock.runFor(61_000);
  await expect(clockText(page)).toHaveText("23:59");
  await expect(page).toHaveTitle(/^23:59 Focus/);
  await pause(page).click();
  await page.clock.runFor(120_000);
  await expect(clockText(page)).toHaveText("23:59");
  await start(page).click();
  await page.clock.runFor(23 * 60_000 + 59_000);
  await expect(page.getByText("Focus done — Short break is ready")).toBeVisible();
  await expect(clockText(page)).toHaveText("05:00");
  await expect(page).toHaveTitle(/^Time is up: Focus done/);
  await expect(page.getByText("1 focus block completed in this browser.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
});

test("keyboard only: Space starts and pauses, Reset is undone with Undo", async ({ page }) => {
  await open(page);
  await start(page).focus();
  await page.keyboard.press("Space");
  await page.clock.runFor(10_000);
  await expect(clockText(page)).toHaveText("24:50");
  await page.keyboard.press("Space");
  await expect(start(page)).toHaveText("Resume");
  await page.getByRole("button", { name: "Reset" }).press("Enter");
  await expect(clockText(page)).toHaveText("25:00");
  const undo = page.getByRole("group", { name: "Undo" });
  await expect(undo).toContainText("Focus cleared at 24:50");
  await undo.getByRole("button", { name: /Undo/ }).click();
  await expect(clockText(page)).toHaveText("24:50");
  await expect(start(page)).toHaveText("Resume");
  await page.getByRole("button", { name: "Short break", exact: true }).click();
  await expect(clockText(page)).toHaveText("05:00");
  await page.getByRole("group", { name: "Undo" }).getByRole("button", { name: /Undo/ }).focus();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("group", { name: "Undo" })).toHaveCount(0);
});

test("round lengths: limits are enforced, kept after reload, locked while running", async ({
  page,
}) => {
  await open(page);
  await setMinutes(page, "Focus", "500");
  await expect(minutes(page, "Focus")).toHaveValue("90");
  await expect(clockText(page)).toHaveText("90:00");
  await setMinutes(page, "Focus", "");
  await expect(minutes(page, "Focus")).toHaveValue("90");
  await setMinutes(page, "Short break", "0");
  await expect(minutes(page, "Short break")).toHaveValue("1");
  await setMinutes(page, "Focus", "2");
  await expect(clockText(page)).toHaveText("02:00");
  await page.reload();
  await ready(page);
  await expect(minutes(page, "Focus")).toHaveValue("2");
  await expect(minutes(page, "Short break")).toHaveValue("1");
  await expect(clockText(page)).toHaveText("02:00");
  await start(page).click();
  await expect(minutes(page, "Focus")).toBeDisabled();
  await expect(page.getByText("Pause the timer to change these.")).toBeVisible();
});

test("four focus blocks open a long break, the count is saved and can be cleared", async ({
  page,
}) => {
  await open(page);
  await setMinutes(page, "Focus", "1");
  await setMinutes(page, "Short break", "1");
  for (let block = 1; block <= 4; block += 1) {
    await start(page).click();
    await page.clock.runFor(60_000);
    await expect(page.getByText(/^Focus done — /)).toBeVisible();
    if (block < 4) {
      await expect(page.getByText(`${block} of 4 focus blocks in this cycle`)).toBeVisible();
      await start(page).click(); // the short break
      await page.clock.runFor(60_000);
      await expect(page.getByText(/^Short break done — Focus is ready/)).toBeVisible();
    }
  }
  await expect(page.getByText("Focus done — Long break is ready")).toBeVisible();
  await expect(page.getByText("4 of 4 focus blocks in this cycle")).toBeVisible();
  await expect(page.getByText("4 focus blocks completed in this browser.")).toBeVisible();
  await page.reload();
  await ready(page);
  await expect(page.getByText("4 focus blocks completed in this browser.")).toBeVisible();
  await page.getByRole("button", { name: "Clear count" }).click();
  await expect(page.getByText("0 focus blocks completed in this browser.")).toBeVisible();
  await page.reload();
  await ready(page);
  await expect(page.getByText("0 focus blocks completed in this browser.")).toBeVisible();
});

test("the end of a round plays the chime and shows the notification, unless sound is off", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__tones = 0;
    w.__notes = [] as { title: string; silent: boolean }[];
    class FakeContext {
      state = "running";
      currentTime = 0;
      destination = {};
      resume() {
        return Promise.resolve();
      }
      createOscillator() {
        w.__tones = (w.__tones as number) + 1;
        return {
          type: "",
          frequency: { setValueAtTime() {} },
          connect() {},
          start() {},
          stop() {},
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {},
        };
      }
    }
    class FakeNotification {
      static permission = "granted";
      static requestPermission() {
        return Promise.resolve("granted");
      }
      onclick: unknown = null;
      constructor(title: string, options: { silent: boolean }) {
        (w.__notes as unknown[]).push({ title, silent: options.silent });
      }
      close() {}
    }
    w.AudioContext = FakeContext;
    w.Notification = FakeNotification;
  });
  await open(page);
  await setMinutes(page, "Focus", "1");
  await start(page).click();
  await page.clock.runFor(60_000);
  await expect(page.getByText("Focus done — Short break is ready")).toBeVisible();
  const first = await page.evaluate(() => {
    const w = window as unknown as {
      __tones: number;
      __notes: { title: string; silent: boolean }[];
    };
    return { tones: w.__tones, notes: w.__notes };
  });
  expect(first.tones).toBe(2);
  expect(first.notes).toEqual([{ title: "Focus done", silent: false }]);

  await page.getByLabel("Chime when time is up").uncheck();
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await start(page).click();
  await page.clock.runFor(60_000);
  await expect(page.getByText("Focus done — Short break is ready")).toBeVisible();
  const second = await page.evaluate(() => {
    const w = window as unknown as {
      __tones: number;
      __notes: { title: string; silent: boolean }[];
    };
    return { tones: w.__tones, notes: w.__notes };
  });
  expect(second.tones).toBe(2);
  expect(second.notes.at(-1)).toEqual({ title: "Focus done", silent: true });
});

test("damaged saved data gives the default lengths; full storage never stops the timer", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem(
        "pomodoro-timer:v1",
        '{"minutes":{"work":"abc","shortBreak":9999},"sessions":-3}',
      );
    }
  });
  await open(page);
  await expect(clockText(page)).toHaveText("25:00");
  await expect(minutes(page, "Short break")).toHaveValue("30");
  await expect(page.getByText("0 focus blocks completed in this browser.")).toBeVisible();

  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await setMinutes(page, "Focus", "1");
  await start(page).click();
  await page.clock.runFor(60_000);
  await expect(page.getByText("1 focus block completed in this browser.")).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Could not save" })).toBeVisible();
});

test("health, MCP endpoint, headers and a real 404 page", async ({ request }) => {
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ status: "ok" });
  const modes = await request.post("/api/mcp", {
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_timer_modes" } },
  });
  expect(await modes.text()).toContain("Short break");
  const bad = await request.post("/api/mcp", {
    data: Buffer.from("{not json"),
    headers: { "content-type": "application/json" },
  });
  expect(bad.status()).toBe(400);
  const home = await request.get("/");
  expect(home.headers()).toMatchObject({
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
  });
  expect(home.headers()["content-security-policy"]).toBe(
    "frame-ancestors 'self' https://bookchaowalit.com https://*.bookchaowalit.com",
  );
  const missing = await request.get("/no-such-page");
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain("Page not found");
});
