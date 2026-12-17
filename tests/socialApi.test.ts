import { once } from "node:events";
import { readFileSync } from "node:fs";
import express from "express";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import type { ConvexHttpClient } from "convex/browser";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { socialApi } from "../socialApi.ts";

// Exercise the actual SPA template without requiring a client build first.
vi.mock("node:fs/promises", async (original) => ({
  ...(await original<typeof import("node:fs/promises")>()),
  readFile: async (path: string) => {
    expect(path).toBe("dist/index.html");
    return readFileSync("index.html", "utf8");
  },
}));

const mutation = vi.fn();
const query = vi.fn();
const origin = "https://public.example";
let get: (path: string) => Promise<Response>;

beforeEach(async () => {
  vi.stubEnv("APP_ORIGIN", origin);
  const app = express();
  app.use(socialApi({ mutation, query } as unknown as ConvexHttpClient, "key"));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  get = (path) =>
    fetch(`http://127.0.0.1:${address.port}${path}`, {
      headers: { "x-forwarded-host": "wrong.example" },
    });
  return () => {
    server.close();
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

async function preview(page: string, image: string) {
  const html = await (await get(`${page}?login=secret`)).text();
  expect(html).toContain(`property="og:url" content="${origin}${page}"`);
  expect(html).toContain(`property="og:image" content="${origin}${image}"`);
  expect(html).toContain(`name="twitter:image" content="${origin}${image}"`);
  expect(html).toContain("summary_large_image");
  expect(html).not.toMatch(/wrong\.example|secret/);
  expect(html.match(/name="description"/g)).toHaveLength(1);
  expect(html).toContain('<div id="root">');
  return html;
}

async function pixels(path: string) {
  const response = await get(path);
  expect(response.headers.get("content-type")).toBe("image/png");
  const image = await loadImage(Buffer.from(await response.arrayBuffer()));
  expect([image.width, image.height]).toEqual([1200, 630]);
  const c = createCanvas(1200, 630).getContext("2d");
  c.drawImage(image, 0, 0);
  return Buffer.from(c.getImageData(300, 180, 600, 300).data);
}

it("serves large home and run landing cards without account reads", async () => {
  await preview("/", "/api/og.png");
  await preview("/runs", "/api/runs/og.png");
  await pixels("/api/og.png");
  expect(mutation).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
});

it("renders public stats and the saved village through the badge budget", async () => {
  mutation.mockResolvedValue({
    snapshot: JSON.stringify({
      status: "active",
      user: { id: 42, login: "Ada" },
      health: { stage: 0 },
      totals: { activeDays: 31, merged: 12 },
      partial: true,
      landmarks: [{ repo: "secret" }],
    }),
  });
  const path = "/api/profiles/Ada/island.png";
  const html = await preview("/@Ada", path);
  expect(html).toContain("@Ada · Alive");
  expect(html).toContain("31 active days · 12 merged PRs · Partial history");
  query
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ appearance: { season: 2, roof: 4, flag: 2 } });
  const plain = await pixels(path);
  expect(plain.equals(await pixels(path))).toBe(false);
  expect(mutation).toHaveBeenCalledTimes(3);
  expect(mutation.mock.calls[0][1].visitor).toBe("preview");
  for (const [, args] of mutation.mock.calls.slice(1))
    expect(args).toMatchObject({
      login: "Ada",
      visitor: "badge",
      verified: false,
    });
});

it("does not cache unavailable activity or spend a lookup for invalid logins", async () => {
  expect((await get("/api/profiles/bad%22name/island.png")).status).toBe(404);
  expect(mutation).not.toHaveBeenCalled();
  mutation.mockResolvedValue({ stale: true });
  const response = await get("/api/profiles/Ada/island.png");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-type")).toBe("image/png");
  expect(query).not.toHaveBeenCalled();
});

it("escapes run names and never includes players or credit details", async () => {
  const code = crypto.randomUUID();
  query.mockResolvedValue({
    name: `Team "$&" </title><script>`,
    days: 7,
    mode: "race",
    start: null,
    players: [{ login: "secret" }],
    events: [{ repo: "secret" }],
  });
  const path = `/api/runs/${code}/og.png`;
  const html = await preview(`/runs/${code}`, path);
  expect(html).toContain(
    "Team &quot;$&amp;&quot; &lt;/title&gt;&lt;script&gt;",
  );
  expect(html).toContain("7-day race · 1 player");
  await pixels(path);
});
