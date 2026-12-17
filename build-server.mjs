import { build } from "vite";
import { execFileSync } from "node:child_process";
import { snapshot, report, loadData } from "./releases.ts";
import saved from "./releaseSnapshot.ts";

const initial = snapshot(saved);
if (
  !initial.records.length ||
  initial.records.some((r) => r.pending) ||
  report(loadData(), initial, initial.checked).launches.some(
    (l) => l.points === null,
  )
)
  throw new Error(
    "Refresh the verified startup snapshot under the current Jev policy before deploying.",
  );

// Convex injects the deployment URL only into the build process.
const url = new URL(process.env.VITE_CONVEX_URL);
await build({
  publicDir: false,
  build: { ssr: "server.ts", outDir: "backend" },
  define: { "process.env.VITE_CONVEX_URL": JSON.stringify(url.origin) },
});

if (process.env.VERCEL) {
  const production = process.env.VERCEL_ENV === "production";
  const { SERVER_KEY, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET } = process.env;
  const APP_ORIGIN = production ? process.env.APP_ORIGIN : undefined;
  const deployment = /^https:\/\/([a-z0-9-]+)\.convex\.cloud$/.exec(
    url.origin,
  )?.[1];
  if (
    !deployment ||
    !/^[a-f0-9]{64}$/i.test(SERVER_KEY ?? "") ||
    (production &&
      (!GITHUB_CLIENT_ID ||
        !GITHUB_CLIENT_SECRET ||
        !APP_ORIGIN ||
        new URL(APP_ORIGIN).origin !== APP_ORIGIN ||
        !APP_ORIGIN.startsWith("https://")))
  ) {
    throw new Error(
      "Check the hosted Convex URL, SERVER_KEY, GitHub App credentials and HTTPS APP_ORIGIN.",
    );
  }
  // Refuse to overwrite an existing key: changing it invalidates cookies and encrypted grants.
  // Production keys already select a single deployment. Only preview keys need an explicit target.
  const target = production ? [] : ["--deployment", deployment];
  execFileSync("convex", ["env", "set", ...target], {
    input:
      `SERVER_KEY=${SERVER_KEY}\n` +
      (APP_ORIGIN ? `APP_ORIGIN=${APP_ORIGIN}\n` : ""),
    stdio: ["pipe", "ignore", "ignore"],
  });
}
