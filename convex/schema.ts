import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { launchTables } from "./launchTables";

export const cadenceDays = v.union(v.literal(1), v.literal(3), v.literal(7));
export const player = v.object({ id: v.number(), login: v.string() });
export const publicShip = v.object({
  id: v.number(),
  repo: v.string(),
  number: v.number(),
  mergedAt: v.number(),
});
const paint = v.union(
  v.literal(0),
  v.literal(1),
  v.literal(2),
  v.literal(3),
  v.literal(4),
  v.literal(5),
  v.literal(6),
  v.literal(7),
);
export const appearance = v.object({
  season: paint,
  roof: paint,
  flag: paint,
  sky: v.optional(paint),
  sea: v.optional(paint),
  horizon: v.optional(paint),
  cliff: v.optional(paint),
  path: v.optional(paint),
  wall: v.optional(paint),
  light: v.optional(paint),
  sail: v.optional(paint),
  hull: v.optional(paint),
  grove: v.optional(paint),
  garden: v.optional(paint),
  pet: v.optional(paint),
  aircraft: v.optional(paint),
  particles: v.optional(paint),
  ridge: v.optional(paint),
  beach: v.optional(paint),
  foam: v.optional(paint),
  tide: v.optional(paint),
  fish: v.optional(paint),
  coral: v.optional(paint),
  float: v.optional(paint),
  tower: v.optional(paint),
  cargo: v.optional(paint),
  bunting: v.optional(paint),
  lanterns: v.optional(v.boolean()),
  palms: v.optional(v.boolean()),
  statue: v.optional(v.boolean()),
  dock: v.optional(v.boolean()),
  buoy: v.optional(v.boolean()),
  kite: v.optional(v.boolean()),
  galleon: v.optional(v.boolean()),
});
export const village = v.object({
  days: v.number(),
  repos: v.number(),
  merges: v.number(),
  partial: v.boolean(),
  weather: v.union(v.number(), v.null()),
});
export const runRules = {
  name: v.string(),
  mode: v.union(v.literal("race"), v.literal("survival")),
  days: v.union(v.literal(7), v.literal(14), v.literal(30)),
  capacity: v.union(v.literal(2), v.literal(8)),
  minimum: v.number(),
};
export const pull = v.object({
  id: v.union(v.number(), v.string()),
  authorId: v.number(),
  repoId: v.number(),
  repo: v.string(),
  number: v.number(),
  mergedAt: v.number(),
  lines: v.number(),
});

export default defineSchema({
  ...launchTables,
  heartbeats: defineTable({
    job: v.union(v.literal("runs"), v.literal("releases")),
    at: v.number(),
  }).index("by_job", ["job"]),
  friendships: defineTable({
    sender: v.number(),
    recipient: v.number(),
    accepted: v.boolean(),
    acceptedAt: v.optional(v.number()),
  })
    .index("by_sender", ["sender"])
    .index("by_recipient", ["recipient"]),
  publicSnapshots: defineTable({
    login: v.string(),
    snapshot: v.optional(v.string()),
    checkpoint: v.optional(v.string()),
    freshUntil: v.number(),
    leaseUntil: v.number(),
    expires: v.number(),
  })
    .index("by_login", ["login"])
    .index("by_expiry", ["expires"]),
  lookupWindows: defineTable({
    key: v.string(),
    hits: v.array(v.number()),
    expires: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_expiry", ["expires"]),
  launchBoard: defineTable({ checked: v.number(), snapshot: v.string() }),
  accountDeletions: defineTable({ user: v.number() }).index("by_user", [
    "user",
  ]),
  links: defineTable({
    user: v.number(),
    login: v.string(),
    lookupName: v.optional(v.string()),
    grant: v.string(),
    refreshingUntil: v.optional(v.number()),
    privateSince: v.optional(v.number()),
    nextPrivateCheck: v.optional(v.number()),
    privateMerges: v.optional(
      v.array(
        v.object({
          fingerprint: v.string(),
          day: v.number(),
          fake: v.boolean(),
        }),
      ),
    ),
    publicDays: v.optional(v.number()),
    watchingUntil: v.optional(v.number()),
    shipsChecked: v.optional(v.number()),
    recentShips: v.optional(v.array(publicShip)),
    village: v.optional(village),
    appearance: v.optional(appearance),
    sentAt: v.optional(v.array(v.number())),
    blocked: v.optional(v.array(player)),
    declined: v.optional(
      v.array(v.object({ sender: v.number(), until: v.number() })),
    ),
    publicChecked: v.optional(v.number()),
    checked: v.optional(v.number()),
    failed: v.optional(v.boolean()),
  })
    .index("by_user", ["user"])
    .index("by_private_check", ["nextPrivateCheck", "privateSince"])
    .index("by_watching", ["watchingUntil"])
    .index("by_public_check", ["publicChecked"])
    .index("by_score", ["publicDays", "publicChecked"])
    .index("by_lookup", ["lookupName"]),
  // One row per link, so reads of many links never load commit history.
  privateCommits: defineTable({
    link: v.id("links"),
    items: v.array(
      v.object({ fingerprint: v.string(), day: v.number(), fake: v.boolean() }),
    ),
  }).index("by_link", ["link"]),
  runs: defineTable({
    ...runRules,
    practice: v.boolean(),
    code: v.string(),
    players: v.array(player),
    indexed: v.optional(v.literal(true)),
    start: v.union(v.null(), v.number()),
    offset: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_indexed", ["indexed", "practice"])
    .index("by_active", ["practice", "start"]),
  runMembers: defineTable({
    user: v.number(),
    run: v.id("runs"),
  }).index("by_user_run", ["user", "run"]),
  credits: defineTable({
    run: v.id("runs"),
    pull,
    fingerprint: v.optional(v.string()),
  })
    .index("by_author_time", ["pull.authorId", "pull.mergedAt"])
    .index("by_run_pr", ["run", "pull.id"]),
  projects: defineTable({
    slug: v.string(),
    name: v.string(),
    description: v.string(),
    owner: v.string(),
    // GitHub "owner/repository" that ship proofs must come from.
    repo: v.string(),
    repoId: v.optional(v.number()),
    days: cadenceDays,
    tokenHash: v.string(),
    demo: v.boolean(),
    createdAt: v.number(),
    offset: v.number(),
  }).index("by_slug", ["slug"]),

  ships: defineTable({
    projectId: v.id("projects"),
    title: v.string(),
    url: v.string(),
    at: v.number(),
  })
    .index("by_project_at", ["projectId", "at"])
    .index("by_project_url", ["projectId", "url"]),
});
