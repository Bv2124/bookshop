"use client";

import { useEffect, useRef } from "react";

/**
 * A soft glitter trail that follows the mouse: small pastel sparkles that drift,
 * twinkle and fade within about a second.
 *
 * Purely decorative and kept out of the way:
 * - drawn on one transparent canvas that ignores clicks (pointer-events: none);
 * - mouse/trackpad only (`pointer: fine`): no trail on touch screens;
 * - off for visitors who ask for reduced motion, and switches off live if they
 *   change that setting;
 * - the animation loop only runs while sparkles are visible, so an idle page
 *   costs nothing.
 */

// Soft pastels: lavender, pink, peach, mint, butter, sky.
const LIGHT_COLORS = ["#c4b5fd", "#f9a8d4", "#fdba74", "#86efac", "#fde68a", "#93c5fd"];
// Slightly lighter on dark backgrounds so they glow instead of looking muddy.
const DARK_COLORS = ["#ddd6fe", "#fbcfe8", "#fed7aa", "#bbf7d0", "#fef3c7", "#bfdbfe"];

const MAX_SPARKLES = 90;
const SPAWN_EVERY_PX = 10; // one sparkle per ~10px of mouse travel
const LIFE_MS = 900;

type Sparkle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  born: number;
  life: number;
  color: number; // index into the palette
  star: boolean; // four-point star, otherwise a round dot
  spin: number;
  twinkle: number;
};

function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number) {
  // A soft four-point star: two thin crossing diamonds.
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    const b = a + Math.PI / 4;
    ctx.lineTo(Math.cos(b) * r * 0.28, Math.sin(b) * r * 0.28);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export default function CursorGlitter() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const finePointer = window.matchMedia("(pointer: fine)");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    const sparkles: Sparkle[] = [];
    let frame = 0;
    let lastX: number | null = null;
    let lastY: number | null = null;
    let travelled = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const spawn = (x: number, y: number, now: number) => {
      if (sparkles.length >= MAX_SPARKLES) sparkles.shift();
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.05 + Math.random() * 0.12; // px per ms: a slow drift
      sparkles.push({
        x: x + (Math.random() - 0.5) * 8,
        y: y + (Math.random() - 0.5) * 8,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * 0.6 + 0.03, // a gentle settle downward
        size: 2 + Math.random() * 3.5,
        born: now,
        life: LIFE_MS * (0.7 + Math.random() * 0.6),
        color: Math.floor(Math.random() * LIGHT_COLORS.length),
        star: Math.random() < 0.55,
        spin: Math.random() * Math.PI,
        twinkle: Math.random() * Math.PI * 2,
      });
    };

    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(now - last, 50);
      last = now;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      const dark = document.documentElement.classList.contains("dark");
      const palette = dark ? DARK_COLORS : LIGHT_COLORS;
      ctx.globalCompositeOperation = dark ? "lighter" : "source-over";

      for (let i = sparkles.length - 1; i >= 0; i--) {
        const s = sparkles[i];
        const age = now - s.born;
        if (age >= s.life) {
          sparkles.splice(i, 1);
          continue;
        }
        const t = age / s.life; // 0 -> 1
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= 0.985;
        s.vy *= 0.985;

        // Fade in quickly, then out slowly, with a soft shimmer. Kept low so it
        // stays a gentle tone rather than confetti.
        const fade = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
        const shimmer = 0.75 + 0.25 * Math.sin(s.twinkle + age / 70);
        ctx.globalAlpha = Math.max(0, fade * shimmer * (dark ? 0.7 : 0.6));
        ctx.fillStyle = palette[s.color];
        ctx.shadowColor = palette[s.color];
        ctx.shadowBlur = s.size * 2.5;

        const r = s.size * (1 - t * 0.5);
        if (s.star) {
          drawStar(ctx, s.x, s.y, r * 1.6, s.spin + t * 1.2);
        } else {
          ctx.beginPath();
          ctx.arc(s.x, s.y, r * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;

      frame = sparkles.length ? requestAnimationFrame(tick) : 0;
    };

    const start = () => {
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      if (lastX === null || lastY === null) {
        lastX = e.clientX;
        lastY = e.clientY;
        return;
      }
      travelled += Math.hypot(e.clientX - lastX, e.clientY - lastY);
      lastX = e.clientX;
      lastY = e.clientY;
      if (travelled < SPAWN_EVERY_PX) return;
      const now = performance.now();
      // Fast swipes get a couple more sparkles, capped so it never gets busy.
      const count = Math.min(3, Math.floor(travelled / SPAWN_EVERY_PX));
      travelled = 0;
      for (let i = 0; i < count; i++) spawn(e.clientX, e.clientY, now);
      start();
    };

    const onLeave = () => {
      lastX = lastY = null;
      travelled = 0;
    };

    let active = false;
    const enable = () => {
      if (active) return;
      active = true;
      resize();
      window.addEventListener("resize", resize);
      window.addEventListener("pointermove", onMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
    };
    const disable = () => {
      if (!active) return;
      active = false;
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      sparkles.length = 0;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
    const sync = () => (finePointer.matches && !reducedMotion.matches ? enable() : disable());

    sync();
    finePointer.addEventListener("change", sync);
    reducedMotion.addEventListener("change", sync);
    return () => {
      finePointer.removeEventListener("change", sync);
      reducedMotion.removeEventListener("change", sync);
      disable();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[90] h-screen w-screen print:hidden"
    />
  );
}
