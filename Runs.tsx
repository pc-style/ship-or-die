import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Clipboard,
  ChevronRight,
  Plus,
  Share,
  UserPlus,
  Clock,
  Cloud,
  ListOrdered,
  Flag,
} from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "./convex/_generated/api";
import { request } from "./project";
import { raceCopy as words } from "./raceCopy";
import { islandCopy } from "./islandCopy";
import { PublicIsland } from "./PublicIsland";
import { Notifications } from "./Notifications";
import { measure } from "./measure";
import { ReportAbuse } from "./Ocean";
import { NotFound, Trouble } from "./Trouble";
import { Copy } from "./CopyButton";
import { rewards, progress as lifetime } from "./rewards";
import { period, settlement, standings, type Player } from "./standings";
import "./race.css";

type Run = NonNullable<FunctionReturnType<typeof api.runs.get>>;
type Row = ReturnType<typeof standings>["rows"][number];
const labels = ["Alive", "Fading", "Dying", "Dead"];
const code = location.pathname.split("/")[2];
const accounts = new BroadcastChannel("ship-or-die-account");
export const loginResult = new URLSearchParams(location.search).get("login");
if (loginResult) {
  history.replaceState(null, "", location.pathname);
  if (loginResult === "ok") {
    accounts.postMessage("changed");
    request("runs/me")
      .then(({ authorized }) => {
        if (authorized) measure("github_connected");
      })
      .catch(() => {});
  }
}

export function Header({ children }: { children: ReactNode }) {
  return (
    <header>
      <a className="brand" href="/">
        <img width="36" height="36" src="/ship-or-die.svg" alt="" />
        Ship or Die
      </a>
      <section>{children}</section>
    </header>
  );
}
function useAction() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return { act, busy, error, setError };
}
async function enter(path: string, options: object) {
  const result = await request(path, options);
  const url = `/runs/${result.code}`;
  location.assign(url);
}
function Invite({ url, name }: { url: string; name: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (location.hash === "#invite") {
      history.replaceState(null, "", location.pathname);
      dialog.current?.showModal();
    }
  }, []);
  const field = useRef<HTMLTextAreaElement>(null);
  const [notice, setNotice] = useState("");
  function selectLink() {
    field.current?.focus();
    field.current?.select();
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      measure("invite_shared");
      setNotice("Link copied.");
    } catch {
      selectLink();
      setNotice("Link selected. Use Copy on your device.");
    }
  }
  async function share() {
    try {
      await navigator.share({
        title: name,
        text: `Join ${name} on Ship or Die`,
        url,
      });
      measure("invite_shared");
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      selectLink();
      setNotice("Sharing unavailable. Copy the link instead.");
    }
  }
  return (
    <>
      <button
        className="post"
        onClick={() => {
          setNotice("");
          dialog.current?.showModal();
        }}
      >
        <UserPlus size={17} />
        Invite
      </button>
      <dialog className="invite" ref={dialog} aria-labelledby="invite-title">
        <h3 id="invite-title">Invite friends to {name}</h3>
        <p>
          Anyone with this link can sign in with GitHub and join before the run
          starts.
        </p>
        <textarea
          ref={field}
          rows={3}
          spellCheck={false}
          aria-label="Invite link"
          readOnly
          value={url}
          onFocus={selectLink}
          onClick={selectLink}
        />
        <p aria-live="polite">{notice}</p>
        <footer>
          <button onClick={() => dialog.current?.close()}>Done</button>
          {typeof navigator.share === "function" && (
            <button onClick={share}>
              <Share size={16} />
              Share
            </button>
          )}
          <button className="post" onClick={copyLink}>
            <Clipboard size={16} />
            Copy link
          </button>
        </footer>
      </dialog>
    </>
  );
}
function Connect({
  onLogin,
  label = "Connect GitHub",
}: {
  onLogin: (p: Player) => void;
  label?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [challenge, setChallenge] = useState("");
  const [oauth, setOAuth] = useState<boolean>();
  const { act, error, busy } = useAction();
  useEffect(() => {
    void request("runs/me")
      .then((data) => setOAuth(data.oauth))
      .catch(() => setOAuth(false));
  }, []);
  function generate() {
    dialog.current?.querySelector("form")?.reset();
    setChallenge("");
    void act(async () => {
      const data = await request("runs/challenge", {});
      setChallenge(data.challenge);
    });
  }
  if (oauth !== false)
    return (
      <div className="sign-in">
        <button
          className="post"
          type="button"
          disabled={oauth === undefined}
          onClick={() => {
            if (/^\/runs\/?$/.test(location.pathname)) {
              const form = document.querySelector<HTMLFormElement>("#setup")!;
              sessionStorage.setItem(
                "setup",
                JSON.stringify({
                  ...Object.fromEntries(new FormData(form)),
                  survival:
                    form
                      .querySelector(".mode button:last-child")
                      ?.getAttribute("aria-pressed") === "true",
                }),
              );
            }
            location.assign(
              `/api/runs/github?back=${encodeURIComponent(location.pathname.replace(/\/$/, ""))}`,
            );
          }}
        >
          {label === "Connect GitHub" ? "Sign in with GitHub" : label}
        </button>
        <small>
          <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
        </small>
      </div>
    );
  return (
    <>
      <button
        type="button"
        className="post"
        onClick={() => {
          dialog.current?.showModal();
          generate();
        }}
      >
        {label}
      </button>
      <dialog ref={dialog} aria-label="Connect GitHub">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const url = new FormData(event.currentTarget).get("url");
            void act(async () => {
              const { user } = await request("runs/verify", { url });
              dialog.current?.close();
              accounts.postMessage("changed");
              onLogin(user);
            });
          }}
        >
          <h3>Verify your GitHub account</h3>
          <p>{words.auth}</p>
          <div className="challenge">
            <code>{challenge}</code>
            {challenge && <Copy text={challenge} label="Copy" />}
          </div>
          <p>
            <a href="https://gist.github.com/" target="_blank" rel="noreferrer">
              Create a public gist ↗
            </a>{" "}
            · Code lasts 10 minutes.
          </p>
          <label>
            Gist URL
            <input
              required
              name="url"
              type="url"
              placeholder="https://gist.github.com/…"
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <footer>
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={generate}>
              New code
            </button>
            <button className="post" disabled={busy || !challenge}>
              Verify
            </button>
          </footer>
        </form>
      </dialog>
    </>
  );
}

async function signOut() {
  await request("runs/logout", {});
  accounts.postMessage("changed");
}

type RunList = FunctionReturnType<typeof api.runs.mine> & { origin?: string };

function MyRuns({ user }: { user: Player }) {
  const [data, setData] = useState<RunList>();
  const [failed, setFailed] = useState(false);
  const [revision, refresh] = useState(0);
  const before =
    Number(new URLSearchParams(location.search).get("before")) || undefined;
  useEffect(() => {
    const stream = new EventSource(
      "/api/runs/mine/live" + (before ? `?before=${before}` : ""),
    );
    let deadline: number | undefined;
    function renew() {
      stream.close();
      refresh((n) => n + 1);
    }
    stream.onmessage = (e) => {
      const next = JSON.parse(e.data);
      if (next.user !== user.id) return location.reload();
      clearTimeout(deadline);
      deadline = window.setTimeout(renew, next.refreshAt - next.now + 100);
      setData(next);
      setFailed(false);
    };
    stream.addEventListener("renew", renew);
    stream.onerror = () => {
      if (stream.readyState === EventSource.CLOSED) setData(undefined);
      setFailed(true);
    };
    return () => {
      clearTimeout(deadline);
      stream.close();
    };
  }, [revision, user.id, before]);
  if (failed && !data)
    return (
      <p role="alert">
        Couldn’t load your runs. <a href="/runs">Reload</a>
      </p>
    );
  if (!data) return <p aria-live="polite">Loading runs…</p>;
  if (!data.runs.length && !before && !data.indexing)
    return <p>Start a run or join one using a friend’s invite link.</p>;
  const groups = [
    ["Active", data.runs.filter((r) => r.score && !r.score.finished)],
    ["Waiting", data.runs.filter((r) => !r.score)],
    ["Completed", data.runs.filter((r) => r.score?.finished)],
  ] as const;
  return (
    <>
      {failed && <div role="status">Reconnecting…</div>}
      {data.indexing && <p>Loading older runs…</p>}
      {before && (
        <p>
          <a href="/runs">← Latest runs</a>
        </p>
      )}
      {groups.map(
        ([title, runs]) =>
          runs.length > 0 && (
            <div className="run-group" key={title}>
              <h2>{title}</h2>
              {runs.map(
                (
                  {
                    code,
                    name,
                    mode,
                    days,
                    count,
                    capacity,
                    score,
                    host,
                    hosting,
                    created,
                  },
                  index,
                ) => {
                  const href = `/runs/${code}`;
                  const minutes = score
                    ? Math.max(1, Math.ceil((score.end - data.now) / 60000))
                    : 0;
                  const left =
                    minutes >= 1440
                      ? `${Math.floor(minutes / 1440)}d ${Math.floor(minutes / 60) % 24}h`
                      : minutes >= 60
                        ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
                        : `${minutes}m`;
                  const result = !score
                    ? `${count}/${capacity} joined`
                    : score.finished
                      ? score.winners.length === 1
                        ? score.rank === 1
                          ? "You won"
                          : `@${score.winners[0]} won`
                        : `Draw: ${score.winners.map((w) => "@" + w).join(", ")}`
                      : score.closing
                        ? "Checking merges"
                        : `${left} left`;
                  const invite = hosting && !score && count < capacity;
                  return (
                    <div
                      className="run-item"
                      key={code}
                      style={{ animationDelay: `${Math.min(index, 5) * 40}ms` }}
                    >
                      <a href={href}>
                        <img
                          src={`/island-${score?.finished && score.rank === 1 ? 0 : (score?.stage ?? 0)}.png`}
                          alt=""
                          width="92"
                          height="44"
                        />
                        <span>
                          <strong>{name}</strong>
                          {runs.some(
                            (r) => r.name === name && r.code !== code,
                          ) && (
                            <span className="run-detail">
                              {score && `@${host} · `}
                              {new Date(created).toLocaleString(undefined, {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })}
                            </span>
                          )}
                          <span className="run-detail">
                            {mode === "race" ? "Race" : "Survival"} · {days}{" "}
                            days · {result}
                          </span>
                          {!score && !hosting && (
                            <span className="run-detail">
                              Hosted by @{host}
                            </span>
                          )}
                        </span>
                        {score && (
                          <span
                            className="run-place"
                            key={`${score.rank}:${score.prs}`}
                          >
                            #{score.rank} of {count}
                            <span className="run-detail">
                              {score.outOn
                                ? `Out day ${score.outOn}`
                                : `${score.prs} PR${score.prs === 1 ? "" : "s"}`}
                            </span>
                          </span>
                        )}
                        <ChevronRight size={17} aria-hidden />
                      </a>
                      {invite && (
                        <Copy
                          label="Copy invite"
                          text={
                            new URL(href, data.origin || location.origin).href
                          }
                        />
                      )}
                    </div>
                  );
                },
              )}
            </div>
          ),
      )}
      {data.more && (
        <a href={`/runs?before=${data.runs.at(-1)!.created}`}>Older runs →</a>
      )}
    </>
  );
}

function Setup() {
  const [user, setUser] = useState<Player | null>();
  const [creating, setCreating] = useState(false);
  const [mode, setMode] = useState<"race" | "survival">("race");
  const { act, error, busy } = useAction();
  useEffect(() => {
    const saved = sessionStorage.getItem("setup");
    if (saved && (loginResult === "ok" || loginResult === "failed")) {
      const draft = JSON.parse(saved);
      const form = document.querySelector<HTMLFormElement>("#setup")!;
      setCreating(
        draft.survival ||
          [...new FormData(form)].some(([key, value]) => draft[key] !== value),
      );
      for (const field of ["name", "capacity", "days", "minimum"])
        (form.elements.namedItem(field) as HTMLInputElement).value =
          draft[field];
      if (draft.survival) setMode("survival");
    }
    sessionStorage.removeItem("setup");
    const refresh = () => {
      setUser(undefined);
      void act(async () => setUser((await request("runs/me")).user));
    };
    refresh();
    accounts.addEventListener("message", refresh);
    return () => accounts.removeEventListener("message", refresh);
  }, []);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!user) return;
    const fields = new FormData(e.currentTarget);
    void act(() =>
      enter("runs", {
        name: fields.get("name"),
        mode,
        days: Number(fields.get("days")),
        capacity: Number(fields.get("capacity")),
        minimum: Number(fields.get("minimum")),
      }),
    );
  }
  return (
    <div className="contest">
      <Header>
        <a href="/island">My island</a>
        {user && (
          <button
            onClick={() =>
              act(async () => {
                await signOut();
                setUser(null);
              })
            }
          >
            Sign out @{user.login}
          </button>
        )}
      </Header>
      {user === undefined && (
        <main>
          {error ? (
            <p role="alert">
              {error} <a href="/runs">Reload</a>
            </p>
          ) : (
            "Loading…"
          )}
        </main>
      )}
      {user && !creating && (
        <main className="my-runs">
          <div className="run-heading">
            <h1>My runs</h1>
            <button className="post" onClick={() => setCreating(true)}>
              <Plus size={16} />
              New run
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          <MyRuns key={user.id} user={user} />
        </main>
      )}
      <main
        className="setup"
        hidden={user === undefined || (!!user && !creating)}
      >
        <form id="setup" onSubmit={submit}>
          {user && (
            <button type="button" onClick={() => setCreating(false)}>
              ← My runs
            </button>
          )}
          <h1>New run</h1>
          {loginResult === "failed" && (
            <p role="alert">GitHub sign-in didn’t finish. Try again.</p>
          )}
          <p>
            {user
              ? `Scoring as @${user.login}. Invite a friend, then start the clock.`
              : "Sign in with GitHub to see your runs or start a new one."}
          </p>
          <label>
            Run name
            <input
              name="name"
              defaultValue="Weekly race"
              maxLength={50}
              required
            />
          </label>
          <div className="pair">
            <label>
              Players
              <select name="capacity">
                <option value={8}>Friends · 2–8</option>
                <option value={2}>1v1</option>
              </select>
            </label>
            <label>
              Duration
              <select name="days">
                {[7, 14, 30].map((n) => (
                  <option key={n} value={n}>
                    {n} days
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="switch mode">
            {(["race", "survival"] as const).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={mode === key}
                onClick={() => setMode(key)}
              >
                {key === "race" ? "Race" : "Survival"}
              </button>
            ))}
          </div>
          <p>{words[mode]}</p>
          <label>
            Minimum changed lines (optional)
            <input
              type="number"
              name="minimum"
              min={0}
              max={100000}
              placeholder="No minimum"
            />
          </label>
          <p>{islandCopy.automatic} Count additions plus deletions.</p>
          {error && <p role="alert">{error}</p>}
        </form>
        <footer>
          {!user ? (
            user === null && <Connect onLogin={setUser} />
          ) : (
            <button form="setup" className="post" disabled={busy}>
              Create GitHub run
            </button>
          )}
        </footer>
      </main>
    </div>
  );
}

function Pennant({ index }: { index: number }) {
  const reward = rewards[index];
  return reward ? (
    <span className="pennant" title={reward.name} aria-label={reward.name}>
      <Flag size={16} color={reward.color} fill={reward.color} />
    </span>
  ) : null;
}
export function MyIsland({ preview }: { preview?: string }) {
  const [data, setData] = useState<{
    user: Player | null;
    account: FunctionReturnType<typeof api.runs.account> | null;
    oauth: boolean;
    authorized: boolean;
  }>();
  const { act, error, busy } = useAction();
  const [note, setNote] = useState("");
  async function refresh() {
    setData(await request("runs/me"));
  }
  useEffect(() => {
    const update = () => void act(refresh);
    update();
    accounts.addEventListener("message", update);
    const timer = setInterval(() => {
      if (!document.hidden) update();
    }, 60000);
    return () => {
      clearInterval(timer);
      accounts.removeEventListener("message", update);
    };
  }, []);
  const account = data?.account;
  const stats = account?.stats ?? lifetime(0, 0);
  const change = (action: string) =>
    act(async () => {
      setNote("");
      const result = await request("runs/settings", {
        action,
        actor: data?.user?.id,
      });
      if (action === "disconnect" || action === "delete") {
        accounts.postMessage("changed");
        location.reload();
        return;
      }
      if (action === "sync" && !result.active)
        setNote("No active ranked runs to check.");
      await refresh();
    });
  if (preview || data?.user)
    return (
      <>
        <PublicIsland
          key={preview ?? data!.user!.id}
          login={preview ?? data!.user!.login}
          viewer={data?.user ?? null}
          stats={stats}
          personal={!preview}
          privateDays={
            !preview && data?.authorized ? account?.privateDays : undefined
          }
          privateCommitDays={account?.privateCommitDays}
          loginFailed={loginResult === "failed"}
        />
        {!preview && data?.user && (
          <div className="contest personal">
            <main>
              <details id="settings">
                <summary>Run settings and lifetime flags</summary>
                {settings()}
              </details>
            </main>
          </div>
        )}
      </>
    );
  return (
    <div className="contest personal">
      <div className="horizon">
        <Header>
          <a href="/runs">Compete</a>
          <a href="/solo">Solo island</a>
        </Header>
        <img className="home-art" src="/island-0.png" alt="A living island" />
      </div>
      <main>
        <h1>My island</h1>
        {loginResult === "failed" && (
          <p role="alert">GitHub sign-in didn’t finish. Try again.</p>
        )}
        {error && <p role="alert">{error}</p>}
        {data && !data.user && (
          <div className="join-island">
            <p>
              {data.oauth
                ? islandCopy.connect
                : "Verify your GitHub account with a temporary public gist."}{" "}
              {data.oauth && islandCopy.automatic}
            </p>
            <Connect onLogin={() => void act(refresh)} />
          </div>
        )}
        {!data && !error && <p>Loading your island…</p>}
      </main>
    </div>
  );
  function settings() {
    return (
      <>
        {error && <p role="alert">{error}</p>}
        {data?.user && (
          <div className="totals">
            <Pennant index={stats.flag} />
            {stats.merges} unique PRs · {stats.days} active days (UTC)
          </div>
        )}
        <h2>Lifetime flags</h2>
        <p>{islandCopy.progression}</p>
        <ul>
          {rewards.map((r) => {
            const count = stats[r.metric];
            const earned = count >= r.goal;
            return (
              <li key={r.name}>
                <Flag
                  size={20}
                  color={r.color}
                  fill={earned ? r.color : "none"}
                />
                <strong>{r.name}</strong>
                <span>
                  {r.goal}{" "}
                  {r.metric === "days"
                    ? "active days"
                    : r.goal === 1
                      ? "merged PR"
                      : "merged PRs"}
                </span>
                {data?.user && (
                  <b>{earned ? "Earned" : `${count}/${r.goal}`}</b>
                )}
              </li>
            );
          })}
        </ul>
        {data?.user && (
          <>
            <h2>GitHub</h2>
            {account?.linked && data.authorized ? (
              <>
                <p>
                  {islandCopy.automatic}{" "}
                  {account.checked &&
                    `Last check: ${new Date(account.checked).toLocaleString()}.`}
                </p>
                {account.failed && (
                  <p role="alert">
                    Sync incomplete. Try again or{" "}
                    <a href="/api/runs/github">reconnect GitHub</a>.
                  </p>
                )}
                <label className="opt">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={account.privateEnabled}
                    onChange={(e) =>
                      change(e.target.checked ? "enable" : "disable")
                    }
                  />
                  Count my private work
                </label>
                <p>{islandCopy.privateOptIn}</p>
                <div className="tools">
                  {/* GitHub shows Configure here when the app is already installed. */}
                  <a
                    className="github-link"
                    href="https://github.com/apps/ship-or-die-build-break/installations/new"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Install GitHub App
                  </a>
                </div>
                <p>
                  {islandCopy.privatePrivacy} Turning this off keeps existing
                  credit.
                </p>
                {note && <p>{note}</p>}
                <div className="tools">
                  <button
                    className="post"
                    disabled={busy}
                    onClick={() => change("sync")}
                  >
                    Sync now
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          "Disconnect GitHub and remove all friendships and pending requests?",
                        )
                      )
                        change("disconnect");
                    }}
                  >
                    Disconnect GitHub
                  </button>
                </div>
              </>
            ) : data.oauth ? (
              <Connect
                label="Link GitHub for automatic sync"
                onLogin={() => void act(refresh)}
              />
            ) : (
              <p>Post public PR links manually in your run.</p>
            )}
            <div className="tools account-tools">
              <button
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    await signOut();
                    await refresh();
                  })
                }
              >
                Sign out
              </button>
              <ReportAbuse />
              {account?.linked && data.authorized && (
                <button
                  className="delete-account"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        `Permanently delete @${data.user!.login}’s Ship or Die account? This removes your GitHub connection, friends, island settings, run history and credits. You can’t undo this. Your GitHub account won’t be deleted.`,
                      )
                    )
                      change("delete");
                  }}
                >
                  Delete account
                </button>
              )}
            </div>
          </>
        )}
      </>
    );
  }
}
function Island({ row }: { row: Row }) {
  return (
    <img
      src={`/island-${row.stage}.png`}
      width={212}
      height={100}
      alt={`${row.login}: ${labels[row.stage]}`}
    />
  );
}
function format(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${s >= 86400 ? `${Math.floor(s / 86400)}d ` : ""}${Math.floor(s / 3600) % 24}h ${Math.floor(s / 60) % 60}m ${s % 60}s`;
}
function Board({
  run,
  url,
  viewer,
  now,
  reconnect,
}: {
  run: Run;
  url: string;
  viewer: Player | null;
  now: number;
  reconnect: () => void;
}) {
  const [lanes, setLanes] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const { act, error, busy, setError } = useAction();
  const lobby = run.start === null;
  const start = run.start ?? now;
  const { rows, end, finished, closing } = standings(
    { ...run, start },
    run.events,
    now,
  );
  const me = rows.find((r) => r.id === viewer?.id);
  const host = run.players[0].id === viewer?.id;
  const full = rows.length === run.capacity;
  const survival = run.mode === "survival";
  const top = Math.max(...rows.map((r) => r.prs), 1);
  const day = Math.max(
    1,
    Math.ceil((Math.min(end, closing ?? now + 1) - start) / period),
  );
  function progress(row: Row) {
    if (!survival) return row.prs / top;
    if (row.outOn) return (row.outOn - 1) / run.days;
    return finished ? 1 : (day - 1) / run.days;
  }
  const action = (name: string, data = {}) =>
    act(async () => {
      await request(`runs/${code}/${name}`, data);
      if (name === "join") {
        measure("run_joined");
        reconnect();
      }
      if (name === "post") dialog.current?.close();
    });
  const flag = (row: Row) => (
    <Pennant
      index={run.stats[run.players.findIndex((p) => p.id === row.id)].flag}
    />
  );
  const name = (row: Row) => (
    <>
      {row.login}
      {flag(row)}
      {row.id === viewer?.id && <span className="you">You</span>}
      {row.outOn > 0 && <small>Out · day {row.outOn}</small>}
    </>
  );
  const winners = rows.filter((r) => r.rank === 1);
  return (
    <div className={`contest ${lanes ? "lanes" : "archipelago"}`}>
      <title>{`${run.name} · Ship or Die`}</title>
      <div className="sea">
        <Header>
          <a href="/runs">My runs</a>
          {lobby && !full && host ? (
            <Invite name={run.name} url={url} />
          ) : (
            <Copy text={url} label="Share" />
          )}
          {me && !lobby && !finished && !me.outOn && (
            <button
              disabled={busy}
              className="post"
              onClick={() => {
                setError("");
                dialog.current?.showModal();
              }}
            >
              <Plus size={16} />
              Post PR
            </button>
          )}
        </Header>
        {!lanes && (
          <div className="islands" data-count={rows.length}>
            {run.players.map((p) => {
              const r = rows.find((row) => row.id === p.id)!;
              return (
                <figure key={p.id}>
                  <Island row={r} />
                  <figcaption>
                    <span>{lobby ? "" : `#${r.rank}`}</span>
                    {p.login}
                    {flag(r)}
                  </figcaption>
                </figure>
              );
            })}
          </div>
        )}
      </div>
      <main>
        <div className="heading">
          <h1>{run.name}</h1>
          {!lobby && (
            <div className="clock">
              <Clock size={16} />
              {finished
                ? "Finished"
                : closing
                  ? `Settling · ${format(closing + settlement - now)}`
                  : `${format(end - now)} left`}
            </div>
          )}
        </div>
        <div className="toolbar">
          <div>
            GitHub PRs · {survival ? "Survival" : "Race"} ·{" "}
            {run.capacity === 2 ? "1v1" : "Friends"} ·{" "}
            {lobby
              ? `${rows.length}/${run.capacity} joined · ${run.days} days`
              : `Day ${day} of ${run.days}`}
            {run.minimum > 0 ? ` · ${run.minimum}+ lines` : ""}
          </div>
          <div className="switch">
            <button aria-pressed={!lanes} onClick={() => setLanes(false)}>
              <Cloud size={16} />
              Sky
            </button>
            <button aria-pressed={lanes} onClick={() => setLanes(true)}>
              <ListOrdered size={16} />
              Lanes
            </button>
          </div>
        </div>
        {me && !lobby && !survival && !finished && (
          <Notifications
            user={me.id}
            race={{ code: run.code, name: run.name, rows }}
          />
        )}
        {loginResult === "failed" && (
          <p role="alert">GitHub sign-in didn’t finish. Try again.</p>
        )}
        {lobby && (
          <div className="actions">
            <p>
              {host
                ? full
                  ? "Lobby full. Ready to start."
                  : words.lobby
                : me
                  ? `You’re in. Waiting for @${run.players[0].login} to start.`
                  : full
                    ? "This lobby is full. You can still watch."
                    : `You’re invited to join @${run.players[0].login}’s run.`}
            </p>
            {host && (
              <button
                className="post"
                disabled={busy || rows.length < 2}
                onClick={() => action("start")}
              >
                Start run
              </button>
            )}
            {!viewer ? (
              <Connect
                label={
                  full
                    ? "Already playing? Sign in"
                    : "Sign in with GitHub to join"
                }
                onLogin={reconnect}
              />
            ) : (
              !me &&
              !full && (
                <button
                  className="post"
                  disabled={busy}
                  onClick={() => action("join")}
                >
                  Join run
                </button>
              )
            )}
          </div>
        )}
        {!lobby && !me && (
          <p>
            {finished ? "This run has ended." : "This run has started."} Joining
            is closed.
          </p>
        )}
        {finished ? (
          <p className="result">
            {winners.length === 1
              ? `${winners[0].login} wins!`
              : `Draw: ${winners.map((r) => r.login).join(", ")}`}
          </p>
        ) : (
          !lobby && (
            <div className="actions">
              <p>
                {closing
                  ? "Checking final links. Only earlier merges count."
                  : me?.outOn
                    ? "Eliminated"
                    : me?.today
                      ? "Shipped today"
                      : `Day ends in ${format(start + day * period - now)}`}
              </p>
              {!viewer && (
                <Connect label="Already playing? Sign in" onLogin={reconnect} />
              )}
            </div>
          )
        )}
        {error && !dialog.current?.open && <p role="alert">{error}</p>}
        {lanes ? (
          <ol>
            {rows.map((r) => (
              <li key={r.id}>
                <span className="rank">{lobby ? "–" : r.rank}</span>
                <div className="name">
                  {name(r)}
                  <span className="days">
                    {r.active} active {r.active === 1 ? "day" : "days"}
                  </span>
                </div>
                <div
                  className="path"
                  style={
                    {
                      "--progress": `${100 * progress(r)}%`,
                    } as React.CSSProperties
                  }
                >
                  <div className="course">
                    <Island row={r} />
                  </div>
                </div>
                <div className="score" key={r.prs}>
                  {r.prs}
                  <span>merged PRs</span>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <table aria-label="Standings">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Player</th>
                <th>Merged PRs</th>
                <th>Active days</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{lobby ? "–" : r.rank}</td>
                  <td>{name(r)}</td>
                  <td>
                    <span className="merge-count" key={r.prs}>
                      {r.prs}
                    </span>
                  </td>
                  <td>
                    {r.active}
                    <span className="days" aria-hidden="true">
                      {r.history.map((count, i) => (
                        <i
                          className={count ? "active" : ""}
                          key={i}
                          title={`Day ${i + 1}: ${count} PRs`}
                        />
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <details>
          <summary>Run rules</summary>
          <p>
            {words[run.mode]} {words.consistency}{" "}
            {survival
              ? "Survivors at the time limit share first place."
              : "Three missed days kill your island, but you can revive it. Tied PR counts share rank."}
          </p>
          <p>
            {`${words.rules} No bots. ${survival ? "After day two, each deadline has" : "The finish has"} ten minutes to verify earlier merges.`}{" "}
            Days are shared 24-hour windows from the start.
          </p>
          {!lobby && (
            <p>
              {new Date(start).toLocaleString()} –{" "}
              {new Date(end).toLocaleString()}
            </p>
          )}
        </details>
        {run.events.length > 0 && (
          <details>
            <summary>Verified merges</summary>
            {run.events
              .slice()
              .sort((a, b) => b.mergedAt - a.mergedAt)
              .map((e) => (
                <p key={e.id}>
                  {rows.find((r) => r.id === e.authorId)?.login} ·{" "}
                  {e.repo ? (
                    <>
                      <a
                        href={`https://github.com/${e.repo}/pull/${e.number}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {e.repo}#{e.number}
                      </a>{" "}
                      · {e.lines} lines ·{" "}
                      {new Date(e.mergedAt).toLocaleString()}
                    </>
                  ) : (
                    "Private merge"
                  )}
                </p>
              ))}
          </details>
        )}
        <div className="links">
          <a href="/island">My island</a>
          <a href="/solo">Solo island</a>
          {viewer && (
            <button
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await signOut();
                  reconnect();
                })
              }
            >
              Sign out @{viewer.login}
            </button>
          )}
        </div>
      </main>
      <dialog
        ref={dialog}
        aria-label="Post PR"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClose={() => {
          setError("");
          dialog.current?.querySelector("form")?.reset();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void action("post", {
              url: new FormData(e.currentTarget).get("url"),
            });
          }}
        >
          <h3>Post PR</h3>
          <p>{words.rules}</p>
          <label>
            Pull request URL
            <input
              required
              name="url"
              type="url"
              placeholder="https://github.com/owner/repo/pull/42"
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <footer>
            <button
              type="button"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            <button disabled={busy} className="post">
              {busy ? "Checking…" : "Verify PR"}
            </button>
          </footer>
        </form>
      </dialog>
    </div>
  );
}

function Live() {
  const [data, setData] = useState<{
    run: Run | null;
    origin?: string;
    viewer: Player | null;
  }>();
  const [revision, reload] = useState(0);
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState(0);
  const shift = useRef(0);
  useEffect(() => {
    const refresh = () => reload((x) => x + 1);
    accounts.addEventListener("message", refresh);
    const stream = new EventSource(`/api/runs/${code}/live`);
    stream.onmessage = (e) => {
      const value = JSON.parse(e.data);
      shift.current = value.now - Date.now();
      setNow(Date.now() + shift.current);
      setData(value);
      setOffline(false);
      if (!value.run) stream.close();
    };
    stream.addEventListener("renew", () => {
      stream.close();
      refresh();
    });
    stream.onerror = () => setOffline(true);
    const timer = setInterval(() => setNow(Date.now() + shift.current), 1000);
    return () => {
      accounts.removeEventListener("message", refresh);
      stream.close();
      clearInterval(timer);
    };
  }, [revision]);
  if (data && !data.run)
    return (
      <NotFound
        title="Run not found"
        text="This invite is invalid or no longer available."
      >
        <a href="/runs">My runs</a>
      </NotFound>
    );
  if (!data && offline)
    return (
      <Trouble
        text="Could not load this run. Try again in a moment."
        retry={() => reload((x) => x + 1)}
      />
    );
  return (
    <>
      {offline && <div role="status">Reconnecting…</div>}
      {data?.run ? (
        <Board
          run={data.run}
          url={
            new URL(`/runs/${data.run.code}`, data.origin || location.origin)
              .href
          }
          now={now}
          viewer={data.viewer}
          reconnect={() => reload((x) => x + 1)}
        />
      ) : (
        <main className="loading">
          Loading islands… <a href="/runs">My runs</a>
        </main>
      )}
    </>
  );
}
export function Runs() {
  if (location.pathname.startsWith("/island")) return <MyIsland />;
  return code ? <Live /> : <Setup />;
}
