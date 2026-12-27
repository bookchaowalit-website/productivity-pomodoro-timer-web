"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { AppFoot, AppTop } from "@/components/app-shell";
import { askForNotifications, playChime, primeChime, showRoundEndNotice } from "@/lib/alert";
import { SITE_TITLE, SOURCE_URL } from "@/lib/site";
import { readSaved, writeSaved } from "@/lib/storage";
import { LONG_BREAK_EVERY, MINUTE_LIMITS, MODES, clampMinutes, clock, createSleepAwareClock, cycleMarks, defaultLengths, finishedLine, initialView, interruptedRound, lengthOf, roundEndNotice, tabTitle, timerReducer, type Mode, type TimerState } from "@/lib/timer";

const MODE_ORDER = Object.keys(MODES) as Mode[];

/**
 * A whole-minute field for one round length. While typing, the text may be empty or out of range; a valid
 * number applies at once, and leaving the field puts it back within the limits (or back to the saved value).
 */
function MinutesField({ mode, minutes, disabled, onSet }: { mode: Mode; minutes: number; disabled: boolean; onSet: (minutes: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const { min, max } = MINUTE_LIMITS[mode];
  const id = `minutes-${mode}`;
  return (
    <label className="as-field pt-length" htmlFor={id}>
      {MODES[mode].label}
      <span className="pt-length-input">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          disabled={disabled}
          aria-describedby={`${id}-hint`}
          value={text ?? String(minutes)}
          onChange={(event) => {
            const raw = event.currentTarget.value;
            setText(raw);
            const value = Number(raw);
            if (raw !== "" && Number.isInteger(value) && value >= min && value <= max) onSet(value);
          }}
          onBlur={() => {
            if (text === null) return;
            const value = text === "" ? null : clampMinutes(mode, Number(text));
            if (value !== null) onSet(value);
            setText(null);
          }}
        />
        <span aria-hidden="true">min</span>
      </span>
      <small id={`${id}-hint`} className="pt-length-hint">{min}–{max} minutes</small>
    </label>
  );
}

export default function Home() {
  const [view, dispatch] = useReducer(timerReducer, undefined, initialView);
  const { mode, remaining, active, sessions } = view.timer;
  const duration = lengthOf(view.timer);
  const lengths = view.timer.lengths ?? defaultLengths();
  // Round lengths and the focus count are kept in this browser (lib/storage.ts), read once after mount so the
  // server and client markup match. Nothing is written before that read, so a saved count is never overwritten.
  const [hydrated, setHydrated] = useState(false);
  // True while the browser would not keep the round lengths and the focus count (storage full or blocked).
  const [saveFailed, setSaveFailed] = useState(false);
  useEffect(() => {
    const saved = readSaved();
    if (saved) dispatch({ type: "load", ...saved });
    // Reading browser-only storage after mount is the intended use of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHydrated(true);
  }, []);
  useEffect(() => {
    // Reporting a browser-only write result is the intended use of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (hydrated) setSaveFailed(!writeSaved({ lengths, sessions }));
  }, [hydrated, lengths, sessions]);
  // Sound is on by default and kept for this visit only (it is not saved).
  // The ref mirrors the toggle for the round-end effect, which must not run again when the toggle changes.
  const [soundOn, setSoundOn] = useState(true);
  const soundOnRef = useRef(true);
  // The chime needs an audio context that a user gesture (Start or the toggle) has started; made once, then reused.
  const audio = useRef<AudioContext | null>(null);
  // The browser asks for notification permission only once, from the first Start of this visit, never on load.
  const askedForNotifications = useRef(false);
  // A Reset or mode pick that threw away a started round. Undo stays until the next Start (or Undo /
  // Escape): a timeout could expire before a screen-reader or keyboard user reaches the button.
  const [undoRound, setUndoRound] = useState<TimerState | null>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  // What the Start/Pause button said when the current press began (pointer down or Enter/Space down).
  // Keyboard and pointer presses are tracked apart: a pointer leaving the button must not cancel a held Space.
  const keyIntent = useRef<"start" | "pause" | null>(null);
  const pointerIntent = useRef<"start" | "pause" | null>(null);
  // A pointer press dragged off the button parks its intent here; dragging back on with the button held restores it.
  const parkedPointerIntent = useRef<"start" | "pause" | null>(null);
  // performance.now() plus time the device slept (see createSleepAwareClock).
  const [now] = useState(() => (typeof window === "undefined" ? Object.assign(() => 0, { slept: () => 0 }) : createSleepAwareClock()));
  // Bumped when the clock catches up on sleep, so the round-end timeout is set again for the real deadline.
  const [sleepEpoch, setSleepEpoch] = useState(0);

  // Reset and mode picks stay one tap, but a started round they clear can be undone.
  function clearing(action: { type: "reset"; now: number } | { type: "choose"; mode: Mode; now: number }) {
    const { now } = action;
    const lost = interruptedRound(view, now);
    dispatch(action);
    // Picking a mode that has not started loses nothing, so an earlier Undo stays with its own deadline.
    if (!lost) return;
    setUndoRound(lost);
  }
  // Closing the toast while focus is inside it sends focus to the timer button, not to <body>.
  function closeToast(focusInside: boolean) {
    setUndoRound(null);
    if (focusInside) startRef.current?.focus();
  }
  function undo(focusInside: boolean) {
    if (!undoRound) return;
    dispatch({ type: "restore", timer: undoRound });
    closeToast(focusInside);
  }

  useEffect(() => {
    if (!active) return;
    // Ticks only re-read the clock; a tab coming back into view catches up at once. When that reading added
    // time the device slept, the round-end timeout below was set for the old deadline: bump the epoch to reset it.
    const tick = () => {
      const before = now.slept();
      dispatch({ type: "tick", now: now() });
      if (now.slept() !== before) setSleepEpoch((epoch) => epoch + 1);
    };
    const interval = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [active, now]);

  // A one-shot timeout at the deadline ends the round even when a hidden tab throttles the
  // interval above to about once a minute, so the "Time is up" title is not left waiting.
  const { endsAt } = view;
  useEffect(() => {
    if (endsAt === null) return;
    const timeout = window.setTimeout(
      () => dispatch({ type: "tick", now: now() }),
      Math.max(0, endsAt - now()) + 20,
    );
    return () => window.clearTimeout(timeout);
  }, [endsAt, now, sleepEpoch]);

  // The tab title is the end-of-round signal: time left while running, "Time is up" after a round.
  const title = tabTitle(view, SITE_TITLE);
  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => () => { document.title = SITE_TITLE; }, []);

  // A round that ends sounds the chime and shows the notification. The notice text is passed as strings so the
  // effect runs once per round end, not on every render.
  const { finished } = view;
  const notice = roundEndNotice(view);
  const noticeTitle = notice?.title ?? "";
  const noticeBody = notice?.body ?? "";
  useEffect(() => {
    if (finished === null) return;
    if (soundOnRef.current) playChime(audio.current);
    showRoundEndNotice(noticeTitle, noticeBody, !soundOnRef.current);
  }, [finished, noticeTitle, noticeBody]);

  // A round that ends while the tab is not in front flashes the title until the person comes back to the tab, so
  // the end is seen from another tab. A tab already in front has seen the end, so it does not flash.
  useEffect(() => {
    if (finished === null) return;
    if (document.visibilityState === "visible" && document.hasFocus()) return;
    let lit = false;
    const flash = window.setInterval(() => {
      lit = !lit;
      document.title = lit ? `⏰ ${title}` : title;
    }, 1000);
    const stop = (event: Event) => {
      // Leaving the tab also fires visibilitychange; only coming back (visible, or a window focus) stops the flash.
      if (event.type === "visibilitychange" && document.visibilityState !== "visible") return;
      window.clearInterval(flash);
      document.title = title;
      window.removeEventListener("focus", stop);
      document.removeEventListener("visibilitychange", stop);
    };
    window.addEventListener("focus", stop);
    document.addEventListener("visibilitychange", stop);
    return () => {
      window.clearInterval(flash);
      window.removeEventListener("focus", stop);
      document.removeEventListener("visibilitychange", stop);
      document.title = title;
    };
  }, [finished, title]);

  // Start is the first gesture of a visit: it readies the chime and asks for notification permission (once).
  function startAlerts() {
    if (soundOnRef.current) audio.current = primeChime(audio.current);
    if (askedForNotifications.current) return;
    askedForNotifications.current = true;
    void askForNotifications();
  }
  function toggleSound(on: boolean) {
    soundOnRef.current = on;
    setSoundOn(on);
    // Turning sound on is a gesture too, so the context can be readied here if Start has not done it yet.
    if (on) audio.current = primeChime(audio.current);
  }

  // The real share for the ring and aria-valuenow; the words round down, so they never say 100% while time is left.
  const progress = ((duration - remaining) * 100) / duration; // multiply first: 87/300 s is exactly 29
  const percentText = Math.floor(progress);
  const marks = cycleMarks(view.timer);
  const done = finishedLine(view);
  const ready = !active && remaining === duration;

  return (
    <div className="as pt-app" data-mode={mode}>
      <a className="as-skip" href="#timer">Skip to timer</a>
      <AppTop name="Pomodoro" tagline="Focus and break timer" />

      <main id="timer" className="pt-body as-skip-target">
        <h1 className="as-sr">Pomodoro timer</h1>
        <div className="as-segmented pt-modes" role="group" aria-label="Timer mode">
          {MODE_ORDER.map((item) => (
            <button type="button" key={item} aria-pressed={mode === item} onClick={() => clearing({ type: "choose", mode: item, now: now() })}>
              {MODES[item].label}
            </button>
          ))}
        </div>

        <section className="pt-card pt-timer" aria-label={`${MODES[mode].label} timer`}>
          {done ? <p className="pt-done">{done}</p> : null}
          <p className="pt-mode">
            <strong>{MODES[mode].label}</strong> · {Math.round(duration / 60)} min · {active ? "running" : ready ? "ready" : "paused"}
          </p>
          {/* The clock sits inside a ring that fills clockwise as the round goes. Both share one grid cell. */}
          <div className="pt-dial">
            <p className="pt-clock" role="timer">{clock(remaining)}</p>
            <div
              className="pt-progress"
              role="progressbar"
              aria-label={`${MODES[mode].label} progress`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
              aria-valuetext={`${percentText}% done, ${clock(remaining)} left of ${clock(duration)}`}
            >
              <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
                <circle className="pt-ring-track" cx="50" cy="50" r="46" />
                <circle className="pt-ring-edge" cx="50" cy="50" r="46" />
                {/* Not drawn at 0%: an empty dash still leaves a hairline at 12 o'clock in some browsers. */}
                {progress > 0 ? <circle className="pt-ring-fill" cx="50" cy="50" r="46" pathLength={100} style={{ strokeDashoffset: 100 - progress }} /> : null}
              </svg>
            </div>
          </div>
          <div className="pt-actions">
            {/* The action follows the label on screen: a Pause that lands just after a tick ended the round does nothing. */}
            <button
              type="button"
              ref={startRef}
              className="as-button pt-start"
              // The action is the label the person saw when the press began: a round that ends between press and
              // release (a tab catching up on visibilitychange) turns Pause into Start, and that click must not start it.
              onPointerDown={() => { pointerIntent.current = active ? "pause" : "start"; parkedPointerIntent.current = null; }}
              // Only the first keydown of a press counts: a held Space repeats keydown after the label changed.
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                // A held key: Enter's auto-repeat would click again (toggling Pause/Start), and Space's repeat would
                // overwrite the intent. Only the first keydown of a press counts.
                if (event.repeat) { event.preventDefault(); return; }
                keyIntent.current = active ? "pause" : "start";
              }}
              // A press that never becomes a click (cancelled pointer, focus moved away) leaves no stale intent behind.
              onPointerCancel={() => { pointerIntent.current = null; parkedPointerIntent.current = null; }}
              // Touch fires pointerout/leave after lifting the finger and before the click (and a touch press cannot
              // be dragged off: the pointer is captured), so only mouse and pen presses park their intent.
              onPointerLeave={(event) => {
                if (event.pointerType === "touch") return;
                parkedPointerIntent.current = pointerIntent.current;
                pointerIntent.current = null;
              }}
              // Back on the button with the primary button still held: the same press continues, with its intent.
              onPointerEnter={(event) => {
                if (event.buttons & 1) pointerIntent.current = parkedPointerIntent.current;
                parkedPointerIntent.current = null;
              }}
              onBlur={() => { keyIntent.current = null; pointerIntent.current = null; parkedPointerIntent.current = null; }}
              onClick={(event) => {
                // A click from a key press (event.detail 0) uses the key intent; a pointer click the pointer intent.
                const recorded = event.detail === 0 ? keyIntent.current : pointerIntent.current;
                const intent = recorded ?? (active ? "pause" : "start");
                keyIntent.current = null;
                pointerIntent.current = null;
                setUndoRound(null);
                if (intent === "start") startAlerts();
                dispatch({ type: intent, now: now() });
              }}
            >
              {active ? "Pause" : ready ? "Start" : "Resume"}
            </button>
            {/* Nothing to reset while the round has not started: aria-disabled keeps focus on the button after a Reset. */}
            <button type="button" className="as-plain pt-reset" aria-disabled={ready ? "true" : undefined} onClick={() => { if (!ready) clearing({ type: "reset", now: now() }); }}>Reset</button>
          </div>
          <label className="pt-sound">
            <input type="checkbox" checked={soundOn} onChange={(event) => toggleSound(event.currentTarget.checked)} />
            Chime when time is up
          </label>
        </section>

        {/* Placed after the timer so that on short screens, where it sits in the page flow, it is next to Start and Reset. */}
        {undoRound ? (
          <div
            className="as-toast"
            role="group"
            aria-label="Undo"
            onKeyDown={(event) => { if (event.key === "Escape") closeToast(event.currentTarget.contains(document.activeElement)); }}
          >
            <span>{MODES[undoRound.mode].label} cleared at {clock(undoRound.remaining)}</span>
            <button type="button" className="as-plain" onClick={(event) => undo(event.currentTarget === document.activeElement)} aria-label={`Undo: bring back ${MODES[undoRound.mode].label} at ${clock(undoRound.remaining)}`}>Undo</button>
          </div>
        ) : null}

        <section className="pt-card pt-sessions" aria-labelledby="sessions-title">
          <h2 id="sessions-title">Session marks</h2>
          {/* Plain dots, not buttons: they only show progress through the cycle. */}
          <ol className="pt-marks">
            {Array.from({ length: LONG_BREAK_EVERY }, (_, index) => (
              <li key={index} data-done={index < marks ? "true" : undefined}>
                <span className="pt-dot" aria-hidden="true" />
                <span className="as-sr">{index < marks ? "Done" : "Not yet"}</span>
              </li>
            ))}
          </ol>
          <p>
            {marks} of {LONG_BREAK_EVERY} focus blocks in this cycle · every fourth one opens a long break.
            <br />
            <span className="pt-total">{sessions} focus {sessions === 1 ? "block" : "blocks"} completed in this browser.</span>
          </p>
          <button type="button" className="as-plain pt-clear" aria-disabled={sessions === 0 ? "true" : undefined} onClick={() => { if (sessions > 0) dispatch({ type: "clearCount" }); }}>Clear count</button>
        </section>

        <section className="pt-card pt-lengths" aria-labelledby="lengths-title">
          <h2 id="lengths-title">Round lengths</h2>
          {/* A running round keeps its length: the fields unlock when it is paused or done. */}
          <fieldset className="pt-length-grid" disabled={active}>
            <legend className="as-sr">Minutes for each kind of round</legend>
            {MODE_ORDER.map((item) => (
              <MinutesField
                key={item}
                mode={item}
                minutes={Math.round(lengths[item] / 60)}
                disabled={active}
                onSet={(minutes) => dispatch({ type: "lengths", lengths: { ...lengths, [item]: minutes * 60 } })}
              />
            ))}
          </fieldset>
          <p>{active ? "Pause the timer to change these." : "A round that has started keeps the time it has left."}</p>
        </section>

        {saveFailed ? (
          <p className="as-notice" role="alert">
            Could not save: this browser’s storage is full or blocked. The timer works, but your round lengths and focus count will be lost when you close this page.
          </p>
        ) : null}

        <p className="as-sr" role="status" aria-live="polite">{view.announcement}</p>


        <p className="as-note">
          Runs in this tab. Your round lengths and focus count are kept only in this browser, on this device. When
          time is up you hear a chime, the tab title flashes, and a notification shows if you allowed it.
        </p>
      </main>

      <AppFoot source={SOURCE_URL} />
    </div>
  );
}
