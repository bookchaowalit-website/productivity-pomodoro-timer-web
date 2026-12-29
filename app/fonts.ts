import { preload } from "react-dom";
import "./fonts.css";

// The font files are in public/fonts, their CSS in fonts.css. The classes set the --font-* variables.
// Font variables sit on <html>: the App shell tokens live on :root and read them from there.
// Instrument Sans sets the page; Sofia Sans Extra Condensed (tall and narrow, with even-width digits) sets only the clock.
export const sans = {
  variable: "ff-sans",
  preload: ["/fonts/instrument-sans-latin.6219bc4b.woff2"],
};

export const clockFace = {
  variable: "ff-clock",
  preload: ["/fonts/sofia-sans-extra-condensed-latin.e4e31522.woff2"],
};

/** Asks for the main files before the CSS is read. Call it in the layout with the fonts the page uses. */
export function preloadFonts(...fonts: { readonly preload: readonly string[] }[]) {
  for (const href of fonts.flatMap((font) => font.preload)) {
    preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }
}
