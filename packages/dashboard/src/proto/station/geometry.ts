/** Every size of the machine, in px, from the room it is given. */
export type Geo = ReturnType<typeof measure>;

const clamp = (low: number, value: number, high: number) =>
  Math.min(high, Math.max(low, value));

/** How far a switch blade stands up when it is open. */
export const OPEN = 62;
/** Height of a flat envelope as seen from slightly above. */
export const FLAT = 0.36;

export function measure(room: number, height: number, services: number) {
  const phone = room < 640;
  const slots = Math.max(services, phone ? 3 : 4);
  const housing = phone ? 56 : Math.round(clamp(206, room * 0.16, 250));
  const end = phone ? 8 : 24;
  // Whole pixels, so labels stay sharp while a bay sits on its own layer.
  const bay = Math.floor(
    clamp(phone ? 60 : 88, (room - housing - end) / slots, phone ? 120 : 274),
  );
  // The feeder takes up what rounding left over.
  const spare = room - housing - end - slots * bay;
  const feeder = housing + (spare > 0 && spare < slots ? spare : 0);
  const gap = phone ? 3 : 6;
  const pillar = clamp(phone ? 11 : 17, bay * 0.17, 38);
  const cubby = bay - gap - pillar;
  const letter = Math.min(cubby * 0.66, height * 0.19, 126);
  const paper = letter * 0.65;
  const blade = letter * 1.35;
  const head = phone ? 4 : 8;
  const cap = phone ? 8 : 14;
  const channel = blade * Math.sin((OPEN * Math.PI) / 180) + (phone ? 8 : 14);
  const lip = phone ? 18 : 26;
  const drawer = phone ? 78 : clamp(96, height * 0.18, 116);
  const plinth = phone ? 12 : 22;
  const feet = phone ? 0 : 9;
  const floor = head + cap + channel;
  const top = floor + lip;
  const shelf = height - feet - plinth - drawer;
  return {
    phone,
    slots,
    feeder,
    end,
    bay,
    gap,
    pillar,
    cubby,
    letter,
    paper,
    blade,
    head,
    cap,
    channel,
    lip,
    drawer,
    plinth,
    feet,
    /** Where envelopes stand while they travel. */
    floor,
    /** Top edge of the bays. */
    top,
    /** Bottom of a bay's opening. */
    shelf,
    height,
    width: feeder + slots * bay + end,
    layer: phone ? 2.5 : 4.5,
  };
}

export const bayX = (geo: Geo, slot: number) => geo.feeder + slot * geo.bay;
/** The hinge of a slot's blade, at the downstream end of its opening. */
export const hingeX = (geo: Geo, slot: number) =>
  bayX(geo, slot) + geo.gap / 2 + (geo.cubby + geo.blade) / 2;
