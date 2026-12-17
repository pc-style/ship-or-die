import { createStep, createWorkflow } from "@mastra/core/workflows";
import { z } from "zod";

export const repository = z
  .string()
  .trim()
  .transform((s) =>
    s.replace(/^https:\/\/github\.com\//i, "").replace(/\/$/, ""),
  )
  .pipe(
    z
      .string()
      .regex(/^[a-z\d-]{1,39}\/[\w.-]{1,100}$/i)
      .refine((value) => ![".", ".."].includes(value.split("/")[1])),
  )
  .transform((s) => s.toLowerCase());
const request = z.object({
  repo: repository,
  url: z.string(),
  since: z.number(),
});
const reference = request.extend({ sha: z.string() });
const receipt = z.object({ url: z.string(), title: z.string() });
const failure = z.object({ error: z.string() });

async function github(path: string) {
  const token = process.env.GITHUB_PUBLIC_READ_TOKEN;
  return fetch(`https://api.github.com/${path}`, {
    headers: {
      "User-Agent": "Ship-or-Die",
      Accept: "application/vnd.github+json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(8000),
    redirect: "follow",
  });
}
function unavailable(response: Response) {
  if (
    response.status === 429 ||
    response.headers.get("x-ratelimit-remaining") === "0"
  )
    return "GitHub request limit reached. Try again in an hour.";
  return "GitHub is unavailable. Try again later.";
}
export async function resolveRepo(repo: string, id?: number) {
  const response = await github(id ? `repositories/${id}` : `repos/${repo}`);
  if (!response.ok)
    return {
      error:
        response.status === 404
          ? "Public repository not found. Check the owner and name."
          : unavailable(response),
    };
  const data = await response.json();
  if (data.private !== false) return { error: "Choose a public repository." };
  return {
    repo: repository.parse(data.full_name),
    repoId: z.number().parse(data.id),
  };
}

const identify = createStep({
  id: "match-repository",
  inputSchema: request,
  outputSchema: reference,
  execute: async ({ inputData, bail }) => {
    const match =
      /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:pull\/\d+\/)?commits?\/([a-f0-9]{7,40})\/?(?:[?#].*)?$/i.exec(
        inputData.url.trim(),
      );
    if (!match || match[1].toLowerCase() !== inputData.repo)
      return bail({
        error: `Use a commit link from github.com/${inputData.repo}.`,
      });
    return { ...inputData, sha: match[2].toLowerCase() };
  },
});
const verify = createStep({
  id: "verify-public-change",
  inputSchema: reference,
  outputSchema: receipt,
  execute: async ({ inputData: { repo, sha, since }, bail }) => {
    const response = await github(`repos/${repo}/commits/${sha}`);
    if (!response.ok)
      return bail({
        error: [404, 422].includes(response.status)
          ? "No public commit found at that link."
          : unavailable(response),
      });
    const data = await response.json();
    const date = Date.parse(data.commit.committer.date);
    if (!data.sha.startsWith(sha) || !data.files?.length)
      return bail({ error: "Choose a commit that changes files." });
    if (date > Date.now() + 600000)
      return bail({
        error: "This commit is dated in the future. Check your clock.",
      });
    if (!(date >= since))
      return bail({
        error:
          "Choose a commit made since the clock started or your last update.",
      });
    return {
      url: `https://github.com/${repo}/commit/${data.sha}`,
      title:
        data.commit.message.split("\n")[0].trim().slice(0, 100) ||
        `Commit ${sha.slice(0, 7)}`,
    };
  },
});
const workflow = createWorkflow({
  id: "shipping-proof",
  inputSchema: request,
  outputSchema: z.union([receipt, failure]),
})
  .then(identify)
  .then(verify)
  .commit();

export async function checkProof(inputData: z.infer<typeof request>) {
  const run = await workflow.createRun();
  const result = await run.start({ inputData });
  if (result.status === "success") return result.result;
  return { error: "Could not reach GitHub. Try again." };
}
