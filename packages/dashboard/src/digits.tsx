import { useEffect, useRef } from "react";

const CELL = 7;
export const GLYPHS = "0123456789AB";
const LEVELS = 24;
const FPS = 12;
type Glow = { x: number; y: number; rx: number; ry: number; k: number };

const GLOWS = {
  side: [
    { x: 0.85, y: 0.03, rx: 0.5, ry: 0.07, k: 0.5 },
    { x: 0.7, y: 0.69, rx: 0.36, ry: 0.085, k: 0.92 },
    { x: 0.12, y: 0.82, rx: 0.34, ry: 0.06, k: 0.66 },
  ],
  panel: [
    { x: 0.74, y: 0.76, rx: 0.2, ry: 0.24, k: 0.62 },
    { x: 0.3, y: 1, rx: 0.24, ry: 0.22, k: 0.42 },
  ],
} satisfies Record<string, Glow[]>;

/**
 * A field of digits lit by a few slow glows. It fills its positioned parent,
 * draws 12 times a second, and stops while hidden, off screen or when the
 * reader asked for less motion.
 */
export function DigitField({
  glow,
  rim = false,
}: { glow: keyof typeof GLOWS; rim?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    const atlas = document.createElement("canvas");
    const pen = atlas.getContext("2d");
    if (!canvas || !ctx || !pen) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const size = Math.round(CELL * dpr);
    let cols = 0;
    let rows = 0;
    let left = 0;
    let top = 0;
    let time = 0;
    // The level each cell shows, so a frame repaints only what changed.
    let shown = new Int8Array(0);

    const ink = () => {
      atlas.width = size * LEVELS;
      atlas.height = size;
      pen.font = `600 ${6.6 * dpr}px "JetBrains Mono", ui-monospace, monospace`;
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      for (let i = 0; i < LEVELS; i++) {
        const v = i / (LEVELS - 1);
        pen.fillStyle = `rgba(${Math.round(176 + 62 * v)},${Math.round(92 + 116 * v)},${Math.round(122 + 96 * v)},${(0.03 + 0.75 * v ** 1.15).toFixed(3)})`;
        pen.fillText(
          GLYPHS[Math.floor(i / 2)] ?? "0",
          (i + 0.5) * size,
          size * 0.54,
        );
      }
    };

    const repaint = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      shown = new Int8Array(cols * rows).fill(-1);
      draw();
    };

    const draw = () => {
      const now = GLOWS[glow].map((g, i) => ({
        ...g,
        x: g.x + 0.05 * Math.sin(time * 0.31 + i * 2.1),
        y: g.y + 0.03 * Math.sin(time * 0.23 + i * 1.7),
      }));
      const round = 4;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const u = c / cols;
          const w = r / rows;
          let v = 0;
          if (rim) {
            const ex = Math.min(c, cols - 1 - c);
            const ey = Math.min(r, rows - 1 - r);
            let d = Math.min(ex, ey);
            if (ex < round && ey < round)
              d = round - Math.hypot(round - ex, round - ey);
            if (d < -0.4) continue;
            v = 0.6 * Math.exp(-Math.max(0, d) / 1.6) + 0.08 * Math.exp(-d / 7);
          }
          const wu =
            u +
            0.05 * Math.sin(w * 13 + time * 0.2) +
            0.02 * Math.sin(w * 29 + u * 11);
          const ww = w + 0.02 * Math.sin(u * 9 - time * 0.17);
          for (const g of now) {
            const e = ((wu - g.x) / g.rx) ** 2 + ((ww - g.y) / g.ry) ** 2;
            if (e < 7) v += g.k * Math.exp(-e * 0.8);
          }
          const level =
            v < 0.02 ? -1 : Math.min(LEVELS - 1, Math.floor(v * LEVELS));
          const cell = r * cols + c;
          if (level === shown[cell]) continue;
          shown[cell] = level;
          const x = left + c * size;
          const y = top + r * size;
          ctx.clearRect(x, y, size, size);
          if (level >= 0)
            ctx.drawImage(atlas, level * size, 0, size, size, x, y, size, size);
        }
      }
    };

    const fit = () => {
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
      cols = Math.floor(canvas.width / size);
      rows = Math.floor(canvas.height / size);
      left = Math.floor((canvas.width - cols * size) / 2);
      top = Math.floor((canvas.height - rows * size) / 2);
      repaint();
    };

    let gone = false;
    ink();
    document.fonts
      .load('600 12px "JetBrains Mono"')
      .then(() => {
        if (gone) return;
        ink();
        repaint();
      })
      .catch(() => undefined);

    let timer = 0;
    let onScreen = false;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const play = () => {
      clearInterval(timer);
      if (!onScreen || document.hidden || still.matches) return;
      timer = window.setInterval(() => {
        time += 1 / FPS;
        draw();
      }, 1000 / FPS);
    };
    const sized = new ResizeObserver(fit);
    const seen = new IntersectionObserver((entries) => {
      onScreen = entries.at(-1)?.isIntersecting ?? false;
      play();
    });
    sized.observe(canvas);
    seen.observe(canvas);
    document.addEventListener("visibilitychange", play);
    still.addEventListener("change", play);
    return () => {
      gone = true;
      clearInterval(timer);
      sized.disconnect();
      seen.disconnect();
      document.removeEventListener("visibilitychange", play);
      still.removeEventListener("change", play);
    };
  }, [glow, rim]);

  return (
    <div className="digits" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
