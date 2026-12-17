import { useEffect, useState, useRef } from "react";
import type { FunctionReturnType, FunctionArgs } from "convex/server";
import type { api } from "./convex/_generated/api";
import type { Payload } from "./releases";
import { Notifications } from "./Notifications";
import {
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  UserPlus,
  PartyPopper,
} from "lucide-react";
import { Copy } from "./CopyButton";
import { request } from "./project";
import { Sea } from "./World";
import { ports, growth, type Village } from "./seascape";

export function ReportAbuse() {
  return (
    <a
      className="report-abuse"
      href="https://github.com/pc-style/ship-or-die/security/advisories/new"
      target="_blank"
      rel="noreferrer"
    >
      Report abuse
    </a>
  );
}

type Social = FunctionReturnType<typeof api.runs.friends>;
type Action = FunctionArgs<typeof api.runs.friendship>["action"];
function useFriends(target?: number) {
  const [data, set] = useState<Social>(),
    [oauth, setOauth] = useState(false),
    [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const version = useRef(0);
  async function load() {
    const id = ++version.current;
    try {
      const result = await request(
        target ? `runs/friends?target=${target}` : "runs/friends",
      );
      if (id === version.current) {
        set(result.social);
        setOauth(result.oauth);
        fail("");
      }
    } catch {
      if (id === version.current) {
        set(undefined);
        fail("Could not load friends. Please refresh.");
      }
    }
  }
  useEffect(() => {
    void load();
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const timer = setInterval(refresh, 45000);
    const channel = new BroadcastChannel("ship-or-die-account");
    const reset = () => {
      version.current++;
      set(undefined);
      fail("");
    };
    const reload = () => {
      reset();
      refresh();
    };
    channel.onmessage = reload;
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) reload();
    };
    window.addEventListener("pagehide", reset);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      channel.close();
      window.removeEventListener("pagehide", reset);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      version.current++;
    };
  }, [target]);
  const viewer = data?.me.id;
  useEffect(() => {
    if (target || !viewer) return;
    let events: EventSource | undefined;
    function connect() {
      events?.close();
      if (document.hidden) return;
      events = new EventSource("/api/runs/friends/live");
      events.onmessage = () => void load();
    }
    connect();
    document.addEventListener("visibilitychange", connect);
    return () => {
      events?.close();
      document.removeEventListener("visibilitychange", connect);
    };
  }, [target, viewer]);
  async function change(action: Action, other: number) {
    if (
      !data ||
      busy ||
      (action === "block" &&
        !confirm(
          "Block this player? This removes your connection and stops friend requests in both directions until you unblock them.",
        )) ||
      (action === "remove" && !confirm("Remove this friend from your ocean?"))
    )
      return;
    lock(true);
    fail("");
    try {
      await request("runs/friends", { actor: data.me.id, other, action });
      await load();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  function actions(other: number) {
    const person = data?.people.find((p) => p.id === other);
    const action = (op: Action, label: string, primary = false) => (
      <button
        disabled={busy}
        className={primary ? "post" : ""}
        onClick={() => void change(op, other)}
      >
        {op === "request" && <UserPlus size={16} />}
        {label}
      </button>
    );
    const blocked = data?.blocked.some((p) => p.id === other);
    return (
      <>
        {person?.status === "friend" &&
          (target ? (
            <a href="/ocean">Friends · View ocean</a>
          ) : (
            action("remove", "Remove friend")
          ))}
        {person?.status === "outgoing" && action("cancel", "Cancel request")}
        {person?.status === "incoming" && (
          <>
            {action("accept", "Accept", true)}
            {action("decline", "Decline")}
          </>
        )}
        {!person &&
          !blocked &&
          !data?.unavailable &&
          action("request", "Add friend", true)}
        {blocked ? action("unblock", "Unblock") : action("block", "Block")}
        <ReportAbuse />
      </>
    );
  }
  return { data, error, actions, oauth };
}
export function FriendTools({ id, viewer }: { id: number; viewer?: number }) {
  const { data, error, actions, oauth } = useFriends(id);
  const incoming = data?.people.filter((p) => p.status === "incoming").length;
  if (data === undefined)
    return error ? <span role="alert">{error}</span> : null;
  if (!data && !oauth) return null;
  if (!data || data.me.id !== viewer)
    return (
      <a
        className="github-link"
        href={
          "/api/runs/github?back=" +
          encodeURIComponent(location.pathname.replace(/\/$/, ""))
        }
      >
        {viewer ? "Connect GitHub for friends" : "Sign in with GitHub"}
      </a>
    );
  if (id === viewer)
    return (
      <a href="/ocean">
        {incoming
          ? `${incoming} friend request${incoming === 1 ? "" : "s"}`
          : "Your friends"}
      </a>
    );
  if (data.joined === false)
    return (
      <Copy
        label="Copy my invite link"
        text={`${location.origin}/@${data.me.login}`}
      />
    );
  return (
    <>
      {actions(id)}
      {error && <span role="alert">{error}</span>}
    </>
  );
}

type Port = {
  name: string;
  href: string;
  village: Village;
  detail: string;
  latest?: number;
};
function playerPort(p: NonNullable<Social>["me"], celebration?: number): Port {
  const v = p.village;
  return {
    name: "@" + p.login,
    href: `/@${p.login}?player=${p.id}`,
    village: {
      seed: p.id,
      appearance: p.appearance,
      celebration,
      weather: v?.weather ?? null,
      growth: v ? growth(v.days, v.merges, v.repos) : 0,
      buildings: Array.from(
        { length: Math.min(8, v?.repos ?? 0) },
        (_, i) => i,
      ),
    },
    detail: v
      ? `${v.days}${v.partial ? "+" : ""} active days · ${v.merges} merged · last island visit`
      : "Visit to see public activity",
  };
}
export function Ocean({ failed }: { failed: boolean }) {
  const { data, error, actions, oauth } = useFriends();
  const [celebrations, celebrate] = useState<Record<number, number>>({});
  const seen = useRef(new Map<number, Set<number>>());
  useEffect(() => {
    seen.current.clear();
    celebrate({});
  }, [data?.me.id]);
  useEffect(() => {
    const arrivals: Record<number, number> = {};
    for (const friend of data?.people ?? []) {
      if (friend.status !== "friend" || !friend.ships) continue;
      const known = seen.current.get(friend.id);
      if (
        known &&
        friend.ships.some((ship) => !known.has(ship.id)) &&
        !document.hidden
      )
        arrivals[friend.id] = performance.now() / 1000;
      const ids = known ?? new Set<number>();
      for (const ship of friend.ships) ids.add(ship.id);
      seen.current.set(friend.id, ids);
    }
    if (Object.keys(arrivals).length)
      celebrate((previous) => ({ ...previous, ...arrivals }));
  }, [data]);
  const [companies, setCompanies] = useState<Port[]>(),
    [page, setPage] = useState(0),
    [voyage, sail] = useState<{ index: number; start: number; port: Port }>();
  useEffect(() => {
    const controller = new AbortController();
    request("releases", undefined, controller.signal)
      .then((r: Payload) => {
        const featured = ["amp", "convex", "linear", "vercel"];
        const rows = [...r.boards["12"]].sort(
          (a, b) =>
            Number(featured.includes(b.id)) - Number(featured.includes(a.id)),
        );
        setCompanies(
          rows.map(({ id, name, launches, partial, activeWeeks }) => ({
            name,
            href: "/startups/" + id,
            detail: `${launches}${partial ? "+" : ""} launches · 12 weeks`,
            village: {
              seed: [...id].reduce((n, c) => n + c.charCodeAt(0), 0),
              growth: Math.min(90, activeWeeks + 7 * Math.sqrt(launches)),
              buildings: Array.from(
                { length: Math.min(8, Math.ceil(launches / 5)) },
                (_, i) => i,
              ),
            },
          })),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setCompanies([]);
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const restore = () => sail(undefined);
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  const friends =
    data?.people
      .filter((p) => p.status === "friend")
      .map((p) => ({
        ...p,
        ships: p.ships?.filter((s) => s.mergedAt > Date.now() - 86400000),
      })) ?? [];
  const ships = friends
    .flatMap((p) =>
      (p.ships ?? []).map((ship) => ({ ...ship, login: p.login, user: p.id })),
    )
    .sort((a, b) => b.mergedAt - a.mergedAt || b.id - a.id)
    .slice(0, 5);
  const all = [
    ...friends.map((p) => ({
      ...playerPort(
        { ...p, village: p.village ?? undefined },
        celebrations[p.id],
      ),
      latest: p.ships?.[0]?.id,
    })),
    ...(companies ?? []),
  ];
  const home = data
    ? playerPort(data.me)
    : data === null || error
      ? all.shift()
      : undefined;
  const pages = Math.max(1, Math.ceil(all.length / 4)),
    at = Math.min(page, pages - 1);
  const shown = home ? [home, ...all.slice(at * 4, at * 4 + 4)] : [];
  const signIn = oauth ? "/api/runs/github?back=/ocean" : "/island";
  return (
    <div className="ocean-page">
      <header>
        <a href="/" className="brand">
          <img width="32" height="32" src="/skull.svg" alt="" />
          Ship or Die
        </a>
        <section>
          <a href="/runs">Compete</a>
          <a href={data ? "/island" : signIn}>
            {data ? "My island" : "Sign in"}
          </a>
        </section>
      </header>
      <Sea map villages={shown.map((p) => p.village)} voyage={voyage}>
        {() =>
          shown.map((p, i) => (
            <a
              key={p.href}
              className="port"
              style={{
                left: ports[i][0] * 100 + "%",
                top: ports[i][1] * 100 + "%",
              }}
              title={`${p.name} · ${p.detail}`}
              href={p.href}
              onClick={(e) => {
                if (
                  e.ctrlKey ||
                  e.metaKey ||
                  e.shiftKey ||
                  matchMedia("(prefers-reduced-motion: reduce)").matches
                )
                  return;
                sail({ index: i, start: performance.now(), port: p });
              }}
            >
              <span>
                {p.latest && (
                  <i
                    className="ship-beacon"
                    key={p.latest}
                    aria-label="Shipped in the last day"
                  />
                )}
                {p.name}
              </span>
            </a>
          ))
        }
      </Sea>
      <main>
        <div className="ocean-row">
          <h1>{data ? "Your ocean" : "Explore the ocean"}</h1>
          {pages > 1 && (
            <div className="switcher">
              <button
                aria-label="Previous islands"
                onClick={() => setPage((at + pages - 1) % pages)}
                disabled={!!voyage}
              >
                <ChevronLeft size={18} />
              </button>
              {at + 1}/{pages}
              <button
                aria-label="Next islands"
                onClick={() => setPage((at + 1) % pages)}
                disabled={!!voyage}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          )}
        </div>
        <p aria-live="polite">
          {voyage
            ? `Sailing to ${voyage.port.name}…`
            : companies?.length === 0
              ? "Startup islands unavailable. Try again later."
              : !shown.length
                ? "Charting islands…"
                : data
                  ? friends.length
                    ? "Public merges · Last 24 hours"
                    : "Friends are marked with @."
                  : "Visit a startup or find a friend."}
        </p>
        {data && friends.length > 0 && (
          <Notifications user={data.me.id} people={data.people} />
        )}
        {friends.length > 0 && (
          <div
            className="fleet-log"
            aria-live="polite"
            aria-relevant="additions"
          >
            {ships.map((ship) => {
              const minutes = Math.max(
                0,
                Math.floor((Date.now() - ship.mergedAt) / 60000),
              );
              const date = new Date(ship.mergedAt);
              return (
                <div className="fleet-ship" key={ship.id}>
                  <span>
                    <a href={`/@${ship.login}?player=${ship.user}`}>
                      @{ship.login}
                    </a>{" "}
                    shipped{" "}
                    <a
                      href={`https://github.com/${ship.repo}/pull/${ship.number}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {ship.repo}#{ship.number}
                    </a>
                  </span>
                  <time
                    dateTime={date.toISOString()}
                    title={date.toLocaleString()}
                  >
                    {minutes < 1
                      ? "just now"
                      : minutes < 60
                        ? `${minutes}m ago`
                        : `${Math.floor(minutes / 60)}h ago`}
                  </time>
                  <button
                    className="celebrate"
                    title="Replay fireworks"
                    aria-label={`Replay fireworks for ${ship.repo} #${ship.number}`}
                    onClick={() => {
                      setPage(
                        Math.floor(
                          friends.findIndex((p) => p.id === ship.user) / 4,
                        ),
                      );
                      const start = performance.now() / 1000;
                      celebrate((previous) => ({
                        ...previous,
                        [ship.user]: start,
                      }));
                      document
                        .querySelector(".seascape.map")
                        ?.scrollIntoView({ block: "nearest" });
                    }}
                  >
                    <PartyPopper size={17} />
                  </button>
                </div>
              );
            })}
            {friends.some((friend) => !friend.ships) ? (
              <p>Waiting for GitHub activity…</p>
            ) : (
              !ships.length && <p>New ships from friends will appear here.</p>
            )}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("login"))
              .trim()
              .replace(/^@/, "");
            location.assign("/@" + encodeURIComponent(name));
          }}
        >
          <input
            required
            name="login"
            aria-label="GitHub username"
            placeholder="Find a friend by GitHub username"
            autoCapitalize="none"
            spellCheck={false}
            pattern="\s*@?[A-Za-z0-9][A-Za-z0-9\-]{0,38}\s*"
          />
          <button className="post">
            Visit <ArrowRight size={16} />
          </button>
        </form>
        {failed && <p role="alert">GitHub sign-in didn’t finish. Try again.</p>}
        {error && <p role="alert">{error}</p>}
        {data === null && oauth && (
          <>
            <p>Sign in to claim your island and exchange friend requests.</p>
            <a className="github-link" href={signIn}>
              Sign in with GitHub
            </a>
          </>
        )}
        {data && (
          <>
            <div className="ocean-row">
              <h2>Friends · {friends.length}</h2>
              <Copy
                label="Copy invite link"
                text={`${location.origin}/@${data.me.login}`}
              />
            </div>
            {!friends.length && (
              <p>
                Visit a profile and choose Add friend, or share your island
                link. Only you can see this list.
              </p>
            )}
            {(["incoming", "outgoing", "friend"] as const).map((status) => {
              const group = data.people.filter((p) => p.status === status);
              return group.length ? (
                <div key={status}>
                  <h3>
                    {
                      {
                        incoming: "Friend requests",
                        outgoing: "Sent requests",
                        friend: "Your fleet",
                      }[status]
                    }
                  </h3>
                  {group.map((p) => (
                    <div className="friend" key={p.id}>
                      <a href={`/@${p.login}?player=${p.id}`}>@{p.login}</a>
                      {actions(p.id)}
                    </div>
                  ))}
                </div>
              ) : null;
            })}
            {data.blocked.length > 0 && (
              <div>
                <h3>Blocked players</h3>
                {data.blocked.map((p) => (
                  <div className="friend" key={p.id}>
                    <span>{p.login ? `@${p.login}` : "Deleted account"}</span>
                    {actions(p.id)}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
