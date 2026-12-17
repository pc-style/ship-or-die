import { Router, type Request } from "express";
import { createHmac } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { waitUntil } from "@vercel/functions";
import ipaddr from "ipaddr.js";
import type { ConvexHttpClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { api } from "./convex/_generated/api.js";
import {
  LOGIN,
  publicActivity,
  type Activity,
  type ActivityFound,
} from "./publicActivity.ts";

export type Profile = {
  pending?: boolean;
  challengeKey?: string;
  activity: Activity;
  competition: FunctionReturnType<typeof api.runs.profile> | null;
};

function badge(activity: Activity) {
  const stage =
    activity.status === "inactive"
      ? (activity.health.stage ?? 5)
      : activity.status === "active"
        ? (activity.health.stage ?? 5)
        : 5;
  const label = ["alive", "fading", "dying", "dead", "inactive", "unknown"][
    stage
  ];
  const color = [
    "#427539",
    "#946210",
    "#ac462c",
    "#593732",
    "#565854",
    "#565854",
  ][stage];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="146" height="22" role="img" aria-label="Island health: ${label}"><title>Island health: ${label}</title><rect width="146" height="22" rx="4" fill="${color}"/><path fill="#24251f" d="M4 0H80V22H4Q0 22 0 18V4Q0 0 4 0"/><g font-family="Verdana,sans-serif" font-size="11" text-anchor="middle" fill="white"><text x="40" y="15">Ship or Die</text><text x="113" y="15">${label}</text></g></svg>`;
}

const minute = 60_000;
function visitor(req: Request, serverKey: string) {
  const address = process.env.VERCEL
    ? req.get("x-real-ip")
    : req.socket.remoteAddress;
  const network =
    address && ipaddr.isValid(address)
      ? ipaddr.process(address).toByteArray().slice(0, 8).join(".")
      : "unknown";
  return createHmac("sha256", serverKey)
    .update(`profile:${network}`)
    .digest("hex");
}
export function profileApi(db: ConvexHttpClient, serverKey: string) {
  const router = Router();
  const read = profileReader(db, serverKey);
  const { TURNSTILE_SECRET_KEY: secret, APP_ORIGIN } = process.env;
  router.post("/verify", async (req, res) => {
    const token = req.body?.token;
    if (
      !secret ||
      !APP_ORIGIN ||
      typeof token !== "string" ||
      !token ||
      token.length > 2048
    )
      return res.sendStatus(400);
    const check = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({ secret, response: token }),
        signal: AbortSignal.timeout(5000),
      },
    );
    const result = await check.json();
    if (
      !check.ok ||
      !result.success ||
      result.hostname !== new URL(APP_ORIGIN).hostname ||
      result.action !== "profile_lookup"
    )
      return res.sendStatus(403);
    res.cookie(
      "lookup",
      { visitor: visitor(req, serverKey), expires: Date.now() + 10 * minute },
      {
        signed: true,
        path: "/api/profiles",
        secure: true,
        httpOnly: true,
        sameSite: "lax",
        maxAge: 10 * minute,
      },
    );
    res.json({ ok: true });
  });
  router.get("/:login/badge.svg", async (req, res) => {
    const { activity, pending } = await read(req, req.params.login, true);
    res.set({
      "Cache-Control": pending
        ? "no-store"
        : activity.status === "unavailable"
          ? "public, max-age=60"
          : "public, max-age=300, s-maxage=300, stale-while-revalidate=60",
      "Content-Security-Policy": "default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    });
    res.type("image/svg+xml").send(badge(activity));
  });
  router.get("/:login", async (req, res) => {
    const result = await read(req, req.params.login);
    const { activity } = result;
    let competition: Profile["competition"] = null;
    if (activity.status === "active" || activity.status === "inactive") {
      const args = { serverKey, user: activity.user.id };
      try {
        competition = await db.query(api.runs.profile, args);
      } catch {
        console.warn("Competition history unavailable");
      }
    }
    res.json({ ...result, competition } satisfies Profile);
  });
  return router;
}

export function profileReader(db: ConvexHttpClient, serverKey: string) {
  const {
    TURNSTILE_SECRET_KEY: secret,
    TURNSTILE_SITE_KEY: siteKey,
    APP_ORIGIN,
  } = process.env;
  return async function read(
    req: Request,
    login: string,
    badgeOnly = false,
  ): Promise<Omit<Profile, "competition">> {
    const now = Date.now();
    if (!LOGIN.test(login))
      return {
        activity: {
          status: "missing",
          login,
          checkedAt: now,
          reason: "invalid_login",
        },
      };
    const key = visitor(req, serverKey);
    const cookie = badgeOnly ? undefined : req.signedCookies.lookup;
    const verified = cookie?.visitor === key && cookie.expires > now;
    const authenticated = !!process.env.GITHUB_PUBLIC_READ_TOKEN;
    const claim = await db.mutation(api.profiles.claim, {
      serverKey,
      login,
      visitor: badgeOnly ? "badge" : key,
      verified,
      authenticated,
    });
    const cached: Activity | undefined =
      claim.snapshot && JSON.parse(claim.snapshot);
    const previous =
      cached &&
      (cached.status === "active" || cached.status === "inactive") &&
      cached.checkedAt > now - 60 * minute
        ? cached
        : null;
    const stale = (a: ActivityFound) => ({
      ...a,
      notes: [
        `Live refresh delayed. Showing activity from ${new Date(a.checkedAt).toISOString().slice(11, 16)} UTC.`,
        ...a.notes.filter((note) => !note.startsWith("Live refresh")),
      ],
    });
    const lease = claim.lease;
    if (!lease) {
      if (cached && (!claim.stale || previous))
        return {
          activity:
            claim.stale && previous && !claim.pending
              ? stale(previous)
              : cached,
          pending: claim.pending,
        };
      return {
        activity: {
          status: "unavailable",
          login,
          checkedAt: now,
          reason: "rate_limited",
          retryAt: claim.retryAt ?? null,
        },
        pending: claim.pending,
        challengeKey:
          claim.challenge && secret && APP_ORIGIN ? siteKey : undefined,
      };
    }
    let showPreview!: (activity: ActivityFound) => void;
    const first = new Promise<ActivityFound>((resolve) => {
      showPreview = resolve;
    });
    const owner = lease;
    let checkpoint: string | undefined;
    async function publish(activity: Activity, ttl: number, preview: boolean) {
      return db.mutation(api.profiles.publish, {
        serverKey,
        ...owner,
        snapshot: JSON.stringify(activity),
        checkpoint,
        ttl,
        preview,
      });
    }
    async function refresh() {
      let capped = false;
      const result = await publicActivity(login, now, {
        onCap: () => {
          capped = true;
        },
        protectCore: async (until) => {
          await db.mutation(api.profiles.protectCore, { serverKey, until });
        },
        resume: claim.checkpoint
          ? JSON.parse(
              gunzipSync(Buffer.from(claim.checkpoint, "base64"), {
                maxOutputLength: 16000000,
              }).toString(),
            )
          : undefined,
        save: (state) => {
          const json = JSON.stringify(state);
          if (Buffer.byteLength(json) > 16000000) return;
          const compressed = gzipSync(json).toString("base64");
          if (compressed.length < 700000) checkpoint = compressed;
        },
        reserveSearch: (user) =>
          db.mutation(api.profiles.reserveSearch, {
            serverKey,
            user,
            visitor: key,
            verified,
            authenticated,
          }),
        preview: async (activity) => {
          if (previous) return;
          await publish(activity, minute, true);
          showPreview(activity);
        },
      });
      const found =
        result.status === "active" || result.status === "inactive"
          ? result
          : null;
      const fallback =
        previous &&
        (result.status === "unavailable" ||
          (found &&
            previous.user.id === found.user.id &&
            found.partial &&
            (!previous.partial ||
              previous.coverage.some((old) => {
                const current = found.coverage.find(
                  (c) => c.source === old.source,
                )!;
                return (
                  !current.complete && (old.complete || current.read < old.read)
                );
              }))));
      const activity = fallback && previous ? stale(previous) : result;
      const ttl = capped
        ? 10 * minute
        : fallback || !found || found.partial
          ? minute
          : found.status === "inactive"
            ? 30 * minute
            : 10 * minute;
      const saved = await publish(activity, ttl, false);
      if (
        saved &&
        found?.coverage.some((c) => c.source === "issues" && c.complete)
      ) {
        await db
          .mutation(api.runs.publicScore, {
            serverKey,
            user: found.user.id,
            checked: found.checkedAt,
            village: {
              partial: found.partial,
              weather: found.health.stage,
              days: found.totals.activeDays,
              repos: found.totals.repos,
              merges: found.totals.merged,
            },
            activeDays: found.calendar.filter((d) => d.opened + d.merged > 0)
              .length,
          })
          .catch(() => console.warn("Could not refresh public rank"));
      }
      return { activity };
    }
    const finished = refresh();
    waitUntil(finished.catch(() => console.warn("Profile refresh failed")));
    if (previous) return { activity: previous, pending: true };
    return Promise.race([
      finished,
      first.then((activity) => ({ activity, pending: true })),
    ]);
  };
}
