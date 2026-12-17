import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { createHash, randomBytes } from "node:crypto";
import { ConvexClient, type ConvexHttpClient } from "convex/browser";
import { z } from "zod";
import { api } from "./convex/_generated/api.js";
import type { Id } from "./convex/_generated/dataModel.js";
import { verifyGist, verifyPull, RaceProofError } from "./githubRace.ts";
import { standings, type Player } from "./standings.ts";
import { syncSignature } from "./syncAuth.ts";
import {
  configured,
  authenticate,
  authorization,
  fingerprint,
  tracker,
} from "./tracking.ts";

const rules = z.strictObject({
  name: z.string().trim().min(1).max(50),
  days: z.union([z.literal(7), z.literal(14), z.literal(30)]),
  capacity: z.union([z.literal(2), z.literal(8)]),
  minimum: z.int().min(0).max(100000),
  mode: z.enum(["survival", "race"]),
});
function setRunCookie(
  res: Response,
  name: "github" | "oauth" | "challenge",
  data: Record<string, unknown>,
  maxAge: number,
) {
  res.cookie(
    name,
    { ...data, expires: Date.now() + maxAge },
    {
      path: "/api/runs",
      signed: true,
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      maxAge,
    },
  );
}
function identity(req: Request): Player | null {
  const session = req.signedCookies.github;
  return session && session.expires > Date.now() && session.kind === "github"
    ? session.player
    : null;
}
function signIn(res: Response, player: Player, session?: Id<"links">) {
  setRunCookie(
    res,
    "github",
    { kind: "github", player, oauth: !!session, session },
    30 * 86400000,
  );
  return player;
}
const challenge = (nonce: string) =>
  `ship-or-die:${createHash("sha256").update(nonce).digest("hex")}`;
export function runApi(db: ConvexHttpClient, serverKey: string) {
  const router = Router();
  const proofLimit = rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many GitHub checks. Try again in a minute." },
  });
  const sync = tracker(db, serverKey);
  router.post("/sync", async (req, res) => {
    const timestamp = req.body?.timestamp;
    if (
      !Number.isSafeInteger(timestamp) ||
      Math.abs(Date.now() - timestamp) > 30000 ||
      req.get("authorization") !==
        `Bearer ${await syncSignature(serverKey, timestamp)}`
    )
      return res.sendStatus(403);
    const { active, successful } = await sync();
    res.sendStatus(active && !successful ? 503 : 204);
  });
  if (configured() && !process.env.VERCEL) {
    const poll = () =>
      void sync().catch(() =>
        console.warn("Unable to sync active runs. Retrying next cycle."),
      );
    poll();
    setInterval(poll, 20000).unref();
  }
  router.get("/github", proofLimit, (req, res) => {
    if (!configured())
      return res.status(503).send("GitHub sign-in is not configured.");
    const { state, verifier, url } = authorization();
    const back =
      typeof req.query.back === "string" &&
      /^\/(?:runs(?:\/[a-f\d-]+)?|ocean|@[a-zA-Z\d-]{1,39})$/.test(
        req.query.back,
      )
        ? req.query.back
        : "/island";
    setRunCookie(res, "oauth", { state, verifier, back }, 600000);
    res.redirect(url);
  });
  router.get("/github/callback", proofLimit, async (req, res) => {
    const session = req.signedCookies.oauth;
    res.set("Referrer-Policy", "no-referrer");
    res.clearCookie("oauth", { path: "/api/runs" });
    const failed = `${session?.back || "/island"}?login=failed`;
    if (
      !configured() ||
      !session?.state ||
      session.state !== req.query.state ||
      session.expires <= Date.now() ||
      typeof req.query.code !== "string"
    )
      return res.redirect(failed);
    try {
      const { player, grant } = await authenticate(
        serverKey,
        req.query.code,
        session.verifier,
      );
      const linkId = await db.mutation(api.runs.connect, {
        user: player.id,
        login: player.login,
        grant,
        serverKey,
      });
      signIn(res, player, linkId);
      res.redirect(session.back + "?login=ok");
    } catch {
      res.redirect(failed);
    }
  });
  router.use(async (req, res, next) => {
    const user = identity(req);
    const cookie = req.signedCookies.github;
    if (
      user &&
      ((cookie.oauth ? !cookie.session : configured()) ||
        !(await db.query(api.runs.sessionValid, {
          serverKey,
          user: user.id,
          session: cookie.session ?? null,
        })))
    ) {
      delete req.signedCookies.github;
      res.clearCookie("github", { path: "/api/runs" });
    }
    next();
  });
  router.get("/me", async (req, res) => {
    const user = identity(req);
    const account = user
      ? await db.query(api.runs.account, {
          user: user.id,
          serverKey,
          session: req.signedCookies.github.session ?? null,
        })
      : null;
    res.json({
      user,
      account,
      oauth: configured(),
      authorized: !!user && !!req.signedCookies.github.oauth,
    });
  });
  router.get("/friends", async (req, res) => {
    const user = identity(req);
    const target = z.coerce
      .number()
      .int()
      .positive()
      .safeParse(req.query.target).data;
    const social =
      user && req.signedCookies.github.oauth
        ? await db.query(api.runs.friends, {
            serverKey,
            session: req.signedCookies.github.session,
            user: user.id,
            target,
            asOf: Date.now(),
          })
        : null;
    if (!target && social?.people.some((p) => p.status === "friend"))
      await db.mutation(api.runs.watchOcean, { serverKey, user: social.me.id });
    res.json({ social, oauth: configured() });
  });
  router.post("/friends", async (req, res) => {
    const user = identity(req);
    if (!user || !req.signedCookies.github.oauth)
      return res.status(401).json({ error: "Sign in with GitHub first." });
    const input = z
      .strictObject({
        actor: z.int().positive(),
        other: z.int().positive(),
        action: z.enum([
          "request",
          "accept",
          "decline",
          "cancel",
          "remove",
          "block",
          "unblock",
        ]),
      })
      .safeParse(req.body);
    if (!input.success || input.data.actor !== user.id)
      return res
        .status(400)
        .json({ error: "Check your account and refresh the page." });
    const { other, action } = input.data;
    await db.mutation(api.runs.friendship, {
      serverKey,
      session: req.signedCookies.github.session,
      user: user.id,
      other,
      action,
    });
    res.json({});
  });
  router.post("/settings", async (req, res) => {
    const user = identity(req);
    if (!user) return res.status(401).json({ error: "Sign in first." });
    if (!req.signedCookies.github.oauth)
      return res
        .status(403)
        .json({ error: "Sign in with the GitHub App first." });
    if (req.body?.actor !== user.id)
      return res
        .status(400)
        .json({ error: "Check your account and refresh the page." });
    const action = req.body.action;
    const session = req.signedCookies.github.session;
    if (action === "customize") {
      const paint = z.literal([0, 1, 2, 3, 4, 5, 6, 7]);
      const input = z
        .object({
          season: paint,
          roof: paint,
          flag: paint,
          sky: paint.optional(),
          sea: paint.optional(),
          horizon: paint.optional(),
          cliff: paint.optional(),
          path: paint.optional(),
          wall: paint.optional(),
          light: paint.optional(),
          sail: paint.optional(),
          hull: paint.optional(),
          grove: paint.optional(),
          garden: paint.optional(),
          pet: paint.optional(),
          aircraft: paint.optional(),
          particles: paint.optional(),
          ridge: paint.optional(),
          beach: paint.optional(),
          foam: paint.optional(),
          tide: paint.optional(),
          fish: paint.optional(),
          coral: paint.optional(),
          float: paint.optional(),
          tower: paint.optional(),
          cargo: paint.optional(),
          bunting: paint.optional(),
          lanterns: z.boolean().optional(),
          palms: z.boolean().optional(),
          statue: z.boolean().optional(),
          dock: z.boolean().optional(),
          buoy: z.boolean().optional(),
          kite: z.boolean().optional(),
          galleon: z.boolean().optional(),
        })
        .safeParse(req.body.appearance);
      if (!input.success)
        return res.status(400).json({ error: "Invalid island style." });
      await db.mutation(api.runs.customize, {
        user: user.id,
        session,
        serverKey,
        appearance: input.data,
      });
      return res.json({});
    }
    if (action === "sync") return res.json(await sync(user.id));
    if (!["enable", "disable", "disconnect", "delete"].includes(action))
      return res.status(400).json({ error: "Unknown action." });
    await db.mutation(api.runs.settings, {
      user: user.id,
      action,
      session,
      serverKey,
    });
    if (action === "delete" || action === "disconnect") {
      for (const name of ["github", "oauth", "challenge"])
        res.clearCookie(name, { path: "/api/runs" });
    }
    res.json({});
  });
  router.post("/challenge", proofLimit, (_req, res) => {
    if (configured()) return res.sendStatus(403);
    const nonce = randomBytes(32).toString("hex");
    setRunCookie(res, "challenge", { nonce }, 600000);
    res.json({ challenge: challenge(nonce) });
  });
  router.post("/verify", proofLimit, async (req, res) => {
    if (configured()) return res.sendStatus(403);
    const proof = req.signedCookies.challenge;
    if (!proof?.nonce || proof.expires <= Date.now())
      return res
        .status(401)
        .json({ error: "Code expired. Request a new one." });
    const user = await verifyGist(
      String(req.body?.url ?? ""),
      challenge(proof.nonce),
    );
    res.clearCookie("challenge", { path: "/api/runs" });
    if (
      !(await db.query(api.runs.sessionValid, {
        user: user.id,
        serverKey,
        session: null,
      }))
    )
      return res.status(403).json({ error: "Sign in with GitHub instead." });
    res.json({ user: signIn(res, user) });
  });
  router.post("/logout", (_req, res) =>
    res.clearCookie("github", { path: "/api/runs" }).json({}),
  );
  router.post("/", async (req, res) => {
    const data = rules.safeParse(req.body);
    if (!data.success)
      return res
        .status(400)
        .json({ error: "Check your run name, schedule and line minimum." });
    const host = identity(req);
    if (!host) return res.status(401).json({ error: "Connect GitHub first." });
    const code = await db.mutation(api.runs.create, {
      serverKey,
      host,
      session: req.signedCookies.github.session ?? null,
      ...data.data,
    });
    res.json({ code });
  });
  router.get("/:code/live", (req, res) => {
    const ocean = req.params.code === "friends";
    const mine = req.params.code === "mine";
    const user = identity(req);
    if (mine && !user) return res.sendStatus(401);
    const before = z.coerce
      .number()
      .positive()
      .safeParse(req.query.before).data;
    if (ocean && (!user || !req.signedCookies.github.oauth))
      return res.sendStatus(401);
    res.set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    const live = new ConvexClient(process.env.VITE_CONVEX_URL!);
    // Recheck the current session on each read instead of streaming a private list on an old cookie.
    const unsubscribe =
      mine && user
        ? live.onUpdate(
            api.runs.mine,
            {
              serverKey,
              user: user.id,
              session: req.signedCookies.github.session ?? null,
              before,
              asOf: Date.now(),
            },
            (data) => {
              if (!res.writableEnded && !res.destroyed && identity(req))
                res.write(
                  `data: ${JSON.stringify({ ...data, user: user.id, origin: process.env.APP_ORIGIN })}\n\n`,
                );
            },
            () => res.end(),
          )
        : ocean && user
          ? live.onUpdate(
              api.runs.friends,
              {
                serverKey,
                user: user.id,
                session: req.signedCookies.github.session,
              },
              () => {
                if (!res.writableEnded && !res.destroyed)
                  res.write("data: changed\n\n");
              },
              () => res.end(),
            )
          : live.onUpdate(
              api.runs.get,
              { serverKey, code: req.params.code },
              (run) => {
                if (res.writableEnded || res.destroyed) return;
                const viewer = identity(req);
                res.write(
                  `data: ${JSON.stringify({ run, viewer, origin: process.env.APP_ORIGIN, now: Date.now() })}\n\n`,
                );
              },
              () => res.end(),
            );
    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) res.write(": keepalive\n\n");
    }, 15000);
    const expiry =
      process.env.VERCEL || mine
        ? setTimeout(() => res.end("event: renew\ndata: {}\n\n"), 50000)
        : undefined;
    res.on("close", () => {
      clearTimeout(expiry);
      clearInterval(heartbeat);
      unsubscribe();
      void live.close();
    });
  });
  router.post("/:code/:action", proofLimit, async (req, res) => {
    const { code, action } = req.params;
    const run = await db.query(api.runs.get, { serverKey, code });
    if (!run) return res.status(404).json({ error: "Run not found." });
    const player = identity(req);
    if (!player)
      return res.status(401).json({ error: "Sign in or join this run first." });
    const session = req.signedCookies.github.session ?? null;
    const args = { serverKey, code, user: player.id, session };
    if (action === "join")
      await db.mutation(api.runs.join, {
        serverKey,
        code,
        player,
        session,
      });
    else if (action === "start") await db.mutation(api.runs.start, args);
    else if (action === "post") {
      if (!run.players.some((p) => p.id === player.id) || !run.start)
        return res.status(403).json({ error: "Join a running contest first." });
      const current = standings(
        { ...run, start: run.start },
        run.events,
        Date.now(),
      );
      if (
        current.finished ||
        current.rows.find((r) => r.id === player.id)?.outOn
      )
        return res
          .status(400)
          .json({ error: "Scoring has closed for your island." });
      const proof = await verifyPull(String(req.body?.url ?? ""));
      await db.mutation(api.runs.record, {
        ...args,
        proof,
        fingerprint: fingerprint(serverKey, proof.id),
      });
    } else return res.status(400).json({ error: "Action not available." });
    res.json({});
  });
  router.use(
    (
      error: unknown,
      _req: Request,
      res: Response,
      next: (err: unknown) => void,
    ) => {
      if (error instanceof RaceProofError)
        return res.status(422).json({ error: error.message });
      next(error);
    },
  );
  return router;
}
