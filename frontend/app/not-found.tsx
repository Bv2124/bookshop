// Branded 404 for unknown URLs and any notFound() call. Mirrors the standalone
// design in components/404.html (logo draw-on, floating play-button "0"); the
// logo lives in public/vaasi-404-logo.webp rather than being inlined. Uses the
// site page colour with a soft violet glow, follows dark mode, and staggers in.

import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page not found | Vaasi",
  robots: { index: false },
};

const css = `
.nf-root{--ground:#f7f7f8;--glow:rgba(196,181,253,.35);--main:#2B1F5C;--second:#6B5B9E;--btn-text:#fff;position:fixed;inset:0;z-index:40;overflow:auto;background:radial-gradient(ellipse 60% 45% at 50% 35%,var(--glow),transparent 70%),var(--ground);color:var(--second);display:grid;place-items:center;padding:24px}
.nf-root .nf-main{text-align:center;max-width:640px;width:100%}
.nf-logo{width:min(360px,70vw);height:auto;display:block;margin:0 auto 40px;animation:nf-draw 1.6s cubic-bezier(.6,0,.2,1) both}
.nf-code{display:flex;justify-content:center;align-items:center;gap:clamp(6px,2vw,16px);font-family:Georgia,"DejaVu Serif",serif;font-weight:700;color:var(--main);font-size:clamp(96px,26vw,180px);line-height:1;margin:0}
.nf-zero{width:.8em;height:.8em;border:.09em solid var(--main);border-radius:50%;display:grid;place-items:center;animation:nf-bob 3s ease-in-out infinite}
.nf-zero svg{width:.34em;height:.34em;margin-left:.04em}
.nf-zero path{fill:var(--second)}
.nf-root h1{font-size:clamp(20px,4.5vw,28px);color:var(--main);margin:28px 0 8px;font-weight:700}
.nf-root p.nf-msg{margin:0 auto 32px;max-width:34ch;line-height:1.6;font-size:17px}
.nf-btn{display:inline-block;background:var(--main);color:var(--btn-text);text-decoration:none;padding:14px 28px;border-radius:999px;font-weight:600;transition:background .2s,transform .2s}
.nf-btn:hover,.nf-btn:focus-visible{background:var(--second);transform:translateY(-2px);outline:none}
.nf-alt{display:inline-block;margin-left:12px;padding:14px 12px;color:var(--main);font-weight:600;text-underline-offset:4px}
.nf-alt:hover,.nf-alt:focus-visible{text-decoration:underline}
.nf-tag{margin-top:48px;font-size:14px;letter-spacing:.04em;opacity:.8}
@keyframes nf-draw{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes nf-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
.dark .nf-root{--ground:#0a0a0c;--glow:rgba(124,58,237,.18);--main:#ddd6fe;--second:#a78bfa;--btn-text:#1c1430}
.dark .nf-logo{filter:invert(1) hue-rotate(180deg)}
@media (prefers-reduced-motion:reduce){.nf-logo,.nf-zero{animation:none}}
`;

export default function NotFound() {
  return (
    <div className="nf-root">
      <style>{css}</style>
      <div className="nf-main">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="nf-logo" src="/vaasi-404-logo.webp" alt="Vaasi" />
        <p className="nf-code anim-pop" aria-hidden="true" style={{ animationDelay: "300ms" }}>
          <span>4</span>
          <span className="nf-zero">
            <svg viewBox="0 0 20 20">
              <path d="M3 1.5 18 10 3 18.5z" fill="#6B5B9E" />
            </svg>
          </span>
          <span>4</span>
        </p>
        <h1 className="anim-fade-up" style={{ animationDelay: "450ms" }}>
          Page not found
        </h1>
        <p className="nf-msg anim-fade-up" style={{ animationDelay: "520ms" }}>
          This page isn&rsquo;t here. It may have moved, or the link may be wrong.
        </p>
        <Link className="nf-btn anim-fade-up" href="/" style={{ animationDelay: "600ms" }}>
          Back to home
        </Link>
        <Link className="nf-alt anim-fade-up" href="/books" style={{ animationDelay: "640ms" }}>
          Browse the store →
        </Link>
        <div className="nf-tag">Read. Listen. Watch. Repeat.</div>
      </div>
    </div>
  );
}
