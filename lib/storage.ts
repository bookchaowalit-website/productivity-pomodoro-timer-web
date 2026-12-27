import { MODES, clampMinutes, defaultLengths, type Lengths, type Mode } from "./timer";

/**
 * Settings and the focus count are kept in this browser's localStorage only: round lengths in whole
 * minutes and the number of focus blocks done. Nothing here is sent anywhere.
 */
export const STORAGE_KEY = "pomodoro-timer:v1";

export type Saved = { lengths: Lengths; sessions: number };

const MODE_IDS = Object.keys(MODES) as Mode[];

/** Reads what this browser kept, or null when nothing (or nothing usable) is stored. */
export function parseSaved(raw: string | null): Saved | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const { minutes, sessions } = data as { minutes?: unknown; sessions?: unknown };
  const lengths = defaultLengths();
  if (minutes && typeof minutes === "object") {
    for (const mode of MODE_IDS) {
      const value = clampMinutes(mode, Number((minutes as Record<string, unknown>)[mode]));
      if (value !== null) lengths[mode] = value * 60;
    }
  }
  const count = typeof sessions === "number" && Number.isInteger(sessions) && sessions >= 0 ? sessions : 0;
  return { lengths, sessions: count };
}

export function serializeSaved({ lengths, sessions }: Saved): string {
  const minutes = Object.fromEntries(MODE_IDS.map((mode) => [mode, lengths[mode] / 60])) as Record<Mode, number>;
  return JSON.stringify({ minutes, sessions });
}

export function readSaved(): Saved | null {
  try {
    return parseSaved(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return null; // storage blocked (private mode, site data off): the timer still works for this visit
  }
}

/** True when the browser kept it; false when storage is full or blocked (the timer keeps working in memory). */
export function writeSaved(saved: Saved): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, serializeSaved(saved));
    return true;
  } catch {
    return false;
  }
}
