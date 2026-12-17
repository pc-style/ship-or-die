import type { Item } from "./releases.ts";

const repos = [
  {
    id: "blacksmith",
    name: "Blacksmith · Docker Builder",
    repo: "useblacksmith/setup-docker-builder",
    site: "https://www.blacksmith.sh",
  },
  {
    id: "gt",
    name: "General Translation",
    repo: "generaltranslation/gt",
    site: "https://generaltranslation.com",
  },
  { id: "e2e", name: "e2e", repo: "e2e-inc/e2e", site: "https://e2e.com" },
  {
    id: "t3code",
    name: "T3 Code",
    repo: "pingdotgg/t3code",
    site: "https://t3.codes",
  },
  {
    id: "tldraw",
    name: "tldraw",
    repo: "tldraw/tldraw",
    site: "https://www.tldraw.com",
  },
];
export const githubStartups = repos.map(({ id, name, repo, site }) => ({
  id,
  name,
  site,
  mark: `/startup-${id}.png`,
  hosts: ["github.com", new URL(site).hostname],
  feeds: [{ channel: "changelog", url: `https://github.com/${repo}/releases` }],
}));

type Release = {
  tag_name: string;
  published_at: string;
  prerelease: boolean;
  draft: boolean;
  body: string | null;
  name: string | null;
};
export function releaseParts(repo: string, r: Release): Item[] {
  const at = Date.parse(r.published_at);
  if (
    !Number.isFinite(at) ||
    r.prerelease ||
    r.draft ||
    (repo === "useblacksmith/setup-docker-builder" &&
      !r.tag_name.startsWith("v2.")) ||
    !/^v?\d+\.\d+\.\d+$/.test(r.tag_name) ||
    /testflight|nightly/i.test(r.name ?? "") ||
    !r.body
  )
    return [];
  const url = `https://github.com/${repo}/releases/tag/${r.tag_name}`;
  const body = r.body
    .replaceAll("\r", "")
    .split(/^## (?:new contributors|contributors|full changelog)/im)[0];
  // Prefer the author's highlights to the generated PR list below them.
  const highlights = body.split(/^(?:## What's Changed|<details>)/im)[0];
  const bullets = highlights.match(/^- \*\*[^\n]+/gm) ?? [];
  if (repo === "pingdotgg/t3code" && !bullets.length) {
    const visible = body
      .split("\n")
      .filter(
        (line) =>
          /^\* (?:feat|fix)\((?:web|desktop|mobile|android|ios|editor|chat|terminal|settings|sidebar|ui|client)\):/i.test(
            line,
          ) &&
          !/\b(?:refactor|deps|testflight|nightly|telemetry|ci|storybook|lint)\b/i.test(
            line,
          ),
      )
      .map(
        (line) => line.replace(/^\* \w+\(([^)]+)\):/, "$1:").split(" by @")[0],
      );
    if (!visible.length) return [];
    return [
      {
        url,
        at,
        title: `T3 Code ${r.tag_name}: ${visible[0]}`.slice(0, 180),
        excerpt: visible.join(". ").slice(0, 1400),
      },
    ];
  }
  const changes =
    repo === "tldraw/tldraw"
      ? [...body.matchAll(/^### (.+)\n+([^#][^\n]*)/gm)].map(
          (m) => `${m[1]}. ${m[2]}`,
        )
      : [];
  if (!changes.length && !bullets.length) {
    for (const line of body.split("\n")) {
      if (/^[-*] (?:deps:|bump |chore|ci:|test:)/i.test(line)) continue;
      if (/^[-*] /.test(line)) changes.push(line);
    }
  }
  return [...bullets, ...changes].flatMap((line) => {
    const excerpt = line
      .replace(/^[-*] /, "")
      .replace(/^feat(?:\([^)]+\))?:\s*/i, "")
      .replace(/ by @\S+ in https:\/\/github\.com\/.*/, "")
      .replace(/\(\[#\d+\]\([^)]+\)\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[*`]/g, "")
      .trim()
      .slice(0, 1400);
    if (excerpt.length < 15 || /^https?:/.test(excerpt)) return [];
    const title = `${r.tag_name}: ${excerpt.split(/\.\s/)[0]}`.slice(0, 180);
    return [{ url, at, part: excerpt.slice(0, 200), excerpt, title }];
  });
}

export function changesets(
  repo: string,
  text: string,
  times: Record<string, string>,
) {
  const items: Item[] = [];
  for (const section of text.split(/^## /m)) {
    const version = /^(\d+\.\d+\.\d+)\s*\n/.exec(section)?.[1];
    if (!version) continue;
    const at = Date.parse(times[version]);
    if (!Number.isFinite(at)) continue;
    for (const [, pr, source, description] of section.matchAll(
      /^- \[#(\d+)\]\(([^)]+)\).*?! - (.+)$/gm,
    )) {
      if (source !== `https://github.com/${repo}/pull/${pr}`) continue;
      const excerpt = description.replace(/[*`]/g, "").trim().slice(0, 1400);
      if (
        /^(?:bump\b|updated? dependenc|deps:|chore|upgrade\b.*\bto \d)/i.test(
          excerpt,
        )
      )
        continue;
      items.push({
        at,
        url: source,
        title: `#${pr}: ${excerpt.split(/\.\s/)[0]}`.slice(0, 180),
        excerpt,
      });
    }
  }
  return items;
}

async function published(
  repo: string,
  pkg: string,
  folder: string,
  signal: AbortSignal,
) {
  const options = { signal, redirect: "error" as const };
  const [markdown, registry] = await Promise.all([
    fetch(
      `https://raw.githubusercontent.com/${repo}/main/packages/${folder}/CHANGELOG.md`,
      options,
    ),
    fetch(`https://registry.npmjs.org/${pkg}`, options),
  ]);
  if (!markdown.ok || !registry.ok) throw Error("Missing package history");
  const { repository, time } = await registry.json();
  if (repository?.url !== `git+https://github.com/${repo}.git`)
    throw Error("Repository changed");
  return changesets(repo, await markdown.text(), time);
}

export async function githubReleases(feed: string, now: number) {
  const source = repos.find(
    (r) => feed === `https://github.com/${r.repo}/releases`,
  );
  if (!source) return null;
  const items: Item[] = [];
  const signal = AbortSignal.timeout(16000);
  if (source.id === "gt" || source.id === "e2e") {
    const packages =
      source.id === "gt"
        ? [
            ["gt", "cli"],
            ["gt-next", "next"],
            ["gt-react", "react"],
          ]
        : [["e2e", "e2e"]];
    const results = await Promise.all(
      packages.map(([pkg, dir]) => published(source.repo, pkg, dir, signal)),
    );
    if (results.some((r) => !r.length)) return null;
    // A shared changeset can ship in several packages. Credit its first publication.
    return [
      ...new Map(
        results
          .flat()
          .sort((a, b) => b.at - a.at)
          .map((i) => [i.url, i]),
      ).values(),
    ];
  }
  for (let page = 1; page <= 6; page++) {
    const res = await fetch(
      `https://api.github.com/repos/${source.repo}/releases?per_page=100&page=${page}`,
      { signal, redirect: "error" },
    );
    if (!res.ok) return null;
    const rows: Release[] = await res.json();
    for (const r of rows) {
      const parts = releaseParts(source.repo, r);
      if (
        source.id === "blacksmith" &&
        parts.length &&
        parts[0].at > now - 84 * 86400000
      ) {
        // Use the linked PR summary for generated notes that only give the commit subject.
        for (const part of parts.slice(0, 4)) {
          const line = r.body
            ?.split("\n")
            .find((l) => l.includes(part.excerpt!));
          const number = line?.match(
            /github\.com\/useblacksmith\/setup-docker-builder\/pull\/(\d+)/,
          )?.[1];
          if (!number) continue;
          const pr = await fetch(
            `https://api.github.com/repos/${source.repo}/pulls/${number}`,
            { signal, redirect: "error" },
          );
          if (!pr.ok) return null;
          const details = await pr.json();
          if (details.merged_at && details.body)
            part.excerpt += `\nPR #${number}: ${details.body.split("### Set ")[0].slice(0, 650)}`;
        }
      }
      items.push(...parts);
    }
    if (
      rows.length < 100 ||
      Date.parse(rows.at(-1)!.published_at) <= now - 84 * 86400000
    )
      return items.length ? items : null;
  }
  return null;
}
