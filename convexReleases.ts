export type Release = {
  at: number;
  title: string;
  url: string;
  excerpt: string;
};

const ENDPOINT = "https://hidden-ptarmigan-745.convex.cloud/api/query";
const WINDOW_MS = 12 * 7 * 24 * 60 * 60 * 1000;
const PAGE_SIZE = 100;
const MAX_PAGES = 20;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// Fetches Convex product releases from ship.convex.dev, newest first. Pages until the
// feed reaches a release older than 12 weeks (so callers can see the gap before the
// window) or ends. Throws on any network, HTTP, or response-shape failure.
export async function convexReleases(
  signal: AbortSignal,
  now = Date.now(),
): Promise<Release[]> {
  const cutoff = now - WINDOW_MS;
  const releases = new Map<string, Release>();
  let cursor: string | null = null;

  for (let pages = 0; pages < MAX_PAGES; pages++) {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        path: "events:listEventsPaginated",
        args: { paginationOpts: { numItems: PAGE_SIZE, cursor } },
        format: "json",
      }),
      signal,
    });
    if (!res.ok) throw new Error(`Convex changelog: HTTP ${res.status}`);

    const body: unknown = await res.json();
    if (!isObject(body) || body.status !== "success" || !isObject(body.value)) {
      const message =
        isObject(body) && typeof body.errorMessage === "string"
          ? body.errorMessage
          : "unexpected response";
      throw new Error(`Convex changelog: ${message}`);
    }
    const { page, isDone, continueCursor } = body.value;
    if (
      !Array.isArray(page) ||
      typeof isDone !== "boolean" ||
      typeof continueCursor !== "string"
    ) {
      throw new Error("Convex changelog: unexpected page shape");
    }

    let olderRelease = false;
    for (const event of page) {
      if (!isObject(event)) continue;
      const { type, stamp, title, slug } = event;
      // randomImprovement events duplicate releases and roadmap items; only releases count.
      if (type !== "productRelease") continue;
      if (typeof stamp !== "number" || !Number.isFinite(stamp) || stamp <= 0)
        continue;
      if (typeof title !== "string" || !title.trim()) continue;
      if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]*$/i.test(slug))
        continue;
      const at = Math.trunc(stamp);
      if (at < cutoff) olderRelease = true;
      if (!releases.has(slug)) {
        releases.set(slug, {
          at,
          title: title.trim(),
          excerpt:
            typeof event.comment === "string"
              ? event.comment.replace(/^##? [\dv.]+\s*/, "").trim()
              : "",
          url: `https://ship.convex.dev/changelog/${slug}`,
        });
      }
    }

    if (isDone || olderRelease) return sorted(releases);
    if (continueCursor === cursor)
      throw new Error("Convex changelog: pagination cursor did not advance");
    cursor = continueCursor;
  }

  throw new Error(
    `Convex changelog: no data older than 12 weeks within ${MAX_PAGES} pages`,
  );
}

function sorted(releases: Map<string, Release>): Release[] {
  return [...releases.values()].sort((a, b) => b.at - a.at);
}
