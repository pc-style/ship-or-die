export const period = 86_400_000;
export type Player = { id: number; login: string };
export type Merge = {
  id: number | string;
  authorId: number;
  mergedAt: number;
  lines: number;
};
type Contest = {
  mode: "race" | "survival";
  players: Player[];
  start: number;
  days: number;
  minimum: number;
};

export const settlement = 600_000;

/** Every island uses the host's start instant, including players in other zones. */
export function standings(run: Contest, events: Merge[], now: number) {
  const { start, days, mode } = run;
  const survival = mode === "survival";
  // Freeze the closing window while GitHub verifies last-second merges.
  const elapsed = Math.floor((now - start) / period);
  const boundary = start + elapsed * period;
  const pending =
    elapsed <= days &&
    (elapsed === days || (survival && elapsed >= 3)) &&
    now < boundary + settlement;
  if (pending) now = boundary - 1;
  const buckets = new Map(
    run.players.map((p) => [p.id, Array<number>(days).fill(0)]),
  );
  const seen = new Set<number | string>();
  for (const event of events) {
    const counts = buckets.get(event.authorId);
    const index = Math.floor((event.mergedAt - start) / period);
    if (
      !counts ||
      index < 0 ||
      index >= days ||
      event.mergedAt > now ||
      event.lines < run.minimum ||
      seen.has(event.id)
    )
      continue;
    counts[index]++;
    seen.add(event.id);
  }
  const rows = run.players.map((player) => ({
    ...player,
    history: buckets.get(player.id)!,
    prs: 0,
    active: 0,
    stage: 0,
    outOn: 0,
    today: 0,
    rank: 0,
  }));
  let end = start + days * period;
  for (let i = 0; i < days && start + i * period <= now; i++) {
    const deadline = start + (i + 1) * period;
    for (const row of rows) {
      if (row.outOn) continue;
      const count = buckets.get(row.id)![i];
      row.today = now < deadline ? count : 0;
      if (count) {
        row.prs += count;
        row.active++;
        row.stage = 0;
      } else if (now >= deadline) {
        row.stage = Math.min(3, row.stage + 1);
        if (survival && row.stage === 3) row.outOn = i + 1;
      }
    }
    if (survival && rows.filter((r) => !r.outOn).length <= 1) {
      end = deadline;
      break;
    }
  }
  const score = (row: (typeof rows)[number]) =>
    survival ? row.outOn || days + 1 : row.prs;
  rows.sort((a, b) => score(b) - score(a) || a.login.localeCompare(b.login));
  rows.forEach((r, i) => {
    r.history.fill(0, r.outOn || (end - start) / period);
    r.rank = i && score(rows[i - 1]) === score(r) ? rows[i - 1].rank : i + 1;
  });
  return {
    rows,
    end,
    finished: now >= end,
    closing: pending && now < end ? boundary : null,
  };
}
// Verified private commits kept per account, well under the Convex row limit.
export const commitLimit = 5000;
