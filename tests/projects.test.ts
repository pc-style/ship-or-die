/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");

const KEY = "server-key-for-tests";
const TOKEN = "token-hash-a";
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 15, 12, 0, 0);

function setup() {
  return convexTest(schema, modules);
}

type T = ReturnType<typeof setup>;

function create(t: T, overrides: Parameters<typeof createArgs>[0] = {}) {
  return t.mutation(api.projects.create, createArgs(overrides));
}

function createArgs(overrides: {
  serverKey?: string;
  name?: string;
  description?: string;
  owner?: string;
  repo?: string;
  days?: 1 | 3 | 7;
  tokenHash?: string;
}) {
  return {
    serverKey: KEY,
    name: "Ship Tracker",
    description: "Ships every few days",
    owner: "ada",
    repo: "ada/ship-tracker",
    days: 3 as const,
    tokenHash: TOKEN,
    ...overrides,
  };
}

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ data: { code } });
}

function deadline(project: {
  createdAt: number;
  days: number;
  ships: { at: number }[];
}) {
  return (project.ships[0]?.at ?? project.createdAt) + project.days * DAY;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  vi.stubEnv("SERVER_KEY", KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("create and get", () => {
  test("returns the public project and nothing secret", async () => {
    const t = setup();
    const slug = await create(t, {
      name: "  Ship Tracker  ",
      owner: " ada ",
      repo: " ada/ship-tracker ",
    });
    expect(slug).toBe("ship-tracker");
    expect(await t.query(api.projects.get, { slug })).toEqual({
      name: "Ship Tracker",
      description: "Ships every few days",
      owner: "ada",
      repo: "ada/ship-tracker",
      days: 3,
      createdAt: T0,
      ships: [],
    });
  });

  test("unknown slug is null", async () => {
    expect(await setup().query(api.projects.get, { slug: "nope" })).toBeNull();
  });

  test("legacy clocks are unavailable even with an old edit cookie", async () => {
    const t = setup();
    const slug = await create(t);
    await t.run(async (ctx) => {
      const p = (await ctx.db.query("projects").unique())!;
      await ctx.db.patch(p._id, { demo: true });
    });
    expect(await t.query(api.projects.get, { slug })).toBeNull();
    await expectCode(
      t.mutation(api.projects.ship, {
        slug,
        serverKey: KEY,
        tokenHash: TOKEN,
        title: "Update",
        url: "https://example.com",
      }),
      "NOT_FOUND",
    );
  });

  test("slugs are unique and readable", async () => {
    const t = setup();
    expect(await create(t, { name: "My App!" })).toBe("my-app");
    expect(await create(t, { name: "my app" })).toBe("my-app-2");
    expect(await create(t, { name: "MY--APP" })).toBe("my-app-3");
    expect(await create(t, { name: "Café Ünïcode" })).toBe("cafe-unicode");
    expect(await create(t, { name: "!!!" })).toBe("project");
  });

  test("rejects cadences other than 1, 3 and 7 days", async () => {
    const t = setup();
    for (const days of [1, 3, 7] as const) {
      expect(await create(t, { name: `every ${days}`, days })).toBe(
        `every-${days}`,
      );
    }
    await expect(create(t, { days: 2 as never })).rejects.toThrow();
  });

  test("validates repo as owner/repository", async () => {
    const t = setup();
    for (const repo of [
      "ship-tracker",
      "ada/ship/tracker",
      "ada/..",
      "https://github.com/ada/ship-tracker",
      "ada /ship-tracker",
      "",
    ]) {
      await expectCode(create(t, { repo }), "INVALID");
    }
    expect(await create(t, { repo: "Ada-L/ship.tracker_2" })).toBe(
      "ship-tracker",
    );
  });

  test("rejects empty required fields", async () => {
    const t = setup();
    await expectCode(create(t, { name: "   " }), "INVALID");
    await expectCode(create(t, { owner: "" }), "INVALID");
    await expectCode(create(t, { tokenHash: "" }), "INVALID");
    expect(await create(t, { description: "" })).toBe("ship-tracker");
  });
});

describe("server key", () => {
  test("every mutation rejects a wrong key without changing data", async () => {
    const t = setup();
    const slug = await create(t);
    const before = await t.query(api.projects.get, { slug });

    await expectCode(
      create(t, { serverKey: "wrong", name: "Other" }),
      "UNAUTHORIZED",
    );
    await expectCode(
      t.mutation(api.projects.ship, {
        serverKey: "wrong",
        slug,
        tokenHash: TOKEN,
        title: "x",
        url: "https://github.com/waynesutton/buildbreak/pull/1",
      }),
      "UNAUTHORIZED",
    );

    expect(await t.query(api.projects.get, { slug })).toEqual(before);
    expect(await t.query(api.projects.get, { slug: "other" })).toBeNull();
  });

  test("fails closed when SERVER_KEY is unset or empty", async () => {
    const t = setup();
    vi.stubEnv("SERVER_KEY", "");
    await expectCode(create(t, { serverKey: "" }), "UNAUTHORIZED");
    vi.stubEnv("SERVER_KEY", undefined);
    await expectCode(create(t, { serverKey: "" }), "UNAUTHORIZED");
    await expectCode(create(t, { serverKey: "undefined" }), "UNAUTHORIZED");
  });
});

describe("ship", () => {
  const proof = "https://github.com/ada/ship-tracker/commit/abc123";

  test("appends the proof at the head and resets the deadline from its timestamp", async () => {
    const t = setup();
    const slug = await create(t);
    const args = { serverKey: KEY, slug, tokenHash: TOKEN };

    vi.setSystemTime(T0 + 2 * DAY);
    const first = await t.mutation(api.projects.ship, {
      ...args,
      title: " First ",
      url: proof,
    });
    expect(first).toEqual({ title: "First", url: proof, at: T0 + 2 * DAY });

    vi.setSystemTime(T0 + 4 * DAY + 5);
    await t.mutation(api.projects.ship, {
      ...args,
      title: "Second",
      url: `${proof}def`,
    });

    const project = (await t.query(api.projects.get, { slug }))!;
    expect(project.ships).toEqual([
      { title: "Second", url: `${proof}def`, at: T0 + 4 * DAY + 5 },
      { title: "First", url: proof, at: T0 + 2 * DAY },
    ]);
    expect(deadline(project)).toBe(T0 + 7 * DAY + 5);
  });

  test("rejects a proof already shipped on the same project", async () => {
    const t = setup();
    const slug = await create(t);
    const args = { serverKey: KEY, slug, tokenHash: TOKEN };
    await t.mutation(api.projects.ship, { ...args, title: "One", url: proof });

    await expectCode(
      t.mutation(api.projects.ship, { ...args, title: "Again", url: proof }),
      "DUPLICATE_PROOF",
    );
    await expectCode(
      t.mutation(api.projects.ship, {
        ...args,
        title: "Same URL, other casing",
        url: "HTTPS://GitHub.com/ada/ship-tracker/commit/abc123",
      }),
      "DUPLICATE_PROOF",
    );
    expect((await t.query(api.projects.get, { slug }))!.ships).toHaveLength(1);

    const other = await create(t, { name: "Other" });
    await t.mutation(api.projects.ship, {
      ...args,
      slug: other,
      title: "Elsewhere",
      url: proof,
    });
  });

  test("rejects bad input, wrong tokens and unknown slugs", async () => {
    const t = setup();
    const slug = await create(t);
    const args = { serverKey: KEY, slug, tokenHash: TOKEN };

    for (const url of [
      "not a url",
      "javascript:alert(1)",
      "ftp://example.com/x",
      "",
    ]) {
      await expectCode(
        t.mutation(api.projects.ship, { ...args, title: "x", url }),
        "INVALID",
      );
    }
    await expectCode(
      t.mutation(api.projects.ship, { ...args, title: "  ", url: proof }),
      "INVALID",
    );
    await expectCode(
      t.mutation(api.projects.ship, {
        ...args,
        tokenHash: "token-hash-b",
        title: "x",
        url: proof,
      }),
      "FORBIDDEN",
    );
    await expectCode(
      t.mutation(api.projects.ship, {
        ...args,
        slug: "missing",
        title: "x",
        url: proof,
      }),
      "NOT_FOUND",
    );
    expect((await t.query(api.projects.get, { slug }))!.ships).toEqual([]);
  });
});
