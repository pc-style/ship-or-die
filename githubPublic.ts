export async function publicGitHub(...segments: (string | number)[]) {
  const url = new URL("https://api.github.com");
  url.pathname = segments
    .map((segment) => {
      if (segment === "." || segment === ".." || !segment)
        throw new Error("Invalid GitHub path segment");
      return encodeURIComponent(segment);
    })
    .join("/");
  const token = process.env.GITHUB_PUBLIC_READ_TOKEN;
  const options: RequestInit = {
    headers: {
      "User-Agent": "Ship-or-Die",
      Accept: "application/vnd.github+json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(8000),
    redirect: "manual",
  };
  const response = await fetch(url.href, options);
  if (response.status !== 301 || segments[0] !== "repos") return response;

  // GitHub redirects renamed repositories to their numeric ID. Rebuild the
  // same lookup on the fixed origin rather than forwarding the token to Location.
  const moved =
    /^(?:https:\/\/api\.github\.com)?\/repositories\/([1-9]\d*)(\/.*)?$/.exec(
      response.headers.get("location") ?? "",
    );
  const suffix = url.pathname.replace(/^\/repos\/[^/]+\/[^/]+/, "");
  if (!moved || (moved[2] ?? "") !== suffix) return response;
  await response.body?.cancel();
  url.pathname = `/repositories/${moved[1]}${suffix}`;
  return fetch(url.href, options);
}
