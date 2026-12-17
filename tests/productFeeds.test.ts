import { expect, it } from "vitest";
import { productParts, productStartups } from "../productFeeds.ts";

const at = (date: string) => Date.parse(date);
const titles = (items: { title: string }[]) => items.map((i) => i.title);

it("lists each product feed on one of its own hosts", () => {
  for (const s of productStartups)
    for (const f of s.feeds) expect(f.url).toMatch(/^https:\/\//);
  expect(new Set(productStartups.map((s) => s.id)).size).toBe(
    productStartups.length,
  );
  expect(productParts("<p>x</p>", "https://acme.dev/a", 0, "A")).toEqual([]);
});

it("splits a Descript roundup into features and leaves out fixes", () => {
  const url = "https://descript.canny.io/changelog/release-roundupdecember-7-2026";
  const parts = productParts(
    `<p>November was about what appears on screen.</p><h1>New</h1>
<p><strong>Turn a line of your script into animated text</strong></p><p>Highlight up to 50 words and choose Animate text.</p>
<p><strong>How to find it</strong></p><ol><li value="1">Highlight a line.</li></ol>
<p><strong>Gradients in your brand kit</strong></p><p>Add gradients alongside your colors.</p>
<h1>Improved</h1><p><strong>Try Scribe v3 for transcription</strong></p><p>Scribe v3 is now an option.</p>
<p><strong>And there&#39;s even more:</strong></p><ul><li>Convia is in the export menu. Descript makes the share page.</li><li>Admins can export drive members.</li></ul>
<p><strong>Fixed</strong></p><ul><li>Korean dubs succeed now.</li></ul>`,
    url,
    at("2026-12-07T22:55:40Z"),
    "Release roundup—December 7, 2026",
  );
  expect(titles(parts)).toEqual([
    "Turn a line of your script into animated text",
    "Gradients in your brand kit",
    "Try Scribe v3 for transcription",
    "Convia is in the export menu",
    "Admins can export drive members",
  ]);
  // "How to find it" stays with the feature above it.
  expect(parts[0].excerpt).toContain("Highlight a line.");
  expect(new Set(parts.map((p) => p.part)).size).toBe(parts.length);
});

it("counts Obsidian's Early access release once, dated by its version page", () => {
  const escaped = (html: string) =>
    html.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = escaped(`<p>This update brings faster Mermaid diagrams.</p>
<h3>Diagrams and charts</h3><p>Mermaid diagrams now render with Pele.</p>
<h3>New</h3><ul><li>Bases: Added dragging to reorder filters.</li><li>URI/CLI: Added commands to append to a heading.</li></ul>
<h3>Improvements</h3><ul><li>Tooltips no longer repeat text.</li></ul>
<h3>No longer broken</h3><ul><li>Fixed renaming a file.</li></ul>`);
  const early = productParts(
    body,
    "https://obsidian.md/changelog/2026-10-22-desktop-v1.15.0/",
    at("2026-10-30T00:00:00Z"),
    "Obsidian 1.15.0 Desktop (Early access)",
  );
  expect(titles(early)).toEqual([
    "Diagrams and charts",
    "Bases: Added dragging to reorder filters",
    "URI/CLI: Added commands to append to a heading",
  ]);
  expect(early.every((p) => p.at === at("2026-10-22T00:00:00Z"))).toBe(true);
  expect(
    productParts(
      body,
      "https://obsidian.md/changelog/2026-11-02-desktop-v1.15/",
      at("2026-11-02T00:00:00Z"),
      "Obsidian 1.15 Desktop (Public)",
    ),
  ).toEqual([]);
});

it("dates docs digests by their release day and keeps same-named features apart", () => {
  const html = `<h2>Sessions &#x26; Workspace</h2>
<h3>Reopen closed pull requests</h3><p>Devin can now reopen closed pull requests.</p>
<h2>Security</h2><h3>Security scan setup redesigned</h3><p>Setup now picks repositories in dialogs.</p>`;
  const url = "https://docs.devin.ai/release-notes/overview#december-11-2026";
  const parts = productParts(
    html,
    url,
    at("2026-12-14T17:54:27Z"),
    "December 11, 2026",
  );
  expect(titles(parts)).toEqual([
    "Reopen closed pull requests",
    "Security scan setup redesigned",
  ]);
  expect(parts[0].at).toBe(at("2026-12-11T00:00:00Z"));
  // Launch identity drops the fragment, so the day must stay in the part.
  const later = productParts(
    html,
    "https://docs.devin.ai/release-notes/overview#december-12-2026",
    at("2026-12-12T09:00:00Z"),
    "December 12, 2026",
  );
  expect(later[0].part).not.toBe(parts[0].part);
  // A page edit that keeps the text keeps the identity and the date.
  expect(
    productParts(html, url, at("2026-12-15T08:00:00Z"), "December 11, 2026"),
  ).toEqual(parts);

  const lovable = productParts(
    `<h3>Schedule app emails</h3><p>Your app can now schedule an email.</p>`,
    "https://docs.lovable.dev/changelog#dec-10-2026",
    at("2026-12-11T12:13:05Z"),
    "Dec 10, 2026",
  );
  expect(lovable[0].at).toBe(at("2026-12-10T00:00:00Z"));
});

it("takes features from the OpenAI changelog and skips fix-only entries", () => {
  const app = productParts(
    `# Codex app

### New features

- Choose **Collapse all projects** from the **Projects** menu
  to hide the chats under each project.
- In a ChatGPT draft, select text and paste a URL to make a link.

### Performance improvements and bug fixes

- Fixed copy and paste shortcuts on Windows.`,
    "https://developers.openai.com/codex/changelog/#codex-2026-12-10-app",
    at("2026-12-10T00:00:00Z"),
    "Codex app",
  );
  expect(titles(app)).toEqual([
    "Codex app: Choose Collapse all projects from the Projects menu to hide the chats under each project",
    "Codex app: In a ChatGPT draft, select text and paste a URL to make a link",
  ]);
  expect(
    productParts(
      "&lt;h2&gt;Bug Fixes&lt;/h2&gt;&lt;ul&gt;&lt;li&gt;Fixed a crash.&lt;/li&gt;&lt;/ul&gt;",
      "https://developers.openai.com/codex/changelog/#github-release-1",
      at("2026-12-12T00:00:00Z"),
      "Codex CLI Release: 0.177.4",
    ),
  ).toEqual([]);
});

it("splits per-day Claude digests by bullet but keeps a one-feature entry whole", () => {
  const digest = productParts(
    `&lt;ul&gt;&lt;li&gt;Inference hooks are out of beta.&lt;/li&gt;&lt;li&gt;We’ve launched user profiles. They scope enforcement.&lt;ul&gt;&lt;li&gt;Nested detail.&lt;/li&gt;&lt;/ul&gt;&lt;/li&gt;&lt;/ul&gt;`,
    "https://platform.claude.com/docs/en/release-notes/overview#october-20-2026-2",
    at("2026-10-20T00:00:00Z"),
    "Claude Platform release notes — October 20, 2026",
  );
  expect(titles(digest)).toEqual([
    "Inference hooks are out of beta",
    "User profiles",
  ]);
  expect(digest[1].excerpt).toContain("Nested detail.");
  const single = productParts(
    `&lt;ul&gt;&lt;li&gt;We’ve launched async tools on the Messages API. Results arrive later.&lt;/li&gt;&lt;li&gt;Detail of the same launch.&lt;/li&gt;&lt;/ul&gt;`,
    "https://platform.claude.com/docs/en/release-notes/overview#async-tools",
    at("2026-12-09T00:00:00Z"),
    "Claude Platform release notes — December 9, 2026",
  );
  expect(single).toHaveLength(1);
  expect(single[0]).toMatchObject({
    title: "Async tools on the Messages API",
    part: "async-tools",
  });
});

it("reads only LangSmith highlights, dated by the end of their week", () => {
  const parts = productParts(
    `<h2>Highlights</h2><ul><li><strong>Mark deployment env vars as secret or plain</strong>: You can now choose.</li><li><strong>Custom hostnames for Azure and GCP BYOC</strong>: Serve data planes at your hostname.</li></ul>
<h2>Administration</h2><ul><li>Admins can now pick the SSO role.</li></ul>`,
    "https://docs.langchain.com/langsmith/changelog#november-30-december-7-2026",
    at("2026-12-07T19:01:43Z"),
    "2026-11-30 - LangSmith Cloud update",
  );
  expect(titles(parts)).toEqual([
    "Mark deployment env vars as secret or plain",
    "Custom hostnames for Azure and GCP BYOC",
  ]);
  expect(parts[0].at).toBe(at("2026-12-07T00:00:00Z"));
  expect(parts[0].excerpt).toBe(
    "Mark deployment env vars as secret or plain: You can now choose.",
  );
});

it("keeps entries under Perplexity's shared monthly link apart", () => {
  const url = "https://docs.perplexity.ai/docs/resources/changelog#december-2026";
  const a = productParts(
    `<p><strong>Agent API: browser tool</strong></p><p>Add the browser tool.</p>`,
    url,
    at("2026-12-10T15:37:20Z"),
    "December 2026",
  );
  const b = productParts(
    `<p><strong>Context API: subqueries for highlights</strong></p><p>Up to 4 more.</p>`,
    url,
    at("2026-12-07T17:21:31Z"),
    "December 2026",
  );
  expect(a[0]).toMatchObject({
    title: "Agent API: browser tool",
    at: at("2026-12-10T15:37:20Z"),
  });
  expect(a[0].part).not.toBe(b[0].part);
});
