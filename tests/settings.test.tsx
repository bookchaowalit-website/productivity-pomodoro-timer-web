// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";
import { STORAGE_KEY, parseSaved, serializeSaved } from "@/lib/storage";
import { defaultLengths, initialView, timerReducer } from "@/lib/timer";

// Round lengths and the focus count, kept in this browser's localStorage only.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
let perf = 0;
const $ = <T extends Element = HTMLElement>(selector: string) => host.querySelector(selector) as T;
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
const press = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
const seconds = (n: number) => act(() => { perf += n * 1000; vi.advanceTimersByTime(n * 1000); });
const clockText = () => $('[role="timer"]').textContent;
const field = (mode: string) => $<HTMLInputElement>(`#minutes-${mode}`);
function type(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const blur = (input: HTMLInputElement) => act(() => { input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
function mount() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<Home />));
}
function unmount() {
  act(() => root.unmount());
  host.remove();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
  perf = 0;
  vi.spyOn(performance, "now").mockImplementation(() => perf);
  window.localStorage.clear();
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("round lengths", () => {
  it("sets the focus length, keeps it after a reload, and limits it", () => {
    mount();
    expect(clockText()).toBe("25:00");
    type(field("work"), "40");
    expect(clockText()).toBe("40:00");
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!).minutes.work).toBe(40);
    type(field("work"), "500");
    blur(field("work"));
    expect(field("work").value).toBe("90");
    expect(clockText()).toBe("90:00");
    type(field("shortBreak"), "");
    blur(field("shortBreak"));
    expect(field("shortBreak").value).toBe("5");
    unmount();
    mount();
    expect(clockText()).toBe("90:00");
    expect(field("work").value).toBe("90");
  });

  it("locks the fields while a round runs", () => {
    mount();
    press(button("Start"));
    expect(field("work").disabled).toBe(true);
    press(button("Pause"));
    expect(field("work").disabled).toBe(false);
  });
});

describe("focus count", () => {
  it("keeps the count after a reload and clears it on request", () => {
    mount();
    type(field("work"), "1");
    press(button("Start"));
    seconds(61);
    expect(host.textContent).toContain("1 focus block completed in this browser.");
    unmount();
    mount();
    expect(host.textContent).toContain("1 focus block completed in this browser.");
    expect(host.querySelectorAll(".pt-marks li[data-done]").length).toBe(1);
    press(button("Clear count"));
    expect(host.textContent).toContain("0 focus blocks completed in this browser.");
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!).sessions).toBe(0);
  });

  it("shows the cycle as plain dots, not buttons", () => {
    mount();
    expect($(".pt-marks button")).toBeNull();
    expect(host.querySelectorAll(".pt-marks li .pt-dot").length).toBe(4);
  });

  it("says truthfully what is kept, and where", () => {
    mount();
    expect(host.textContent).not.toContain("saves nothing");
    expect(host.textContent).toContain("kept only in this browser");
  });
});

describe("storage and reducer", () => {
  it("reads only usable saved data", () => {
    expect(parseSaved(null)).toBeNull();
    expect(parseSaved("not json")).toBeNull();
    expect(parseSaved(JSON.stringify({ minutes: { work: 999, shortBreak: "x" }, sessions: -2 }))).toEqual({
      lengths: { ...defaultLengths(), work: 90 * 60 },
      sessions: 0,
    });
    const saved = { lengths: { work: 50 * 60, shortBreak: 10 * 60, longBreak: 20 * 60 }, sessions: 6 };
    expect(parseSaved(serializeSaved(saved))).toEqual(saved);
  });

  it("a paused round keeps its time left, cut to a shorter length", () => {
    let view = timerReducer(initialView(), { type: "start", now: 0 });
    view = timerReducer(view, { type: "pause", now: 60_000 });
    expect(view.timer.remaining).toBe(24 * 60);
    view = timerReducer(view, { type: "lengths", lengths: { ...defaultLengths(), work: 30 * 60 } });
    expect(view.timer.remaining).toBe(24 * 60);
    view = timerReducer(view, { type: "lengths", lengths: { ...defaultLengths(), work: 10 * 60 } });
    expect(view.timer.remaining).toBe(10 * 60);
  });

  it("loads saved data only into an untouched timer", () => {
    const lengths = { ...defaultLengths(), work: 30 * 60 };
    expect(timerReducer(initialView(), { type: "load", lengths, sessions: 3 }).timer).toMatchObject({ sessions: 3, remaining: 30 * 60 });
    const started = timerReducer(initialView(), { type: "start", now: 0 });
    expect(timerReducer(started, { type: "load", lengths, sessions: 3 })).toBe(started);
  });
});
