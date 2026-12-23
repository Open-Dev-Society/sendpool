import { type ReactNode, useState } from "react";
import { marginalPrice } from "../../core/src/price.ts";
import {
  type DailyStat,
  type ProviderRecord,
  type SendRecord,
  seedOf,
} from "./api.ts";
import { Health, Meter, totals } from "./charts.tsx";
import { Avatar } from "./logos.tsx";
import { usePeek } from "./peek.tsx";
import {
  Badge,
  Mark,
  sendState,
  serviceState,
  stateName,
  toneOf,
} from "./status.tsx";
import { ago, full, short, useMedia, when } from "./ui.tsx";

/** The first 50 of a long list, and the button that shows more of it. */
export function useMore<T>(rows: T[], reset = "") {
  const [open, setOpen] = useState({ reset, count: 50 });
  // A new search starts from the top again.
  const count = open.reset === reset ? open.count : 50;
  return {
    shown: rows.slice(0, count),
    more:
      rows.length > count ? (
        <button
          type="button"
          className="more"
          onClick={() => setOpen({ reset, count: count + 50 })}
        >
          Show more
        </button>
      ) : null,
  };
}

/** A column's name and class. "act" columns are named for screen readers only. */
export type Head = [string, string?];

/** A page's table. Without rows it holds the place of what is loading. */
export function List({
  heads,
  className = "",
  children,
}: { heads: Head[]; className?: string; children?: ReactNode }) {
  return (
    <div
      className={`table ${className}`}
      aria-busy={children ? undefined : true}
    >
      <table>
        <thead>
          <tr>
            {heads.map(([name, kind]) => (
              <th key={name} className={kind}>
                {kind === "act" ? <span className="sr">{name}</span> : name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {children ??
            [...Array(12).keys()].map((row) => (
              <tr key={row} className="bones">
                {heads.map(([name, kind]) => (
                  <td key={name}>
                    {kind === "act" ? null : <i className="bone" />}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

const SERVICE_HEADS: Head[] = [
  ["Service", "who"],
  ["Status", "state"],
  ["30-day health", "strip"],
  ["Free this month", "num"],
  ["Sent today", "num"],
  ["Price now", "num"],
  ["Sent in 30 days", "num"],
];

/** Services as rows. Each opens its own page. */
export function ServiceTable({
  stats,
  providers,
}: {
  stats: DailyStat[];
  providers: ProviderRecord[];
}) {
  const [peek, over] = usePeek(stats);
  return (
    <>
      <List heads={SERVICE_HEADS} className="services">
        {providers.map((provider) => {
          const mine = stats.filter((stat) => stat.provider === provider.id);
          const [state, tone] = serviceState(provider);
          return (
            <tr key={provider.id} className="open">
              <td>
                <span className="named">
                  <Avatar name={provider.name} seed={seedOf(provider)} />
                  <a
                    className="link cut"
                    href={`#/p/${encodeURIComponent(provider.id)}`}
                    {...over(provider)}
                  >
                    {provider.name}
                  </a>
                </span>
              </td>
              <td data-label="Status">
                <span className="named">
                  <Badge tone={tone}>{state}</Badge>
                  {tone !== "good" && tone !== "off" && provider.lastError ? (
                    <span className="cut" title={provider.lastError}>
                      {provider.lastError}
                    </span>
                  ) : null}
                </span>
              </td>
              <td data-label="Health">
                <Health stats={mine} />
              </td>
              <td className="num" data-label="Free left">
                <Allowance provider={provider} />
              </td>
              <td className="num" data-label="Today">
                <DailyLimit provider={provider} />
              </td>
              <td className="num" data-label="Price now">
                <Price provider={provider} />
              </td>
              <td className="num" data-label="Sent">
                {full(totals(mine, 29).sent)}
              </td>
            </tr>
          );
        })}
      </List>
      {peek}
    </>
  );
}

const some = (value: number) => (value < 100_000 ? full : short)(value);

function Allowance({ provider }: { provider: ProviderRecord }) {
  const included = provider.includedMonthly ?? 0;
  if (included <= 0) return <span className="none">Not set</span>;
  const left = Math.max(0, included - provider.monthlyUsed);
  return (
    <span className="quota">
      <span>
        <b>{some(left)}</b> of {some(included)}
      </span>
      <Meter value={left} max={included} />
    </span>
  );
}

function DailyLimit({ provider }: { provider: ProviderRecord }) {
  const { dailyLimit: limit, dailyUsed: used } = provider;
  if (limit === null) return <>{full(used)}</>;
  return (
    <span className="quota">
      <span>
        <b>{full(used)}</b> of {some(limit)}
      </span>
      <Meter value={used} max={limit} />
    </span>
  );
}

/** What the next email costs here: nothing while free ones are left. */
export function Price({ provider }: { provider: ProviderRecord }) {
  const { micros } = marginalPrice(
    { ...provider, includedMonthly: provider.includedMonthly ?? 0 },
    1,
  );
  if (micros === null) return <u>Add price</u>;
  if (micros === 0) return <b>Free</b>;
  return (
    <span>
      <b>${(provider.costPerThousand ?? 0).toFixed(2)}</b> per 1,000
    </span>
  );
}

export const SEND_HEADS: Head[] = [
  ["Subject", "what"],
  ["Status", "state"],
  ["To", "to"],
  ["Went through", "path"],
  ["Sent", "date"],
];

/** Emails as rows, or on a phone as a list. Each opens its own page. */
export function SendTable({
  sends,
  providers,
}: { sends: SendRecord[]; providers: ProviderRecord[] }) {
  const phone = useMedia("(max-width: 767px)");
  if (phone) return <SendList sends={sends} providers={providers} />;
  return (
    <List heads={SEND_HEADS} className="sends">
      {sends.map((send) => {
        const state = sendState(send);
        return (
          <tr key={send.id} className="open">
            <td>
              <a
                className="link cut"
                title={send.subject}
                href={`#/send/${encodeURIComponent(send.id)}`}
              >
                {send.subject}
              </a>
            </td>
            <td>
              <Badge tone={toneOf(state)}>{stateName(state)}</Badge>
            </td>
            <td title={send.to.join(", ")}>{send.to.join(", ")}</td>
            <td>
              <Path send={send} providers={providers} />
            </td>
            <td>
              <time dateTime={send.created_at}>{when(send.created_at)}</time>
            </td>
          </tr>
        );
      })}
    </List>
  );
}

/** The same emails in one narrow column, two lines each. */
export function SendList({
  sends,
  providers,
  open,
}: { sends: SendRecord[]; providers: ProviderRecord[]; open?: string }) {
  return (
    <ul className="inbox-list">
      {sends.map((send) => {
        const state = sendState(send);
        const id = send.provider ?? send.attempts.at(-1)?.provider ?? "";
        const provider = providers.find((item) => item.id === id);
        return (
          <li key={send.id}>
            <a
              href={`#/send/${encodeURIComponent(send.id)}`}
              aria-current={send.id === open ? "page" : undefined}
            >
              <Avatar
                name={provider?.name ?? (id || "?")}
                seed={provider ? seedOf(provider) : id}
              />
              <strong className="cut">{send.subject}</strong>
              <span title={stateName(state)}>
                <Mark tone={toneOf(state)} />
                <span className="sr">{stateName(state)}</span>
              </span>
              <small className="cut">{send.to.join(", ")}</small>
              <time dateTime={send.created_at}>
                {ago(send.created_at).replace(" ago", "")}
              </time>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/** Which services this email went through. A failed one is struck out. */
function Path({
  send,
  providers,
}: { send: SendRecord; providers: ProviderRecord[] }) {
  if (send.attempts.length === 0)
    return <span className="none">No service took it</span>;
  return (
    <span className="named path">
      {send.attempts.slice(-3).map((hop, index) => {
        const provider = providers.find((item) => item.id === hop.provider);
        const name = provider?.name ?? hop.provider;
        const seed = provider ? seedOf(provider) : hop.provider;
        const key = `${hop.provider}-${index}`;
        return hop.status === "failed" ? (
          <span key={key} className="missed" title={`${name}: ${hop.error}`}>
            <Avatar name={name} seed={seed} />
            <span className="sr">{name} failed</span>
          </span>
        ) : (
          <span key={key} className="named">
            <Avatar name={name} seed={seed} />
            <span className="cut">{name}</span>
          </span>
        );
      })}
    </span>
  );
}
