import { expect, it } from "vitest";
import { friendAlerts, islandAlerts, raceAlerts } from "../activityAlerts";
import { day } from "../health";

it("baselines each accepted friend and ignores missing or repeated snapshots", () => {
  const known = new Map<number, Set<number>>();
  const person = { id: 1, login: "sam", status: "friend" };
  const ship = { id: 3, repo: "sam/demo", number: 9, mergedAt: 100 };
  const update = { ...person, ships: [ship] };
  expect(friendAlerts([{ ...update, status: "incoming" }], known)).toEqual([]);
  expect(friendAlerts([person], known)).toEqual([]);
  expect(friendAlerts([update], known)).toEqual([]);
  friendAlerts([person], known);
  const latest = { ...person, ships: [{ ...ship, id: 4, number: 10 }, ship] };
  expect(friendAlerts([latest], known)[0].text).toBe(
    "@sam shipped sam/demo#10",
  );
  friendAlerts([update], known);
  expect(friendAlerts([latest], known)).toEqual([]);
  friendAlerts([], known);
  expect(friendAlerts([latest], known)).toEqual([]);
});

it("counts an opponent moving ahead from a tie, not reaching one", () => {
  const me = { id: 1, login: "a", rank: 1, prs: 1 };
  const rival = { ...me, id: 2, login: "b" };
  const tie = { code: "abc", name: "Sprint", rows: [me, rival] };
  const ahead = {
    ...tie,
    rows: [
      { ...rival, prs: 2 },
      { ...me, rank: 2 },
    ],
  };
  expect(raceAlerts(1, ahead)).toEqual([]);
  expect(raceAlerts(1, ahead, tie)[0].text).toContain("@b passed you");
  expect(raceAlerts(1, ahead, ahead)).toEqual([]);
  expect(raceAlerts(1, tie, ahead)).toEqual([]);
  expect(raceAlerts(1, ahead, { ...tie, code: "other" })).toEqual([]);
  expect(raceAlerts(3, ahead, tie)).toEqual([]);
});

it("reports only complete Monday–Sunday UTC weeks and known, recoverable risk", () => {
  const checkedAt = Date.parse("2026-01-05T00:01:00Z");
  const calendar = Array.from({ length: 8 }, (_, i) => ({
    date: new Date(checkedAt - i * day).toISOString().slice(0, 10),
    total: i < 3 ? 1 : 0,
    merged: i < 3 ? 1 : 0,
    commits: 0,
    opened: 0,
    complete: true,
  }));
  const health = { stage: 2 as const, deadline: checkedAt - day, missed: 2 };
  const island = { checkedAt, calendar, health };
  const notices = islandAlerts(island);
  expect(notices[0].text).toContain("dying");
  expect(notices[1].text).toContain("2 active days · 2 public PRs merged");
  expect(
    islandAlerts({ ...island, checkedAt: checkedAt + 6 * day })[1].id,
  ).toBe(notices[1].id);
  calendar[3].complete = false;
  for (const stage of [0, 3, null] as const) {
    expect(islandAlerts({ ...island, health: { ...health, stage } })).toEqual(
      [],
    );
  }
});
