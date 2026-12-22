import { type CSSProperties, memo } from "react";
import type { ProviderRecord } from "../../api.ts";
import { seedOf } from "../../api.ts";
import { isCooling } from "../../routing.ts";
import { clock, full, usd } from "../../ui.tsx";
import { Mark, brandOf } from "../marks.tsx";

const DARK = "#15140f";

const channels = (hex: string) =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
const light = (hex: string) => {
  const [r = 0, g = 0, b = 0] = channels(hex).map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low = 0, high = 0] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};
const scale = (hex: string, by: number) =>
  `#${channels(hex)
    .map((c) =>
      Math.round(c * by)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/** The brand colour, deepened only when white print on it would be hard to read. */
export function paint(seed: string): CSSProperties {
  let base = brandOf(seed);
  const dark = contrast(base, DARK) > 6;
  while (!dark && contrast(base, "#ffffff") < 5.4) base = scale(base, 0.96);
  return { "--card": base, "--print": dark ? DARK : "#fff" } as CSSProperties;
}

const tomorrow = () => {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  ).toISOString();
};

/** What is wrong with a service right now, in two or three words. Null when nothing is. */
export function trouble(
  provider: ProviderRecord,
  inOrder: boolean,
): string | null {
  const { dailyLimit, dailyUsed, monthlyLimit, monthlyUsed } = provider;
  if (!provider.enabled) return "Switched off";
  if (isCooling(provider))
    return `Declined until ${clock(provider.cooldownUntil)}`;
  if (monthlyLimit != null && monthlyUsed >= monthlyLimit)
    return "Full this month";
  if (dailyLimit != null && dailyUsed >= dailyLimit)
    return `Full until ${clock(tomorrow())}`;
  if (!inOrder) return "Not on this route";
  if (provider.lastError) return "Declined last time";
  return null;
}

export type Balance = {
  value: string;
  label: string;
  /** Said on the visible edge while the card waits. */
  edge: string;
  /** The price once the balance is gone. */
  after: string;
  /** Balance left, 0 to 1. Zero when every email is paid for. */
  share: number;
};

export function balanceOf(provider: ProviderRecord): Balance {
  const { includedMonthly, monthlyUsed, dailyLimit, dailyUsed } = provider;
  const cost = provider.costPerThousand;
  const price = cost == null ? "No price set" : `${usd(cost)} per 1,000`;
  const left = Math.max(0, (includedMonthly ?? 0) - monthlyUsed);
  const today = dailyLimit == null ? null : Math.max(0, dailyLimit - dailyUsed);
  if (includedMonthly && left > 0)
    return {
      value: full(left),
      label: `free this month${today !== null && today < left ? `, ${full(today)} today` : ""}`,
      edge: `${full(left)} free`,
      after: cost == null ? price : `then ${price}`,
      share: left / includedMonthly,
    };
  if (cost === 0)
    return { value: "Free", label: "", edge: "Free", after: "", share: 1 };
  if (cost != null)
    return {
      value: usd(cost),
      label: includedMonthly
        ? `per 1,000, all ${full(includedMonthly)} free used`
        : "per 1,000",
      edge: price,
      after: "",
      share: 0,
    };
  if (today !== null && dailyLimit)
    return {
      value: full(today),
      label: "left today",
      edge: `${full(today)} left today`,
      after: price,
      share: today / dailyLimit,
    };
  return { value: "No price", label: "", edge: price, after: "", share: 0 };
}

/** Banknote-style engraving, different for every card. It wears away as the balance is spent. */
const engraving = (() => {
  const made = new Map<string, string>();
  return (id: string) => {
    const known = made.get(id);
    if (known) return known;
    let seed = 7;
    for (const letter of id) seed = (seed * 31 + letter.charCodeAt(0)) % 9973;
    const waves = 1.4 + (seed % 5) * 0.32;
    const beat = 2.2 + (seed % 7) * 0.45;
    const lean = (seed % 11) / 11;
    const turn = Math.PI * 2;
    let path = "";
    for (let line = 0; line < 22; line++) {
      const shift = (line / 22) * Math.PI;
      for (let x = -4; x <= 636; x += 8) {
        const at = x / 632;
        const swell = 30 + 22 * Math.sin(turn * (at * waves + lean));
        const y =
          swell * Math.sin(turn * at * beat + shift) +
          16 * Math.sin(turn * at * 1.1 + lean * 6) +
          (line - 10.5) * 1.5;
        path += `${x === -4 ? "M" : "L"}${x} ${(y + 80).toFixed(1)}`;
      }
    }
    made.set(id, path);
    return path;
  };
})();

export const Face = memo(function Face({
  provider,
  problem,
  note,
}: { provider: ProviderRecord; problem: string | null; note: string }) {
  const balance = balanceOf(provider);
  const path = engraving(provider.id);
  return (
    <span className="face" style={paint(seedOf(provider))}>
      <svg className="engraving" viewBox="0 0 632 160" aria-hidden="true">
        <path d={path} />
        <path
          d={path}
          className="left"
          style={{ clipPath: `inset(0 ${(1 - balance.share) * 100}% 0 0)` }}
        />
      </svg>
      <span className="balance">
        <b>{balance.value}</b>
        <span>{balance.label}</span>
      </span>
      <span className="note">
        {note}
        {/* The edge says it too, for when this card is waiting behind others. */}
        {problem ? (
          <span className="problem" aria-hidden="true">
            {problem}
          </span>
        ) : null}
      </span>
      <span className="edge">
        <span className="logo-tile">
          <Mark id={seedOf(provider)} name={provider.name} />
        </span>
        <span className="who">{provider.name}</span>
        {problem ? <span className="problem">{problem}</span> : null}
        <span className="amount">
          <span className="waiting">{balance.edge}</span>
          <span className="shown">{balance.after}</span>
        </span>
      </span>
    </span>
  );
});

/** The same card at receipt size. */
export function Mini({
  provider,
  id,
  declined,
}: { provider?: ProviderRecord; id: string; declined?: boolean }) {
  return (
    <span
      className={declined ? "mini declined" : "mini"}
      style={paint(provider ? seedOf(provider) : id)}
    >
      <span>
        <Mark
          id={provider ? seedOf(provider) : id}
          name={provider?.name ?? id}
        />
      </span>
    </span>
  );
}
