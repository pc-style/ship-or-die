import { createHash } from "node:crypto";
import { z } from "zod";
import startupData from "./startupData.ts";
import { githubReleases } from "./githubReleases.ts";
import { productStartups, productParts } from "./productFeeds.ts";
const productHosts = new Set(productStartups.flatMap((s) => s.hosts));
import { impactPolicy, scoreImpact } from "./impact.ts";
import { convexReleases } from "./convexReleases.ts";
import { launchesFor, week, weekIndex } from "./launchWindow.ts";
import {
  admitted,
  fingerprint,
  judge,
  model,
  policy,
  responseSchema,
  type Evidence,
  type Verdict,
} from "./releaseJudge.ts";

export type Channel = "changelog" | "blog" | "x";
export type Source = { channel: Channel; url: string; at: string };
/** The Jev answers behind one admitted or excluded announcement. */
export type Decision = { model: string; shipped: number; listing: number };
export type Launch = {
  points: 1 | 3 | 5 | null;
  id: string;
  startup: string;
  title: string;
  url: string;
  at: string;
  sources: Source[];
};
/** The official text Jev judged for a launch, and its answers. */
export type ShipEvidence = Decision & {
  id: string;
  channel: Channel;
  url: string;
  title: string;
  excerpt: string;
};
/** An official announcement Jev did not admit. Its excerpt is not kept. */
export type Exclusion = Decision & {
  startup: string;
  channel: Channel;
  title: string;
  url: string;
  at: string;
  reason: "unshipped" | "listing";
};
export type Row = {
  points: number | null;
  id: string;
  name: string;
  site: string;
  rank: number | null;
  launches: number;
  activeWeeks: number;
  weeks: number[];
  crossPosted: number;
  medianGap: number | null;
  latest: Launch | null;
  since: string;
  partial: boolean;
  sampled: boolean;
  pendingWeeks: number[];
  live: boolean;
  asOf: string;
};
export type Feed = {
  startup: string;
  channel: Channel;
  url: string;
  live: boolean;
  asOf: string;
  since: string;
};
/** Ranks in one stored daily snapshot of both boards. */
export type RankingRow = {
  window: 4 | 12;
  id: string;
  rank: number | null;
  partial: boolean;
  activeWeeks: number;
  points: number | null;
  launches: number;
};
export type Ranking = {
  day: string;
  checked: number;
  scope: string;
  policy: string;
  impactPolicy: string;
  rows: RankingRow[];
};
export type Rankings = {
  scope: string;
  /** The stored snapshot that movement compares against, if one is comparable. */
  previous: { day: string; checked: string } | null;
  /** Places gained (positive) or lost since `previous`, for startups ranked in both. */
  movement: Record<"4" | "12", Record<string, number>>;
  /** Weekly samples of comparable stored snapshots, newest first. */
  history: {
    day: string;
    checked: string;
    ranks: Record<"4" | "12", Record<string, number | null>>;
  }[];
};
export const thresholds = { shippedMin: 0.8, listingBelow: 0.71 };
export type Methodology = typeof thresholds & {
  model: string;
  policy: string;
  impactPolicy: string;
  sampledX: string[];
};
export type Payload = {
  now: string;
  boards: Record<"4" | "12", Row[]>;
  launches: Launch[];
  feeds: Feed[];
  marks: Record<string, string>;
  methodology: Methodology;
  rankings?: Rankings;
};
export type EvidencePayload = {
  startup: string;
  evidence: ShipEvidence[];
  excluded: Exclusion[];
};
export type Item = {
  at: number;
  title: string;
  url: string;
  excerpt?: string;
  part?: string;
};
type Announcement = Item & {
  startup: string;
  channel: "changelog" | "blog";
  points?: Launch["points"];
  evidence?: Omit<ShipEvidence, "id">;
};
type Post = {
  startup: string;
  url: string;
  at: number;
  text: string;
  links: string[];
};
type Seed = {
  startup: string;
  title: string;
  url: string;
  post: Post;
  points?: Launch["points"];
  evidence?: Omit<ShipEvidence, "id">;
};

const day = 86400000;
const time = z.iso.datetime();
const id = z.string().regex(/^\d+$/);
const slug = z.string().regex(/^[a-z0-9-]+$/);
const schema = z.object({
  capturedAt: time,
  startups: z.array(
    z.object({
      id: slug,
      name: z.string().min(1),
      site: z.url(),
      x: z
        .string()
        .regex(/^\w{1,15}$/)
        .optional(),
      hosts: z.array(z.string().min(1)).min(1),
      mark: z
        .string()
        .regex(/^\/startup-[a-z0-9-]+\.(png|svg)$/)
        .optional(),
      feeds: z.array(
        z.object({ channel: z.enum(["changelog", "blog"]), url: z.url() }),
      ),
    }),
  ),
  posts: z.array(
    z.object({
      startup: slug,
      id,
      at: time,
      text: z.string(),
      links: z.array(z.url()),
    }),
  ),
  curated: z.array(
    z.object({
      startup: slug,
      title: z.string().min(1),
      url: z.url().optional(),
      post: id,
    }),
  ),
});
export type Data = z.infer<typeof schema>;

export function loadData(): Data {
  return schema.parse(startupData);
}

/** An https link on one of the startup's own hosts, or "". */
export function official(value: string, hosts: string[]) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "";
  }
  return value.length <= 500 &&
    url.protocol === "https:" &&
    hosts.includes(url.hostname) &&
    !url.port &&
    !url.username &&
    !url.password
    ? url.href
    : "";
}

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  ndash: "–",
  mdash: "—",
  hellip: "…",
};
function decode(raw: string) {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (match, name: string) => {
      if (name[0] !== "#") return entities[name.toLowerCase()] ?? match;
      const code = parseInt(
        name.slice(name[1].toLowerCase() === "x" ? 2 : 1),
        name[1].toLowerCase() === "x" ? 16 : 10,
      );
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}
function tag(block: string, name: string) {
  const match = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(
    block,
  );
  return match ? decode(match[1]) : "";
}

function prose(text: string) {
  return decode(
    text
      .replace(/&lt;(\/?[a-z][^&<>]*?)&gt;/gi, "<$1>")
      .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
      .replace(/[*`]/g, ""),
  ).slice(0, 1400);
}

function bulletParts(
  body: string,
  url: string,
  at: number,
  release?: string,
): Item[] {
  return body
    .replace(
      /^- \*\*Fixes:\*\*\r?\n((?:  - [^\n]+\n?)+)/gm,
      (_, fixes: string) => fixes.replace(/^  - /gm, "- "),
    )
    .split(/^(?:[-*•])\s+/m)
    .slice(1)
    .flatMap((bullet) => {
      const excerpt = prose(bullet.split(/^### /m)[0]);
      if (!excerpt) return [];
      const sentence = excerpt.split(/\.\s/)[0].replace(/^We /, "").trim();
      const label =
        sentence.length > 105
          ? sentence.slice(0, 102).replace(/\s+\S*$/, "") + "…"
          : sentence;
      const title = release
        ? `${release}: ${label}`
        : label.charAt(0).toUpperCase() + label.slice(1);
      return [{ title, part: sentence, excerpt, url, at }];
    });
}

function linearParts(
  content: string,
  url: string,
  at: number,
  title: string,
): Item[] {
  const sections = content.split(/(?=<h[23]\b)/i);
  if (sections.length === 1) return [];
  return sections.flatMap((section, i) => {
    // A heading followed by subheadings introduces the group, not a separate feature.
    if (/^<h3\b/i.test(sections[i + 1] ?? "") && !/^<h3\b/i.test(section))
      return [];
    const heading = /^<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/i.exec(section);
    const name = heading ? prose(heading[1]) : title;
    return [
      {
        title: name,
        part: name,
        excerpt: prose(section.slice(heading?.[0].length ?? 0)),
        url,
        at,
      },
    ];
  });
}

function railwayParts(body: string, url: string, at: number): Item[] {
  const parts: Item[] = [];
  for (const section of body
    .replace(/```[\s\S]*?```/g, "")
    .split(/^# /m)
    .slice(1)) {
    const [heading, ...lines] = section.split("\n");
    const text = lines.join("\n");
    if (/^fixes and improvements/i.test(heading)) {
      parts.push(...bulletParts(text, url, at));
    } else {
      const title = prose(heading);
      parts.push({ title, part: title, excerpt: prose(text), url, at });
    }
  }
  return parts;
}

/** Dated, linked entries from an RSS or Atom feed whose links stay on the startup's hosts. */
export function parseFeed(xml: string, hosts: string[]): Item[] {
  const items: Item[] = [];
  for (const [block] of xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/g)) {
    const title = tag(block, "title").slice(0, 200);
    const href = [...block.matchAll(/<link\b([^>]*)>/g)]
      .map(([, attrs]) => attrs)
      .filter((attrs) => !/\brel=["'](?!alternate["'])/.test(attrs))
      .map((attrs) => /\bhref=["']([^"']+)["']/.exec(attrs)?.[1])
      .find(Boolean);
    const url = official(tag(block, "link") || decode(href ?? ""), hosts);
    const at = Date.parse(
      tag(block, "pubDate") ||
        tag(block, "published") ||
        tag(block, "dc:date") ||
        tag(block, "updated"),
    );
    if (!title || !url || !Number.isFinite(at)) continue;
    if (
      /^upcoming changes\b/i.test(title) ||
      /\bambassadors? program\b/i.test(title)
    )
      continue;
    const body =
      /<(content:encoded|content|description|summary)\b[^>]*>([\s\S]*?)<\/\1>/g;
    const fields = Object.fromEntries(
      [...block.matchAll(body)].map(([, name, text]) => [
        name,
        text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1"),
      ]),
    );
    const content =
      [
        fields["content:encoded"],
        fields.content,
        fields.description,
        fields.summary,
      ].find((v) => v && prose(v)) ?? "";
    const host = new URL(url).hostname;
    if (host === "elevenlabs.io") {
      for (const [, heading, body] of content.matchAll(
        /<h3\b[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3\b|$)/gi,
      )) {
        const name = prose(heading);
        if (!name || /^all changes|^model (?:updates|retirements)/i.test(name))
          continue;
        const bullets = [...body.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map(
          (m) => prose(m[1]),
        );
        for (const excerpt of bullets.length ? bullets : [prose(body)]) {
          if (!excerpt) continue;
          const label = bullets.length
            ? `${name}: ${excerpt.split(":")[0]}`
            : name;
          items.push({
            at,
            url,
            title: label.slice(0, 150),
            part: label.slice(0, 200),
            excerpt,
          });
        }
      }
      continue;
    }
    if (host === "capy.ai" || host === "docs.coderabbit.ai") {
      const html = content.replaceAll("&lt;", "<").replaceAll("&gt;", ">");
      const list = [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)];
      if (list.length && (host === "capy.ai" || /^CLI v/i.test(title))) {
        for (const [, li] of list) {
          const excerpt = prose(li);
          if (
            !excerpt ||
            /^(?:GPT-|Claude |Gemini |DeepSeek ).*now available/i.test(excerpt)
          )
            continue;
          items.push({
            url,
            at,
            title: excerpt.split(/\.\s/)[0].slice(0, 130),
            part: excerpt.slice(0, 200),
            excerpt,
          });
        }
      } else
        items.push({
          url,
          at,
          title: title.split(" | ")[0],
          excerpt: prose(html),
        });
      continue;
    }
    if (productHosts.has(host)) {
      items.push(...productParts(content, url, at, title));
      continue;
    }
    const parts =
      new URL(url).hostname === "railway.com"
        ? railwayParts(content, url, at)
        : url.startsWith("https://linear.app/changelog/")
          ? linearParts(content, url, at, title)
          : [];
    if (parts.length) items.push(...parts);
    else
      items.push({
        at,
        title,
        url,
        ...(content ? { excerpt: prose(content) } : {}),
      });
  }
  return items;
}

export function key(value: string) {
  try {
    const url = new URL(value);
    // These feeds identify entries on a shared changelog page.
    if (
      ["knock.app", "docs.coderabbit.ai"].includes(url.hostname) &&
      url.pathname === "/changelog"
    )
      return url.hostname + url.pathname + url.hash;
    if (url.hostname === "posthog.com" && url.pathname === "/changelog")
      return url.hostname + url.pathname + "?id=" + url.searchParams.get("id");
    return `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return value;
  }
}
const stop = new Set(
  "a an and are as at by for from in into is it its new now of on our the to with introducing introduce announcing meet available generally ga beta alpha preview today you your we".split(
    " ",
  ),
);
function words(text: string) {
  return new Set(
    text
      .normalize("NFKC")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => (w.length > 1 || /\d/.test(w)) && !stop.has(w)),
  );
}
function overlap(a: Set<string>, b: Set<string>) {
  return [...a].filter((w) => b.has(w)).length;
}
function jaccard(a: string, b: string) {
  const x = words(a);
  const y = words(b);
  const shared = overlap(x, y);
  return shared ? shared / (x.size + y.size - shared) : 0;
}
function sameRollout(a: string, b: string) {
  const feature = (title: string) =>
    title
      .toLowerCase()
      .replace(
        /\s+\(?(?:(?:is|are|now|available|in|public|private|open)\s+)*(?:generally available|available|ga|beta|preview|early access)\)?$/i,
        "",
      );
  const first = feature(a);
  return (
    first === feature(b) &&
    (first !== a.toLowerCase() || first !== b.toLowerCase())
  );
}
/** Share of a launch title's words that appear in an X post's first line. */
function contained(title: string, text: string) {
  const x = words(title);
  return x.size < 2 ? 0 : overlap(x, words(text.split("\n")[0])) / x.size;
}

type Group = {
  points?: Launch["points"];
  part?: string;
  startup: string;
  title: string;
  url: string;
  changelog: boolean;
  keys: Set<string>;
  sources: { channel: Channel; url: string; at: number }[];
  evidence?: Omit<ShipEvidence, "id">;
};

/**
 * Only admitted evidence reaches this step. A digest link is shared by
 * multiple features, so its section is part of the launch identity.
 */
export function group(
  items: Announcement[],
  posts: Post[],
  seeds: Seed[],
): (Launch & { evidence?: Omit<ShipEvidence, "id"> })[] {
  const groups: Group[] = [];
  const add = (g: Group, channel: Channel, url: string, at: number) => {
    if (g.sources.some((s) => s.url === url)) return;
    g.sources.push({ channel, url, at });
    g.keys.add(key(url));
  };
  const linked = (startup: string, urls: string[]) =>
    groups.find(
      (g) => g.startup === startup && urls.some((u) => g.keys.has(key(u))),
    );
  function best(
    startup: string,
    at: number,
    days: number,
    score: (g: Group) => number,
    min: number,
  ) {
    let found: Group | undefined;
    let top = 0;
    let gap = Infinity;
    for (const g of groups) {
      if (g.startup !== startup) continue;
      const distance = Math.min(...g.sources.map((s) => Math.abs(s.at - at)));
      const value = score(g);
      if (distance > days * day || value < min) continue;
      if (value > top || (value === top && distance < gap)) {
        found = g;
        top = value;
        gap = distance;
      }
    }
    return found;
  }
  for (const seed of seeds) {
    const existing = linked(seed.startup, [seed.url, seed.post.url]);
    if (existing) {
      add(existing, "x", seed.post.url, seed.post.at);
      continue;
    }
    const g: Group = {
      points: seed.points,
      evidence: seed.evidence,
      startup: seed.startup,
      title: seed.title,
      url: seed.url,
      changelog: false,
      keys: new Set([key(seed.url)]),
      sources: [],
    };
    groups.push(g);
    add(g, "x", seed.post.url, seed.post.at);
  }
  const ordered = [...items].sort((a, b) => a.at - b.at);
  for (const item of ordered.filter((i) => i.channel === "changelog")) {
    const g =
      groups.find(
        (g) =>
          g.startup === item.startup &&
          g.part === item.part &&
          g.keys.has(key(item.url)),
      ) ??
      groups.find(
        (g) => g.startup === item.startup && sameRollout(g.title, item.title),
      ) ??
      best(
        item.startup,
        item.at,
        14,
        (g) => {
          if (g.changelog) return 0;
          // A weekly digest can bundle an earlier standalone launch with other features.
          const feature = g.title.split(":")[0];
          if (
            contained(feature, item.title) >= 0.8 ||
            (feature !== g.title &&
              words(item.title).has(feature.toLowerCase()))
          )
            return 1;
          return jaccard(g.title, item.title);
        },
        0.6,
      );
    if (g && !g.changelog)
      Object.assign(g, {
        points: item.points,
        evidence: item.evidence,
        changelog: true,
        title: item.title,
        url: item.url,
        part: item.part,
      });
    if (g) add(g, "changelog", item.url, item.at);
    else {
      const fresh: Group = {
        points: item.points,
        evidence: item.evidence,
        part: item.part,
        startup: item.startup,
        title: item.title,
        url: item.url,
        changelog: true,
        keys: new Set(),
        sources: [],
      };
      groups.push(fresh);
      add(fresh, "changelog", item.url, item.at);
    }
  }
  for (const item of ordered.filter((i) => i.channel === "blog")) {
    const g =
      linked(item.startup, [item.url]) ??
      groups.find(
        (g) => g.startup === item.startup && sameRollout(g.title, item.title),
      ) ??
      best(
        item.startup,
        item.at,
        3,
        (g) => {
          const slug = new URL(item.url).pathname.split("/").at(-1);
          if (slug && new URL(g.url).pathname === `/changelog/${slug}`)
            return 1;
          return jaccard(g.title, item.title);
        },
        0.6,
      );
    if (g) add(g, "blog", item.url, item.at);
    else {
      const release: Group = {
        points: item.points,
        evidence: item.evidence,
        startup: item.startup,
        title: item.title,
        url: item.url,
        changelog: false,
        keys: new Set(),
        sources: [],
      };
      groups.push(release);
      add(release, "blog", item.url, item.at);
    }
  }
  for (const post of [...posts].sort((a, b) => a.at - b.at)) {
    const siblings = groups.filter(
      (g) =>
        g.startup === post.startup &&
        g.part &&
        post.links.some((u) => g.keys.has(key(u))),
    );
    if (siblings.length) {
      for (const g of siblings)
        if (
          post.text.toLowerCase().includes(g.title.toLowerCase()) ||
          post.text.split("\n").some((line) => contained(g.title, line) >= 0.8)
        )
          add(g, "x", post.url, post.at);
      continue;
    }
    const g =
      linked(post.startup, [post.url, ...post.links]) ??
      best(
        post.startup,
        post.at,
        2,
        (g) => {
          const share =
            post.startup === "railway"
              ? Math.max(
                  ...g.title
                    .split(",")
                    .map((part) => contained(part, post.text)),
                )
              : contained(g.title, post.text);
          return share >= 0.8 ? share + jaccard(g.title, post.text) : 0;
        },
        0.8,
      );
    if (g) add(g, "x", post.url, post.at);
  }
  return groups
    .map((g) => {
      const sources = g.sources.sort((a, b) => a.at - b.at);
      return {
        points: g.points ?? null,
        id: `${g.startup}:${key(g.url)}${g.part ? ":" + encodeURIComponent(g.part) : ""}`,
        startup: g.startup,
        title: g.title,
        url: g.url,
        at: new Date(
          sources.find(
            (s) =>
              s.channel !== "x" ||
              seeds.some((seed) => seed.post.url === s.url),
          )!.at,
        ).toISOString(),
        sources: sources.map((s) => ({
          ...s,
          at: new Date(s.at).toISOString(),
        })),
        ...(g.evidence ? { evidence: g.evidence } : {}),
      };
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

type Coverage = {
  sampled?: boolean;
  since: number;
  live: boolean;
  asOf: number;
  pending?: number[];
};

/**
 * Ranks startups by weeks with at least one launch in the window ending at
 * `now`, then by the launches' summed points. Equal weeks and points share a
 * rank whatever the launch counts. A launch with unknown points makes the
 * total unknown, marks its week pending and leaves the startup unranked.
 */
export function leaderboard(
  startups: Pick<Data["startups"][number], "id" | "name" | "site">[],
  launches: Launch[],
  coverage: Record<string, Coverage>,
  now: number,
  weeks: number,
): Row[] {
  const start = now - weeks * week;
  const rows = startups.map((s) => {
    const own = launchesFor(launches, s.id, start, now);
    const times = own.map((l) => Date.parse(l.at)).sort((a, b) => a - b);
    const counts = Array<number>(weeks).fill(0);
    for (const at of times) counts[weekIndex(at, now, weeks)]++;
    const gaps = times
      .slice(1)
      .map((at, i) => (at - times[i]) / day)
      .sort((a, b) => a - b);
    const middle = gaps.length / 2;
    const median = gaps.length
      ? gaps.length % 2
        ? gaps[Math.floor(middle)]
        : (gaps[middle - 1] + gaps[middle]) / 2
      : null;
    const cover = coverage[s.id] ?? { since: now, live: false, asOf: now };
    const pending = [
      ...(cover.pending?.filter((at) => at > start && at <= now) ?? []),
      ...own.filter((l) => l.points === null).map((l) => Date.parse(l.at)),
    ];
    const pendingWeeks = [
      ...new Set(pending.map((at) => weekIndex(at, now, weeks))),
    ];
    return {
      id: s.id,
      name: s.name,
      site: s.site,
      rank: null as number | null,
      launches: times.length,
      points: own.reduce<number | null>(
        (sum, l) => (sum === null || l.points === null ? null : sum + l.points),
        0,
      ),
      activeWeeks: counts.filter(Boolean).length,
      weeks: counts,
      crossPosted: own.filter(
        (l) => new Set(l.sources.map((x) => x.channel)).size > 1,
      ).length,
      medianGap: median === null ? null : Math.round(median * 10) / 10,
      latest: own[0] ?? null,
      since: new Date(cover.since).toISOString(),
      sampled: !!cover.sampled,
      pendingWeeks,
      partial:
        cover.since > start || cover.asOf < now || pendingWeeks.length > 0,
      live: cover.live,
      asOf: new Date(cover.asOf).toISOString(),
    };
  });
  rows.sort(
    (a, b) =>
      Number(a.partial) - Number(b.partial) ||
      b.activeWeeks - a.activeWeeks ||
      (b.points ?? -1) - (a.points ?? -1) ||
      a.name.localeCompare(b.name),
  );
  rows.forEach((row, i) => {
    if (row.partial) return;
    const prev = rows[i - 1];
    row.rank =
      prev && prev.activeWeeks === row.activeWeeks && prev.points === row.points
        ? prev.rank
        : i + 1;
  });
  return rows;
}

const limit = 8_000_000;
async function fetchFeed(url: string, hosts: string[], now: number) {
  try {
    if (url.startsWith("https://github.com/"))
      return await githubReleases(url, now);
    const signal = AbortSignal.timeout(4000);
    if (url === "https://ship.convex.dev/") {
      const releases = await convexReleases(signal, now);
      return releases.length
        ? releases.flatMap((r) => {
            const parts = bulletParts(r.excerpt, r.url, r.at, r.title);
            return parts.length > 1
              ? parts
              : [{ ...r, excerpt: prose(r.excerpt) }];
          })
        : null;
    }
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Ship-or-Die",
        Accept:
          "application/rss+xml, application/atom+xml, application/xml;q=0.9",
      },
      redirect: "error",
      signal,
    });
    if (!response.ok || Number(response.headers.get("content-length")) > limit)
      return null;
    const text = await response.text();
    const items = text.length > limit ? [] : parseFeed(text, hosts);
    return items.length ? items : null;
  } catch {
    return null;
  }
}

function social(data: Data) {
  const posts: Post[] = [];
  for (const p of data.posts) {
    const s = data.startups.find((s) => s.id === p.startup);
    if (s?.x)
      posts.push({
        startup: s.id,
        url: `https://x.com/${s.x}/status/${p.id}`,
        at: Date.parse(p.at),
        text: p.text,
        links: p.links.filter((l) => official(l, s.hosts)),
      });
  }
  const seeds = data.curated.flatMap((c) => {
    const s = data.startups.find((s) => s.id === c.startup);
    const post = posts.find(
      (p) => p.startup === c.startup && p.url.endsWith(`/status/${c.post}`),
    );
    if (!s || !post) return [];
    const url = c.url ? official(c.url, s.hosts) : post.url;
    return url ? [{ startup: s.id, title: c.title, url, post }] : [];
  });
  return { posts, seeds };
}

const snapshotSchema = z.object({
  impactPolicy: z.string().optional(),
  policy: z.string(),
  checked: z.number(),
  feeds: z.array(
    z.object({
      startup: slug,
      channel: z.enum(["changelog", "blog", "x"]),
      url: z.url(),
      since: z.number(),
      asOf: z.number(),
      live: z.boolean(),
    }),
  ),
  records: z.array(
    z.object({
      startup: slug,
      feed: z.url(),
      url: z.url(),
      at: z.number(),
      title: z.string(),
      part: z.string().optional(),
      digest: z.string(),
      verdict: responseSchema.optional(),
      points: z.literal([1, 3, 5]).optional(),
      excerpt: z.string().optional(),
      pending: z.boolean(),
    }),
  ),
});
export type Snapshot = z.infer<typeof snapshotSchema>;
export function snapshot(raw: unknown): Snapshot {
  const result = snapshotSchema.safeParse(raw);
  if (!result.success || result.data.policy !== policy)
    return { policy, checked: 0, feeds: [], records: [] };
  if (result.data.impactPolicy !== impactPolicy)
    for (const r of result.data.records) delete r.points;
  return result.data;
}

type Candidate = Evidence & { feed: string; part?: string };
function identity(i: Pick<Candidate, "feed" | "url" | "part">) {
  return JSON.stringify([i.feed, key(i.url), i.part]);
}

export async function refresh(
  data: Data,
  previous: Snapshot,
  now: number,
  apiKey?: string,
): Promise<Snapshot> {
  const cutoff = now - 12 * week;
  const { posts, seeds } = social(data);
  const candidates: Candidate[] = [];
  const older: Candidate[] = [];
  const firstLive = new Map<string, number>();
  const deadline = Date.now() + 40000;
  const feeds: Snapshot["feeds"] = [];
  await Promise.all(
    data.startups.flatMap((s) =>
      s.feeds.map(async (f) => {
        const live: Item[] | null = await fetchFeed(f.url, s.hosts, now);
        const old = previous.feeds.find((v) => v.url === f.url);
        const first = live
          ? Math.min(
              s.id === "convex" || f.url.startsWith("https://github.com/")
                ? cutoff
                : Infinity,
              ...live.map((i) => i.at),
            )
          : Infinity;
        firstLive.set(f.url, first);
        const since =
          old && first <= old.asOf
            ? Math.min(first, old.since)
            : live
              ? first
              : (old?.since ?? now);
        feeds.push({
          ...f,
          startup: s.id,
          since,
          asOf: live ? now : (old?.asOf ?? 0),
          live: !!live,
        });
        for (const item of live ?? [])
          if (item.at > cutoff - 12 * week && item.at <= now)
            (item.at > cutoff ? candidates : older).push({
              ...item,
              excerpt: item.excerpt ?? "",
              startup: s.id,
              feed: f.url,
            });
      }),
    ),
  );
  for (const s of data.startups.filter((s) => s.x)) {
    const url = `https://x.com/${s.x}`;
    const asOf = Date.parse(data.capturedAt);
    feeds.push({
      startup: s.id,
      channel: "x",
      url,
      since: Math.min(
        asOf,
        ...posts.filter((p) => p.startup === s.id).map((p) => p.at),
      ),
      asOf,
      live: false,
    });
    for (const seed of seeds)
      if (seed.startup === s.id && seed.post.at > cutoff && seed.post.at <= now)
        candidates.push({
          startup: s.id,
          feed: url,
          title: seed.title,
          url: seed.post.url,
          at: seed.post.at,
          excerpt: seed.post.text,
        });
  }
  // A GA post should not gain a second launch when the preview ages off
  // the chart. Look back one more window only for matching rollout titles.
  const current = [
    ...candidates,
    ...previous.records.filter((r) => r.at > cutoff),
  ];
  const matchesCurrent = (old: { startup: string; title: string }) =>
    current.some(
      (c) =>
        c.at > cutoff &&
        c.startup === old.startup &&
        sameRollout(old.title, c.title),
    );
  candidates.push(...older.filter(matchesCurrent));
  // Retain the last verified version when a rolling feed drops an entry,
  // or while a changed excerpt is waiting for a successful recheck.
  const incoming = new Map(candidates.map((c) => [identity(c), c]));
  const records = new Map(
    previous.records
      .filter((r) => {
        if (
          r.at <= cutoff &&
          (r.at <= cutoff - 12 * week || !matchesCurrent(r))
        )
          return false;
        if (incoming.has(identity(r))) return true;
        const first = firstLive.get(r.feed);
        // Keep timestamp ties at the feed boundary, but reconcile edited digests.
        return (
          first !== undefined &&
          r.at <= first &&
          !candidates.some((c) => c.feed === r.feed && c.url === r.url)
        );
      })
      .map((r) => [identity(r), { ...r }]),
  );
  const queue = [...incoming.entries()];
  let failures = 0;
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      while (queue.length) {
        const [id, c] = queue.pop()!;
        const old = records.get(id);
        const digest = fingerprint(c);
        if (old?.digest === digest && old.verdict) {
          records.set(id, { ...old, pending: false });
          continue;
        }
        const { excerpt, ...metadata } = c;
        let verdict;
        const supported =
          !!excerpt.trim() &&
          (excerpt.trim() !== c.title ||
            (!!c.part && c.part === excerpt && excerpt.length > 40)) &&
          !/^v?[\d.]+$/i.test(excerpt.trim());
        if (apiKey && failures < 5 && supported && Date.now() < deadline) {
          try {
            verdict = await judge(c, apiKey);
          } catch {
            failures++;
          }
        }
        records.set(
          id,
          !verdict && old?.verdict
            ? { ...old, pending: true }
            : { ...metadata, digest, verdict, pending: supported && !verdict },
        );
      }
    }),
  );
  // Keep evidence for retries and policy changes after a rolling feed drops it.
  const scores: Snapshot["records"] = [];
  for (const r of records.values()) {
    if (!r.verdict || !admitted(r.verdict) || r.pending) continue;
    r.excerpt ??= incoming.get(identity(r))?.excerpt;
    if (!r.points) scores.push(r);
  }
  let scoreFailures = 0;
  if (apiKey)
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        while (scores.length && scoreFailures < 5 && Date.now() < deadline) {
          const r = scores.pop()!;
          if (!r.excerpt) continue;
          const c = { ...r, excerpt: r.excerpt };
          if (fingerprint(c) !== r.digest) continue;
          try {
            r.points = await scoreImpact(c, apiKey);
          } catch {
            scoreFailures++;
          }
        }
      }),
    );
  return {
    policy,
    impactPolicy,
    checked: now,
    feeds: feeds.sort((a, b) => a.url.localeCompare(b.url)),
    records: [...records.values()].sort(
      (a, b) => b.at - a.at || a.title.localeCompare(b.title),
    ),
  };
}

const decision = (v: Verdict): Decision => ({
  model: v.model,
  shipped: v.answers.shipped.noul,
  listing: v.answers.listing.noul,
});

/** Feed URLs of the current lineup, including sampled X accounts, by startup. */
function lineup(data: Data) {
  const urls = new Map<string, string>();
  for (const s of data.startups) {
    for (const f of s.feeds) urls.set(f.url, s.id);
    if (s.x) urls.set(`https://x.com/${s.x}`, s.id);
  }
  return urls;
}

/**
 * A stored snapshot may predate a lineup change. It replaces the local one
 * only together with the local evidence for current feeds it never covered,
 * so an older lineup cannot erase newer startups' history.
 */
export function adopt(remote: Snapshot, local: Snapshot, data: Data): Snapshot {
  const urls = lineup(data);
  const feeds = remote.feeds.filter((f) => urls.get(f.url) === f.startup);
  const records = remote.records.filter((r) => urls.get(r.feed) === r.startup);
  const missing = new Set(
    local.feeds
      .filter(
        (f) =>
          urls.get(f.url) === f.startup && !feeds.some((r) => r.url === f.url),
      )
      .map((f) => f.url),
  );
  if (
    !missing.size &&
    feeds.length === remote.feeds.length &&
    records.length === remote.records.length
  )
    return remote;
  return {
    ...remote,
    feeds: [...feeds, ...local.feeds.filter((f) => missing.has(f.url))].sort(
      (a, b) => a.url.localeCompare(b.url),
    ),
    records: [
      ...records,
      ...local.records.filter((r) => missing.has(r.feed)),
    ].sort((a, b) => b.at - a.at || a.title.localeCompare(b.title)),
  };
}

function assemble(data: Data, state: Snapshot, clock: number) {
  const now = state.checked || clock;
  const urls = lineup(data);
  const feeds = state.feeds.filter((f) => urls.get(f.url) === f.startup);
  const { posts, seeds } = social(data);
  const items: Announcement[] = [];
  const accepted: Seed[] = [];
  const excluded: Exclusion[] = [];
  const coverage: Record<string, Coverage> = {};
  for (const s of data.startups) {
    const sampled =
      !s.feeds.some((f) => f.channel === "changelog") ||
      ["blacksmith", "gt"].includes(s.id);
    const missing = s.feeds.some(
      (expected) => !feeds.some((f) => f.url === expected.url),
    );
    if (sampled || missing)
      coverage[s.id] = { since: now, asOf: now, live: !missing, sampled };
  }
  for (const f of feeds) {
    if (f.channel === "x") continue;
    const old = coverage[f.startup];
    coverage[f.startup] = {
      sampled: old?.sampled,
      since: Math.max(old?.since ?? 0, f.since),
      asOf: Math.min(old?.asOf ?? Infinity, f.asOf),
      live:
        f.live &&
        f.asOf === now &&
        clock - now <= 3600000 &&
        (old?.live ?? true),
      pending: [],
    };
  }
  for (const r of state.records) {
    const f = feeds.find((f) => f.url === r.feed);
    if (!f || f.startup !== r.startup) continue;
    if (r.pending) coverage[r.startup]?.pending?.push(r.at);
    const channel: Channel =
      f.channel !== "x" && new URL(r.url).pathname.startsWith("/blog/")
        ? "blog"
        : f.channel;
    if (!r.verdict || !admitted(r.verdict)) {
      if (r.verdict && !r.pending && r.at > now - 12 * week && r.at <= now)
        excluded.push({
          startup: r.startup,
          channel,
          title: r.title,
          url: r.url,
          at: new Date(r.at).toISOString(),
          reason:
            r.verdict.answers.shipped.noul < thresholds.shippedMin
              ? "unshipped"
              : "listing",
          ...decision(r.verdict),
        });
      continue;
    }
    if (f.channel === "x") {
      const seed = seeds.find((s) => s.post.url === r.url);
      if (
        seed &&
        fingerprint({
          ...r,
          title: seed.title,
          excerpt: seed.post.text,
          at: seed.post.at,
        }) === r.digest
      )
        accepted.push({
          ...seed,
          points: r.points,
          evidence: {
            channel,
            url: seed.post.url,
            title: seed.title,
            excerpt: seed.post.text,
            ...decision(r.verdict),
          },
        });
      else coverage[r.startup]?.pending?.push(r.at);
    } else
      items.push({
        ...r,
        channel: channel as "changelog" | "blog",
        evidence: {
          channel,
          url: r.url,
          title: r.title,
          excerpt: r.excerpt ?? "",
          ...decision(r.verdict),
        },
      });
  }
  const launches = group(items, posts, accepted).filter(
    (l) => Date.parse(l.at) > now - 12 * week && Date.parse(l.at) <= now,
  );
  return { now, feeds, launches, coverage, excluded };
}

const pngMarks = new Set(["amp", "convex", "railway"]);

export function report(data: Data, state: Snapshot, clock: number): Payload {
  const { now, feeds, launches, coverage } = assemble(data, state, clock);
  const board = launches.map(({ evidence: _, ...launch }) => launch);
  return {
    now: new Date(now).toISOString(),
    boards: {
      4: leaderboard(data.startups, board, coverage, now, 4),
      12: leaderboard(data.startups, board, coverage, now, 12),
    },
    launches: board,
    feeds: feeds.map((f) => ({
      ...f,
      live: f.live && f.asOf === now && clock - now <= 3600000,
      since: new Date(f.since).toISOString(),
      asOf: new Date(f.asOf).toISOString(),
    })),
    marks: Object.fromEntries(
      data.startups.map((s) => [
        s.id,
        s.mark ?? `/startup-${s.id}.${pngMarks.has(s.id) ? "png" : "svg"}`,
      ]),
    ),
    methodology: {
      model,
      policy,
      impactPolicy,
      ...thresholds,
      sampledX: data.startups.filter((s) => s.x).map((s) => s.name),
    },
  };
}

/** What Jev read and answered for one startup's launches and exclusions in the last 12 weeks. */
export function evidence(
  data: Data,
  state: Snapshot,
  clock: number,
  startup: string,
): EvidencePayload {
  // Each release groups only with evidence from the same startup.
  const { launches, excluded } = assemble(
    { ...data, startups: data.startups.filter((s) => s.id === startup) },
    state,
    clock,
  );
  return {
    startup,
    evidence: launches.flatMap((l) =>
      l.startup === startup && l.evidence ? [{ id: l.id, ...l.evidence }] : [],
    ),
    excluded: excluded.filter((e) => e.startup === startup),
  };
}

// Changing the ranking rule makes older stored rankings incomparable.
const rankingRule = "active-weeks, then points; partial rows unranked";
/** Identifies the lineup, sources and ranking rule a stored ranking was made under. */
export function lineupScope(data: Data) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        rankingRule,
        [...data.startups]
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((s) => [s.id, s.feeds.map((f) => f.url).sort(), s.x ?? null]),
      ]),
    )
    .digest("hex");
}

export function ranking(data: Data, payload: Payload): Ranking {
  return {
    day: payload.now.slice(0, 10),
    checked: Date.parse(payload.now),
    scope: lineupScope(data),
    policy: payload.methodology.policy,
    impactPolicy: payload.methodology.impactPolicy,
    rows: (["4", "12"] as const).flatMap((w) =>
      payload.boards[w].map((r) => ({
        window: Number(w) as 4 | 12,
        id: r.id,
        rank: r.rank,
        partial: r.partial,
        activeWeeks: r.activeWeeks,
        points: r.points,
        launches: r.launches,
      })),
    ),
  };
}

/**
 * Compares the current ranking with stored daily rankings. Only rankings
 * made under the same lineup, sources, ranking rule and Jev policies count,
 * and movement needs a complete row on both sides. Nothing is interpolated.
 */
export function compare(current: Ranking, stored: Ranking[]): Rankings {
  const comparable = stored.filter(
    (r) =>
      r.scope === current.scope &&
      r.policy === current.policy &&
      r.impactPolicy === current.impactPolicy &&
      r.checked < current.checked,
  );
  const near = (target: number) =>
    comparable
      .filter((r) => Math.abs(r.checked - target) <= day)
      .sort(
        (a, b) => Math.abs(a.checked - target) - Math.abs(b.checked - target),
      )[0];
  const ranked = (r: Ranking, w: 4 | 12) =>
    new Map(
      r.rows
        .filter((x) => x.window === w && !x.partial && x.rank !== null)
        .map((x) => [x.id, x.rank!]),
    );
  const previous = near(current.checked - week);
  const movement: Rankings["movement"] = { 4: {}, 12: {} };
  if (previous)
    for (const w of [4, 12] as const) {
      const before = ranked(previous, w);
      const after = ranked(current, w);
      if (
        before.size !== after.size ||
        [...after.keys()].some((id) => !before.has(id))
      )
        continue;
      for (const [id, rank] of after) movement[w][id] = before.get(id)! - rank;
    }
  const history: Rankings["history"] = [];
  for (let k = 1; k < 12; k++) {
    const r = near(current.checked - k * week);
    if (!r || history.some((h) => h.day === r.day)) continue;
    const ranks = (w: 4 | 12) =>
      Object.fromEntries(
        r.rows
          .filter((x) => x.window === w)
          .map((x) => [x.id, x.partial ? null : x.rank]),
      );
    history.push({
      day: r.day,
      checked: new Date(r.checked).toISOString(),
      ranks: { 4: ranks(4), 12: ranks(12) },
    });
  }
  return {
    scope: current.scope,
    previous: previous
      ? { day: previous.day, checked: new Date(previous.checked).toISOString() }
      : null,
    movement,
    history,
  };
}
