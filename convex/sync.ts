import { internalAction, internalMutation, query } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { v } from "convex/values";
import { syncSignature } from "../syncAuth";

export const complete = internalMutation({
  args: { job: v.union(v.literal("runs"), v.literal("releases")) },
  handler: async (ctx, { job }) => {
    const previous = await ctx.db
      .query("heartbeats")
      .withIndex("by_job", (q) => q.eq("job", job))
      .unique();
    if (previous) await ctx.db.patch(previous._id, { at: Date.now() });
    else await ctx.db.insert("heartbeats", { job, at: Date.now() });
  },
});

export const health = query({
  args: { serverKey: v.string() },
  handler: async (ctx, { serverKey }) => {
    if (!serverKey || serverKey !== process.env.SERVER_KEY)
      throw new Error("Not authorized");
    const jobs = await ctx.db.query("heartbeats").collect();
    const latest = (job: "runs" | "releases") =>
      jobs.find((row) => row.job === job)?.at ?? 0;
    return { runs: latest("runs"), releases: latest("releases") };
  },
});

export const poll = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    const origin = process.env.APP_ORIGIN;
    const serverKey = process.env.SERVER_KEY;
    if (!origin || !serverKey) return;
    const jobs = await ctx.runQuery(api.runs.tracking, {
      serverKey,
      now: Date.now(),
    });
    if (jobs.length) await sync(origin, serverKey, "runs");
    await ctx.runMutation(internal.sync.complete, { job: "runs" });
  },
});

export const releases = internalAction({
  args: {},
  handler: async (ctx) => {
    const { APP_ORIGIN, SERVER_KEY } = process.env;
    if (!APP_ORIGIN || !SERVER_KEY) return;
    await sync(APP_ORIGIN, SERVER_KEY, "releases");
    await ctx.runMutation(internal.sync.complete, { job: "releases" });
  },
});

async function sync(
  origin: string,
  serverKey: string,
  kind: "runs" | "releases",
) {
  const timestamp = Date.now();
  const response = await fetch(new URL(`/api/${kind}/sync`, origin), {
    method: "POST",
    redirect: "error",
    headers: {
      authorization: `Bearer ${await syncSignature(serverKey, timestamp, kind)}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ timestamp }),
  });
  if (!response.ok) throw new Error(`${kind} sync failed: ${response.status}`);
}
