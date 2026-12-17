import { afterEach, expect, it, vi } from "vitest";
import { health, day } from "../health.ts";
import { checkProof, resolveRepo, repository } from "../proof.ts";

it("changes state on each deadline, caps decay, and resets on the latest shipment", () => {
  const start = 12345;
  for (const [elapsed, stage] of [
    [3 * day - 1, 0],
    [3 * day, 1],
    [6 * day, 2],
    [9 * day, 3],
    [15 * day, 3],
  ]) {
    expect(health(start, 3, start + elapsed).stage).toBe(stage);
  }
  expect(health(start + 15 * day, 3, start + 15 * day)).toEqual({
    stage: 0,
    missed: 0,
    deadline: start + 18 * day,
  });
});
afterEach(() => vi.unstubAllGlobals());
it("checks repository, changed files and freshness before accepting canonical GitHub proof", async () => {
  const sha = "a".repeat(40);
  const input = {
    repo: "user/tool",
    url: "https://github.com/user/tool/commit/aaaaaaa",
    since: 1000,
  };
  const commit = {
    sha,
    commit: {
      committer: { date: new Date(2000).toISOString() },
      message: "Ship search\nprivate notes",
    },
    files: [{}],
  };
  const fetch = vi.fn(async () => Response.json(commit));
  vi.stubGlobal("fetch", fetch);
  expect(await checkProof({ ...input, repo: "user/other" })).toHaveProperty(
    "error",
  );
  expect(fetch).not.toHaveBeenCalled();
  expect(await checkProof({ ...input, since: 3000 })).toHaveProperty("error");
  expect(await checkProof(input)).toEqual({
    url: "https://github.com/user/tool/commit/" + sha,
    title: "Ship search",
  });
  commit.commit.committer.date = new Date(Date.now() + 5000).toISOString();
  expect(
    await checkProof({
      ...input,
      url: input.url.replace("/commit/", "/pull/23/commits/"),
    }),
  ).toHaveProperty("title", "Ship search");
  commit.files = [];
  expect(await checkProof(input)).toHaveProperty("error");
});

it("resolves renames by ID, rejects private repos and surfaces GitHub limits", async () => {
  expect(repository.parse("https://github.com/User/Tool/")).toBe("user/tool");
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ full_name: "other/new", id: 42, private: false }),
    )
    .mockResolvedValueOnce(Response.json({ private: true }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", fetch);
  expect(await resolveRepo("user/tool", 42)).toEqual({
    repo: "other/new",
    repoId: 42,
  });
  expect(fetch.mock.calls[0][0]).toBe("https://api.github.com/repositories/42");
  expect(await resolveRepo("user/secret")).toHaveProperty("error");
  expect(await resolveRepo("user/tool")).toHaveProperty(
    "error",
    expect.stringContaining("limit"),
  );
});
