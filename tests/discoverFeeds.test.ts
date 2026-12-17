import { expect, it } from "vitest";
import {
  discover,
  evaluate,
  feedLinks,
  type Vendor,
} from "../discoverFeeds.ts";

const day = 86400000;
const areas =
  "billing deploys domains logs metrics alerts tokens teams regions caches queues builds secrets webhooks".split(
    " ",
  );
const now = Date.parse("2026-12-15T12:00:00Z");
const vendor: Vendor = {
  id: "acme",
  name: "Acme",
  site: "https://acme.dev",
  domain: "acme.dev",
  category: "devtools",
};

function rss(
  entries: { daysAgo: number; title?: string; body?: string }[],
  title = "Acme Changelog",
) {
  return `<?xml version="1.0"?><rss><channel><title>${title}</title>${entries
    .map(
      (e, i) => `<item><title>${e.title ?? `Feature ${i}`}</title>
        <link>https://acme.dev/changelog/${i}</link>
        <pubDate>${new Date(now - e.daysAgo * day).toUTCString()}</pubDate>
        <description><![CDATA[${e.body ?? `The ${areas[i % areas.length]} page lets teams route traffic by region and roll back a bad deploy in one click.`}]]></description></item>`,
    )
    .join("")}</channel></rss>`;
}
const weekly = (weeks: number) =>
  Array.from({ length: weeks }, (_, i) => ({ daysAgo: 1 + i * 7 }));

it("keeps malformed markup out of the feed title", () => {
  const xml = rss(weekly(13), "<![CDATA[<b>Acme</b> Changelog <unfinished]]>");
  const result = evaluate(xml, "https://acme.dev/rss", "acme.dev", 50, now);
  expect(result.title).toContain("Acme");
  expect(result.title).not.toMatch(/[<>]/);
  expect(result.channel).toBe("changelog");
});

it("keeps advertised feeds on the vendor's domain only", () => {
  const html = `<head>
    <link rel="alternate" type="application/rss+xml" href="/changelog/rss.xml">
    <link href=/whats-new/index.xml rel=feed type=application/rss+xml>
    <link rel="alternate" type="application/atom+xml" href="https://evilacme.dev/feed.xml">
    <link rel="alternate" type="application/rss+xml" href="http://acme.dev/insecure.xml">
    <link rel="stylesheet" type="text/css" href="/rss.css">
  </head><a href="https://docs.acme.dev/changelog/feed.xml">RSS</a>`;
  expect(feedLinks(html, "https://acme.dev/changelog", "acme.dev")).toEqual([
    "https://acme.dev/changelog/rss.xml",
    "https://acme.dev/whats-new/index.xml",
    "https://docs.acme.dev/changelog/feed.xml",
  ]);
});

it("lists the final same-domain feed URL and never follows a redirect off the domain", async () => {
  const requested: string[] = [];
  const feed = rss(weekly(13));
  const get = (async (input: string | URL | Request) => {
    const url = String(input);
    requested.push(url);
    const redirect = (to: string) =>
      new Response(null, { status: 301, headers: { location: to } });
    if (url === "https://acme.dev/changelog")
      return new Response(
        `<link rel="alternate" type="application/rss+xml" href="https://acme.dev/changelog/rss.xml">`,
      );
    // The advertised feed hops to another domain, so it is rejected unfetched.
    if (url === "https://acme.dev/changelog/rss.xml")
      return redirect("https://feeds.example.com/acme");
    if (url === "https://acme.dev/changelog.rss")
      return redirect("/changelog/v2.rss");
    if (url === "https://acme.dev/changelog/v2.rss") return new Response(feed);
    return new Response("not found", { status: 404 });
  }) as typeof fetch;

  const result = await discover(vendor, now, get);
  expect(result.feed?.url).toBe("https://acme.dev/changelog/v2.rss");
  expect(result.feed?.reasons).toEqual([]);
  expect(requested.every((u) => new URL(u).hostname === "acme.dev")).toBe(true);
  expect(result.tried).toContainEqual({
    url: "https://acme.dev/changelog/rss.xml",
    outcome: "redirects to https://feeds.example.com/acme (unsafe)",
  });
});

it("rejects feeds under two weeks of history and accepts them just past it", () => {
  const short = evaluate(
    rss([{ daysAgo: 1 }, { daysAgo: 6 }, { daysAgo: 13 }]),
    "https://acme.dev/changelog.rss",
    "acme.dev",
    50,
    now,
  );
  const enough = evaluate(
    rss([{ daysAgo: 1 }, { daysAgo: 8 }, { daysAgo: 15 }]),
    "https://acme.dev/changelog.rss",
    "acme.dev",
    50,
    now,
  );
  expect(short.reasons).toContain("history shorter than 2 weeks");
  expect(enough.reasons).toEqual([]);
  expect(enough.notes[0]).toMatch(/4- and 12-week boards stay partial/);
});

it("rejects blogs, stale feeds, slow feeds and template excerpts", () => {
  const url = "https://acme.dev/changelog.rss";
  expect(
    evaluate(
      rss(weekly(13), "Acme Blog"),
      "https://acme.dev/blog/rss.xml",
      "acme.dev",
      50,
      now,
    ).reasons,
  ).toEqual(["blog feed, not a changelog"]);
  const stale = weekly(13).map((e) => ({ daysAgo: e.daysAgo + 30 }));
  expect(evaluate(rss(stale), url, "acme.dev", 50, now).reasons).toContain(
    "stale: nothing in 30 days",
  );
  expect(evaluate(rss(weekly(13)), url, "acme.dev", 4001, now).reasons).toEqual(
    ["slow: 4001 ms exceeds the 4 s fetch budget"],
  );
  const template = weekly(13).map((e, i) => ({
    ...e,
    title: `Acme v4.${i}.0`,
    body: `Release notes for Acme v4.${i}.0, including new features, bug fixes, and improvements.`,
  }));
  const audit = evaluate(rss(template), url, "acme.dev", 50, now);
  expect(audit.boilerplate).toBe(12);
  expect(audit.reasons).toEqual([
    "thin excerpts: 0% have 80+ distinct characters",
  ]);
});

it("flags digests and release notes but not single-feature articles with sections", () => {
  const entries = weekly(13).map((e, i) => ({
    ...e,
    ...(i % 3 === 0
      ? {
          title: `Postgres 19, a Terraform provider, and more release - week ${i}`,
        }
      : i % 3 === 1
        ? {
            title: `Acme CLI v2.${i}.0`,
            body: `<ul><li>Adds login ${i}</li><li>Fixes a crash on exit</li><li>Speeds up sync by 30%</li></ul>`,
          }
        : {
            body: `<h2>How it works</h2><p>Route traffic by region ${i}.</p><h2>Get started</h2><p>Open the dashboard and turn it on.</p>`,
          }),
  }));
  const audit = evaluate(
    rss(entries),
    "https://acme.dev/changelog.rss",
    "acme.dev",
    50,
    now,
  );
  expect([audit.digests, audit.releaseNotes]).toEqual([4, 4]);
});
