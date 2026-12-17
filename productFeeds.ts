import type { Item } from "./releases.ts";

// Product release feeds checked live on December 15, 2026. Each feed's own
// links stay on its hosts; the OpenAI feed lives on learn.chatgpt.com because
// developers.openai.com/codex/changelog/rss.xml now answers with a redirect.
export const productStartups = [
  {
    id: "figma",
    name: "Figma",
    site: "https://www.figma.com",
    hosts: ["www.figma.com"],
    feeds: [
      {
        channel: "changelog" as const,
        url: "https://www.figma.com/release-notes/feed/atom.xml",
      },
    ],
  },
  {
    id: "spline",
    name: "Spline",
    site: "https://spline.design",
    hosts: ["spline.design"],
    feeds: [
      {
        channel: "changelog" as const,
        url: "https://spline.design/changelog/rss.xml",
      },
    ],
  },
  {
    id: "descript",
    name: "Descript",
    site: "https://www.descript.com",
    hosts: ["descript.canny.io"],
    feeds: [
      {
        channel: "changelog" as const,
        url: "https://descript.canny.io/api/changelog/feed.rss",
      },
    ],
  },
  {
    id: "obsidian",
    name: "Obsidian",
    site: "https://obsidian.md",
    hosts: ["obsidian.md"],
    feeds: [
      { channel: "changelog" as const, url: "https://obsidian.md/changelog.xml" },
    ],
  },
  {
    id: "ghost",
    name: "Ghost",
    site: "https://ghost.org",
    hosts: ["ghost.org"],
    feeds: [
      { channel: "changelog" as const, url: "https://ghost.org/changelog/rss/" },
    ],
  },
  {
    id: "openai",
    name: "OpenAI",
    site: "https://openai.com",
    hosts: ["developers.openai.com", "learn.chatgpt.com"],
    feeds: [
      {
        channel: "changelog" as const,
        url: "https://learn.chatgpt.com/docs/changelog/rss.xml",
      },
    ],
  },
  {
    id: "claude",
    name: "Claude",
    site: "https://claude.com",
    hosts: ["platform.claude.com"],
    feeds: [
      {
        channel: "changelog" as const,
        url: "https://platform.claude.com/docs/en/release-notes/feed.xml",
      },
    ],
  },
  {
    id: "langsmith",
    name: "LangSmith",
    site: "https://www.langchain.com/langsmith",
    hosts: ["docs.langchain.com"],
    feeds: [
      {
        channel: "changelog" as const,
        url: "https://docs.langchain.com/langsmith/changelog/rss.xml",
      },
    ],
  },
  {
    id: "zed",
    name: "Zed",
    site: "https://zed.dev",
    hosts: ["zed.dev"],
    feeds: [
      {
        channel: "changelog" as const,
        url: "https://zed.dev/stable-releases.rss",
      },
      { channel: "blog" as const, url: "https://zed.dev/blog.rss" },
    ],
  },
  {
    id: "intercom",
    name: "Intercom",
    site: "https://www.intercom.com",
    hosts: ["www.intercom.com"],
    feeds: [
      {
        channel: "changelog" as const,
        url: "https://www.intercom.com/changes/en/feed.xml",
      },
    ],
  },
  {
    id: "devin",
    name: "Devin",
    site: "https://devin.ai",
    hosts: ["devin.ai", "docs.devin.ai"],
    feeds: [
      {
        channel: "changelog" as const,
        url: "https://docs.devin.ai/release-notes/overview/rss.xml",
      },
      { channel: "blog" as const, url: "https://devin.ai/rss.xml" },
    ],
  },
  {
    id: "lovable",
    name: "Lovable",
    site: "https://lovable.dev",
    hosts: ["docs.lovable.dev"],
    feeds: [
      {
        channel: "changelog" as const,
        url: "https://docs.lovable.dev/changelog/rss.xml",
      },
    ],
  },
  {
    id: "perplexity",
    name: "Perplexity",
    site: "https://www.perplexity.ai",
    hosts: ["docs.perplexity.ai"],
    feeds: [
      {
        channel: "changelog" as const,
        url: "https://docs.perplexity.ai/docs/resources/changelog/rss.xml",
      },
    ],
  },
];

const day = 86400000;
const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** Some feeds escape their HTML (or Markdown) once more inside the XML. */
function unescape(content: string) {
  return /<[a-z]/i.test(content)
    ? content
    : content
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&(?:apos|#39);/g, "'")
        .replace(/&amp;/g, "&");
}

/** Readable text of an HTML or Markdown fragment, without pull request references. */
function plain(html: string, max = 1400) {
  return html
    .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/^#+\s+/gm, "")
    .replace(/[*`]/g, "")
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (match, name: string) => {
      if (name[0] !== "#") return entities[name.toLowerCase()] ?? match;
      const hex = name[1].toLowerCase() === "x";
      const code = parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/\s*\(#\d+[^)]*\)/g, "")
    .replace(/\s+/g, " ")
    .replace(/ ([:;,.!?])(?=\s|$)/g, "$1")
    .trim()
    .slice(0, max);
}

/** First sentence, as a stable name for an untitled bullet. */
function sentence(text: string) {
  return text
    .split(/(?<!\b(?:e\.g|i\.e|vs))\.\s/)[0]
    .replace(/\.$/, "")
    .slice(0, 200)
    .trim();
}
function label(text: string) {
  const name = text.replace(
    /^We(?:’|')?(?:ve)? (?:added|launched|released|introduced|shipped) /,
    "",
  );
  const short =
    name.length > 105 ? name.slice(0, 102).replace(/\s+\S*$/, "") + "…" : name;
  // Keep names such as "iOS" as written.
  return /^[a-z](?![A-Z])/.test(short)
    ? short.charAt(0).toUpperCase() + short.slice(1)
    : short;
}

/** HTML of top-level list items, keeping nested lists inside their parent item. */
function items(html: string) {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (const m of html.matchAll(/<(\/?)(ul|ol|li)\b[^>]*>/gi)) {
    const close = m[1] === "/";
    if (m[2].toLowerCase() !== "li") depth += close ? -1 : 1;
    else if (depth === 1 && !close) start = m.index + m[0].length;
    else if (depth === 1) out.push(html.slice(start, m.index));
  }
  return out;
}
function bullets(html: string) {
  return items(html).map((b) => plain(b)).filter(Boolean);
}

/** Headed sections in document order, for headings matching `tag` (such as "h[23]"). */
function sections(html: string, tag: string) {
  const parts = html.split(
    new RegExp(`<(${tag})\\b[^>]*>([\\s\\S]*?)</\\1>`, "i"),
  );
  const out: { level: number; heading: string; body: string }[] = [];
  for (let i = 1; i < parts.length; i += 3)
    out.push({
      level: Number(parts[i].slice(1)),
      heading: plain(parts[i + 1]),
      body: parts[i + 2],
    });
  return out;
}

/** UTC midnight of the first ISO or "Dec 14, 2026" date in the text. */
function dated(text: string) {
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return Date.UTC(+iso[1], +iso[2] - 1, +iso[3]);
  const m =
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s-]+(\d{1,2})(?:st|nd|rd|th)?,?[\s-]+(\d{4})\b/i.exec(
      text,
    );
  if (!m) return NaN;
  const month = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(
    m[1].toLowerCase(),
  );
  return Date.UTC(+m[3], month / 3, +m[2]);
}
/**
 * Docs feeds bump pubDate whenever a page is edited. The date the publisher
 * wrote is the release date, unless it is unreadable or later than pubDate.
 */
function actual(text: string, at: number) {
  const d = dated(text);
  return Number.isFinite(d) && d <= at + day ? d : at;
}

/** The last day of a LangSmith week anchor such as november-30-december-7-2026. */
function weekEnd(anchor: string) {
  const m = /([a-z]+)-\d{1,2}-(?:([a-z]+)-)?(\d{1,2})-(\d{4})$/.exec(anchor);
  return m ? `${m[2] ?? m[1]} ${m[3]}, ${m[4]}` : "";
}

type Part = Omit<Item, "url" | "at">;
function whole(doc: string, title: string): Part[] {
  const excerpt = plain(doc);
  return [{ title, ...(excerpt ? { excerpt } : {}) }];
}

/** One feature per top-level bullet, named by its first sentence. */
function bulletFeatures(html: string, prefix = "", scope = ""): Part[] {
  return bullets(html).map((excerpt) => {
    const name = sentence(excerpt);
    return {
      title: prefix + label(name),
      part: scope + name,
      excerpt,
    };
  });
}

/** Features under h3 headings; h2 headings only group them. */
function headed(doc: string, scope: string): Part[] {
  return sections(doc, "h[23]")
    .filter((s) => s.level === 3 && !/^(bug )?fixes$/i.test(s.heading))
    .map((s) => ({
      title: s.heading,
      part: scope + s.heading,
      excerpt: plain(s.body),
    }));
}

function figma(doc: string, title: string, url: URL): Part[] {
  const slug = url.searchParams.get("title");
  return whole(doc, title).map((p) => ({ ...p, part: slug ?? title }));
}

// Older entries are per-day digests behind a date anchor; newer ones are one
// feature each, whose extra bullets are details of that feature.
function claude(doc: string, url: URL): Part[] {
  const anchor = url.hash.slice(1);
  if (/^[a-z]+-\d{1,2}-\d{4}(-\d+)?$/.test(anchor))
    return bulletFeatures(doc, "", anchor + "/");
  const excerpt = plain(doc);
  return excerpt
    ? [{ title: label(sentence(excerpt)), part: anchor, excerpt }]
    : [];
}

function openai(doc: string, title: string, url: URL): Part[] {
  const anchor = url.hash.slice(1);
  if (title.startsWith("Codex CLI Release")) {
    const features = sections(doc, "h2").find((s) =>
      /^new features?$/i.test(s.heading),
    );
    return features
      ? bulletFeatures(features.body, "Codex CLI: ", anchor + "/")
      : [];
  }
  const md = doc.replace(/^\s*# .*\n/, "");
  const parts = md.split(/^### +(.+)$/m);
  if (parts.length === 1) return [{ title, part: anchor, excerpt: plain(md) }];
  const out: Part[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const heading = parts[i].trim();
    const body = parts[i + 1];
    if (/fix/i.test(heading)) continue;
    if (/^(new )?features?$/i.test(heading))
      for (const bullet of body.split(/^- /m).slice(1)) {
        const excerpt = plain(bullet);
        const name = sentence(excerpt);
        if (name)
          out.push({
            title: `${title}: ${label(name)}`,
            part: `${anchor}/${name}`,
            excerpt,
          });
      }
    else
      out.push({
        title: `${title}: ${heading}`,
        part: `${anchor}/${heading}`,
        excerpt: plain(body),
      });
  }
  return out;
}

// Monthly roundups name each feature in a bold line. Sub-labels such as "How to
// find it" belong to the feature above them, a "more" line introduces a list of
// small features, and fix lists are left out.
function descript(doc: string): Part[] {
  const tokens = doc
    .replace(/<p>\s*<strong>([^<]+)<\/strong>\s*<\/p>/g, "<strong>$1</strong>")
    .split(
      /(<h1\b[^>]*>[\s\S]*?<\/h1>|(?:^|(?<=<\/(?:p|h\d|ol|ul|li)>))\s*<strong>[^<]+<\/strong>)/,
    );
  const out: { title: string; body: string }[] = [];
  let mode: "feature" | "more" | "skip" = "feature";
  let current: { title: string; body: string } | undefined;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (i % 2 === 0) {
      if (mode === "more")
        for (const b of bullets(token))
          out.push({ title: label(sentence(b)), body: b });
      else if (current) current.body += token;
      continue;
    }
    const heading = plain(token);
    const h1 = /^\s*<h1/.test(token);
    if (/^(fixed|bug fixes|fixes)\b/i.test(heading)) {
      mode = "skip";
      current = undefined;
    } else if (h1 && /^(new|improved|improvements)$/i.test(heading)) {
      mode = "feature";
      current = undefined;
    } else if (/\bmore:?$/i.test(heading)) {
      mode = "more";
      current = undefined;
    } else if (!h1 && /^(how|what|where|why|heads up)\b/i.test(heading)) {
      if (current) current.body += token;
    } else if (h1 || mode !== "skip") {
      mode = "feature";
      current = { title: heading.replace(/:$/, ""), body: "" };
      out.push(current);
    }
  }
  // A heading with nothing under it only groups the features that follow.
  return out.flatMap(({ title, body }) => {
    const excerpt = plain(body);
    return excerpt ? [{ title, part: title, excerpt }] : [];
  });
}

// Each version ships to Early access first, then again as a reworded Public
// release, so only Early access entries count. Named sections and "New"
// bullets are features; improvements, fixes and developer notes are not.
function obsidian(doc: string, title: string): Part[] {
  if (/\b(Desktop|Mobile)\b[^(]*\(Public\)/.test(title)) return [];
  const out: Part[] = [];
  let mode: "new" | "skip" | "feature" = "feature";
  let level = 0;
  for (const s of sections(doc, "h[23]")) {
    if (/^new$/i.test(s.heading)) [mode, level] = ["new", s.level];
    else if (
      /^(improvements|no longer broken|developers|third-party libraries)$/i.test(
        s.heading,
      )
    )
      [mode, level] = ["skip", s.level];
    else if (mode === "feature" || s.level <= level) {
      [mode, level] = ["feature", s.level];
      out.push({ title: s.heading, part: s.heading, excerpt: plain(s.body) });
      continue;
    }
    if (mode === "new") out.push(...bulletFeatures(s.body));
  }
  return out;
}

function zed(doc: string, title: string, url: URL): Part[] {
  if (!url.pathname.startsWith("/releases/")) return whole(doc, title);
  const sorted = sections(doc, "h[23]");
  const start = sorted.findIndex((s) => /^features$/i.test(s.heading));
  if (start < 0) return [];
  const end = sorted.findIndex((s, i) => i > start && s.level === 2);
  return sorted
    .slice(start, end < 0 ? undefined : end)
    .flatMap((s) => bulletFeatures(s.body));
}

function langsmith(doc: string, url: URL): Part[] {
  const anchor = url.hash.slice(1);
  const highlights = sections(doc, "h2").find((s) =>
    /^highlights$/i.test(s.heading),
  );
  if (!highlights) return [];
  return items(highlights.body).map((li) => {
    const excerpt = plain(li);
    const strong = /^\s*<strong>([^<]+)<\/strong>/.exec(li);
    const name = strong ? plain(strong[1]) : sentence(excerpt);
    return { title: name, part: `${anchor}/${name}`, excerpt };
  });
}

function perplexity(doc: string, url: URL): Part[] {
  const anchor = url.hash.slice(1);
  const parts = doc.split(
    /<p>\s*<strong>((?:(?!<\/strong>)[\s\S])+)<\/strong>\s*<\/p>/,
  );
  if (parts.length === 1) {
    const excerpt = plain(doc);
    const name = sentence(excerpt);
    return name
      ? [{ title: label(name), part: `${anchor}/${name}`, excerpt }]
      : [];
  }
  const out: Part[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const name = plain(parts[i]);
    out.push({
      title: name,
      part: `${anchor}/${name}`,
      excerpt: plain(parts[i + 1]) || name,
    });
  }
  return out;
}

/**
 * Feature items from one entry of a product feed. For these hosts the result
 * replaces the entry: digests become one item per feature, entries without a
 * feature (fix-only releases, Obsidian's repeated Public releases) become [],
 * and entries that are already one feature come back whole. Items behind a
 * shared page URL carry a `part` that keeps them apart, since launch identity
 * ignores the URL's query and fragment. Returns [] for other hosts.
 */
export function productParts(
  content: string,
  url: string,
  at: number,
  title: string,
): Item[] {
  const link = new URL(url);
  const doc = unescape(content);
  const anchor = link.hash.slice(1);
  let parts: Part[];
  let when = at;
  switch (link.hostname) {
    case "www.figma.com":
      parts = figma(doc, title, link);
      break;
    case "spline.design":
    case "ghost.org":
    case "www.intercom.com":
    case "devin.ai":
      parts = whole(doc, title);
      break;
    case "descript.canny.io":
      parts = descript(doc);
      break;
    case "obsidian.md":
      parts = obsidian(doc, title);
      when = actual(link.pathname, at);
      break;
    case "developers.openai.com":
      parts = openai(doc, title, link);
      break;
    case "platform.claude.com":
      parts = claude(doc, link);
      break;
    case "docs.langchain.com":
      parts = langsmith(doc, link);
      when = actual(weekEnd(anchor) || title, at);
      break;
    case "zed.dev":
      parts = zed(doc, title, link);
      break;
    case "docs.devin.ai":
    case "docs.lovable.dev":
      parts = headed(doc, anchor + "/");
      when = actual(title, at);
      break;
    case "docs.perplexity.ai":
      parts = perplexity(doc, link);
      break;
    default:
      return [];
  }
  return parts
    .filter((p) => p.title)
    .map((p) => ({ ...p, title: p.title.slice(0, 200), url, at: when }));
}
