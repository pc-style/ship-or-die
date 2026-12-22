import { day, health as islandHealth } from "./health.ts";
import type { ActivityDay, ActivityFound } from "./publicActivity.ts";

export function calendarStats(
  calendar: ActivityDay[],
  now: number,
  knownSince: number | null,
) {
  let longest = 0,
    run = 0,
    current = 0;
  let lastDay: number | null = null;
  for (const [i, d] of calendar.entries()) {
    run = d.total ? run + 1 : 0;
    longest = Math.max(longest, run);
    // Today is still in progress, so a streak can end yesterday.
    if (d.total || i < calendar.length - 1) current = run;
    if (d.total) lastDay = Date.parse(d.date);
  }
  const exact = !calendar[0].total && calendar.every((d) => d.complete);
  let health: ActivityFound["health"] = {
    stage: null,
    missed: null,
    deadline: null,
  };
  const read = lastDay === null ? null : islandHealth(lastDay + day, 1, now);
  if (
    read &&
    lastDay !== null &&
    (lastDay + day > now ||
      (knownSince !== null && lastDay + day >= knownSince))
  ) {
    health = { ...read, stage: read.stage as 0 | 1 | 2 | 3 };
  } else if (read?.stage === 0) {
    health = { stage: 0, missed: 0, deadline: null };
  } else if (
    knownSince !== null &&
    islandHealth(knownSince, 1, now).stage === 3
  ) {
    health = { stage: 3, missed: null, deadline: null };
  }
  return { current, longest, exact, health };
}

// Only combine these on the signed-in island, never in a shared profile snapshot.
export function personalActivity(
  a: ActivityFound,
  merges: Record<string, number>,
  commits: Record<string, number> = {},
): ActivityFound {
  let added = 0;
  let addedCommits = 0;
  let lastActiveAt = a.streak.lastActiveAt;
  const calendar = a.calendar.map((d) => {
    const n = merges[d.date] ?? 0;
    const c = commits[d.date] ?? 0;
    if (!n && !c) return d;
    added += n;
    addedCommits += c;
    lastActiveAt = Math.max(lastActiveAt ?? 0, Date.parse(d.date));
    return {
      ...d,
      commits: d.commits + c,
      merged: d.merged + n,
      total: d.total + n + c,
    };
  });
  if (!added && !addedCommits) return a;
  const lastGap = calendar.findLast((d) => !d.complete);
  const knownSince = lastGap ? Date.parse(lastGap.date) + day : a.window.from;
  const { health, ...streak } = calendarStats(
    calendar,
    a.checkedAt,
    knownSince,
  );
  const activeDays = calendar.filter((d) => d.total).length;
  const merged = a.totals.merged + added;
  const achievements = a.achievements.map((item) => {
    const progress =
      item.id === "first-ship" || item.id === "ship-10"
        ? merged
        : item.id === "active-45"
          ? activeDays
          : item.id.startsWith("streak-")
            ? streak.longest
            : undefined;
    if (progress === undefined) return item;
    return {
      ...item,
      rule: item.rule.replace("public ", ""),
      progress: Math.min(progress, item.target),
      earned: progress >= item.target,
    };
  });
  return {
    ...a,
    status: "active",
    calendar,
    health,
    streak: { ...streak, lastActiveAt },
    totals: {
      ...a.totals,
      commits: a.totals.commits + addedCommits,
      merged,
      activeDays,
    },
    achievements,
    notes: a.notes
      .map((note) =>
        note.replace(
          "Counts only public activity:",
          "Counts verified private work plus public activity:",
        ),
      )
      .filter(
        (note) => health.stage === null || !note.startsWith("Island health"),
      ),
  };
}
