/** An old order in, a new order out: which cards have to move, and in what layer. */
export type Shuffle = {
  /** Cards to pull out and put back, one at a time. The new front card is last. */
  movers: string[];
  /** Layer before and after each card's own move. Only movers ever change layer. */
  layer: Map<string, [before: number, after: number]>;
};

/** Longest run of cards already in the right relative order. Those never leave the stack. */
function keep(before: string[], after: string[]): Set<string> {
  const rank = new Map(after.map((id, index) => [id, index]));
  const ids = before.filter((id) => rank.has(id));
  let best: string[] = [];
  const runs: string[][] = [];
  for (const [index, id] of ids.entries()) {
    let run: string[] = [];
    for (let i = 0; i < index; i++) {
      const last = rank.get(ids[i] as string) ?? 0;
      const candidate = runs[i] as string[];
      if (last < (rank.get(id) ?? 0) && candidate.length > run.length)
        run = candidate;
    }
    runs.push([...run, id]);
    if (run.length + 1 > best.length) best = [...run, id];
  }
  return new Set(best);
}

export function planShuffle(before: string[], after: string[]): Shuffle {
  const stay = keep(before, after);
  const STEP = 100;
  // A card that stays marks a layer; a moving card sits between two of them.
  const layersOf = (ids: string[]) => {
    const layers = new Map<string, number>();
    let layer = STEP * (stay.size + 1);
    let under = 0;
    for (const id of ids) {
      if (stay.has(id)) {
        layer -= STEP;
        under = 0;
        layers.set(id, layer);
      } else layers.set(id, layer - ++under);
    }
    return layers;
  };
  const from = layersOf(before);
  const to = layersOf(after);
  return {
    movers: after.filter((id) => !stay.has(id)).reverse(),
    layer: new Map(
      after.map((id) => {
        const end = to.get(id) ?? 0;
        return [id, [from.get(id) ?? end, end]];
      }),
    ),
  };
}
