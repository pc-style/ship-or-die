export const rewards = [
  { name: "First launch", goal: 1, metric: "merges", color: "#237c63" },
  { name: "Regular", goal: 3, metric: "days", color: "#3471bf" },
  { name: "Fleet builder", goal: 10, metric: "merges", color: "#bc542c" },
  { name: "Seven seas", goal: 7, metric: "days", color: "#8249b1" },
  { name: "Admiral", goal: 50, metric: "merges", color: "#bc8011" },
] as const;

export const trophies = [
  { key: "buoy", label: "Buoy", reward: rewards[0] },
  { key: "kite", label: "Kite", reward: rewards[1] },
  { key: "galleon", label: "Galleon", reward: rewards[2] },
] as const;
export type ShippingStats = { merges: number; days: number };

export function progress(merges: number, days: number) {
  const stats = { merges, days };
  return {
    ...stats,
    flag: rewards.findLastIndex((r) => stats[r.metric] >= r.goal),
  };
}
