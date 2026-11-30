"use client";

import Link from "next/link";
import { useEffect } from "react";

const CLOUDS = "/gitdrive-clouds.png";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="landing notfound">
      <div className="sky" style={{ backgroundImage: `url(${CLOUDS})` }} aria-hidden="true" />
      <section className="landing-stage notfound-stage">
        <div className="landing-copy notfound-copy">
          <span className="msr notfound-icon" aria-hidden="true">error</span>
          <p className="notfound-eyebrow">Something broke</p>
          <h1 className="mega">Try again</h1>
          <p className="landing-sub">
            This page didn&apos;t load. The issue may be temporary; retry, or head back home and log in again.
          </p>
          <div className="landing-actions">
            <button type="button" className="m3 m3-filled m3-lg" onClick={reset}>Try again</button>
            <Link className="m3 m3-outline m3-lg" href="/">Back home</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
