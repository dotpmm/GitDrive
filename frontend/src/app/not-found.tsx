import Link from "next/link";

const CLOUDS = "/gitdrive-clouds.png";
const GITHUB = "https://github.com/Thanas-R/oneman";

export default function NotFound() {
  return (
    <main className="landing notfound">
      <div className="sky" style={{ backgroundImage: `url(${CLOUDS})` }} aria-hidden="true" />
      <section className="landing-stage notfound-stage">
        <div className="landing-copy notfound-copy">
          <span className="msr notfound-icon" aria-hidden="true">cloud_off</span>
          <p className="notfound-eyebrow">Error 404</p>
          <h1 className="mega">Nothing here</h1>
          <p className="landing-sub">
            Check the URL for a typo. This page may have moved, or it is a private link that needs an account.
            <br />
            Log in to open your drive, or see how GitDrive keeps files on GitHub.
          </p>
          <div className="landing-actions">
            <Link className="m3 m3-filled m3-lg" href="/login">Log in</Link>
            <a className="m3 m3-tonal m3-lg" href={GITHUB} target="_blank" rel="noreferrer">GitHub</a>
            <Link className="m3 m3-outline m3-lg" href="/">Back home</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
