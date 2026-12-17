import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { cadenceDays } from "./schema";

const REPO_PATTERN = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;

type ErrorCode =
  "UNAUTHORIZED" | "FORBIDDEN" | "NOT_FOUND" | "INVALID" | "DUPLICATE_PROOF";

function fail(code: ErrorCode, message: string): never {
  throw new ConvexError({ code, message });
}

function requireServerKey(serverKey: string) {
  const expected = process.env.SERVER_KEY;
  if (!expected || serverKey !== expected) {
    fail("UNAUTHORIZED", "Invalid server key");
  }
}

function text(field: string, value: string, max: number, required = true) {
  const trimmed = value.trim();
  if (required && trimmed.length === 0) fail("INVALID", `${field} is required`);
  if (trimmed.length > max)
    fail("INVALID", `${field} is longer than ${max} characters`);
  return trimmed;
}

function repoName(value: string) {
  const repo = value.trim();
  const name = repo.split("/")[1];
  if (!REPO_PATTERN.test(repo) || name === "." || name === "..") {
    fail("INVALID", "repo must look like owner/repository");
  }
  return repo;
}

function proofUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    fail("INVALID", "url is not a valid URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    fail("INVALID", "url must use http or https");
  }
  if (url.href.length > 2048) fail("INVALID", "url is too long");
  return url.href;
}

function slugify(name: string) {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
  return slug || "project";
}

async function uniqueSlug(ctx: MutationCtx, name: string) {
  const base = slugify(name);
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const taken = await ctx.db
      .query("projects")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!taken) return slug;
  }
}

async function authorizedProject(
  ctx: MutationCtx,
  slug: string,
  tokenHash: string,
) {
  const project = await ctx.db
    .query("projects")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .unique();
  if (!project || project.demo) fail("NOT_FOUND", "Project not found");
  if (project.tokenHash !== tokenHash)
    fail("FORBIDDEN", "Invalid project token");
  return project;
}

export const create = mutation({
  args: {
    serverKey: v.string(),
    name: v.string(),
    description: v.string(),
    owner: v.string(),
    repo: v.string(),
    repoId: v.optional(v.number()),
    days: cadenceDays,
    tokenHash: v.string(),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    requireServerKey(args.serverKey);
    const name = text("name", args.name, 80);
    const description = text("description", args.description, 500, false);
    const owner = text("owner", args.owner, 80);
    const repo = repoName(args.repo);
    if (args.tokenHash.length === 0) fail("INVALID", "tokenHash is required");

    const now = Date.now();
    const slug = await uniqueSlug(ctx, name);
    await ctx.db.insert("projects", {
      slug,
      name,
      description,
      owner,
      repo,
      repoId: args.repoId,
      days: args.days,
      tokenHash: args.tokenHash,
      demo: false,
      createdAt: now,
      offset: 0,
    });

    return slug;
  },
});

export const get = query({
  args: { slug: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      name: v.string(),
      description: v.string(),
      owner: v.string(),
      repo: v.string(),
      repoId: v.optional(v.number()),
      days: cadenceDays,
      createdAt: v.number(),
      ships: v.array(
        v.object({ title: v.string(), url: v.string(), at: v.number() }),
      ),
    }),
  ),
  handler: async (ctx, { slug }) => {
    const project = await ctx.db
      .query("projects")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!project || project.demo) return null;
    const ships = await ctx.db
      .query("ships")
      .withIndex("by_project_at", (q) => q.eq("projectId", project._id))
      .order("desc")
      .collect();
    return {
      name: project.name,
      description: project.description,
      owner: project.owner,
      repo: project.repo,
      repoId: project.repoId,
      days: project.days,
      createdAt: project.createdAt,
      ships: ships.map(({ title, url, at }) => ({ title, url, at })),
    };
  },
});

export const ship = mutation({
  args: {
    serverKey: v.string(),
    slug: v.string(),
    tokenHash: v.string(),
    title: v.string(),
    url: v.string(),
    expectedLast: v.optional(v.number()),
    canonicalRepo: v.optional(v.string()),
  },
  returns: v.object({ title: v.string(), url: v.string(), at: v.number() }),
  handler: async (ctx, args) => {
    requireServerKey(args.serverKey);
    const project = await authorizedProject(ctx, args.slug, args.tokenHash);
    const title = text("title", args.title, 140);
    const url = proofUrl(args.url);
    const duplicate = await ctx.db
      .query("ships")
      .withIndex("by_project_url", (q) =>
        q.eq("projectId", project._id).eq("url", url),
      )
      .first();
    if (duplicate) fail("DUPLICATE_PROOF", "This commit was already posted.");

    if (args.expectedLast !== undefined) {
      const latest = await ctx.db
        .query("ships")
        .withIndex("by_project_at", (q) => q.eq("projectId", project._id))
        .order("desc")
        .first();
      if ((latest?.at ?? project.createdAt) !== args.expectedLast)
        fail("INVALID", "Another update was posted. Refresh and try again.");
    }
    if (args.canonicalRepo && args.canonicalRepo !== project.repo) {
      await ctx.db.patch(project._id, {
        repo: args.canonicalRepo,
        owner: args.canonicalRepo.split("/")[0],
      });
    }

    // The new deadline is this timestamp plus one cadence, on the project clock.
    const at = Date.now();
    await ctx.db.insert("ships", { projectId: project._id, title, url, at });
    return { title, url, at };
  },
});
