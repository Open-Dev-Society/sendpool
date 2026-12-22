import { FLAT, type Geo, OPEN, bayX, hingeX } from "./geometry.ts";

/** One service an envelope is offered to, and whether it is taken there. */
export type Stop = { id: string; take: boolean };

export type Plan = {
  geo: Geo;
  /** Every service, by slot. */
  bays: string[];
  /** What the next envelope will try, in order. A function, because turns move on. */
  route: () => Stop[];
  /** The slot that stays open between envelopes, or -1. */
  rest: number;
  /** Envelopes on each bay's pile. */
  layers: Record<string, number>;
  /** Bays where the next email costs money. */
  paid: string[];
  /** Seconds between envelopes. */
  every: number;
  still: boolean;
};

type Letter = {
  node: HTMLElement;
  phase: "ride" | "drop" | "rest";
  x: number;
  v: number;
  y: number;
  vy: number;
  lean: number;
  stops: Stop[];
  wait: number;
  age: number;
  bay: string;
  replay?: () => void;
};

type Bay = {
  x: number;
  from: number;
  to: number;
  lane: number;
  start: number;
  kick: number;
};
type Blade = { angle: number; speed: number; jam: number };

const TILT = Math.tan((OPEN * Math.PI) / 180);
const GRAVITY = 2500;
const PULL = 0.24;
const SLIDE = 0.56;
const PUSH = 0.26;
const ARRANGE = PULL + SLIDE + PUSH;

const inOut = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const unit = (t: number) => Math.min(1, Math.max(0, t));

export const LETTER = `<svg viewBox="0 0 104 68" preserveAspectRatio="none" aria-hidden="true"><rect x=".5" y=".5" width="103" height="67" rx="3.5" fill="var(--paper,#fffdf8)"/><path d="M1.5 66 41 35.5M102.500 66 63 35.5" stroke="#cfc6b6" stroke-width="1.1" fill="none"/><path d="M2 2.500 48.200 39.300a6.200 6.200 0 0 0 7.600 0L102 2.500" fill="#f3ede1" stroke="#c4baa8" stroke-width="1.200" stroke-linejoin="round"/><path d="M3 1.200h98" stroke="#fff" stroke-width="1.400"/><rect x=".5" y=".5" width="103" height="67" rx="3.500" fill="none" stroke="#8a806f" stroke-opacity=".45"/></svg>`;

const PAPERS = ["#fffdf8", "#fffdf8", "#fbf3e2", "#fffdf8", "#f1f3f4"];

/**
 * Moves the machine. Everything it writes is a transform or an opacity, and
 * every envelope obeys the same rules: it needs a clear track, it cannot cross
 * an open switch, and it falls once nothing holds it up.
 */
export function startEngine(root: HTMLElement, first: Plan) {
  let plan = first;
  let letters: Letter[] = [];
  let clock = 0;
  let feedAt = 0.7;
  let shift = 0;
  let belt = 0;
  let arrangeAt = Number.NEGATIVE_INFINITY;
  let sweepAt = Number.NEGATIVE_INFINITY;
  let made = 0;
  let last = 0;
  let frame = 0;
  const replays: { stops: Stop[]; done: () => void }[] = [];
  const bays = new Map<string, Bay>();
  const blades: Blade[] = [];
  const track = root.querySelector<HTMLElement>("[data-track]");

  const nodes = <T extends HTMLElement>(name: string) =>
    Array.from(root.querySelectorAll<T>(`[data-${name}]`));
  let bayNodes = new Map<string, HTMLElement>();
  let pileNodes = new Map<string, HTMLElement>();
  let bladeNodes: HTMLElement[] = [];
  let wheelNodes: HTMLElement[] = [];
  let queueNodes: HTMLElement[] = [];

  function collect() {
    bayNodes = new Map(nodes("bay").map((el) => [el.dataset.bay ?? "", el]));
    pileNodes = new Map(nodes("pile").map((el) => [el.dataset.pile ?? "", el]));
    bladeNodes = nodes("blade");
    wheelNodes = nodes("wheel");
    queueNodes = nodes("queue");
    while (blades.length < plan.geo.slots)
      blades.push({ angle: 0, speed: 0, jam: 0 });
    blades.length = plan.geo.slots;
  }

  /** Restarts a short CSS animation on a bay. */
  function flash(id: string, name: string) {
    const node = bayNodes.get(id);
    node?.classList.remove(name);
    void node?.offsetWidth;
    node?.classList.add(name);
  }

  const slotOf = (id: string) => plan.bays.indexOf(id);
  const landing = (id: string) =>
    plan.geo.shelf -
    (plan.geo.phone ? 4 : 9) -
    Math.max(0, (plan.layers[id] ?? 0) - 1) * plan.geo.layer;
  const staging = (slot: number) =>
    hingeX(plan.geo, slot) -
    plan.geo.blade -
    plan.geo.letter / 2 -
    (plan.geo.phone ? 2 : 5);
  /** Where the top corner of an envelope meets the raised blade. */
  const contact = (slot: number) =>
    hingeX(plan.geo, slot) - plan.geo.paper / TILT - plan.geo.letter / 2;

  function spawn(stops: Stop[], replay?: () => void) {
    if (!track || !stops.length) return;
    const node = document.createElement("div");
    node.className = replay ? "letter marked" : "letter";
    node.innerHTML = LETTER;
    node.style.setProperty(
      "--paper",
      PAPERS[made++ % PAPERS.length] ?? "#fffdf8",
    );
    track.append(node);
    letters.push({
      node,
      phase: "ride",
      x: plan.geo.feeder / 2,
      v: 0,
      y: plan.geo.floor,
      vy: 0,
      lean: 0,
      stops,
      wait: 0,
      age: 0,
      bay: "",
      replay,
    });
    shift = 1;
  }

  const closed = (slot: number) => (blades[slot]?.angle ?? 0) < 2;

  function ride(letter: Letter, ahead: Letter | undefined, dt: number) {
    const { geo } = plan;
    const top = geo.phone ? 210 : 460;
    const pull = top * 2.6;
    const stop = letter.stops[0];
    const slot = stop ? slotOf(stop.id) : -1;
    if (!stop || slot < 0) {
      letter.phase = "rest";
      letter.age = 0.9;
      return;
    }
    const stage = staging(slot);
    const reached = Math.abs(letter.x - stage) < 1.5;
    const ready = (blades[slot]?.angle ?? 0) > OPEN - 5;
    let goal = stage;
    let brake = true;
    if (stop.take && ready && letter.x <= contact(slot) + 1) {
      goal = contact(slot);
      brake = false;
    }
    if (goal > letter.x) {
      // A closed blade is floor; an open one is a wall.
      for (let m = 0; m < geo.slots; m++) {
        if (m === slot && stop.take) continue;
        if (staging(m) >= letter.x - 2 && staging(m) < goal && !closed(m)) {
          goal = staging(m);
          brake = true;
          break;
        }
      }
      if (ahead && ahead.phase === "ride") {
        const behind = ahead.x - geo.letter - (geo.phone ? 4 : 12);
        if (behind < goal) {
          goal = behind;
          brake = true;
        }
      }
      if (
        !brake &&
        letters.some(
          (other) =>
            other.phase === "drop" &&
            other.bay === stop.id &&
            other.y < geo.floor + geo.paper + 12,
        )
      ) {
        goal = stage;
        brake = true;
      }
    } else if (letter.x - goal > 1.5) {
      // Shunting back: wait until every blade underneath lies flat.
      for (let m = 0; m < geo.slots; m++)
        if (
          !closed(m) &&
          hingeX(geo, m) > goal - geo.letter / 2 &&
          hingeX(geo, m) - geo.blade < letter.x + geo.letter / 2
        )
          goal = letter.x;
    }
    if (clock < arrangeAt + ARRANGE) goal = letter.x;

    if (!stop.take && reached) {
      const blade = blades[slot];
      if (letter.wait === 0 && blade) {
        blade.jam = clock;
        flash(stop.id, "refusing");
      }
      letter.wait += dt;
      letter.v = 0;
      if (letter.wait > 0.72) {
        letter.wait = 0;
        letter.stops.shift();
      }
      return;
    }

    const gap = goal - letter.x;
    const way = Math.sign(gap);
    const cruise = brake
      ? Math.min(top, Math.sqrt(2 * pull * Math.abs(gap)))
      : top;
    const wanted = way * cruise;
    const step = pull * (Math.abs(wanted) < Math.abs(letter.v) ? 2.2 : 1) * dt;
    letter.v += Math.min(step, Math.max(-step, wanted - letter.v));
    const next = letter.x + letter.v * dt;
    if ((goal - next) * way <= 0.4) {
      letter.x = goal;
      if (!brake) {
        letter.phase = "drop";
        letter.bay = stop.id;
        letter.lean = 0;
        const slotNode = bayNodes
          .get(stop.id)
          ?.querySelector<HTMLElement>("[data-inside]");
        slotNode?.append(letter.node);
      }
      letter.v = 0;
    } else letter.x = next;
    belt = Math.max(-1, Math.min(1, letter.v / top));
  }

  function drop(letter: Letter, dt: number) {
    const land = landing(letter.bay);
    letter.vy += GRAVITY * dt * (plan.geo.phone ? 0.5 : 1);
    letter.y += letter.vy * dt;
    if (letter.y < land) return;
    letter.y = land;
    const bay = bays.get(letter.bay);
    if (letter.vy > 160) {
      if (bay && !bay.kick) {
        bay.kick = 1;
        if (plan.paid.includes(letter.bay)) flash(letter.bay, "paying");
      }
      letter.vy *= -0.16;
      return;
    }
    letter.vy = 0;
    letter.phase = "rest";
    letter.age = 0;
    letter.replay?.();
    letter.replay = undefined;
  }

  function draw(letter: Letter) {
    const { geo } = plan;
    const inside = letter.bay !== "";
    const land = inside ? landing(letter.bay) : 0;
    // The back of a bay curves forward like a ramp and lays the envelope flat.
    const from = geo.floor + (land - geo.floor) * 0.45;
    const flat = inside ? unit((letter.y - from) / (land - from)) : 0;
    const height = 1 - (1 - FLAT) * flat * flat * (3 - 2 * flat);
    const offset = inside ? bayX(geo, slotOf(letter.bay)) : 0;
    const settle = inside
      ? (hingeX(geo, slotOf(letter.bay)) - geo.blade / 2 - letter.x) * flat
      : 0;
    const lean = inside
      ? 3.2 *
        Math.sin(
          Math.PI *
            unit((letter.y - geo.floor) / Math.max(1, from - geo.floor)),
        )
      : 0;
    letter.node.style.transform = `translate3d(${letter.x - geo.letter / 2 - offset + settle}px,${letter.y - geo.paper - (inside ? geo.top : 0)}px,0) rotate(${lean}deg) scaleY(${height})`;
    letter.node.style.opacity =
      letter.phase === "rest"
        ? String(1 - unit((letter.age - 0.9) / 0.5))
        : "1";
  }

  function turnBlades(dt: number) {
    const { geo } = plan;
    const riding = letters
      .filter((letter) => letter.phase === "ride")
      .sort((a, b) => b.x - a.x);
    const busy = riding.length > 0;
    for (let slot = 0; slot < geo.slots; slot++) {
      const blade = blades[slot];
      if (!blade) continue;
      const hinge = hingeX(geo, slot);
      const next = riding.find((letter) => letter.x < contact(slot) + 2);
      const target = next?.stops[0];
      let open = target
        ? target.take && slotOf(target.id) === slot
        : !busy && slot === plan.rest;
      if (
        letters.some(
          (letter) =>
            letter.phase === "drop" &&
            slotOf(letter.bay) === slot &&
            letter.y < geo.floor + geo.paper + 6,
        )
      )
        open = true;
      // Nothing swings while an envelope stands on it.
      const loaded = riding.some(
        (letter) =>
          letter.x + geo.letter / 2 > hinge - geo.blade + 2 &&
          letter.x - geo.letter / 2 < hinge,
      );
      if (clock < arrangeAt + ARRANGE) open = false;
      const sweep = clock - sweepAt - slot * 0.075;
      if (sweep > 0 && sweep < 0.17) open = true;
      if (loaded && blade.angle < 20) open = false;
      let goal = open ? OPEN : 0;
      const jam = clock - blade.jam;
      if (blade.jam && jam < 0.6)
        goal = jam < 0.13 || (jam > 0.24 && jam < 0.37) ? 15 : 0;
      blade.speed += ((goal - blade.angle) * 900 - blade.speed * 38) * dt;
      blade.angle += blade.speed * dt;
      if (blade.angle < 0) {
        blade.angle = 0;
        blade.speed *= -0.2;
      }
      const node = bladeNodes[slot];
      if (node) node.style.transform = `rotate(${blade.angle}deg)`;
    }
  }

  function moveBays(dt: number) {
    const t = clock - arrangeAt;
    for (const [id, bay] of bays) {
      const slide = inOut(unit((t - PULL) / SLIDE));
      bay.x = bay.from + (bay.to - bay.from) * slide;
      const out =
        bay.from === bay.to
          ? 0
          : inOut(unit(t / PULL)) *
            (1 - inOut(unit((t - PULL - SLIDE) / PUSH)));
      const node = bayNodes.get(id);
      if (node) {
        node.style.transform = `translate3d(${bay.x}px,${out * bay.lane}px,0)`;
        node.style.zIndex = String(out > 0 ? 10 + Math.round(bay.lane) : 1);
        node.style.setProperty("--out", out.toFixed(3));
      }
      if (bay.kick > 0) bay.kick = Math.max(0, bay.kick - dt * 5);
      const pile = pileNodes.get(id);
      if (pile)
        pile.style.transform = `translateY(${Math.sin(bay.kick * Math.PI) * 2}px)`;
    }
  }

  function step(dt: number) {
    clock += dt;
    belt = 0;
    const settled = clock > arrangeAt + ARRANGE + 0.1;
    const riding = letters.filter((letter) => letter.phase === "ride");
    if (settled && replays.length) {
      const next = riding.length ? undefined : replays.shift();
      if (next) {
        spawn(next.stops, next.done);
        feedAt = clock + plan.every;
      }
    } else if (
      settled &&
      clock > feedAt &&
      !riding.some((letter) => letter.replay || letter.x < plan.geo.feeder + 4)
    ) {
      spawn(plan.route());
      feedAt = clock + plan.every;
    }
    turnBlades(dt);
    const order = letters
      .filter((letter) => letter.phase === "ride")
      .sort((a, b) => b.x - a.x);
    order.forEach((letter, index) => ride(letter, order[index - 1], dt));
    letters = letters.filter((letter) => {
      if (letter.phase === "drop") drop(letter, dt);
      else if (letter.phase === "rest") letter.age += dt;
      if (letter.age <= 1.5) return true;
      letter.replay?.();
      letter.node.remove();
      return false;
    });
    moveBays(dt);
    shift = Math.max(0, shift - dt * 3.2);
  }

  let spin = 0;
  function paint(dt: number) {
    for (const letter of letters) draw(letter);
    spin += belt * dt * 520;
    for (const wheel of wheelNodes)
      wheel.style.transform = `rotate(${spin}deg)`;
    const back = queueNodes.length - 1;
    queueNodes.forEach((node, index) => {
      const lift = plan.geo.phone ? 2 : 5;
      const y = -(index + shift * (index === back ? 0 : 1)) * lift;
      const fall = index === back ? shift * shift * plan.geo.paper * 1.3 : 0;
      node.style.transform = `translate3d(0,${y - fall}px,0)`;
      node.style.opacity = index === back ? String(unit((1 - shift) * 3)) : "1";
    });
  }

  function tick(now: number) {
    // Small fixed steps keep the physics the same on slow and fast screens.
    let left = Math.min(0.05, (now - last) / 1000);
    const total = left;
    last = now;
    while (left > 0) {
      const dt = Math.min(left, 1 / 120);
      step(dt);
      left -= dt;
    }
    paint(total);
    frame = requestAnimationFrame(tick);
  }

  /** The resting picture, for people who asked for less motion. */
  function pose() {
    for (const bay of bays.values()) bay.from = bay.to;
    arrangeAt = Number.NEGATIVE_INFINITY;
    moveBays(0);
    blades.forEach((blade, slot) => {
      blade.angle = slot === plan.rest ? OPEN : 0;
      const node = bladeNodes[slot];
      if (node) node.style.transform = `rotate(${blade.angle}deg)`;
    });
    shift = 0;
    paint(0);
  }

  function set(next: Plan) {
    const before = plan;
    plan = next;
    collect();
    const resized =
      before.geo.width !== next.geo.width ||
      before.geo.height !== next.geo.height;
    const same = before.bays.join() === next.bays.join();
    if (resized || before.bays.length !== next.bays.length) {
      for (const letter of letters) letter.node.remove();
      letters = [];
    }
    let lane = 0;
    for (const id of bays.keys()) if (!next.bays.includes(id)) bays.delete(id);
    next.bays.forEach((id, slot) => {
      const to = bayX(next.geo, slot);
      const bay = bays.get(id);
      if (!bay || resized) {
        bays.set(id, { x: to, from: to, to, lane: 0, start: 0, kick: 0 });
        return;
      }
      if (same) return;
      bay.from = bay.x;
      bay.to = to;
      if (bay.from !== to) bay.lane = 12 + 7 * lane++;
    });
    if (!same && !resized) {
      // Envelopes already on the track are offered to the new order.
      letters = letters.filter((letter) => {
        if (letter.phase === "ride") {
          letter.stops = next.route();
          letter.wait = 0;
          return true;
        }
        letter.node.remove();
        return false;
      });
      arrangeAt = clock;
      sweepAt = clock + ARRANGE;
      feedAt = Math.max(feedAt, sweepAt + 0.4);
    }
    if (next.still) {
      cancelAnimationFrame(frame);
      frame = 0;
      for (const letter of letters) letter.node.remove();
      letters = [];
      pose();
    } else if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  set(first);
  return {
    set,
    /** Runs a real send through the machine again. */
    replay(stops: Stop[], done: () => void) {
      if (plan.still) return done();
      replays.length = 0;
      replays.push({ stops, done });
    },
    stop() {
      cancelAnimationFrame(frame);
      for (const letter of letters) letter.node.remove();
    },
  };
}
