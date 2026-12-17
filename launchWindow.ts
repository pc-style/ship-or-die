import type { Launch } from "./releases.ts";

export const week = 7 * 86400000;

export function weekIndex(at: number, now: number, weeks: number) {
  return weeks - 1 - Math.floor((now - at) / week);
}

export function launchesFor(
  launches: Launch[],
  id: string,
  start: number,
  now: number,
) {
  return launches.filter((launch) => {
    if (launch.startup !== id) return false;
    const at = Date.parse(launch.at);
    return start < at && at <= now;
  });
}
