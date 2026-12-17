import { Router, type Request } from "express";
import type { ConvexHttpClient } from "convex/browser";
import { createHmac } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { z } from "zod";
import { api } from "./convex/_generated/api.js";
import {
  adopt,
  compare,
  evidence,
  key,
  lineupScope,
  loadData,
  official,
  ranking,
  refresh,
  report,
  snapshot,
  type Ranking,
  type Snapshot,
} from "./releases.ts";
import { syncSignature } from "./syncAuth.ts";
import saved from "./releaseSnapshot.ts";
import { admitted, policy } from "./releaseJudge.ts";
import { impactPolicy } from "./impact.ts";

// Convex documents hold at most 1 MiB, so the gzipped snapshot is split.
const partBytes = 900_000;
export function encodeSnapshot(state: Snapshot) {
  const zipped = gzipSync(JSON.stringify(state));
  const parts: ArrayBuffer[] = [];
  for (let i = 0; i < zipped.length; i += partBytes)
    parts.push(new Uint8Array(zipped.subarray(i, i + partBytes)).buffer);
  return {
    snapshot: JSON.stringify({ format: "gzip", bytes: zipped.length }),
    parts,
  };
}
/** Reads legacy JSON or gzip parts. Returns null for anything unreadable. */
export function decodeSnapshot(stored: {
  snapshot: string;
  parts?: ArrayBuffer[];
}): unknown {
  try {
    if (!stored.parts?.length) return JSON.parse(stored.snapshot);
    const zipped = Buffer.concat(stored.parts.map((p) => Buffer.from(p)));
    return JSON.parse(gunzipSync(zipped).toString("utf8"));
  } catch {
    return null;
  }
}

const week = 7 * 86400000;
const cache = {
  "Cache-Control": "public, max-age=60",
  "CDN-Cache-Control": "public, max-age=300",
};
const text = (max: number) =>
  z
    .string()
    .max(max)
    .transform((s) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim());
const honeypot = z.string().max(200).optional();
const suggestion = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("release"),
    startup: z.string().max(60),
    url: text(500),
    date: z.union([z.literal(""), z.iso.date()]).optional(),
    note: text(280).pipe(z.string().min(1)),
    website: honeypot,
  }),
  z.strictObject({
    kind: z.literal("startup"),
    name: text(60).pipe(z.string().min(1)),
    url: text(500),
    note: text(280).optional(),
    website: honeypot,
  }),
]);
const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");
/** A plain https URL on a public hostname. It is stored, never fetched. */
function publicUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^(?!\d+(\.\d+){3}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)
      ? url
      : null;
  } catch {
    return null;
  }
}
function clientIp(req: Request) {
  // Vercel overwrites x-forwarded-for with the caller's address.
  return (
    req.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.get("x-real-ip") ||
    req.socket.remoteAddress ||
    ""
  );
}

export function releaseApi(db: ConvexHttpClient, serverKey: string) {
  const router = Router();
  const data = loadData();
  const scope = lineupScope(data);
  const currentIds = new Set(data.startups.map((s) => s.id));
  let cached = snapshot(saved);
  let rejected = 0;
  async function latest() {
    const checked = await db.query(api.launches.checked, { serverKey });
    if (checked > cached.checked && checked !== rejected) {
      const stored = await db.query(api.launches.latest, { serverKey });
      const raw = stored && decodeSnapshot(stored);
      const remote = raw ? snapshot(raw) : null;
      if (
        stored &&
        remote &&
        remote.checked === stored.checked &&
        remote.impactPolicy === cached.impactPolicy
      )
        cached = adopt(remote, cached, data);
      else rejected = checked;
    }
    return checked;
  }
  let history: Ranking[] = [];
  let historyAt = 0;
  async function rankings(now: number) {
    if (Date.now() - historyAt > 300000) {
      history = await db.query(api.launches.rankings, {
        serverKey,
        since: new Date(now - 13 * week).toISOString().slice(0, 10),
      });
      historyAt = Date.now();
    }
    return history;
  }

  router.post("/sync", async (req, res) => {
    const timestamp = req.body?.timestamp;
    if (
      !Number.isSafeInteger(timestamp) ||
      Math.abs(Date.now() - timestamp) > 30000 ||
      req.get("authorization") !==
        `Bearer ${await syncSignature(serverKey, timestamp, "releases")}`
    )
      return res.sendStatus(403);
    const base = await latest();
    const state = await refresh(
      data,
      cached,
      Date.now(),
      process.env.TYPESAFE_API_KEY,
    );
    const written = await db.mutation(api.launches.save, {
      serverKey,
      base,
      checked: state.checked,
      ...encodeSnapshot(state),
    });
    if (written) {
      if (state.checked > cached.checked) cached = state;
      await db.mutation(api.launches.recordRanking, {
        serverKey,
        ranking: ranking(data, report(data, state, state.checked)),
      });
      historyAt = 0;
    }
    const pending = state.records.filter(
      (r) => r.pending || (r.verdict && admitted(r.verdict) && !r.points),
    ).length;
    if (pending) console.warn(`Release checks pending: ${pending}`);
    res.sendStatus(204);
  });

  router.get("/", async (_req, res) => {
    await latest().catch(() => undefined);
    const payload = report(data, cached, Date.now());
    const stored = await rankings(Date.parse(payload.now)).catch(() => null);
    if (stored) payload.rankings = compare(ranking(data, payload), stored);
    res.set(cache);
    res.json(payload);
  });

  // Excerpts stay out of the board payload so it stays small at thousands of launches.
  router.get("/evidence/:startup", async (req, res) => {
    if (!data.startups.some((s) => s.id === req.params.startup))
      return res
        .status(404)
        .json({ error: "This startup isn’t on the board." });
    await latest().catch(() => undefined);
    res.set(cache);
    res.json(evidence(data, cached, Date.now(), req.params.startup));
  });

  router.get("/rankings", async (_req, res) => {
    const stored = await rankings(Date.now());
    res.set(cache);
    res.json({
      scope,
      rankings: stored.map((r) => ({
        ...r,
        rows: r.rows.filter((row) => currentIds.has(row.id)),
        checked: new Date(r.checked).toISOString(),
        comparable:
          r.scope === scope &&
          r.policy === policy &&
          r.impactPolicy === impactPolicy,
      })),
    });
  });

  router.post("/suggestions", async (req, res) => {
    const parsed = suggestion.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ error: "Fill in the required fields before submitting." });
    const entry = parsed.data;
    // Bots that fill the hidden field get the normal answer and store nothing.
    if (entry.website) return res.json({ status: "created" });
    let url: string;
    let id: string;
    if (entry.kind === "release") {
      const startup = data.startups.find((s) => s.id === entry.startup);
      if (!startup)
        return res
          .status(400)
          .json({ error: "Fill in the required fields before submitting." });
      const site = bare(new URL(startup.site).hostname);
      url = official(entry.url, [...startup.hosts, site, `www.${site}`]);
      if (
        url &&
        new URL(url).hostname === "github.com" &&
        !startup.feeds.some((f) => {
          const repo = f.url.replace(/\/releases$/, "");
          return (
            url.startsWith(repo + "/") &&
            /^(?:releases\/tag\/.+|pull\/\d+\/?$)/.test(
              new URL(url).pathname.slice(new URL(repo).pathname.length + 1),
            )
          );
        })
      )
        url = "";
      if (!url)
        return res.status(400).json({
          error: `Enter an https:// link on ${startup.name}’s own site.`,
        });
      id = `release:${startup.id}:${key(url)}`;
    } else {
      const parsedUrl = publicUrl(entry.url);
      if (!parsedUrl)
        return res.status(400).json({ error: "Enter a valid https:// URL." });
      const host = bare(parsedUrl.hostname);
      const repo =
        host === "github.com"
          ? parsedUrl.pathname
              .match(/^\/([\w.-]+\/[\w.-]+)(?:\/|$)/)?.[1]
              ?.toLowerCase()
          : null;
      if (host === "github.com" && !repo)
        return res
          .status(400)
          .json({ error: "Enter a GitHub repository URL." });
      if (
        data.startups.some((s) =>
          repo
            ? s.feeds.some(
                (f) =>
                  f.url.toLowerCase() === `https://github.com/${repo}/releases`,
              )
            : bare(new URL(s.site).hostname) === host ||
              s.hosts.some((h) => bare(h) === host),
        )
      )
        return res.json({ status: "duplicate" });
      url = parsedUrl.href;
      id = `startup:${host}${repo ? `/${repo}` : ""}`;
    }
    const status = await db.mutation(api.launches.suggest, {
      serverKey,
      client: createHmac("sha256", serverKey)
        .update(`suggest:${clientIp(req)}`)
        .digest("hex"),
      kind: entry.kind,
      ...(entry.kind === "release"
        ? {
            startup: entry.startup,
            ...(entry.date ? { date: entry.date } : {}),
          }
        : { name: entry.name }),
      url,
      key: id,
      note: entry.note ?? "",
    });
    if (status === "limited")
      return res
        .status(429)
        .json({ error: "Too many submissions right now. Try again later." });
    res.json({ status });
  });
  return router;
}
