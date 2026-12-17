import { defineTable } from "convex/server";
import { v } from "convex/values";

export const rankingRow = v.object({
  window: v.union(v.literal(4), v.literal(12)),
  id: v.string(),
  rank: v.union(v.null(), v.number()),
  partial: v.boolean(),
  activeWeeks: v.number(),
  points: v.union(v.null(), v.number()),
  launches: v.number(),
});
export const suggestionKind = v.union(
  v.literal("release"),
  v.literal("startup"),
);

/** Spread into defineSchema next to launchBoard. */
export const launchTables = {
  // Gzipped snapshot bytes for launchBoard, split under the 1 MiB document limit.
  launchSnapshotParts: defineTable({
    checked: v.number(),
    index: v.number(),
    data: v.bytes(),
  }).index("by_checked", ["checked", "index"]),
  // One ranking per UTC day, taken from a real sync. Never backfilled.
  launchRankings: defineTable({
    day: v.string(),
    checked: v.number(),
    scope: v.string(),
    policy: v.string(),
    impactPolicy: v.string(),
    rows: v.array(rankingRow),
  }).index("by_day", ["day"]),
  launchSuggestions: defineTable({
    kind: suggestionKind,
    startup: v.optional(v.string()),
    name: v.optional(v.string()),
    url: v.string(),
    key: v.string(),
    date: v.optional(v.string()),
    note: v.string(),
    votes: v.number(),
    clients: v.array(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_updated", ["updatedAt"]),
  // Accepted submissions per hashed client, kept for a day to enforce limits.
  launchSuggestionLimits: defineTable({ client: v.string(), at: v.number() })
    .index("by_client_at", ["client", "at"])
    .index("by_at", ["at"]),
};
