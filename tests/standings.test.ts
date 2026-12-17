import { expect, it } from "vitest";
import { standings, period as d } from "../standings";

const start = Date.UTC(2026, 11, 15, 13, 21, 9);
const run = {
  mode: "race" as const,
  players: [
    { id: 1, login: "burst" },
    { id: 2, login: "steady" },
  ],
  start,
  days: 7,
  minimum: 50,
};
const merge = (id: number, authorId: number, elapsed: number, lines = 50) => ({
  id,
  authorId,
  mergedAt: start + elapsed,
  lines,
});
const history = [
  ...Array.from({ length: 8 }, (_, i) => merge(i, 1, i)),
  ...Array.from({ length: 5 }, (_, i) => merge(i + 10, 2, i * d)),
];

it("a burst wins volume, not active days; a fresh merge restores a race island", () => {
  const { rows } = standings(run, history, start + 4 * d);
  expect(rows[0]).toMatchObject({
    login: "burst",
    prs: 8,
    active: 1,
    stage: 3,
    rank: 1,
  });
  expect(rows[1]).toMatchObject({
    login: "steady",
    prs: 5,
    active: 5,
    stage: 0,
    rank: 2,
  });
  expect(
    standings(run, [...history, merge(20, 1, 4 * d)], start + 4 * d).rows[0],
  ).toMatchObject({ stage: 0, active: 2, prs: 9 });
});
it("uses half-open common windows, a minimum inclusive of the threshold and stable PR IDs", () => {
  const first = merge(1, 1, 0);
  const events = [
    merge(0, 1, -1),
    first,
    first,
    merge(2, 1, d - 1),
    merge(3, 1, d),
    merge(4, 1, 7 * d - 1),
    merge(5, 1, 7 * d),
    merge(6, 1, 2 * d, 49),
    merge(7, 999, 0),
  ];
  expect(standings(run, events, start + d - 1).rows[0]).toMatchObject({
    prs: 2,
    active: 1,
    today: 2,
  });
  expect(standings(run, events, start + d).rows[0]).toMatchObject({
    prs: 3,
    active: 2,
    today: 1,
  });
  expect(standings(run, events, start + 7 * d).rows[0]).toMatchObject({
    prs: 4,
    active: 3,
  });
  expect(
    standings({ ...run, minimum: 0 }, events, start + 9 * d).rows[0].prs,
  ).toBe(5);
});
it("Survival ends at the last elimination and never counts a later revival", () => {
  const result = standings(
    { ...run, mode: "survival" },
    [...history, merge(80, 1, 4 * d)],
    start + 7 * d,
  );
  expect(result.end).toBe(start + 4 * d);
  expect(result.rows[0]).toMatchObject({ login: "steady", rank: 1, active: 4 });
  expect(result.rows[1]).toMatchObject({ login: "burst", outOn: 4, prs: 8 });
  expect(result.rows[1].history).toEqual([8, 0, 0, 0, 0, 0, 0]);
  expect(
    standings({ ...run, mode: "survival" }, [], start + 3 * d).rows.map(
      (r) => r.rank,
    ),
  ).toEqual([1, 1]);
});
