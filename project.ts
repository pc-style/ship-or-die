import { useCallback, useEffect, useRef, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "./convex/_generated/api.js";
import { health } from "./health.ts";
import { copy } from "./copy.ts";

type Project = NonNullable<FunctionReturnType<typeof api.projects.get>> & {
  canEdit: boolean;
  now: number;
};

export async function request(
  path: string,
  data?: object,
  signal?: AbortSignal,
) {
  const response = await fetch(`/api/${path}`, {
    signal,
    method: data ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error("Could not reach Ship or Die. Try again.");
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error || "Unable to complete request. Try again.");
  return result;
}

export async function createProject(data: {
  name: string;
  description: string;
  repo: string;
  days: number;
}) {
  const { slug } = await request("projects", data);
  location.assign(`/p/${slug}`);
}

export function useProject(slug: string) {
  const [project, setProject] = useState<Project>();
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    try {
      const p: Project = await request(
        `projects/${slug}`,
        undefined,
        controller.signal,
      );
      setProject(p);
      setNow(p.now);
      setError("");
    } catch (err) {
      if (!controller.signal.aborted)
        setError(
          err instanceof Error ? err.message : "Could not load project.",
        );
    }
  }, [slug]);
  useEffect(() => {
    void refresh();
    const poll = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 15000);
    window.addEventListener("focus", refresh);
    return () => {
      pending.current?.abort();
      clearInterval(poll);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  useEffect(() => {
    if (!project) return;
    const shift = project.now - Date.now();
    const timer = setInterval(() => setNow(Date.now() + shift), 1000);
    return () => clearInterval(timer);
  }, [project]);
  async function update(url: string) {
    await request(`projects/${slug}/ship`, { url });
    await refresh();
  }
  const state =
    project &&
    health(project.ships[0]?.at ?? project.createdAt, project.days, now);
  return {
    project,
    now,
    error,
    refresh,
    update,
    state: state && {
      ...state,
      label: [copy.healthy, copy.late, copy.critical, copy.dead][state.stage],
    },
  };
}

// Your own name opens your island page, everyone else gets their public one.
export function islandPath(search: string, me?: string) {
  const name = search.trim().replace(/^@/, "");
  return me && name.toLowerCase() === me.toLowerCase()
    ? "/island"
    : `/@${encodeURIComponent(name)}`;
}
