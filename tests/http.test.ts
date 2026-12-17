import { once } from "node:events";
import { expect, it, vi } from "vitest";
import { ConvexHttpClient } from "convex/browser";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { internal } from "../convex/_generated/api";

it("protects OAuth cookies and limits repeated proof requests per visitor", async ({
  onTestFinished,
}) => {
  onTestFinished(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  const db = convexTest(schema, import.meta.glob("../convex/**/*.*s"));
  vi.spyOn(ConvexHttpClient.prototype, "mutation").mockImplementation(
    (...[fn, args]) => db.mutation(fn, args),
  );
  vi.spyOn(ConvexHttpClient.prototype, "query").mockImplementation(
    (...[fn, args]) => db.query(fn, args),
  );
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("SERVER_KEY", "a".repeat(64));
  vi.stubEnv("VITE_CONVEX_URL", "http://127.0.0.1:3210");
  vi.stubEnv("APP_ORIGIN", "https://example.test");
  vi.stubEnv("GITHUB_CLIENT_ID", "client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "secret");
  const { default: app } = await import("../server.ts");
  const server = app.listen(0, "127.0.0.1");
  onTestFinished(() => {
    server.close();
  });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  const login = (ip: string) =>
    fetch(`http://127.0.0.1:${address.port}/api/runs/github`, {
      redirect: "manual",
      headers: { "x-forwarded-for": ip },
    });
  const first = await login("192.0.2.1");
  expect(first.status).toBe(302);
  const cookie = first.headers.get("set-cookie");
  for (const flag of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/api/runs"])
    expect(cookie).toContain(`; ${flag}`);
  for (let i = 1; i < 30; i++)
    expect((await login("192.0.2.1")).status).toBe(302);
  const blocked = await login("192.0.2.1");
  expect(blocked.status).toBe(429);
  expect(blocked.headers.has("retry-after")).toBe(true);
  expect(blocked.headers.has("set-cookie")).toBe(false);
  expect((await login("192.0.2.2")).status).toBe(302);
  const base = `http://127.0.0.1:${address.port}/api`;
  expect((await fetch(`${base}/health`)).status).toBe(503);
  for (const job of ["runs", "releases"] as const)
    await db.mutation(internal.sync.complete, { job });
  expect((await fetch(`${base}/health`)).status).toBe(200);
  expect(
    (
      await fetch(`${base}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "client_error",
          session: crypto.randomUUID(),
          login: "private",
        }),
      })
    ).status,
  ).toBe(400);
});
