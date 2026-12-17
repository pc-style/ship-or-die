import type { events } from "./telemetry";
import type { z } from "zod";

export function measure(event: z.infer<typeof events>["event"]) {
  if (
    navigator.doNotTrack === "1" ||
    ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl)
  )
    return;
  try {
    const session = sessionStorage.getItem("visit") || crypto.randomUUID();
    sessionStorage.setItem("visit", session);
    navigator.sendBeacon(
      "/api/events",
      new Blob([JSON.stringify({ event, session })], {
        type: "application/json",
      }),
    );
  } catch {
    // Private browsing may disable session storage.
  }
}
