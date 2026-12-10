/**
 * Round-end alerts for the timer: a short Web Audio chime and a browser Notification. Every call
 * degrades to a no-op (returns false) when the API is missing or refused, so the tab title stays
 * the signal of last resort. No audio file and no dependency: the tones are generated here.
 */

// Two soft sine notes, E5 then B5, 220 ms apart.
const CHIME: readonly { hz: number; at: number }[] = [
  { hz: 659.25, at: 0 },
  { hz: 987.77, at: 0.22 },
];

function audioContextConstructor(): (new () => AudioContext) | null {
  const host = globalThis as unknown as { AudioContext?: new () => AudioContext; webkitAudioContext?: new () => AudioContext };
  return host.AudioContext ?? host.webkitAudioContext ?? null;
}

/**
 * Returns the audio context, creating it when there is none yet. Call this from a user gesture (Start,
 * or turning sound on): browsers allow sound from a context that a gesture has started, so the chime
 * can play when the round ends later, while the tab is in the background.
 */
export function primeChime(current: AudioContext | null): AudioContext | null {
  if (current && current.state !== "closed") {
    if (current.state === "suspended") void current.resume().catch(() => undefined);
    return current;
  }
  const Context = audioContextConstructor();
  if (!Context) return null;
  try {
    return new Context();
  } catch {
    return null;
  }
}

/** Plays the chime; returns false when there is no usable context (no sound, nothing else changes). */
export function playChime(context: AudioContext | null): boolean {
  if (!context || context.state === "closed") return false;
  try {
    if (context.state === "suspended") void context.resume().catch(() => undefined);
    const start = context.currentTime;
    for (const note of CHIME) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = start + note.at;
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(note.hz, at);
      // A fast attack and a long exponential fade avoid the click of a tone that starts or stops abruptly.
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.7);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.75);
    }
    return true;
  } catch {
    return false;
  }
}

function notificationApi(): typeof Notification | null {
  return typeof Notification === "undefined" ? null : Notification;
}

/**
 * Asks the browser for permission to show notifications. Call it only from a user gesture (Start);
 * when the answer is already set, the browser shows nothing and this only reports the answer.
 */
export async function askForNotifications(): Promise<boolean> {
  const api = notificationApi();
  if (!api) return false;
  if (api.permission !== "default") return api.permission === "granted";
  try {
    return (await api.requestPermission()) === "granted";
  } catch {
    return false;
  }
}

/**
 * Shows the round-end notification when the person allowed it. `silent` follows the sound toggle, so a
 * person who turned sound off gets no sound from the notification either. A click brings the tab forward.
 */
export function showRoundEndNotice(title: string, body: string, silent: boolean): boolean {
  const api = notificationApi();
  if (!api || api.permission !== "granted") return false;
  try {
    const notice = new api(title, { body, tag: "pomodoro-round-end", silent });
    notice.onclick = () => {
      window.focus();
      notice.close();
    };
    return true;
  } catch {
    // Some mobile browsers only show notifications through a service worker and throw here.
    return false;
  }
}
