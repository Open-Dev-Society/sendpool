import type { ReactNode } from "react";
import type { Tone } from "./status.tsx";

const TICKS = 40;

/** One figure: its name, the number, a line that explains it, and its share in ticks. */
export function Stat({
  title,
  value,
  share,
  tone = "off",
  children,
}: {
  title: string;
  value: string;
  share?: number;
  tone?: Tone;
  children?: ReactNode;
}) {
  const lit = share ? Math.max(1, Math.round(Math.min(1, share) * TICKS)) : 0;
  return (
    <div className="card stat">
      <h2>{title}</h2>
      <p className="figure">{value}</p>
      <p>{children}</p>
      {share === undefined ? null : (
        <div className={`ticks ${tone}`} aria-hidden="true">
          {Array.from({ length: TICKS }, (_, index) => (
            <i
              // biome-ignore lint/suspicious/noArrayIndexKey: a tick is its place
              key={index}
              className={index < lit ? "lit" : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}
