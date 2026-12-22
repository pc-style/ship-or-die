import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { CircleCheck, Plus, Share, ArrowUpRight } from "lucide-react";
import { copy } from "./copy";
import { health } from "./health";
import { createProject, useProject } from "./project";
import "./style.css";
import { MyIsland, Runs, loginResult } from "./Runs";
import { Guide } from "./Guide";
import { measure } from "./measure";
import { Startups } from "./Startups";
import { Home } from "./Home";
import { Ocean } from "./Ocean";
import { Crash, NotFound, Trouble } from "./Trouble";

function countdown(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  const pad = (n: number) => String(n % 60).padStart(2, "0");
  const days = Math.floor(seconds / 86400);
  return `${days ? `${days}d ` : ""}${Math.floor(seconds / 3600) % 24}h ${pad(Math.floor(seconds / 60))}m ${pad(seconds)}s`;
}

function Page({ slug }: { slug: string }) {
  const { project: p, state, now, update, error, refresh } = useProject(slug);
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const timer = useRef<number>(0);
  function notify(text: string) {
    setNotice(text);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(""), 3000);
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    try {
      await fn();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Try again.");
    } finally {
      setBusy(false);
    }
  }
  function open() {
    setNotice("");
    setProblem("");
    dialog.current?.showModal();
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void run(async () => {
      await update(String(fields.get("url")));
      dialog.current?.close();
      notify(
        state?.missed ? copy.recovered : "Commit verified. Deadline reset.",
      );
    });
  }
  if ((!p || !state) && error === "Project not found.")
    return (
      <NotFound
        title="Project not found"
        text="No project lives at this link. Check it or start your own."
      >
        <a href="/solo">New project</a>
      </NotFound>
    );
  if ((!p || !state) && error) return <Trouble text={error} retry={refresh} />;
  if (!p || !state) return <main className="loading">Loading island…</main>;
  const cadence = p.days === 1 ? "daily" : `every ${p.days} days`;
  return (
    <>
      <title>{`${p.name} · ${state.label} · Ship or Die`}</title>
      <header>
        <a href="/" className="brand">
          <img width="36" height="36" src="/ship-or-die.svg" alt="" />
          Ship or Die
        </a>
        <section>
          <a href="/runs" className="run-link">
            Runs
          </a>
          <button
            aria-label="Share"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  location.origin + location.pathname,
                );
                notify("Public link copied.");
              } catch {
                prompt("Copy public link", location.origin + location.pathname);
              }
            }}
          >
            <Share size={17} />
            <span className="share">Share</span>
          </button>
          <button
            className="post"
            disabled={busy}
            onClick={() => (p.canEdit ? open() : location.assign("/solo"))}
          >
            <Plus size={16} />
            {p.canEdit ? "Post update" : "New project"}
          </button>
        </section>
      </header>
      <main>
        <div className="hero">
          <div
            className="world"
            role="img"
            aria-label={
              [
                "A flowering island with a lit cabin",
                "An island losing its leaves",
                "A dying tree and a dark cabin",
                "A crumbling island with a bare tree and an abandoned cabin",
              ][state.stage]
            }
          >
            {[0, 1, 2, 3].map((i) => (
              <img
                key={i}
                width={212}
                height={100}
                alt=""
                src={`/island-${i}.png`}
                className={state.stage === i ? "visible" : ""}
              />
            ))}
          </div>
          <h1>{p.name}</h1>
          {p.description && <p>{p.description}</p>}
          <div className="by">
            <a
              href={`https://github.com/${p.repo}`}
              target="_blank"
              rel="noreferrer"
            >
              {p.repo}
            </a>{" "}
            · Ships {cadence}
          </div>
          <div className="life">
            <svg
              aria-hidden="true"
              width="19"
              height="17"
              viewBox="0 0 11 10"
              fill={["#4a9e48", "#d28927", "#c54833", "#575356"][state.stage]}
            >
              <path d="M1 1h1V0h2v1h1v1h1V1h1V0h2v1h1v1h1v3h-1v1H9v1H8v1H7v1H6v1H5V9H4V8H3V7H2V6H1V5H0V2h1z" />
              <path fill="#fff8" d="M2 2h2v1H3v1H2z" />
            </svg>
            <span aria-live="polite">{state.label}</span> ·{" "}
            <span id="clock">
              {state.missed
                ? `${state.missed} missed deadline${state.missed === 1 ? "" : "s"}`
                : `Ship in ${countdown(state.deadline - now)}`}
            </span>
          </div>
          {error && <p role="alert">{error}</p>}
          {problem && !dialog.current?.open && <p role="alert">{problem}</p>}
        </div>
        <h2>Shipping history</h2>
        {p.ships.length === 0 &&
          (p.canEdit ? (
            <button className="first" onClick={() => open()}>
              <Plus size={16} />
              Post your first commit
            </button>
          ) : (
            <p>No shipments yet.</p>
          ))}
        {p.ships.map((s, i) => {
          const date = new Date(s.at);
          const hours = Math.floor((now - s.at) / 3600000);
          const { missed } = health(
            p.ships[i + 1]?.at ?? p.createdAt,
            p.days,
            s.at,
          );
          return (
            <article key={s.url}>
              <CircleCheck size={19} color="#60904a" />
              <div>
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.title} <ArrowUpRight size={14} />
                </a>
                {missed > 0 && (
                  <small>
                    Recovered after {missed} missed deadline
                    {missed === 1 ? "" : "s"}
                  </small>
                )}
              </div>
              <time dateTime={date.toISOString()} title={date.toLocaleString()}>
                {now - s.at < 60000
                  ? "Just now"
                  : hours < 1
                    ? `${Math.floor((now - s.at) / 60000)}m ago`
                    : hours < 24
                      ? `${hours}h ago`
                      : date.toLocaleDateString("en-US", {
                          year:
                            date.getFullYear() !== new Date(now).getFullYear()
                              ? "numeric"
                              : undefined,
                          month: "short",
                          day: "numeric",
                        })}
              </time>
            </article>
          );
        })}
        {p.canEdit && p.ships.length > 0 && (
          <button className="another" onClick={() => location.assign("/solo")}>
            New project
          </button>
        )}
      </main>
      <dialog
        ref={dialog}
        aria-labelledby="heading"
        onClose={() => {
          setProblem("");
          dialog.current?.querySelector("form")?.reset();
        }}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <form onSubmit={submit}>
          <h3 id="heading">Post update</h3>
          <p>{copy.proof}</p>
          <label>
            Commit from {p.repo}
            <input
              name="url"
              type="url"
              required
              placeholder="https://github.com/…"
            />
          </label>
          <p>
            Choose a commit made since{" "}
            {p.ships.length ? "your last update" : "you started the clock"}.
          </p>
          {problem && <p role="alert">{problem}</p>}
          <footer>
            <button
              type="button"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            <button disabled={busy} className="post">
              {busy ? "Verifying…" : "Verify & post"}
            </button>
          </footer>
        </form>
      </dialog>
      {notice && <div role="status">{notice}</div>}
    </>
  );
}

function Solo() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await createProject({
        name: String(fields.get("name")),
        repo: String(fields.get("repo")),
        description: String(fields.get("description")),
        days: Number(fields.get("days")),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create project.");
      setBusy(false);
    }
  }
  return (
    <div className="contest">
      <header>
        <a className="brand" href="/">
          <img width="36" height="36" src="/ship-or-die.svg" alt="" />
          Ship or Die
        </a>
        <section>
          <a href="/runs">Compete</a>
        </section>
      </header>
      <main className="setup">
        <form onSubmit={submit}>
          <h1>{copy.create}</h1>
          <p>{copy.intro}</p>
          <label>
            Project name
            <input name="name" required maxLength={40} placeholder="Drift" />
          </label>
          <label>
            Public GitHub repository
            <input name="repo" required placeholder="owner/repo" />
          </label>
          <label>
            Description (optional)
            <input name="description" maxLength={140} />
          </label>
          <label>
            Shipping schedule
            <select name="days">
              <option value="1">Daily</option>
              <option value="3">Every 3 days</option>
              <option value="7">Weekly</option>
            </select>
          </label>
          <p>
            Save the public link. Only this browser can post updates, and
            clearing cookies removes access.
          </p>
          {error && <p role="alert">{error}</p>}
          <footer>
            <button className="post" disabled={busy}>
              {busy ? "Creating…" : "Create project"}
            </button>
          </footer>
        </form>
      </main>
    </div>
  );
}
window.addEventListener("error", () => measure("client_error"));
window.addEventListener("unhandledrejection", () => measure("client_error"));
const root = createRoot(document.getElementById("root")!);
const show = (page: ReactNode) => root.render(<Crash>{page}</Crash>);
const slug = /^\/p\/([a-z0-9-]+)\/?$/.exec(location.pathname)?.[1];
const login = /^\/@([^/]+)\/?$/.exec(location.pathname)?.[1];
if (slug) show(<Page slug={slug} />);
else if (login) show(<MyIsland preview={login} />);
else if (location.pathname === "/") show(<Home />);
else if (/^\/(privacy|support|terms|leaderboard)\/?$/.test(location.pathname))
  show(<Guide page={location.pathname.split("/")[1]} />);
else if (/^\/ocean\/?$/.test(location.pathname))
  show(<Ocean failed={loginResult === "failed"} />);
else if (/^\/startups(?:\/[^/]+)?\/?$/.test(location.pathname))
  show(<Startups id={location.pathname.split("/")[2]} />);
else if (/^\/(runs(?:\/[^/]+)?|island)\/?$/.test(location.pathname))
  show(<Runs />);
else if (/^\/solo\/?$/.test(location.pathname)) show(<Solo />);
else show(<NotFound />);
