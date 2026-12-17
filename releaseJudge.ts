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
  const response = await fetch("https://api.typesafe.ai/v1/systemone", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      questions,
      state: { startup, title, excerpt },
    }),
  });
  if (!response.ok) throw new Error(`TypeSafe HTTP ${response.status}`);
  return responseSchema.parse(await response.json());
}
