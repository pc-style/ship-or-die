import type { ActivityFound } from "./publicActivity";
import { growth, type Appearance, type Village } from "./seascape";

// The live island, replay and downloads all use the same UTC cutoff.
export function islandFrame(
  a: ActivityFound,
  day: number,
  appearance?: Appearance,
) {
  const calendar = a.calendar.slice(0, day + 1);
  const days = calendar.filter((d) => d.total).length;
  const merges = calendar.reduce((n, d) => n + d.merged, 0);
  const buildings = (a.landmarks ?? []).flatMap((l, i) =>
    l.firstDay <= day ? [i] : [],
  );
  const last = calendar.findLastIndex((d) => d.total);
  const gap = calendar.findLastIndex((d) => !d.complete && !d.total);
  const village: Village = {
    appearance,
    seed: a.user.id,
    buildings,
    growth: growth(days, merges, buildings.length),
    weather:
      day === a.calendar.length - 1
        ? a.health.stage
        : gap > last || last < 0
          ? null
          : Math.min(3, Math.max(0, day - last - 1)),
  };
  return { village, days, merges };
}
