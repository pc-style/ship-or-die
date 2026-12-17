/** Proof lookups never send the read token to a redirected destination. */
export function publicGitHub(...segments: (string | number)[]) {
  const url = new URL("https://api.github.com");
  url.pathname = segments
    .map((segment) => {
      if (segment === "." || segment === ".." || !segment)
        throw new Error("Invalid GitHub path segment");
      return encodeURIComponent(segment);
    })
    .join("/");
  const token = process.env.GITHUB_PUBLIC_READ_TOKEN;
  return fetch(url.href, {
    headers: {
      "User-Agent": "Ship-or-Die",
      Accept: "application/vnd.github+json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
}
