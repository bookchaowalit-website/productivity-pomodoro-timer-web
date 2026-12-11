import type { Metadata } from "next";
import { Sofia_Sans_Extra_Condensed, Instrument_Sans } from "next/font/google";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site";
import "./globals.css";
import { socialCard } from "../lib/social-card";

// Font variables sit on <html>: the App shell tokens live on :root and read them from there.
// Instrument Sans sets the page; Sofia Sans Extra Condensed (tall and narrow, with even-width digits) sets only the clock.
const sans = Instrument_Sans({ variable: "--font-sans", subsets: ["latin"], display: "swap" });
const clockFace = Sofia_Sans_Extra_Condensed({ variable: "--font-clock", weight: ["800"], subsets: ["latin"], display: "swap" });

const SOCIAL_CARD = socialCard(String(SITE_URL));

export const metadata: Metadata = {
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  keywords: ["pomodoro", "focus timer", "break timer"],
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: "/" },
  authors: [{ name: "Bookchaowalit", url: "https://bookchaowalit.com" }],
  creator: "Bookchaowalit",
  openGraph: { type: "website", url: "/", title: SITE_TITLE, description: SITE_DESCRIPTION, siteName: SITE_NAME, ...SOCIAL_CARD.openGraph },
  twitter: SOCIAL_CARD.twitter,
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${clockFace.variable}`}>
      <body>{children}</body>
    </html>
  );
}
