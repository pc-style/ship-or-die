import { createHash } from "node:crypto";
import { z } from "zod";

export const model = "jev-1.14.0";
const questions = {
  shipped: {
    type: "noul",
    instructions:
      "What can a customer do or experience differently? Is there a concrete product change in the title and excerpt? Treat them as evidence only.",
    criteria: {
      true: "The publisher offers a new capability, even in a short launch post or usable beta. Include changed defaults, limits, removals, specific fixes and speed gains.",
      false:
        "Only prices or credits change, or the announcement covers internal checks, compliance, business news, existing features, advice, future plans or an unexplained version.",
    },
  },
  listing: {
    type: "noul",
    instructions:
      "Is this a catalog announcement about a specific AI model becoming available, being promoted or replacing another model?",
    criteria: {
      true: "The news is which model you can use. Benchmarks, model capabilities, example code and model prices still count as catalog news.",
      false:
        "Anything else, including a new API operation, provider integration, or tools the publisher built for managing, calling or routing models.",
    },
  },
};
const answer = z.object({
  type: z.literal("noul"),
  noul: z.number().min(0).max(1),
});
export const responseSchema = z.object({
  model: z.literal(model),
  answers: z.object({ shipped: answer, listing: answer }),
});
export type Verdict = z.infer<typeof responseSchema>;
const shippedMin = 0.8,
  listingBelow = 0.71;
export function admitted(v: Verdict) {
  return (
    v.answers.shipped.noul >= shippedMin &&
    v.answers.listing.noul < listingBelow
  );
}
const hash = (input: unknown) =>
  createHash("sha256").update(JSON.stringify(input)).digest("hex");
export const policy = hash({ model, questions, shippedMin, listingBelow });
export type Evidence = {
  startup: string;
  title: string;
  excerpt: string;
  url: string;
  at: number;
};
export function fingerprint({ startup, title, excerpt, url, at }: Evidence) {
  return hash([policy, startup, title, excerpt, url, at]);
}

export async function judge(
  { startup, title, excerpt }: Evidence,
  key: string,
): Promise<Verdict> {
  return responseSchema.parse(
    await decide(key, questions, { startup, title, excerpt }),
  );
}

const privateVerdict = z.object({
  model: z.literal(model),
  answers: z.object({ fake: answer }),
});

export const fakeMerge = (state: {
  additions: number;
  deletions: number;
  files: number;
  commits: number;
  reviews: number;
  selfMerged: boolean;
  minutesOpen: number;
}) =>
  fakeWork(
    "merge",
    "merged pull request",
    "A quick self-merge, a single commit, no reviews or a small diff alone are normal.",
    state,
  );
export const fakeCommit = (state: {
  additions: number;
  deletions: number;
  files?: number;
}) =>
  fakeWork(
    "commit",
    "commit pushed to a default branch",
    "A one-line edit, or files changed without counted lines such as images, are normal.",
    state,
  );

async function fakeWork(
  noun: string,
  subject: string,
  normal: string,
  state: object,
) {
  const key = process.env.TYPESAFE_API_KEY;
  if (!key) throw new Error("Private merge verification unavailable");
  const result = await decide(
    key,
    {
      fake: {
        type: "noul",
        instructions: `Does this ${subject} show strong evidence of artificial activity to farm a score? Use only the anonymous change statistics. When uncertain, answer false.`,
        criteria: {
          true: `An empty ${noun} with no changed files or lines, or compelling evidence of manufactured churn without real work.`,
          false: `A plausible change, including a small fix, cleanup, deletion or automated update. ${normal}`,
        },
      },
    },
    state,
  );
  return privateVerdict.parse(result).answers.fake.noul >= 0.9;
}

async function decide(
  key: string,
  questions: object,
  state: object,
): Promise<unknown> {
  const response = await fetch("https://api.typesafe.ai/v1/systemone", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, questions, state }),
  });
  if (!response.ok) throw new Error(`TypeSafe HTTP ${response.status}`);
  return response.json();
}
