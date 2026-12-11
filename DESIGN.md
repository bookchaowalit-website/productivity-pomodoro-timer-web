---
name: Pomodoro Timer (App shell)
description: A quiet local focus and break timer on the shared App shell.
---

# Design System: Pomodoro Timer

## Overview

Since 2026-11-18 the timer uses the shared App shell (see `APP-SHELL.md`): the calm, Apple-like look shared with
the reminders, habits and goals apps. The old "Focus Fold" paper, vermilion and stamp look is gone; the
2026-11-11 UX review found its contrast, tiny mono labels and phone layout below the floor.

## Identity (2026-12-11)

**In one line:** the room takes the colour of the round: a tall condensed clock face on a page washed in the current
mode's colour (Focus red, Short break green, Long break blue), so a glance across the room says which round is on.

## Round 2 (2026-12-11): a kitchen-timer dial, header and footer of its own

- Both themes are intended and follow the system setting (`prefers-color-scheme`); round 1's 1440 shot was light and
  its 375 shot dark. All three modes were checked in both: Focus red, Short break green, Long break blue.
- The decorative glow behind the dial is gone. The **minute scale** of a wind-up timer carries the identity, always in
  the mode colour: a 60-tick bezel around the clock ring (long ticks every 5 minutes), a ruler under the header, a
  ruler on the top edge of the two lower cards (now tinted 4% with the mode instead of plain white), and a ruler over
  the footer. Ticks are decoration only (CSS gradients, hidden in forced colours).
- **Header:** a tomato mark (a round in the mode colour with a green calyx), the condensed brand, the hub link as an
  outlined knob with `--as-fg` text.
- **Footer:** the timer's base: a band of the mode colour 16% into the page, links centred in the clock face, upper
  case, `--as-fg` (12:1 or more on every band in both themes).

## Colors

All colours are `--as-*` tokens on `:root` in `app/app-shell.css`, redefined for dark mode under
`prefers-color-scheme: dark`. The page styles in `app/globals.css` (`pt-*`) use only those tokens.

- Text `--as-fg` on `--as-bg` / `--as-surface`; secondary text `--as-muted` (4.7:1 on the page, 5.1:1 on cards).
- The one filled button (Start / Pause / Resume) is `--as-button` with white text (4.7:1).
- Each kind of round has its own colour, set by `data-mode` on the page: Focus `--as-red`, Short break `--as-green`,
  Long break `--as-accent`. It colours the progress ring, the mode name, the selected mode tab and the timer card's top
  edge (text 5.6:1 or more, ring 4.6:1 or more against its track, both themes). Done session marks use the Focus colour.
- **Mode wash (signature):** `.pt-app` redefines `--as-bg` as the mode colour mixed into white (10%, light) or black
  (14%, dark), with a stronger glow (22%) behind the dial where no text sits; the page changes with the mode. In light
  mode page text uses a darker muted grey `#5f5f64` (5.4:1 or more on every wash); links `--as-accent` 4.7:1 or more;
  field edges 3.1:1 or more. Dark: muted 6.0:1, links 5.3:1 or more.
- **Start button** takes the mode colour: white text on it 5.6–6.5:1 (light), black text 7.0–10.4:1 (dark). The chime
  checkbox uses the mode colour too.
- Cards are flat (no hairline border, no shadow, 24px corners); the timer card keeps a 6px top edge in the mode colour.

## Typography

Instrument Sans for the page and Sofia Sans Extra Condensed (800, a tall, narrow display face with even-width digits) for the clock, the brand and the
card headings, both through `next/font` with the variables on `<html>`. The clock uses tabular numerals so the digits do
not jump. No text is smaller than 12px.

## Layout

One centred column (max 640px): top bar → mode segmented control → timer card (mode line, the clock inside a progress
ring, Start and Reset) → session marks → the local-only note → footer. The mode control sits above the clock, so a phone sees mode,
clock and Start on the first screen.

## Components

- **Mode control:** `as-segmented` with Focus, Short break and Long break (`aria-pressed`).
- **Timer card:** the clock (`role="timer"`, not live), a `role="progressbar"` ring (SVG, fills clockwise from 12 o'clock, no animation with reduced motion) with value text, Start/Pause/Resume and
  Reset.
- **Session marks:** four slots with a ring or filled dot and the words Done / Next (never colour alone).
- **Status:** a visually hidden polite live region announces mode changes and round ends only, never each tick.
- **Footer:** links back to https://bookchaowalit.com/, the source, privacy and status.

## Do's and Don'ts

- Do keep the current mode and the next action obvious.
- Do keep the end-of-round signal to the tab title ("Time is up"), the status region, the short chime (sound toggle on by
  default) and a notification only after the person allowed it. Never ask for notification permission on page load.
- Don't add ambient sound, music, cloud history, analytics or productivity scores.
- Don't announce the ticking clock to screen readers.
