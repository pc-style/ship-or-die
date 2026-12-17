import type { ActivityFound } from "./publicActivity";
import { day } from "./health";

export type Notice = { id: string; text: string };
type Island = Pick<ActivityFound, "checkedAt" | "calendar" | "health">;

export function islandAlerts({ checkedAt, calendar, health }: Island) {
  const notices: Notice[] = [];
  if (health.stage === 1 || health.stage === 2) {
    notices.push({
      id: `risk:${health.deadline}:${health.stage}`,
      text: `Your island is ${health.stage === 1 ? "fading" : "dying"}. Ship publicly before midnight UTC.`,
    });
  }
  // Use the last finished UTC week, not a rolling seven-day count.
  const monday =
    checkedAt -
    (checkedAt % day) -
    ((new Date(checkedAt).getUTCDay() + 6) % 7) * day;
  const week = calendar.filter(({ date }) => {
    const time = Date.parse(date);
    return time >= monday - 7 * day && time < monday;
  });
  if (week.length === 7 && week.every((d) => d.complete)) {
    const merges = week.reduce((n, d) => n + d.merged, 0);
    const active = week.filter((d) => d.total > 0).length;
    notices.push({
      id: `week:${monday}`,
      text: `Last week · ${active} active ${active === 1 ? "day" : "days"} · ${merges} public ${merges === 1 ? "PR" : "PRs"} merged`,
    });
  }
  return notices;
}

type Person = {
  id: number;
  login: string;
  status: string;
  ships?: { id: number; repo: string; number: number; mergedAt: number }[];
};

// A first snapshot (including after accepting a friend) is not a new ship.
export function friendAlerts(
  people: Person[],
  known: Map<number, Set<number>>,
) {
  const friends = people.filter((p) => p.status === "friend");
  for (const id of known.keys())
    if (!friends.some((p) => p.id === id)) known.delete(id);
  const arrivals = friends
    .flatMap(({ id, ships, login }) => {
      if (!ships) return [];
      const previous = known.get(id);
      known.set(id, new Set([...(previous ?? []), ...ships.map((s) => s.id)]));
      return ships
        .filter((s) => previous && !previous.has(s.id))
        .map((s) => ({ ...s, login }));
    })
    .sort((a, b) => b.mergedAt - a.mergedAt);
  if (!arrivals.length) return [];
  const ship = arrivals[0];
  return [
    {
      id: `ship:${ship.id}`,
      text:
        arrivals.length > 1
          ? `${arrivals.length} new friend ships. Latest: @${ship.login} · ${ship.repo}#${ship.number}`
          : `@${ship.login} shipped ${ship.repo}#${ship.number}`,
    },
  ];
}

type Score = { id: number; login: string; rank: number; prs: number };
export type Race = { code: string; name: string; rows: Score[] };

export function raceAlerts(user: number, race: Race, previous?: Race) {
  if (!previous || previous.code !== race.code) return [];
  const before = previous.rows.find((r) => r.id === user);
  const me = race.rows.find((r) => r.id === user);
  if (!before || !me) return [];
  const passed = race.rows.filter(
    (r) =>
      r.rank < me.rank &&
      previous.rows.some((p) => p.id === r.id && p.rank >= before.rank),
  );
  if (!passed.length) return [];
  return [
    {
      id: `${race.code}:${passed.map((r) => `${r.id}:${r.prs}`).join(",")}`,
      text: `${passed.map((p) => `@${p.login}`).join(", ")} passed you in ${race.name}. You’re now #${me.rank}.`,
    },
  ];
}
