import { type CSSProperties, useEffect, useRef } from "react";
import { type ProviderRecord, seedOf } from "../../api.ts";
import { full, short, usd } from "../../ui.tsx";
import { Mark, brandOf } from "../marks.tsx";
import { LETTER, type Plan, startEngine } from "./engine.ts";
import { FLAT, type Geo, bayX, hingeX } from "./geometry.ts";

export type Bay = {
  provider: ProviderRecord;
  state: "good" | "jam" | "rest" | "off";
  /** What is left of the free allowance, or null when the plan has none. */
  free: number | null;
  /** 0 to 1. */
  level: number;
  price: string;
  sent: number;
  share: number;
  next: boolean;
};

export type Engine = ReturnType<typeof startEngine>;

const px = (value: number) => `${value.toFixed(2)}px`;
const box = (x: number, y: number, w: number, h: number): CSSProperties => ({
  left: px(x),
  top: px(y),
  width: px(w),
  height: px(h),
});

export function Machine({
  geo,
  bays,
  plan,
  picked,
  onPick,
  onConnect,
  engine,
  children,
}: {
  geo: Geo;
  bays: Bay[];
  plan: Plan;
  picked: string;
  onPick: (id: string) => void;
  onConnect: () => void;
  engine: React.RefObject<Engine | null>;
  children: React.ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(plan);
  latest.current = plan;
  useEffect(() => {
    if (!root.current) return;
    const running = startEngine(root.current, latest.current);
    engine.current = running;
    return () => {
      running.stop();
      engine.current = null;
    };
  }, [engine]);
  useEffect(() => engine.current?.set(plan), [plan, engine]);

  const slots = Array.from({ length: geo.slots }, (_, slot) => slot);
  const right = geo.width - geo.feeder;
  const style = {
    width: px(geo.width),
    height: px(geo.height),
    "--letter": px(geo.letter),
    "--paper-h": px(geo.paper),
    "--bay": px(geo.bay - geo.gap),
    "--cubby": px(geo.cubby),
    "--pillar": px(geo.pillar),
    "--drawer": px(geo.drawer),
    "--flat": FLAT,
    "--top": px(geo.top),
    "--feeder": px(geo.feeder),
    "--half": px(geo.gap / 2),
  } as CSSProperties;
  return (
    <div
      ref={root}
      className={`machine${geo.phone ? " small" : ""}${geo.bay < 130 ? " tight" : ""}`}
      style={style}
    >
      <i className="cast" />
      {/* Cabinet, back to front */}
      <i
        className="case"
        style={box(
          geo.feeder - 12,
          geo.head,
          right + 12,
          geo.height - geo.head - geo.feet,
        )}
      />
      <i
        className="cap"
        style={box(geo.feeder - 12, geo.head, right + 12, geo.cap)}
      />
      <i
        className="channel"
        style={box(0, geo.head + geo.cap, geo.width - geo.end, geo.channel + 8)}
      />
      <i
        className="inside"
        style={box(
          geo.feeder,
          geo.top,
          geo.width - geo.feeder - geo.end,
          geo.height - geo.top - geo.feet - geo.plinth,
        )}
      />
      <i
        className="plinth"
        style={box(
          geo.feeder - 12,
          geo.height - geo.feet - geo.plinth,
          right + 12,
          geo.plinth,
        )}
      />
      {geo.feet
        ? [geo.feeder + 40, geo.width - 90].map((x) => (
            <i
              key={x}
              className="foot"
              style={box(x, geo.height - geo.feet, 44, geo.feet)}
            />
          ))
        : null}

      {/* Waiting envelopes, the last one furthest back */}
      <div
        className="queue"
        style={box(
          geo.feeder / 2 - geo.letter / 2,
          geo.floor - geo.paper,
          geo.letter,
          geo.paper,
        )}
      >
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <span
            key={index}
            data-queue
            style={{ zIndex: 6 - index }}
            className="letter"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed drawing
            dangerouslySetInnerHTML={{ __html: LETTER }}
          />
        ))}
      </div>
      <div className="track" data-track />
      <ol className="bays" aria-label="Services, in the order they are tried">
        {bays.map((bay, slot) => (
          <Cassette
            key={bay.provider.id}
            geo={geo}
            bay={bay}
            slot={slot}
            layers={plan.layers[bay.provider.id] ?? 0}
            picked={picked === bay.provider.id}
            onPick={onPick}
          />
        ))}
      </ol>
      {slots.slice(bays.length).map((slot) => (
        <button
          type="button"
          key={slot}
          className="vacant"
          tabIndex={slot === bays.length ? 0 : -1}
          aria-label="Connect service"
          onClick={onConnect}
          style={box(
            bayX(geo, slot) + geo.gap / 2,
            geo.top,
            geo.bay - geo.gap,
            geo.height - geo.top - geo.feet - geo.plinth,
          )}
        >
          <i />
          <i />
          {slot === bays.length ? (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          ) : null}
        </button>
      ))}

      {/* The rail in front: rollers, switches, number plates */}
      <i
        className="lip"
        style={box(geo.feeder - 14, geo.floor, right + 14, geo.lip)}
      />
      {slots.map((slot) => {
        const hinge = hingeX(geo, slot);
        const bay = bays[slot];
        const wheel = geo.letter * 0.27;
        const small = geo.phone ? 6 : 11;
        return (
          <div key={slot}>
            <i
              className="strut"
              style={box(
                hinge - geo.blade - wheel * 0.22 - (geo.phone ? 1.5 : 3.5),
                geo.head + geo.cap,
                geo.phone ? 3 : 7,
                geo.floor - geo.paper - wheel / 2 - geo.head - geo.cap,
              )}
            />
            <i
              className="wheel"
              style={box(
                hinge - geo.blade - wheel * 0.72,
                geo.floor - geo.paper - wheel,
                wheel,
                wheel,
              )}
            >
              <i data-wheel />
            </i>
            {(geo.phone ? [] : geo.bay - geo.blade > 60 ? [0, 1] : [0]).map(
              (n) => (
                <i
                  key={n}
                  className="roller"
                  style={box(
                    hinge +
                      (geo.phone ? 5 : 14) +
                      (n * (geo.bay - geo.blade - 24)) / 2,
                    geo.floor - 1,
                    small,
                    small,
                  )}
                >
                  <i data-wheel />
                </i>
              ),
            )}
            <i
              className="blade"
              data-blade
              style={box(
                hinge - geo.blade,
                geo.floor,
                geo.blade,
                geo.phone ? 4 : 7,
              )}
            />
            <i
              className="hinge"
              style={box(
                hinge - (geo.phone ? 3.5 : 6),
                geo.floor - (geo.phone ? 1.5 : 2.5),
                geo.phone ? 7 : 12,
                geo.phone ? 7 : 12,
              )}
            />
            <span
              className={bay?.next ? "plate on" : "plate"}
              aria-hidden="true"
              style={{
                left: px(bayX(geo, slot) + geo.gap / 2 + geo.cubby / 2),
                top: px(geo.floor + geo.lip / 2 + (geo.phone ? 2 : 3)),
              }}
            >
              {bay?.next ? "Next" : bay ? slot + 1 : ""}
            </span>
          </div>
        );
      })}
      <i
        className="cap over"
        style={box(0, geo.head, geo.feeder, geo.cap + (geo.phone ? 2 : 8))}
      />
      <i
        className="endcap"
        style={box(
          geo.width - geo.end,
          geo.head,
          geo.end,
          geo.height - geo.head - geo.feet,
        )}
      />
      <div
        className="tower"
        style={box(
          0,
          geo.floor - geo.paper * 0.2,
          geo.feeder,
          geo.height - geo.floor + geo.paper * 0.2,
        )}
      >
        {children}
      </div>
      <i
        className="post left"
        style={box(
          0,
          geo.head + geo.cap,
          (geo.feeder - geo.letter) / 2 - (geo.phone ? 3 : 12),
          geo.floor - geo.head - geo.cap - geo.paper * 0.2 + 1,
        )}
      />
      <i
        className="post right"
        style={box(
          (geo.feeder + geo.letter) / 2 + (geo.phone ? 3 : 12),
          geo.head + geo.cap,
          (geo.feeder - geo.letter) / 2 - (geo.phone ? 3 : 12),
          geo.floor - geo.head - geo.cap - geo.paper * 0.2 + 1,
        )}
      />
    </div>
  );
}

function Cassette({
  geo,
  bay,
  slot,
  layers,
  picked,
  onPick,
}: {
  geo: Geo;
  bay: Bay;
  slot: number;
  layers: number;
  picked: boolean;
  onPick: (id: string) => void;
}) {
  const { provider, state, free, level } = bay;
  const height = geo.height - geo.top - geo.feet - geo.plinth;
  const opening = geo.shelf - geo.top;
  const base = geo.phone ? 4 : 9;
  const status =
    state === "off"
      ? "Off"
      : state === "rest"
        ? `${geo.bay < 130 ? "" : "Back in "}${Math.max(1, Math.ceil((Date.parse(provider.cooldownUntil ?? "") - Date.now()) / 60_000))} min`
        : state === "jam"
          ? "Last try failed"
          : "Working";
  const amount =
    free !== null && free > 0
      ? `${geo.bay < 104 ? short(free) : full(free)} free`
      : "";
  return (
    <li
      data-bay={provider.id}
      className={`cassette ${state}${free ? " free" : provider.costPerThousand ? " paid" : ""}${picked ? " picked" : ""}`}
      style={{ height: px(height), width: px(geo.bay - geo.gap) }}
    >
      <i className="shade" />
      <span className="cubby" style={{ height: px(opening) }}>
        <i className="ramp" />
        <span
          className="pile"
          data-pile={provider.id}
          style={{ bottom: px(base) }}
        >
          {layers ? (
            <>
              <span
                className="letter"
                style={{ bottom: px((layers - 1) * geo.layer) }}
                // biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed drawing
                dangerouslySetInnerHTML={{ __html: LETTER }}
              />
              {Array.from({ length: layers - 1 }, (_, n) => (
                <i
                  // biome-ignore lint/suspicious/noArrayIndexKey: identical sheets
                  key={n}
                  style={{
                    bottom: px(n * geo.layer),
                    height: px(geo.layer),
                    marginLeft: px(
                      ((((n + slot) * 7) % 5) - 2) * (geo.phone ? 0.4 : 0.9),
                    ),
                  }}
                />
              ))}
            </>
          ) : null}
        </span>
      </span>
      {/* Falling envelopes are moved in here, behind the front. */}
      <span className="falling" data-inside />
      {state === "jam" ? (
        <span
          className="letter stuck"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed drawing
          dangerouslySetInnerHTML={{ __html: LETTER }}
        />
      ) : null}
      {state === "rest" || state === "off" ? (
        <span className="shutter" style={{ height: px(opening) }}>
          <b>{status}</b>
        </span>
      ) : null}
      <span className="pillar" style={{ height: px(opening) }}>
        {free ? null : (
          <span className={provider.costPerThousand ? "slot" : "slot blank"}>
            <b />
            <i />
          </span>
        )}
        {free !== null ? (
          <span className="tube">
            <span
              className="slips"
              style={{ transform: `translateY(${(1 - level) * 100}%)` }}
            >
              <i />
            </span>
            <i className="glass" />
          </span>
        ) : null}
      </span>
      <button
        type="button"
        aria-pressed={picked}
        aria-label={[
          `${slot + 1}. ${provider.name}`,
          bay.next ? "next" : "",
          status,
          free !== null ? `${full(free)} free left` : "",
          free ? `then ${bay.price}` : bay.price,
        ]
          .filter(Boolean)
          .join(", ")}
        onClick={() => onPick(provider.id)}
      >
        <span className="front">
          <Badge id={seedOf(provider)} name={provider.name} />
          <i className="lamp" />
          <span className="label">
            <strong>{provider.name}</strong>
            <span>
              {amount ? <b>{amount}</b> : null}
              <PriceTag bay={bay} later={Boolean(amount)} />
            </span>
          </span>
        </span>
      </button>
    </li>
  );
}

/** The service's mark, or its initial on its own colour. */
export function Badge({ id, name }: { id: string; name: string }) {
  const brand = brandOf(id);
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) =>
    Number.parseInt(brand.slice(at, at + 2), 16),
  );
  return (
    <span
      className="badge"
      style={
        {
          "--brand": brand,
          "--on": r * 0.3 + g * 0.59 + b * 0.11 > 150 ? "#1b1813" : "#fff",
        } as CSSProperties
      }
    >
      <Mark id={id} name={name} />
    </span>
  );
}

function PriceTag({ bay, later }: { bay: Bay; later: boolean }) {
  const cost = bay.provider.costPerThousand;
  if (cost === null) return later ? null : <em>No price</em>;
  if (cost === 0) return later ? null : <em>Free</em>;
  return (
    <em>
      {later ? <span className="then">then </span> : null}
      {usd(cost)}
      <span className={later ? "per" : undefined}> / 1k</span>
    </em>
  );
}

export const perThousand = (cost: number | null) =>
  cost === null ? "No price" : cost === 0 ? "Free" : `${usd(cost)} / 1k`;
