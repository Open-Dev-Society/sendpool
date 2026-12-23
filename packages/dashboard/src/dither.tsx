import { useEffect, useRef } from "react";

/** The size of one square, in CSS pixels. */
const DOT = 3;
// Eight by eight Bayer order: which squares light up first as the field gets brighter.
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36,
  14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23,
  61, 29, 53, 21,
];

const hash = (x: number, y: number) => {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
};
function noise(x: number, y: number) {
  const [left, top] = [Math.floor(x), Math.floor(y)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [u, v] = [ease(x - left), ease(y - top)];
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(
    mix(hash(left, top), hash(left + 1, top), u),
    mix(hash(left, top + 1), hash(left + 1, top + 1), u),
    v,
  );
}

/** Clouds in one colour of square dots. Fills its positioned parent, and never moves. */
export function Dither() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const box = canvas?.parentElement;
    const pen = canvas?.getContext("2d");
    if (!canvas || !box || !pen) return;
    const draw = () => {
      const [width, height] = [box.clientWidth, box.clientHeight].map((side) =>
        Math.max(1, Math.ceil(side / DOT)),
      ) as [number, number];
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${width * DOT}px`;
      canvas.style.height = `${height * DOT}px`;
      const image = pen.createImageData(width, height);
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const [u, v] = [x / 90, y / 60];
          const cloud =
            0.6 * noise(u, v) +
            0.27 * noise(u * 2.3 + 7, v * 2.3) +
            0.13 * noise(u * 5 + 3, v * 5);
          const light = (cloud - 0.42) * 2.4;
          const order = ((BAYER[(y % 8) * 8 + (x % 8)] ?? 0) + 0.5) / 64;
          // green-100
          if (light > order)
            image.data.set([220, 252, 231, 255], (y * width + x) * 4);
        }
      pen.putImageData(image, 0, 0);
    };
    const sized = new ResizeObserver(draw);
    sized.observe(box);
    return () => sized.disconnect();
  }, []);
  return (
    <div className="dither" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
