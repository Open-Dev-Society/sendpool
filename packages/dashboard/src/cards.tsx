import type { ReactNode } from "react";

// Five by seven dots, one string of five bits per row.
const GLYPHS: Record<string, string> = {
  "0": "01110 10001 10001 10001 10001 10001 01110",
  "1": "00100 01100 00100 00100 00100 00100 01110",
  "2": "01110 10001 00001 00010 00100 01000 11111",
  "3": "11110 00001 00001 01110 00001 00001 11110",
  "4": "00010 00110 01010 10010 11111 00010 00010",
  "5": "11111 10000 11110 00001 00001 10001 01110",
  "6": "01110 10000 10000 11110 10001 10001 01110",
  "7": "11111 00001 00010 00010 00100 00100 00100",
  "8": "01110 10001 10001 01110 10001 10001 01110",
  "9": "01110 10001 10001 01111 00001 00001 01110",
  ".": "0 0 0 0 0 0 1",
  ",": "00 00 00 00 00 01 10",
  "–": "0000 0000 0000 1111 0000 0000 0000",
};

/** A figure in lamps. What isn't a digit ($, %, M) stands beside it in type. */
function Dots({ value }: { value: string }) {
  const [, before = "", digits = "", after = ""] =
    /^([^\d–]*)([\d.,–]*)(.*)$/.exec(value) ?? [];
  let left = 0;
  const lamps: ReactNode[] = [];
  for (const char of digits) {
    const x = left;
    const rows = (GLYPHS[char] ?? "").split(" ");
    rows.forEach((row, y) => {
      [...row].forEach((bit, dx) => {
        if (bit === "1")
          lamps.push(
            <circle key={`${x + dx}-${y}`} cx={x + dx} cy={y} r={0.39} />,
          );
      });
    });
    left += (rows[0]?.length ?? 0) + 1;
  }
  return (
    <p className={value === "–" ? "dots none" : "dots"}>
      <span className="sr">{value}</span>
      {before ? <span aria-hidden="true">{before}</span> : null}
      <svg viewBox={`-0.5 -0.5 ${Math.max(1, left - 1)} 7`} aria-hidden="true">
        {lamps}
      </svg>
      {after ? <span aria-hidden="true">{after}</span> : null}
    </p>
  );
}

const TICKS = 48;

/** One figure on the panel: its share in ticks, and one line that explains it. */
export function Reading({
  title,
  value,
  share,
  children,
}: {
  title: string;
  value: string;
  share?: number;
  children?: ReactNode;
}) {
  const lit = share ? Math.max(1, Math.round(share * TICKS)) : 0;
  return (
    <div className="reading">
      <h2>{title}</h2>
      <Dots value={value} />
      {children ? <p>{children}</p> : null}
      {share === undefined ? null : (
        <div className="ticks" aria-hidden="true">
          {Array.from({ length: TICKS }, (_, index) => (
            <i
              // biome-ignore lint/suspicious/noArrayIndexKey: a tick is its place
              key={index}
              className={
                index === lit - 1 ? "now" : index < lit ? "lit" : undefined
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
