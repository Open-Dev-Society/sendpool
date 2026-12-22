import { expect, test } from "vitest";
import { planShuffle } from "./shuffle.ts";

test("only cards out of place move, and the stack ends in the new order", () => {
  const before = ["a", "b", "c", "d", "e"];
  for (const after of [
    ["c", "a", "b", "d", "e"],
    ["e", "d", "c", "b", "a"],
    ["b", "c", "d", "e", "a"],
    ["a", "x", "c", "e"],
    before,
  ]) {
    const { movers, layer } = planShuffle(before, after);
    const top = (which: 0 | 1, ids: string[]) =>
      [...ids].sort(
        (p, q) => (layer.get(q)?.[which] ?? 0) - (layer.get(p)?.[which] ?? 0),
      );
    expect(top(1, after)).toEqual(after);
    const known = before.filter((id) => after.includes(id));
    expect(top(0, known)).toEqual(known);
    for (const id of after)
      if (!movers.includes(id))
        expect(layer.get(id)?.[0]).toBe(layer.get(id)?.[1]);
  }
  expect(planShuffle(before, before).movers).toEqual([]);
  expect(planShuffle(before, ["c", "a", "b", "d", "e"]).movers).toEqual(["c"]);
});
