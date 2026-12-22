import express from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import cookies from "cookie-parser";
import { randomBytes, createHash, createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { health } from "./health.ts";
import { copy } from "./copy.ts";
import { ConvexHttpClient } from "convex/browser";
import { ConvexError } from "convex/values";
import { api } from "./convex/_generated/api.js";
import { z } from "zod";
import { checkProof, repository, resolveRepo } from "./proof.ts";
import { runApi } from "./runApi.ts";
import { releaseApi } from "./releaseApi.ts";
import { profileApi } from "./profileApi.ts";
import { socialApi } from "./socialApi.ts";
import { capture, events } from "./telemetry.ts";

const serverKey = z.string().min(32).parse(process.env.SERVER_KEY);
const db = new ConvexHttpClient(process.env.VITE_CONVEX_URL!);
const app = express();
app.disable("x-powered-by");
// Only the Vercel edge rewrites forwarded addresses on the hosted app.
if (process.env.VERCEL) app.set("trust proxy", 1);
// The app draws its own error views, so page visits always get it with a status.
const isPage = (req: express.Request) =>
  req.method === "GET" && !/^\/api(\/|$)/.test(req.path);
const sendPage = (res: express.Response, status: number) =>
  res.status(status).sendFile("index.html", { root: "dist" });
app.use(express.static("dist", { index: false }));
app.use(
  rateLimit({
    windowMs: 60_000,
    limit: 240,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (req, res) =>
      isPage(req)
        ? sendPage(res, 429)
        : res
            .status(429)
            .json({ error: "Too many requests. Try again in a minute." }),
  }),
);
app.use(
  "/api",
  cookies(serverKey),
  express.json({ limit: "4kb" }),
  (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method === "POST" && !req.is("application/json"))
      return res.sendStatus(415);
    next();
  },
);

app.use("/api", async (req, res, next) => {
  const proof =
    /^\/runs\/(github(?:\/callback)?|verify|challenge|[^/]+\/post)\/?$/i.test(
      req.path,
    );
  if (
    (!proof && req.method !== "POST") ||
    ["/runs/sync", "/releases/sync"].includes(req.path)
  )
    return next();
  const visitor = createHmac("sha256", serverKey)
    .update(ipKeyGenerator(req.ip ?? "unknown"))
    .digest("hex");
  const retry = await db.mutation(api.profiles.charge, {
    serverKey,
    visitor,
    kind: proof ? "proof" : req.path === "/events" ? "event" : "write",
  });
  if (retry)
    return res
      .set(
        "Retry-After",
        String(Math.max(1, Math.ceil((retry - Date.now()) / 1000))),
      )
      .status(429)
      .json({ error: "Too many requests. Try again in a minute." });
  next();
});
app.post("/api/events", async (req, res) => {
  const event = events.safeParse(req.body);
  if (!event.success) return res.sendStatus(400);
  await capture(event.data.event, event.data.session);
  res.sendStatus(204);
});
app.get("/api/health", async (_req, res) => {
  const { runs, releases } = await db.query(api.sync.health, { serverKey });
  const now = Date.now();
  const checks = {
    runs: now - runs < 5 * 60000,
    releases:
      now -
        (releases || (await db.query(api.launches.checked, { serverKey }))) <
      75 * 60000,
  };
  res.status(checks.runs && checks.releases ? 200 : 503).json(checks);
});
app.use(socialApi(db, serverKey));
app.get("/api/leaderboard", async (_req, res) => {
  const rows = await db.query(api.runs.leaderboard, { serverKey });
  res.set("Cache-Control", "public, max-age=60, s-maxage=300").json(rows);
});
app.use("/api/releases", releaseApi(db, serverKey));
app.use("/api/profiles", profileApi(db, serverKey));
app.use("/api/runs", runApi(db, serverKey));
app.get(
  [
    "/@:login",
    "/privacy",
    "/terms",
    "/support",
    "/leaderboard",
    "/startups",
    "/startups/:id",
    "/solo",
    "/ocean",
    "/island",
    "/runs",
    "/runs/:code",
  ],
  (_req, res) => res.sendFile("index.html", { root: "dist" }),
);

const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const project = z.object({
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().max(140),
  repo: repository,
  days: z.union([z.literal(1), z.literal(3), z.literal(7)]),
});
app.post("/api/projects", async (req, res) => {
  const data = project.strict().safeParse(req.body);
  if (!data.success)
    return res.status(400).json({
      error:
        "Enter a project name and a GitHub repository in owner/repo format.",
    });
  const source = await resolveRepo(data.data.repo);
  if ("error" in source) return res.status(422).json(source);
  const token = randomBytes(32).toString("hex");
  const slug = await db.mutation(api.projects.create, {
    ...data.data,
    ...source,
    owner: source.repo.split("/")[0],
    tokenHash: hash(token),
    serverKey,
  });
  const options = {
    signed: true,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: true,
    maxAge: 31536000000,
  };
  res.cookie(`edit-${slug}`, token, {
    ...options,
    path: `/api/projects/${slug}`,
  });
  res.json({ slug });
});
app.get("/api/projects/:slug", async (req, res) => {
  const { slug } = req.params;
  const current = await db.query(api.projects.get, { slug });
  if (!current) return res.status(404).json({ error: "Project not found." });
  res.json({
    ...current,
    canEdit: !!req.signedCookies[`edit-${slug}`],
    now: Date.now(),
  });
});
app.post("/api/projects/:slug/:action", async (req, res) => {
  const { slug, action } = req.params;
  const token = req.signedCookies[`edit-${slug}`];
  if (!token)
    return res
      .status(403)
      .json({ error: "Open this page in the browser that created it." });
  const auth = { slug, tokenHash: hash(token), serverKey };
  if (action === "ship") {
    const p = await db.query(api.projects.get, { slug });
    if (!p) return res.sendStatus(404);
    const source = await resolveRepo(p.repo, p.repoId);
    if ("error" in source) return res.status(422).json(source);
    const expectedLast = p.ships[0]?.at ?? p.createdAt;
    const proof = await checkProof({
      repo: source.repo,
      url: typeof req.body?.url === "string" ? req.body.url : "",
      since: expectedLast,
    });
    if ("error" in proof) return res.status(422).json(proof);
    await db.mutation(api.projects.ship, {
      ...auth,
      ...proof,
      expectedLast,
      canonicalRepo: source.repo,
    });
  } else return res.sendStatus(404);
  res.json({ slug });
});
app.get("/p/:slug", async (req, res) => {
  const p = await db.query(api.projects.get, { slug: req.params.slug });
  if (!p) return sendPage(res, 404);
  const { stage } = health(p.ships[0]?.at ?? p.createdAt, p.days, Date.now());
  const status = [copy.healthy, copy.late, copy.critical, copy.dead][stage];
  const name = p.name
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
  const title = `${name} · ${status} · Ship or Die`;
  const page = await readFile("dist/index.html", "utf8");
  res.send(
    page.replace(
      "<title>Ship or Die</title>",
      () =>
        `<title>${title}</title><meta property="og:title" content="${title}"><meta property="og:description" content="${p.repo} · ${p.ships.length} updates"><meta property="og:image" content="https://${req.hostname.replace(/[^a-z0-9.-]/gi, "")}/island-${stage}.png">`,
    ),
  );
});
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found." }));
app.get("/{*rest}", (_req, res) => sendPage(res, 404));
const handleError: express.ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);
  // A malformed address is a page that doesn't exist.
  if (error.status === 400 && isPage(req)) return sendPage(res, 404);
  if (error.status === 400 || error.status === 413)
    return res
      .status(error.status)
      .json({ error: "Invalid or oversized request." });
  if (error instanceof ConvexError && !isPage(req))
    return res.status(400).json({ error: error.data.message });
  console.error(
    "Unexpected application failure",
    error instanceof Error ? error.name : "Unknown",
  );
  if (isPage(req)) return sendPage(res, 503);
  res
    .status(503)
    .json({ error: "Could not complete the request. Please try again." });
};
app.use(handleError);
export default app;
if (!process.env.VERCEL) app.listen(Number(process.env.PORT || 4173));
