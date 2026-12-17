import { afterEach, expect, it, vi } from "vitest";
import { RaceProofError, verifyGist, verifyPull } from "../githubRace.ts";

const challenge = "sod-7f3a9c1e5b2d4a6f8e0c";
const human = { id: 101, login: "Ada", type: "User" };

/** Serves canned GitHub API responses by path and records each request. */
function github(routes: Record<string, () => Response>) {
  const fetch = vi.fn(async (url: string) => {
    const route = routes[url.replace("https://api.github.com/", "")];
    return route ? route() : new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
async function rejection(promise: Promise<unknown>) {
  const error = await promise.then(
    () => expect.fail("expected a RaceProofError"),
    (error) => error,
  );
  expect(error).toBeInstanceOf(RaceProofError);
  return (error as Error).message;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function gist(overrides: object = {}, content = challenge) {
  return {
    public: true,
    owner: human,
    files: { "proof.txt": { content, truncated: false } },
    ...overrides,
  };
}

it("proves the gist owner from GitHub's record, not the link, with the read token", async () => {
  vi.stubEnv("GITHUB_PUBLIC_READ_TOKEN", "public-read");
  const data = gist();
  const fetch = github({ "gists/abc123": () => Response.json(data) });
  expect(
    await verifyGist("https://gist.github.com/Mallory/ABC123/", challenge),
  ).toEqual({ id: 101, login: "Ada" });
  expect(await verifyGist("https://gist.github.com/abc123", challenge)).toEqual(
    { id: 101, login: "Ada" },
  );
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://api.github.com/gists/abc123");
  expect(init.redirect).toBe("manual");
  expect(init.headers).toHaveProperty("Authorization", "Bearer public-read");
});

it("accepts one challenge line with a Unix or Windows line ending", async () => {
  for (const ending of ["\n", "\r\n"]) {
    github({
      "gists/abc123": () => Response.json(gist({}, challenge + ending)),
    });
    expect(
      await verifyGist("https://gist.github.com/abc123", challenge),
    ).toEqual({ id: 101, login: "Ada" });
  }
});

it("rejects gists that are secret, bot-owned or not exactly the challenge", async () => {
  const cases: [object, RegExp][] = [
    [gist({ public: false }), /public/],
    [gist({ owner: { ...human, type: "Bot" } }), /bot/],
    [gist({ owner: { ...human, login: "helper[bot]" } }), /bot/],
    [gist({ owner: { ...human, type: "Organization" } }), /personal/],
    [gist({ owner: null }), /personal/],
    [gist({}, challenge + "\n\n"), /only the check code/],
    [gist({}, `${challenge} ${challenge}`), /only the check code/],
    [gist({}, challenge.slice(0, -1)), /only the check code/],
    [
      gist({ files: { "a.txt": { content: challenge, truncated: true } } }),
      /only the check code/,
    ],
  ];
  for (const [data, message] of cases) {
    github({ "gists/abc123": () => Response.json(data) });
    expect(
      await rejection(
        verifyGist("https://gist.github.com/ada/abc123", challenge),
      ),
    ).toMatch(message);
  }
});

it("rejects malformed gist links and weak challenges without calling GitHub", async () => {
  const fetch = github({});
  for (const url of [
    "http://gist.github.com/ada/abc123",
    "https://gist.github.com.evil.dev/ada/abc123",
    "https://gist.github.com:8443/ada/abc123",
    "https://user@gist.github.com/ada/abc123",
    "https://gist.githubusercontent.com/ada/abc123/raw",
    "https://gist.github.com/ada/abc123/raw",
    "https://gist.github.com/ada/../gists",
    "https://gist.github.com/ada/not-hex",
    "gist.github.com/ada/abc123",
  ])
    expect(await rejection(verifyGist(url, challenge))).toMatch(/gist link/);
  expect(
    await rejection(verifyGist("https://gist.github.com/ada/abc123", "")),
  ).toMatch(/new GitHub check/);
  expect(fetch).not.toHaveBeenCalled();
});

it("fails closed on missing gists, limits, outages and unexpected responses", async () => {
  const url = "https://gist.github.com/ada/abc123";
  github({});
  expect(await rejection(verifyGist(url, challenge))).toMatch(/No public gist/);
  github({ "gists/abc123": () => new Response(null, { status: 429 }) });
  expect(await rejection(verifyGist(url, challenge))).toMatch(/limit/);
  github({
    "gists/abc123": () =>
      new Response(null, {
        status: 403,
        headers: { "x-ratelimit-remaining": "0" },
      }),
  });
  expect(await rejection(verifyGist(url, challenge))).toMatch(/limit/);
  github({ "gists/abc123": () => new Response(null, { status: 401 }) });
  expect(await rejection(verifyGist(url, challenge))).toMatch(/unavailable/);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  expect(await rejection(verifyGist(url, challenge))).toMatch(/unavailable/);
  github({ "gists/abc123": () => new Response("<html>") });
  expect(await rejection(verifyGist(url, challenge))).toMatch(/unavailable/);
  github({ "gists/abc123": () => Response.json({ public: true }) });
  expect(await rejection(verifyGist(url, challenge))).toMatch(/unavailable/);
});

const mergedAt = "2026-12-14T09:30:00Z";
function pull(overrides: object = {}, repo: object = {}) {
  return {
    id: 2_100_000_001,
    number: 42,
    merged: true,
    merged_at: mergedAt,
    user: { id: 555, login: "grace", type: "User" },
    base: {
      ref: "main",
      repo: {
        id: 9001,
        full_name: "Acme/Rocket",
        private: false,
        visibility: "public",
        default_branch: "main",
        ...repo,
      },
    },
    additions: 120,
    deletions: 35,
    ...overrides,
  };
}
const prPath = "repos/acme/rocket/pulls/42";
const prUrl = "https://github.com/acme/rocket/pull/42";

it("follows only a GitHub repository rename for the same pull request", async () => {
  const target = "repositories/9001/pulls/42";
  const fetch = github({
    [prPath]: () => Response.redirect(`https://api.github.com/${target}`, 301),
    [target]: () => Response.json(pull({}, { full_name: "acme/renamed" })),
  });
  expect(await verifyPull(prUrl)).toHaveProperty("repo", "acme/renamed");
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const url of [
    `https://example.org/${target}`,
    `https://api.github.com/${target}0`,
  ]) {
    const blocked = github({ [prPath]: () => Response.redirect(url, 301) });
    await expect(verifyPull(prUrl)).rejects.toThrow(RaceProofError);
    expect(blocked).toHaveBeenCalledTimes(1);
  }
});

it("returns a merged public pull request with stable IDs and changed lines", async () => {
  const fetch = github({
    [prPath]: () =>
      Response.json(pull(), { headers: { "x-ratelimit-remaining": "0" } }),
  });
  const expected = {
    id: 2_100_000_001,
    authorId: 555,
    repoId: 9001,
    repo: "acme/rocket",
    number: 42,
    mergedAt: Date.UTC(2026, 11, 14, 9, 30),
    lines: 155,
  };
  expect(await verifyPull(prUrl)).toEqual(expected);
  expect(await verifyPull(`${prUrl}/files?diff=split#top`)).toEqual(expected);
  expect(fetch.mock.calls[0][0]).toBe(`https://api.github.com/${prPath}`);
});

it("rejects unmerged, bot, private and non-default-branch pull requests", async () => {
  const cases: [object, RegExp][] = [
    [pull({ merged: false, merged_at: null }), /merged/],
    [pull({ merged: false }), /merged/],
    [pull({ merged_at: null }), /merged/],
    [pull({ user: { id: 7, login: "dependabot[bot]", type: "Bot" } }), /bot/],
    [pull({ user: { id: 7, login: "renovate[bot]", type: "User" } }), /bot/],
    [pull({ user: null }), /person/],
    [pull({}, { private: true, visibility: "private" }), /public repository/],
    [pull({}, { visibility: "internal" }), /public repository/],
    [pull({ base: { ...pull().base, ref: "release" } }), /merged into main/],
    [pull({ number: 43 }), /unavailable/],
    [pull({ additions: -1 }), /unavailable/],
  ];
  for (const [data, message] of cases) {
    github({ [prPath]: () => Response.json(data) });
    expect(await rejection(verifyPull(prUrl))).toMatch(message);
  }
});

it("looks up the default branch by repository ID when the pull omits it", async () => {
  const repo = pull().base.repo;
  const fetch = github({
    [prPath]: () => Response.json(pull({}, { default_branch: undefined })),
    "repositories/9001": () =>
      Response.json({ ...repo, default_branch: "main" }),
  });
  expect(await verifyPull(prUrl)).toHaveProperty("lines", 155);
  expect(fetch.mock.calls[1][0]).toBe(
    "https://api.github.com/repositories/9001",
  );

  github({
    [prPath]: () => Response.json(pull({}, { default_branch: undefined })),
    "repositories/9001": () =>
      Response.json({ ...repo, default_branch: "dev" }),
  });
  expect(await rejection(verifyPull(prUrl))).toMatch(/merged into dev/);

  github({
    [prPath]: () => Response.json(pull({}, { default_branch: undefined })),
    "repositories/9001": () => Response.json({ ...repo, private: true }),
  });
  expect(await rejection(verifyPull(prUrl))).toMatch(/public repository/);

  github({
    [prPath]: () => Response.json(pull({}, { default_branch: undefined })),
  });
  expect(await rejection(verifyPull(prUrl))).toMatch(/No public pull request/);
});

it("rejects malformed pull request links without calling GitHub", async () => {
  const fetch = github({});
  for (const url of [
    "https://github.com/acme/rocket/issues/42",
    "https://github.com/acme/rocket/pull/0",
    "https://github.com/acme/rocket/pull/42abc",
    "https://github.com/acme/rocket/pull/42/commits/abcdef1",
    "https://github.com/acme/../pull/42",
    "https://github.com/-acme/rocket/pull/42",
    "https://api.github.com/repos/acme/rocket/pulls/42",
    "https://github.com.evil.dev/acme/rocket/pull/42",
    "http://github.com/acme/rocket/pull/42",
    "https://github.com/acme/rocket/pull/42/../../../../user",
    "not a link",
  ])
    expect(await rejection(verifyPull(url))).toMatch(/pull request link/);
  expect(fetch).not.toHaveBeenCalled();
});
