// Finds official changelog feeds for curated vendor domains and audits them
// with the same rules the board applies when it fetches a feed.
// Usage: node discoverFeeds.ts [--only id,id] [--out startupCandidates.ts]
import { writeFileSync } from "node:fs";
import { parseFeed, type Item } from "./releases.ts";
import startupData from "./startupData.ts";

type Category = "infra" | "database" | "hosting" | "observability" | "devtools";
export type Vendor = {
  id: string;
  name: string;
  site: string;
  /** Registrable domain: the site and every feed and entry link must stay on it or its subdomains. */
  domain: string;
  category: Category;
};

// Developer infrastructure vendors only: no AI assistants, design or productivity apps.
// prettier-ignore
export const vendors: Vendor[] = [
  ["netlify", "Netlify", "https://www.netlify.com", "netlify.com", "hosting"],
  ["render", "Render", "https://render.com", "render.com", "hosting"],
  ["fly", "Fly.io", "https://fly.io", "fly.io", "hosting"],
  ["koyeb", "Koyeb", "https://www.koyeb.com", "koyeb.com", "hosting"],
  ["northflank", "Northflank", "https://northflank.com", "northflank.com", "hosting"],
  ["deno", "Deno", "https://deno.com", "deno.com", "hosting"],
  ["tailscale", "Tailscale", "https://tailscale.com", "tailscale.com", "infra"],
  ["depot", "Depot", "https://depot.dev", "depot.dev", "infra"],
  ["buildkite", "Buildkite", "https://buildkite.com", "buildkite.com", "infra"],
  ["circleci", "CircleCI", "https://circleci.com", "circleci.com", "infra"],
  ["temporal", "Temporal", "https://temporal.io", "temporal.io", "infra"],
  ["inngest", "Inngest", "https://www.inngest.com", "inngest.com", "infra"],
  ["trigger", "Trigger.dev", "https://trigger.dev", "trigger.dev", "infra"],
  ["upstash", "Upstash", "https://upstash.com", "upstash.com", "database"],
  ["neon", "Neon", "https://neon.com", "neon.com", "database"],
  ["planetscale", "PlanetScale", "https://planetscale.com", "planetscale.com", "database"],
  ["turso", "Turso", "https://turso.tech", "turso.tech", "database"],
  ["prisma", "Prisma", "https://www.prisma.io", "prisma.io", "database"],
  ["xata", "Xata", "https://xata.io", "xata.io", "database"],
  ["tinybird", "Tinybird", "https://www.tinybird.co", "tinybird.co", "database"],
  ["clickhouse", "ClickHouse", "https://clickhouse.com", "clickhouse.com", "database"],
  ["electric", "ElectricSQL", "https://electric-sql.com", "electric-sql.com", "database"],
  ["posthog", "PostHog", "https://posthog.com", "posthog.com", "observability"],
  ["betterstack", "Better Stack", "https://betterstack.com", "betterstack.com", "observability"],
  ["sentry", "Sentry", "https://sentry.io", "sentry.io", "observability"],
  ["axiom", "Axiom", "https://axiom.co", "axiom.co", "observability"],
  ["honeycomb", "Honeycomb", "https://www.honeycomb.io", "honeycomb.io", "observability"],
  ["grafana", "Grafana Labs", "https://grafana.com", "grafana.com", "observability"],
  ["checkly", "Checkly", "https://www.checklyhq.com", "checklyhq.com", "observability"],
  ["dash0", "Dash0", "https://www.dash0.com", "dash0.com", "observability"],
  ["statsig", "Statsig", "https://www.statsig.com", "statsig.com", "observability"],
  ["launchdarkly", "LaunchDarkly", "https://launchdarkly.com", "launchdarkly.com", "devtools"],
  ["datocms", "DatoCMS", "https://www.datocms.com", "datocms.com", "devtools"],
  ["sanity", "Sanity", "https://www.sanity.io", "sanity.io", "devtools"],
  ["clerk", "Clerk", "https://clerk.com", "clerk.com", "devtools"],
  ["workos", "WorkOS", "https://workos.com", "workos.com", "devtools"],
  ["graphite", "Graphite", "https://graphite.dev", "graphite.dev", "devtools"],
  ["liveblocks", "Liveblocks", "https://liveblocks.io", "liveblocks.io", "devtools"],
  ["expo", "Expo", "https://expo.dev", "expo.dev", "devtools"],
  ["mux", "Mux", "https://www.mux.com", "mux.com", "devtools"],
  ["knock", "Knock", "https://knock.app", "knock.app", "devtools"],
  ["unkey", "Unkey", "https://www.unkey.com", "unkey.com", "devtools"],
  ["infisical", "Infisical", "https://infisical.com", "infisical.com", "devtools"],
  ["doppler", "Doppler", "https://www.doppler.com", "doppler.com", "devtools"],
  ["hookdeck", "Hookdeck", "https://hookdeck.com", "hookdeck.com", "devtools"],
  ["bun", "Bun", "https://bun.sh", "bun.sh", "devtools"],
  ["chromatic", "Chromatic", "https://www.chromatic.com", "chromatic.com", "devtools"],
  ["postman", "Postman", "https://www.postman.com", "postman.com", "devtools"],
  ["zuplo", "Zuplo", "https://zuplo.com", "zuplo.com", "devtools"],
  ["speakeasy", "Speakeasy", "https://www.speakeasy.com", "speakeasy.com", "devtools"],
].map(([id, name, site, domain, category]) => ({
  id,
  name,
  site,
  domain,
  category: category as Category,
}));

const day = 86400000;
const week = 7 * day;
const limit = 5_000_000;
const timeout = 4000;
const pages = [
  "/",
  "/changelog",
  "/docs/changelog",
  "/product-changelog",
  "/whats-new/",
];
const guesses = [
  "/changelog/rss.xml",
  "/changelog/feed.xml",
  "/changelog/atom.xml",
  "/changelog/index.xml",
  "/changelog/rss",
  "/changelog/feed",
  "/changelog.rss",
  "/changelog.xml",
  "/changelog/rss/index.xml",
  "/docs/changelog/rss.xml",
  "/product-changelog.xml",
];

export function onDomain(value: string, domain: string) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      (url.hostname === domain || url.hostname.endsWith(`.${domain}`))
    );
  } catch {
    return false;
  }
}

type Fetch = typeof fetch;
type Page = { url: string; status: number; text: string; ms: number };

/** GETs a page, following at most three https redirects that stay on the vendor's domain. */
export async function safeFetch(
  start: string,
  domain: string,
  get: Fetch = fetch,
  accept = "text/html",
): Promise<Page | { url: string; error: string }> {
  let url = start;
  const began = Date.now();
  for (let hop = 0; hop <= 3; hop++) {
    if (!onDomain(url, domain)) return { url, error: `off-domain URL ${url}` };
    let response: Response;
    try {
      response = await get(url, {
        headers: { "User-Agent": "Ship-or-Die", Accept: accept },
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
      });
    } catch (e) {
      return { url, error: `fetch failed: ${(e as Error).message}` };
    }
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      url = new URL(location, url).href;
      continue;
    }
    if (Number(response.headers.get("content-length")) > limit)
      return { url, error: "larger than 5 MB" };
    const text = await response.text();
    return { url, status: response.status, text, ms: Date.now() - began };
  }
  return { url, error: "too many redirects" };
}

function attr(tag: string, name: string) {
  const m = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`,
    "i",
  ).exec(tag);
  return (m?.[1] ?? m?.[2] ?? m?.[3])?.replace(/&amp;/g, "&");
}

/** RSS and Atom links a page advertises, resolved and kept only when they stay on the vendor's domain. */
export function feedLinks(html: string, base: string, domain: string) {
  const found = new Set<string>();
  const add = (href?: string) => {
    if (!href) return;
    try {
      const url = new URL(href, base).href;
      if (onDomain(url, domain)) found.add(url);
    } catch {}
  };
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi))
    if (
      /\b(alternate|feed)\b/i.test(attr(tag, "rel") ?? "") &&
      /application\/(rss|atom)\+xml/i.test(attr(tag, "type") ?? "")
    )
      add(attr(tag, "href"));
  for (const [tag] of html.matchAll(/<a\b[^>]*>/gi)) {
    const href = attr(tag, "href");
    if (
      href &&
      /(\.rss|\.atom|\/(rss|atom|feed)(\.xml)?|rss\.xml)\/?$/i.test(href)
    )
      add(href);
  }
  return [...found];
}

export type Audit = {
  url: string;
  channel: "changelog" | "blog";
  title: string;
  ms: number;
  hosts: string[];
  entries: number;
  parsed: number;
  latest: string | null;
  oldest: string | null;
  last4: number;
  last12: number;
  activeWeeks: number;
  excerptShare: number;
  digests: number;
  releaseNotes: number;
  boilerplate: number;
  modelListings: number;
  future: number;
  samples: { at: string; title: string; excerpt: string }[];
  reasons: string[];
  notes: string[];
};

function feedTitle(block: string) {
  return (raw(block, "title") ?? "").replace(/<[^<>]*>|[<>]/g, " ").trim();
}
function raw(block: string, name: string) {
  return new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`)
    .exec(block)?.[1]
    ?.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

/** Measures a feed against the board's rules; any reason rejects it. */
export function evaluate(
  xml: string,
  url: string,
  domain: string,
  ms: number,
  now: number,
): Audit {
  const blocks = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/g)].map(
    ([b]) => b,
  );
  const hosts = new Set<string>([new URL(url).hostname]);
  for (const b of blocks) {
    const links = [
      raw(b, "link"),
      ...[...b.matchAll(/<link\b[^>]*\bhref=["']([^"']+)["']/g)].map(
        (m) => m[1],
      ),
    ];
    for (const l of links)
      if (l && onDomain(l.replace(/&amp;/g, "&"), domain))
        hosts.add(new URL(l.replace(/&amp;/g, "&")).hostname);
  }
  const items: Item[] = parseFeed(xml, [...hosts]);
  // parseFeed splits Railway and Linear digests; other feeds yield one item per entry.
  const dates = items.map((i) => i.at);
  const window = items.filter((i) => i.at > now - 12 * week && i.at <= now);
  const weeks = new Set(window.map((i) => Math.floor((now - i.at) / week)));
  // Article sections ("How it works", "Get started") are not bundles. Digest
  // titles and version release notes with bullet lists in the window are.
  let digests = 0;
  let releaseNotes = 0;
  let recent = 0;
  for (const b of blocks) {
    const at = Date.parse(
      raw(b, "pubDate") ??
        raw(b, "published") ??
        raw(b, "dc:date") ??
        raw(b, "updated") ??
        "",
    );
    if (!(at > now - 12 * week && at <= now)) continue;
    recent++;
    const name = feedTitle(b);
    const body =
      raw(b, "content:encoded") ??
      raw(b, "content") ??
      raw(b, "description") ??
      "";
    if (
      /\band more\b|what.?s new in|\broundup\b|\bdigest\b|\bweekly\b|\bmonthly\b/i.test(
        name,
      ) ||
      (name.match(/,/g)?.length ?? 0) >= 2
    )
      digests++;
    else if (
      /\bv?\d+\.\d+(\.\d+)?\b/.test(name) &&
      (body.match(/<li\b|^\s*[-*•] /gim)?.length ?? 0) >= 3
    )
      releaseNotes++;
  }
  const shape = (s: string) => s.toLowerCase().replace(/\d+/g, "#");
  const repeats = new Map<string, number>();
  for (const i of window)
    if (i.excerpt)
      repeats.set(shape(i.excerpt), (repeats.get(shape(i.excerpt)) ?? 0) + 1);
  const boilerplate = window.filter(
    (i) => i.excerpt && (repeats.get(shape(i.excerpt)) ?? 0) >= 3,
  ).length;
  const truncated = window.filter((i) =>
    /(\.\.\.|…)$/.test(i.excerpt ?? ""),
  ).length;
  const title = feedTitle(xml.replace(/<(item|entry)\b[\s\S]*?<\/\1>/g, " "));
  const channel =
    /change\s?log|release|what.?s.?new|product.?update|updates/i.test(
      `${new URL(url).pathname} ${title}`,
    )
      ? "changelog"
      : "blog";
  const iso = (t: number) => new Date(t).toISOString();
  const latest = dates.length
    ? Math.max(...dates.filter((d) => d <= now))
    : NaN;
  const oldest = dates.length ? Math.min(...dates) : NaN;
  const excerptShare = window.length
    ? window.filter(
        (i) =>
          (i.excerpt ?? "").length >= 80 &&
          (repeats.get(shape(i.excerpt!)) ?? 0) < 3,
      ).length / window.length
    : 0;
  const reasons: string[] = [];
  const notes: string[] = [];
  if (channel !== "changelog") reasons.push("blog feed, not a changelog");
  if (!items.length) reasons.push("no dated entries on the vendor's domain");
  else {
    if (!(latest > now - 30 * day)) reasons.push("stale: nothing in 30 days");
    if (weeks.size < 3)
      reasons.push(`low volume: ${weeks.size} active weeks of 12`);
    // The board keeps a feed's earliest date across refreshes, so short feeds
    // accumulate history; under two weeks is too little to judge.
    if (oldest > now - 2 * week) reasons.push("history shorter than 2 weeks");
    else if (oldest > now - 12 * week)
      notes.push(
        `feed reaches back only to ${iso(oldest).slice(0, 10)}: the ${oldest > now - 4 * week ? "4- and 12-week boards stay" : "12-week board stays"} partial until refreshes accumulate history`,
      );
    if (excerptShare < 0.5)
      reasons.push(
        `thin excerpts: ${Math.round(excerptShare * 100)}% have 80+ distinct characters`,
      );
  }
  if (boilerplate)
    notes.push(
      `${boilerplate} of ${window.length} excerpts in 12 weeks repeat a template`,
    );
  if (truncated / Math.max(window.length, 1) >= 0.5)
    notes.push(`the feed truncates ${truncated} of ${window.length} excerpts`);
  if (digests / Math.max(recent, 1) >= 0.2)
    notes.push(
      `${digests} of ${recent} entries in 12 weeks are digests or titles listing several changes`,
    );
  if (releaseNotes / Math.max(recent, 1) >= 0.2)
    notes.push(
      `${releaseNotes} of ${recent} entries in 12 weeks are version release notes with bullet lists`,
    );
  if (ms > timeout) reasons.push(`slow: ${ms} ms exceeds the 4 s fetch budget`);
  if (blocks.length && items.length < blocks.length * 0.8)
    notes.push(
      `${blocks.length - items.length} of ${blocks.length} entries dropped by parseFeed`,
    );
  const entities = window.filter((i) =>
    /&[a-z]+;/i.test(`${i.title} ${i.excerpt ?? ""}`),
  ).length;
  if (entities)
    notes.push(
      `${entities} entries in 12 weeks keep HTML entities parseFeed does not decode, such as &rsquo;`,
    );
  const future = items.filter((i) => i.at > now).length;
  if (future) notes.push(`${future} entries dated in the future`);
  const modelListings = window.filter((i) =>
    /\b(model|gpt|claude|gemini|deepseek|llama|qwen|mistral|grok)\b/i.test(
      i.title,
    ),
  ).length;
  if (modelListings)
    notes.push(
      `${modelListings} titles in 12 weeks look like AI model listings`,
    );
  return {
    url,
    channel,
    title,
    ms,
    hosts: [...hosts],
    entries: blocks.length,
    parsed: items.length,
    latest: Number.isFinite(latest) ? iso(latest) : null,
    oldest: Number.isFinite(oldest) ? iso(oldest) : null,
    last4: window.filter((i) => i.at > now - 4 * week).length,
    last12: window.length,
    activeWeeks: weeks.size,
    excerptShare: Math.round(excerptShare * 100) / 100,
    digests,
    releaseNotes,
    boilerplate,
    modelListings,
    future,
    samples: window.slice(0, 3).map((i) => ({
      at: iso(i.at),
      title: i.title,
      excerpt: (i.excerpt ?? "").slice(0, 200),
    })),
    reasons,
    notes,
  };
}

/** Probes a feed exactly as the board does: no redirects, 4 s, 5 MB. */
async function probe(
  url: string,
  get: Fetch,
): Promise<
  { redirect: string } | { error: string } | { text: string; ms: number }
> {
  const began = Date.now();
  try {
    const response = await get(url, {
      headers: {
        "User-Agent": "Ship-or-Die",
        Accept:
          "application/rss+xml, application/atom+xml, application/xml;q=0.9",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400)
      return { redirect: location ? new URL(location, url).href : "" };
    if (!response.ok) return { error: `HTTP ${response.status}` };
    if (Number(response.headers.get("content-length")) > limit)
      return { error: "larger than 5 MB" };
    const text = await response.text();
    if (text.length > limit) return { error: "larger than 5 MB" };
    if (!/<(rss|feed)\b/i.test(text.slice(0, 2000)))
      return { error: "not RSS or Atom" };
    return { text, ms: Date.now() - began };
  } catch (e) {
    return { error: `fetch failed: ${(e as Error).message}` };
  }
}

export type Result = {
  vendor: Vendor;
  feed?: Audit;
  tried: { url: string; outcome: string }[];
};

export async function discover(
  vendor: Vendor,
  now: number,
  get: Fetch = fetch,
) {
  const origin = new URL(vendor.site).origin;
  const queue = new Set<string>();
  for (const path of pages) {
    const page = await safeFetch(origin + path, vendor.domain, get);
    if ("text" in page && page.status === 200)
      feedLinks(page.text, page.url, vendor.domain).forEach((u) =>
        queue.add(u),
      );
  }
  for (const path of guesses) queue.add(origin + path);
  const tried: Result["tried"] = [];
  const audits: Audit[] = [];
  const seen = new Set<string>();
  for (const url of queue) {
    if (seen.has(url)) continue;
    seen.add(url);
    const result = await probe(url, get);
    if ("redirect" in result) {
      // The board refuses redirects, so only a same-domain target can be listed instead.
      const safe = onDomain(result.redirect, vendor.domain);
      tried.push({
        url,
        outcome: result.redirect
          ? `redirects to ${result.redirect}${safe ? "" : " (unsafe)"}`
          : "redirect without a location",
      });
      if (safe) queue.add(result.redirect);
    } else if ("error" in result) {
      tried.push({ url, outcome: result.error });
    } else {
      const audit = evaluate(result.text, url, vendor.domain, result.ms, now);
      tried.push({ url, outcome: audit.reasons.join("; ") || "accepted" });
      audits.push(audit);
    }
  }
  const rank = (a: Audit) => [
    Number(a.channel === "changelog"),
    Number(!a.reasons.length),
    a.activeWeeks,
    a.last12,
  ];
  audits.sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    const i = x.findIndex((v, i) => v !== y[i]);
    return i < 0 ? 0 : y[i] - x[i];
  });
  return { vendor, feed: audits[0], tried } satisfies Result;
}

/** Condenses probe outcomes, such as "11 probed: 9× HTTP 404, 2× redirects off the domain to https://x.dev". */
export function summarize(tried: Result["tried"]) {
  const counts = new Map<string, number>();
  for (const { outcome } of tried) {
    const kind = outcome.endsWith("(unsafe)")
      ? `redirects off the domain to ${new URL(outcome.split(" ")[2]).origin}`
      : outcome.startsWith("redirects")
        ? "redirects on the domain"
        : outcome;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return `${tried.length} probed: ${[...counts].map(([k, n]) => `${n}× ${k}`).join(", ")}`;
}

async function pool<T, R>(items: T[], size: number, run: (t: T) => Promise<R>) {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await run(items[i]);
      }
    }),
  );
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const only = flag("--only")?.split(",");
  const out = flag("--out") ?? "startupCandidates.ts";
  const existing = new Set(startupData.startups.map((s) => s.id));
  const list = vendors.filter(
    (v) => !existing.has(v.id) && (!only || only.includes(v.id)),
  );
  const now = Date.now();
  const results = await pool(list, 6, async (v) => {
    const r = await discover(v, now);
    // A second probe catches feeds that were only slow once.
    if (r.feed && !r.feed.reasons.length) {
      const again = await probe(r.feed.url, fetch);
      if (!("text" in again))
        r.feed.reasons.push(`second fetch failed: ${JSON.stringify(again)}`);
      else if (again.ms > timeout)
        r.feed.reasons.push(`slow: ${again.ms} ms on the second fetch`);
    }
    process.stderr.write(
      `${v.id}: ${r.feed ? `${r.feed.url} ${r.feed.reasons.join("; ") || "accepted"}` : "no feed"}\n`,
    );
    return r;
  });
  const accepted = results.filter((r) => r.feed && !r.feed.reasons.length);
  const capturedAt = new Date(now).toISOString();
  const startups = accepted.map(({ vendor, feed }) => ({
    id: vendor.id,
    name: vendor.name,
    site: vendor.site,
    hosts: feed!.hosts,
    feeds: [{ channel: "changelog" as const, url: feed!.url }],
  }));
  const rejected = results
    .filter((r) => !accepted.includes(r))
    .map(({ vendor, feed, tried }) => ({
      id: vendor.id,
      name: vendor.name,
      site: vendor.site,
      feed: feed?.url ?? null,
      reasons: feed?.reasons ?? [
        `no RSS or Atom feed on the vendor's domain (${summarize(tried)})`,
      ],
    }));
  const audit = accepted.map(({ vendor, feed }) => ({
    id: vendor.id,
    ...feed!,
  }));
  writeFileSync(
    out,
    `// Generated by \`node discoverFeeds.ts\` on ${capturedAt.slice(0, 10)}. Candidates only: not loaded by the board.
export default ${JSON.stringify({ capturedAt, startups }, null, 2)};

/** Measurements behind each accepted feed. */
export const audit = ${JSON.stringify(audit, null, 2)};

/** Curated vendors whose feeds failed the board's rules. */
export const rejected = ${JSON.stringify(rejected, null, 2)};
`,
  );
  process.stderr.write(
    `${accepted.length} accepted, ${rejected.length} rejected -> ${out}\n`,
  );
}

if (import.meta.main) await main();
