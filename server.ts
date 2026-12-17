import express from "express";
import { rateLimit } from "express-rate-limit";
import cookies from "cookie-parser";
import { randomBytes, createHash } from "node:crypto";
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

const serverKey = z.string().min(32).parse(process.env.SERVER_KEY);
const db = new ConvexHttpClient(process.env.VITE_CONVEX_URL!);
const app = express();
// Only the Vercel edge rewrites forwarded addresses on the hosted app.
if (process.env.VERCEL) app.set("trust proxy", 1);
app.use(
  rateLimit({
    windowMs: 60_000,
    limit: 240,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many requests. Try again in a minute." },
  }),
);
app.use(express.static("dist"));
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

app.use("/api/releases", releaseApi(db, serverKey));
app.use("/api/profiles", profileApi(db, serverKey));
app.use("/api/runs", runApi(db, serverKey));
app.get(
  [
    "/@:login",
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
  if (!p) return res.status(404).sendFile("index.html", { root: "dist" });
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
app.get("/p{/*rest}", (_req, res) =>
  res.status(404).sendFile("index.html", { root: "dist" }),
);
const handleError: express.ErrorRequestHandler = (error, _req, res, _next) => {
  if (error.status === 400 || error.status === 413)
    return res
      .status(error.status)
      .json({ error: "Invalid or oversized request." });
  if (error instanceof ConvexError)
    return res.status(400).json({ error: error.data.message });
  res
    .status(503)
    .json({ error: "Could not complete the request. Please try again." });
};
app.use(handleError);
export default app;
if (!process.env.VERCEL) app.listen(Number(process.env.PORT || 4173));
