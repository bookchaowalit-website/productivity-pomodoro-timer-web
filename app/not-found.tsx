"use client";

import Link from "next/link";
import { AppFoot, AppTop } from "@/components/app-shell";
import { SOURCE_URL } from "@/lib/site";

// The not-found page keeps the app shell (skip link, top bar, footer) and answers with a 404 status.
// app-shell.tsx uses a client hook, so this page is a client component too (as app/page.tsx is).
export default function NotFound() {
  return (
    <div className="as pt-app">
      <a className="as-skip" href="#main">Skip to content</a>
      <AppTop name="Pomodoro" tagline="Focus and break timer" />
      <main id="main" className="pt-body as-skip-target">
        <h1>Page not found</h1>
        <p>This page does not exist. Go back to the <Link href="/">timer</Link>.</p>
      </main>
      <AppFoot source={SOURCE_URL} />
    </div>
  );
}
