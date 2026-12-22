import { once } from "node:events";
import { readFileSync } from "node:fs";
import { ConvexHttpClient } from "convex/browser";
import express from "express";
import { beforeEach, expect, it, vi } from "vitest";

let get: (path: string) => Promise<Response>;

beforeEach(async () => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("SERVER_KEY", "a".repeat(64));
  vi.stubEnv("VITE_CONVEX_URL", "http://127.0.0.1:3210");
  vi.spyOn(console, "error").mockImplementation(() => {});
  // Serve the source template so the tests don't need a client build.
  vi.spyOn(express.response, "sendFile").mockImplementation(function (
    this: express.Response,
  ) {
    this.type("html").send(readFileSync("index.html", "utf8"));
  } as typeof express.response.sendFile);
  const { default: app } = await import("../server.ts");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  get = (path) => fetch(`http://127.0.0.1:${address.port}${path}`);
  return () => {
    server.close();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
  };
});

async function expectApp(path: string, status: number) {
  const response = await get(path);
  expect(response.status).toBe(status);
  expect(await response.text()).toContain('<div id="root">');
}

it("answers unknown and malformed addresses with the app and a 404", async () => {
  for (const path of ["/nope", "/nope/deeper", "/runs/a/b", "/p", "/@%E0%A4%A"])
    await expectApp(path, 404);
});

it("keeps known pages at 200", async () => {
  for (const path of ["/privacy", "/solo", "/startups/linear"])
    await expectApp(path, 200);
});

it("answers unknown API calls with JSON", async () => {
  const response = await get("/api/nope");
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: "Not found." });
});

it("shows the app instead of raw JSON when a page fails to load", async () => {
  vi.spyOn(ConvexHttpClient.prototype, "query").mockRejectedValue(
    new Error("offline"),
  );
  await expectApp("/p/island", 503);
  const api = await get("/api/projects/island");
  expect(api.status).toBe(503);
  expect(api.headers.get("content-type")).toContain("application/json");
});

it("shows the app when a visitor is rate limited", async () => {
  let last = 200;
  for (let i = 0; i < 245 && last !== 429; i++)
    last = (await get("/privacy")).status;
  await expectApp("/privacy", 429);
  expect(await (await get("/api/nope")).json()).toEqual({
    error: "Too many requests. Try again in a minute.",
  });
});
