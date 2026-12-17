import { internalAction } from "./_generated/server";
import { api } from "./_generated/api";
import { syncSignature } from "../syncAuth";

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
    if (!jobs.length) return;
    await sync(origin, serverKey, "runs");
  },
});

export const releases = internalAction({
  args: {},
  handler: async () => {
    const { APP_ORIGIN, SERVER_KEY } = process.env;
    if (APP_ORIGIN && SERVER_KEY)
      await sync(APP_ORIGIN, SERVER_KEY, "releases");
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
