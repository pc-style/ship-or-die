export async function syncSignature(
  key: string,
  timestamp: number,
  kind = "runs",
) {
  const encoder = new TextEncoder();
  const secret = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    secret,
    encoder.encode(
      `${kind === "runs" ? "sync" : "releases:sync"}:${timestamp}`,
    ),
  );
  return Array.from(new Uint8Array(signature), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
