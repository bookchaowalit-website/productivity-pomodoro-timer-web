import assert from "node:assert/strict";
import { afterEach, describe, it, vi } from "vitest";
import { askForNotifications, playChime, primeChime, showRoundEndNotice } from "../lib/alert.ts";
import { initialView, roundEndNotice, timerReducer } from "../lib/timer.ts";

// Fake Web Audio: records every oscillator and gain node so a test can count the chime's tones.
class FakeAudioContext {
  static made = 0;
  state: "running" | "suspended" | "closed" = "running";
  currentTime = 1;
  destination = {};
  oscillators: { started: number[]; stopped: number[] }[] = [];
  resumed = 0;
  constructor() { FakeAudioContext.made += 1; }
  createOscillator() {
    const record = { started: [] as number[], stopped: [] as number[] };
    this.oscillators.push(record);
    return {
      type: "sine",
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: (at: number) => record.started.push(at),
      stop: (at: number) => record.stopped.push(at),
    };
  }
  createGain() {
    return { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
  }
  resume() {
    this.resumed += 1;
    return Promise.resolve();
  }
}

class FakeNotification {
  static permission: NotificationPermission = "granted";
  static requestPermission = vi.fn(async (): Promise<NotificationPermission> => {
    FakeNotification.permission = "granted";
    return "granted";
  });
  static shown: { title: string; options: NotificationOptions }[] = [];
  constructor(title: string, options: NotificationOptions) {
    FakeNotification.shown.push({ title, options });
  }
  close() {}
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeAudioContext.made = 0;
  FakeNotification.permission = "granted";
  FakeNotification.requestPermission.mockClear();
  FakeNotification.shown = [];
});

describe("primeChime", () => {
  it("returns null when the browser has no Web Audio, so nothing else breaks", () => {
    vi.stubGlobal("AudioContext", undefined);
    vi.stubGlobal("webkitAudioContext", undefined);
    assert.equal(primeChime(null), null);
    assert.equal(playChime(null), false);
  });

  it("falls back to webkitAudioContext on older Safari", () => {
    vi.stubGlobal("AudioContext", undefined);
    vi.stubGlobal("webkitAudioContext", FakeAudioContext);
    assert.ok(primeChime(null) instanceof FakeAudioContext);
  });

  it("creates one context and reuses it, resuming a suspended one", () => {
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const first = primeChime(null);
    assert.ok(first instanceof FakeAudioContext);
    assert.equal(primeChime(first), first);
    assert.equal(FakeAudioContext.made, 1);
    first.state = "suspended";
    primeChime(first);
    assert.equal(first.resumed, 1);
  });

  it("returns null when the constructor refuses (for example, too many contexts)", () => {
    vi.stubGlobal("AudioContext", class { constructor() { throw new Error("refused"); } });
    assert.equal(primeChime(null), null);
  });
});

describe("playChime", () => {
  it("plays two tones, a fifth apart, 220 ms apart, and reports success", () => {
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const context = primeChime(null) as unknown as FakeAudioContext;
    assert.equal(playChime(context as unknown as AudioContext), true);
    assert.equal(context.oscillators.length, 2);
    const [low, high] = context.oscillators;
    assert.deepEqual(low.started, [1]);
    assert.ok(Math.abs(high.started[0] - 1.22) < 1e-9);
    assert.ok(low.stopped[0] > low.started[0]);
  });

  it("does nothing for a closed context and reports false", () => {
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const context = primeChime(null) as unknown as FakeAudioContext;
    context.state = "closed";
    assert.equal(playChime(context as unknown as AudioContext), false);
    assert.equal(context.oscillators.length, 0);
  });
});

describe("notifications", () => {
  it("asks only when permission is still default, and reports the answer", async () => {
    vi.stubGlobal("Notification", FakeNotification);
    FakeNotification.permission = "default";
    assert.equal(await askForNotifications(), true);
    assert.equal(FakeNotification.requestPermission.mock.calls.length, 1);
  });

  it("does not prompt again once the person has answered", async () => {
    vi.stubGlobal("Notification", FakeNotification);
    FakeNotification.permission = "denied";
    assert.equal(await askForNotifications(), false);
    FakeNotification.permission = "granted";
    assert.equal(await askForNotifications(), true);
    assert.equal(FakeNotification.requestPermission.mock.calls.length, 0);
  });

  it("degrades to false when the prompt throws or Notification is missing", async () => {
    vi.stubGlobal("Notification", undefined);
    assert.equal(await askForNotifications(), false);
    assert.equal(showRoundEndNotice("t", "b", false), false);
    vi.stubGlobal("Notification", FakeNotification);
    FakeNotification.permission = "default";
    FakeNotification.requestPermission.mockRejectedValueOnce(new Error("no prompt"));
    assert.equal(await askForNotifications(), false);
  });

  it("shows the notice only when granted, carrying the silent flag from the sound toggle", () => {
    vi.stubGlobal("Notification", FakeNotification);
    FakeNotification.permission = "denied";
    assert.equal(showRoundEndNotice("Focus done", "Short break is ready", false), false);
    assert.equal(FakeNotification.shown.length, 0);
    FakeNotification.permission = "granted";
    assert.equal(showRoundEndNotice("Focus done", "Short break is ready", true), true);
    assert.deepEqual(FakeNotification.shown, [
      { title: "Focus done", options: { body: "Short break is ready", tag: "pomodoro-round-end", silent: true } },
    ]);
  });

  it("reports false when the constructor throws (service-worker-only mobile browsers)", () => {
    vi.stubGlobal("Notification", class { constructor() { throw new TypeError("Illegal constructor"); } });
    (globalThis as unknown as { Notification: { permission: string } }).Notification.permission = "granted";
    assert.equal(showRoundEndNotice("t", "b", false), false);
  });
});

describe("roundEndNotice", () => {
  it("is null until a round has ended", () => {
    assert.equal(roundEndNotice(initialView()), null);
  });

  it("names the round that ended and what is ready next", () => {
    const view = timerReducer(
      { ...initialView(), timer: { ...initialView().timer, active: true, remaining: 1 }, endsAt: 0 },
      { type: "tick", now: 1000 },
    );
    assert.deepEqual(roundEndNotice(view), { title: "Focus done", body: "Short break is ready, 05:00. Press Start when you are." });
  });
});
