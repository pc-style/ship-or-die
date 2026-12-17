import { z } from "zod";

/** A failed GitHub check. Its message is safe to show the player. */
export class RaceProofError extends Error {
  override name = "RaceProofError";
}

function fail(message: string): never {
  throw new RaceProofError(message);
}
const UNAVAILABLE = "GitHub is unavailable. Try again later.";

async function github(path: string, missing: string): Promise<unknown> {
  const token = process.env.GITHUB_PUBLIC_READ_TOKEN;
  let response: Response;
  try {
    response = await fetch(`https://api.github.com/${path}`, {
      headers: {
        "User-Agent": "Ship-or-Die",
        Accept: "application/vnd.github+json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(8000),
      redirect: "follow",
    });
  } catch {
    fail(UNAVAILABLE);
  }
  if (response.status === 404 || response.status === 451) fail(missing);
  if (!response.ok)
    fail(
      response.status === 429 ||
        response.headers.get("x-ratelimit-remaining") === "0"
        ? "GitHub request limit reached. Try again in an hour."
        : UNAVAILABLE,
    );
  return response.json().catch(() => fail(UNAVAILABLE));
}

function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) fail(UNAVAILABLE);
  return result.data;
}

/** The path of an https link on exactly this host, without a trailing slash. */
function pathOn(host: string, value: string) {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return "";
  }
  if (
    value.length > 500 ||
    url.protocol !== "https:" ||
    url.hostname !== host ||
    url.port ||
    url.username ||
    url.password
  )
    return "";
  return url.pathname.replace(/\/$/, "");
}

const id = z.number().int().positive();
const account = z.object({ id, login: z.string().min(1), type: z.string() });
const isHuman = (user: z.infer<typeof account> | null | undefined) =>
  user?.type === "User" && !/\[bot\]$/i.test(user.login);

const gist = z.object({
  public: z.boolean(),
  owner: account.nullish(),
  files: z.record(
    z.string(),
    z.object({
      content: z.string().optional(),
      truncated: z.boolean().optional(),
    }),
  ),
});

/** Accept one challenge line, including the final newline some editors save. */
export async function verifyGist(url: string, challenge: string) {
  if (typeof challenge !== "string" || challenge.length < 16)
    fail("Start a new GitHub check and try again.");
  const match = /^\/(?:[a-z\d-]{1,39}\/)?([\da-f]{1,32})$/i.exec(
    pathOn("gist.github.com", url),
  );
  if (!match) fail("Use a gist link like https://gist.github.com/you/abc123.");
  const data = parse(
    gist,
    await github(
      `gists/${match[1].toLowerCase()}`,
      "No public gist found at that link.",
    ),
  );
  if (!data.public) fail("Make the gist public, not secret.");
  const owner = data.owner;
  if (!owner || !isHuman(owner))
    fail("Use a gist from your personal GitHub account, not a bot.");
  const proven = Object.values(data.files).some(
    (file) =>
      !file.truncated && file.content?.replace(/\r?\n$/, "") === challenge,
  );
  if (!proven)
    fail("The gist file must contain only the check code, with nothing added.");
  return { id: owner.id, login: owner.login };
}

const repository = z.object({
  id,
  full_name: z.string().regex(/^[a-z\d-]{1,39}\/[\w.-]{1,100}$/i),
  private: z.boolean(),
  visibility: z.string().optional(),
  default_branch: z.string().min(1).optional(),
});
const pull = z.object({
  id,
  number: id,
  merged: z.boolean(),
  merged_at: z.string().nullable(),
  user: account.nullable(),
  base: z.object({ ref: z.string(), repo: repository }),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
});
const PRIVATE = "Choose a pull request in a public repository.";
const isPublic = (repo: z.infer<typeof repository>) =>
  repo.private === false && (repo.visibility ?? "public") === "public";

/** Returns a merged, human-authored pull request into a public repository's default branch. */
export async function verifyPull(url: string) {
  const match =
    /^\/([a-z\d][a-z\d-]{0,38})\/([\w.-]{1,100})\/pull\/([1-9]\d{0,9})(?:\/(?:files|commits|checks))?$/i.exec(
      pathOn("github.com", url),
    );
  if (!match || [".", ".."].includes(match[2]))
    fail(
      "Use a pull request link like https://github.com/owner/repo/pull/123.",
    );
  const [, owner, name, number] = match;
  const missing = "No public pull request found at that link.";
  const data = parse(
    pull,
    await github(`repos/${owner}/${name}/pulls/${number}`, missing),
  );
  const target = data.base.repo;
  if (data.number !== Number(number)) fail(UNAVAILABLE);
  if (!isPublic(target)) fail(PRIVATE);
  const mergedAt = Date.parse(data.merged_at ?? "");
  if (!data.merged || !Number.isFinite(mergedAt))
    fail("Choose a pull request that has been merged.");
  const author = data.user;
  if (!author || !isHuman(author))
    fail("Choose a pull request written by a person, not a bot.");
  let defaultBranch = target.default_branch;
  if (!defaultBranch) {
    const current = parse(
      repository,
      await github(`repositories/${target.id}`, missing),
    );
    if (current.id !== target.id || !current.default_branch) fail(UNAVAILABLE);
    if (!isPublic(current)) fail(PRIVATE);
    defaultBranch = current.default_branch;
  }
  if (data.base.ref !== defaultBranch)
    fail(`Choose a pull request merged into ${defaultBranch}.`);
  return {
    id: data.id,
    authorId: author.id,
    repoId: target.id,
    repo: target.full_name.toLowerCase(),
    number: data.number,
    mergedAt,
    lines: data.additions + data.deletions,
  };
}
