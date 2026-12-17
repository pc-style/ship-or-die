import { z } from "zod";

export const events = z.strictObject({
  session: z.uuid(),
  event: z.enum([
    "island_lookup",
    "github_connected",
    "invite_shared",
    "run_joined",
    "client_error",
  ]),
});

export async function capture(
  event: z.infer<typeof events>["event"],
  session: string,
) {
  const token = process.env.POSTHOG_PROJECT_TOKEN;
  if (!token) return;
  const response = await fetch("https://eu.i.posthog.com/i/v0/e/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(2500),
    body: JSON.stringify({
      api_key: token,
      event,
      properties: {
        distinct_id: session,
        $process_person_profile: false,
        $geoip_disable: true,
        $ip: null,
      },
    }),
  });
  if (!response.ok) throw new Error("Event ingestion unavailable");
}
