import { readFile } from "node:fs/promises";
import { Router, type Response } from "express";
import escape from "escape-html";
import type { ConvexHttpClient } from "convex/browser";
import { api } from "./convex/_generated/api.js";
import { profileReader } from "./profileApi.ts";
import { LOGIN } from "./publicActivity.ts";
import { growth, type Village } from "./seascape.ts";

type Card = {
  title: string;
  description: string;
  caption: string;
  page: string;
  image: string;
  village?: Village;
};

const home: Card = {
  title: "Ship or Die",
  description:
    "Replay 90 days of public GitHub activity on your pixel island and race friends to merge pull requests.",
  caption: "Your last 90 days on GitHub, in pixels",
  page: "/",
  image: "/api/og.png",
};

function socialHtml(template: string, card: Card, origin: string) {
  const title = escape(card.title + (card === home ? "" : " · Ship or Die"));
  const description = escape(card.description);
  const image = escape(origin + card.image);
  const url = escape(origin + card.page);
  return template.replace(/<meta\s+name="description"[^>]*>/, "").replace(
    "<title>Ship or Die</title>",
    () => `<title>${title}</title>
    <meta name="description" content="${description}">
    <link rel="canonical" href="${url}">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="Ship or Die">
    <meta property="og:url" content="${url}">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="${image}">
    <meta property="og:image:type" content="image/png">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="${title} — ${description}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${description}">
    <meta name="twitter:image" content="${image}">`,
  );
}

export function socialApi(db: ConvexHttpClient, serverKey: string) {
  const router = Router();
  const read = profileReader(db, serverKey);
  const origin =
    process.env.APP_ORIGIN ||
    (process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "https://ship-or-die.pcstyle.dev");

  async function send(res: Response, card: Card, png: boolean, cache = true) {
    res.set(
      "Cache-Control",
      // Browsers must revalidate pages: a cached one names a bundle the next deploy deletes.
      cache
        ? png
          ? "public, max-age=60, s-maxage=300, stale-while-revalidate=60"
          : "public, max-age=0, s-maxage=300"
        : "no-store",
    );
    res.set("X-Content-Type-Options", "nosniff");
    if (png) {
      const { socialImage } = await import("./socialImage.ts");
      return res
        .type("image/png")
        .send(await socialImage(card.title, card.caption, card.village));
    }
    const template = await readFile("dist/index.html", "utf8");
    return res.type("html").send(socialHtml(template, card, origin));
  }

  router.get(["/", home.image], (req, res) =>
    send(res, home, req.path.endsWith(".png")),
  );

  router.get<{ login: string }>(
    ["/@:login", "/api/profiles/:login/island.png"],
    async (req, res) => {
      const { login } = req.params;
      const png = req.path.startsWith("/api/");
      if (!LOGIN.test(login))
        return png ? res.sendStatus(404) : send(res, home, false, false);
      const card: Card = {
        page: `/@${login}`,
        image: `/api/profiles/${login}/island.png`,
        title: `@${login}’s island`,
        description: `Explore @${login}’s public GitHub activity on Ship or Die.`,
        caption: "Ship or Die · Public activity unavailable",
      };
      // Never delay the initial HTML response for GitHub. Linked embeds share the badge budget.
      const result = await read(req, login, png ? "badge" : "preview").catch(
        () => null,
      );
      const a = result?.activity;
      if (!a || (a.status !== "active" && a.status !== "inactive")) {
        if (png && a?.status === "missing") return res.sendStatus(404);
        card.village = { seed: 0, growth: 0, buildings: [], weather: null };
        return send(res, card, png, false);
      }
      const { activeDays, merged } = a.totals;
      const state = ["Alive", "Fading", "Dying", "Dead", "Health unknown"][
        a.health.stage ?? 4
      ];
      const stats = `${activeDays} active ${activeDays === 1 ? "day" : "days"} · ${merged} merged ${merged === 1 ? "PR" : "PRs"}${a.partial ? " · Partial history" : ""}`;
      card.title = `@${a.user.login} · ${state}`;
      card.description = `${stats} in the last 90 days on public GitHub.`;
      card.caption = `Ship or Die · ${stats}`;
      if (png) {
        const profile = await db
          .query(api.runs.profile, { serverKey, user: a.user.id })
          .catch(() => null);
        const buildings = (a.landmarks ?? []).map((_, i) => i);
        card.village = {
          seed: a.user.id,
          growth: growth(activeDays, merged, buildings.length),
          buildings,
          weather: a.health.stage,
          appearance: profile?.appearance ?? undefined,
        };
      }
      return send(res, card, png, !result?.pending);
    },
  );

  const runs: Card = {
    page: "/runs",
    image: "/api/runs/og.png",
    title: "Race your friends",
    description:
      "Start a GitHub race or survival run. Merge pull requests to keep your island alive.",
    caption: "Ship or Die · GitHub PR races",
  };
  router.get([runs.page, runs.image], (req, res) =>
    send(res, runs, req.path.endsWith(".png")),
  );
  router.get<{ code: string }>(
    ["/runs/:code", "/api/runs/:code/og.png"],
    async (req, res) => {
      const { code } = req.params;
      const png = req.path.startsWith("/api/");
      const run = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(code)
        ? await db.query(api.runs.get, { serverKey, code }).catch(() => null)
        : null;
      if (!run)
        return png ? res.sendStatus(404) : send(res, runs, false, false);
      // Only describe the shared lobby, never participants, events or private scores.
      const count = run.players.length;
      const caption = `${run.days}-day ${run.mode} · ${count} ${count === 1 ? "player" : "players"}`;
      return send(
        res,
        {
          page: `/runs/${code}`,
          image: `/api/runs/${code}/og.png`,
          title: run.name,
          description: `${caption} on Ship or Die. ${run.start === null ? "Join before the run starts." : "See the standings."}`,
          caption: `Ship or Die · ${caption}`,
        },
        png,
      );
    },
  );
  return router;
}
