import { useEffect, useState } from "react";
import { Turnstile } from "@marsidev/react-turnstile";
import { Check, ArrowUpRight } from "lucide-react";
import { Copy } from "./CopyButton";
import { request } from "./project";
import type { Player } from "./standings";
import type { Profile } from "./profileApi";
import type { ShippingStats } from "./rewards";
import type { Appearance } from "./seascape";
import type { ActivityFound } from "./publicActivity";
import { personalActivity } from "./calendarStats";
import { IslandDownloads } from "./IslandDownloads";
import { Notifications } from "./Notifications";
import "./profile.css";
import { World } from "./World";
import { FriendTools } from "./Ocean";
import { NotFound, Trouble } from "./Trouble";

function WeeklyRecap({ activity }: { activity: ActivityFound }) {
  const week = activity.calendar.slice(-7);
  const peak = Math.max(1, ...week.map((day) => day.total));
  const total = (key: "commits" | "opened" | "merged") =>
    week.reduce((sum, day) => sum + day[key], 0);
  return (
    <>
      <h2>Last 7 days</h2>
      <div className="week" aria-label="Events by UTC day">
        {week.map((day) => (
          <div
            key={day.date}
            title={`${day.date} UTC: ${day.commits} commits · ${day.opened} opened · ${day.merged} merged${day.complete ? "" : " (partial)"}`}
          >
            <strong>
              {day.complete ? day.total : day.total ? `${day.total}+` : "?"}
            </strong>
            <div className="track">
              <div
                className={day.complete ? "" : "partial"}
                style={{ height: `${(100 * day.total) / peak}%` }}
              />
            </div>
            <time dateTime={day.date}>
              {new Date(day.date).toLocaleDateString("en", {
                weekday: "short",
                timeZone: "UTC",
              })}
            </time>
          </div>
        ))}
      </div>
      <p>
        {total("commits")} commits · {total("opened")} issues or PRs opened ·{" "}
        {total("merged")} PRs merged
        {week.some((day) => !day.complete) && " · Partial week"}
      </p>
    </>
  );
}

export function PublicIsland({
  login,
  viewer,
  stats,
  personal,
  privateDays,
  privateCommitDays,
  loginFailed,
}: {
  login: string;
  viewer: Player | null;
  stats: ShippingStats;
  personal: boolean;
  privateDays?: Record<string, number>;
  privateCommitDays?: Record<string, number>;
  loginFailed: boolean;
}) {
  const [data, setData] = useState<Profile>();
  const [saved, setSaved] = useState<Appearance>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let initial = true;
    async function refresh() {
      let delay = 300000;
      try {
        if (!initial && document.hidden) {
          delay = 10000;
          return;
        }
        initial = false;
        const result: Profile = await request(
          `profiles/${encodeURIComponent(login)}`,
          undefined,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (
          result.activity.status === "unavailable" ||
          ("partial" in result.activity && result.activity.partial)
        )
          delay = 61000;
        if (result.pending) delay = 2500;
        if (result.challengeKey) delay = 60000;
        setData(result);
        setError("");
      } catch {
        if (!controller.signal.aborted)
          setError("Could not refresh GitHub activity. Try again shortly.");
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, delay);
      }
    }
    void refresh();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [login, attempt]);
  async function challenge() {
    if (!viewer) return;
    setBusy(true);
    setError("");
    try {
      const { code } = await request("runs", {
        name: `${viewer.login}’s race`,
        mode: "race",
        days: 7,
        capacity: 2,
        minimum: 0,
      });
      location.assign(`/runs/${code}#invite`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const a = data?.activity;
  const shared = a?.status === "active" || a?.status === "inactive" ? a : null;
  const found =
    shared && personal && viewer?.id === shared.user.id && privateDays
      ? personalActivity(shared, privateDays, privateCommitDays)
      : shared;
  const privateWork = (
    [
      ["merged", "merge"],
      ["commits", "commit"],
    ] as const
  ).flatMap(([key, noun]) => {
    const n = found && shared ? found.totals[key] - shared.totals[key] : 0;
    return n ? [`${n} private ${noun}${n === 1 ? "" : "s"}`] : [];
  });
  const expected = new URLSearchParams(location.search).get("player");
  const mismatch =
    found &&
    (personal
      ? viewer?.id !== found.user.id
      : expected !== null && Number(expected) !== found.user.id);
  const stage = !mismatch ? found?.health.stage : null;
  const c = data?.competition;
  const appearance = saved ?? c?.appearance ?? undefined;
  const next = found?.achievements
    .filter((item) => !item.earned)
    .sort((a, b) => b.progress / b.target - a.progress / a.target)[0];
  const profile = `${location.origin}/@${found?.user.login}`;
  const badge = `${location.origin}/api/profiles/${found?.user.login}/badge.svg`;
  // Your own page keeps its settings below, so it reports problems inline.
  if (!personal && a?.status === "missing")
    return (
      <NotFound
        title={
          a.reason === "not_a_person"
            ? "Not a personal account"
            : `No GitHub user @${login}`
        }
        text={
          a.reason === "not_a_person"
            ? "Only personal GitHub accounts have islands."
            : "Check the spelling, or look up someone else from the home page."
        }
      />
    );
  if (!personal && !data && error)
    return <Trouble text={error} retry={() => retry((n) => n + 1)} />;
  return (
    <div className="contest personal profile">
      <div className="horizon">
        <header>
          <a className="brand" href="/">
            <img width="36" height="36" src="/skull.svg" alt="" />
            Ship or Die
          </a>
          <section>
            <a href="/ocean">Ocean</a>
            <a href="/runs">Compete</a>
            <a
              href={personal ? "#settings" : "/island"}
              onClick={() => {
                const settings =
                  document.querySelector<HTMLDetailsElement>("#settings");
                if (settings) settings.open = true;
              }}
            >
              {personal ? "Settings" : viewer ? `@${viewer.login}` : "Sign in"}
            </a>
          </section>
        </header>
        {found && !mismatch && (
          <World
            key={`${found.user.id}:${viewer?.id === found.user.id}`}
            activity={found}
            appearance={appearance}
            onSave={setSaved}
            stats={c && viewer?.id === found.user.id ? stats : undefined}
          />
        )}
      </div>
      <main>
        {loginFailed && (
          <p role="alert">GitHub sign-in didn’t finish. Try again.</p>
        )}
        {error && <p role="alert">{error}</p>}
        {!a && !error && <p aria-live="polite">Checking @{login}…</p>}
        {mismatch && !personal && (
          <p role="alert">
            This GitHub username changed hands.{" "}
            <a href="/ocean">Return to your ocean</a>
          </p>
        )}
        {mismatch && personal && (
          <p role="alert">
            Your GitHub username changed.{" "}
            <a href="/api/runs/github?back=/island">Sign in again</a> to refresh
            your island.
          </p>
        )}
        {a?.status === "missing" && (
          <>
            <h1>
              {a.reason === "not_a_person"
                ? "Choose a personal GitHub account"
                : `No GitHub user @${login}`}
            </h1>
            <p>
              <a href="/">Check another username</a>
            </p>
          </>
        )}
        {data?.challengeKey && (
          <>
            <h1>Verify to keep searching</h1>
            <p>Complete the check or try again in a minute.</p>
            <Turnstile
              siteKey={data.challengeKey}
              options={{ action: "profile_lookup", size: "flexible" }}
              onSuccess={async (token) => {
                try {
                  await request("profiles/verify", { token });
                  retry((n) => n + 1);
                } catch {
                  setError("Verification failed. Try again in a minute.");
                }
              }}
            />
          </>
        )}
        {a?.status === "unavailable" && data?.pending && (
          <p aria-live="polite">Checking @{login}…</p>
        )}
        {a?.status === "unavailable" &&
          !data?.pending &&
          !data?.challengeKey && (
            <>
              <h1>GitHub activity unavailable</h1>
              <p>
                {a.reason === "rate_limited"
                  ? "Too many lookups."
                  : "GitHub didn’t respond."}{" "}
                Try again{" "}
                {a.retryAt
                  ? `after ${new Date(a.retryAt).toLocaleTimeString()}`
                  : "shortly"}
                .
              </p>
            </>
          )}
        {personal && viewer && found && !mismatch && (
          <div className="island-challenge">
            <button className="post" disabled={busy} onClick={challenge}>
              Challenge a friend
            </button>
            <p>
              One link for a seven-day race. Only qualifying PRs merged after
              the start count.
            </p>
          </div>
        )}
        {found && !mismatch && (
          <>
            <h1>
              <a href={found.user.url}>@{found.user.login}</a>
              {stage != null && (
                <> · {["Alive", "Fading", "Dying", "Dead"][stage]}</>
              )}
            </h1>
            <p>
              {personal ? "Your island" : "Public preview"} · Last 90 days on
              GitHub
            </p>
            {privateWork.length > 0 && (
              <p>
                {privateWork.join(" and ")} included here. Your public profile
                and rank use public activity only.
              </p>
            )}
            {found.status === "inactive" && !found.partial && (
              <p>No {personal ? "" : "public "}activity in the last 90 days.</p>
            )}
            {data?.pending && (
              <p aria-live="polite">Updating 90 days of activity…</p>
            )}
            {found.partial && !data?.pending && (
              <p aria-live="polite">
                Partial history. Counts are minimums. Striped days have gaps.
              </p>
            )}
            {found.notes
              .filter(
                (note) =>
                  (!data?.pending && note.startsWith("Live refresh")) ||
                  note.startsWith("Island health"),
              )
              .map((note) => (
                <p key={note}>{note}</p>
              ))}
            <div className="tools">
              {viewer ? (
                <FriendTools id={found.user.id} viewer={viewer.id} />
              ) : (
                <a className="github-link" href="/island">
                  Claim your own island
                </a>
              )}
            </div>
            <div className="tools island-share">
              <Copy label="Copy profile link" text={profile} />
              <IslandDownloads activity={shared!} appearance={appearance} />
            </div>
            {next && !data?.pending && (
              <div className="milestone">
                <strong>Next: {next.title}</strong>
                <span>
                  {next.progress}/{next.target}
                </span>
                <progress
                  aria-label={next.title}
                  value={next.progress}
                  max={next.target}
                />
                {next.rule}
              </div>
            )}
            <WeeklyRecap activity={found} />
            {personal &&
              viewer &&
              !data?.pending &&
              !error &&
              !found.notes.some((note) =>
                note.startsWith("Live refresh delayed"),
              ) && <Notifications user={viewer.id} island={found} />}
            <h2>
              {found.totals.activeDays}/90 active days ·{" "}
              {found.streak.current
                ? `${found.streak.current}-day streak`
                : "No active streak"}
            </h2>
            <div className="calendar" aria-label="Activity by UTC day">
              {found.calendar.map((day, i) => (
                <span
                  key={day.date}
                  style={
                    i === 0
                      ? { gridRowStart: new Date(day.date).getUTCDay() + 1 }
                      : undefined
                  }
                  title={`${day.date}: ${day.total} events${day.complete ? "" : " (partial)"}`}
                  className={day.complete ? "" : "partial"}
                  data-level={Math.min(3, Math.ceil(Math.sqrt(day.total)))}
                />
              ))}
            </div>
            <p>
              {found.totals.commits} commits · {found.totals.opened} issues or
              PRs opened · {found.totals.merged} PRs merged
            </p>
            <p>
              Longest streak: {found.streak.longest}{" "}
              {found.streak.longest === 1 ? "day" : "days"} ·{" "}
              {!found.coverage.some((c) => c.source === "issues" && c.complete)
                ? "Rank unavailable"
                : c?.rank
                  ? `Rank #${c.rank} of ${c.participants} tracked`
                  : "Unranked"}
            </p>
            <details>
              <summary>How activity counts</summary>
              {found.notes
                .filter(
                  (note) =>
                    !note.startsWith("Live refresh") &&
                    !note.startsWith("Island health"),
                )
                .map((note) => (
                  <p key={note}>{note}</p>
                ))}
              <p>
                Activity keeps an island alive through the next UTC day. Commit
                dates come from Git. Public rank counts days you opened an issue
                or PR or had a PR merged. It compares linked accounts with
                complete issue and PR checks in the last 24 hours. Looking
                someone up never enrolls them.
              </p>
              <p>{found.scope.rule}</p>
            </details>
            <h2>Recent public ships</h2>
            <ul>
              {found.ships.map((ship) => (
                <li key={ship.url}>
                  <a href={ship.url}>
                    {ship.title} <ArrowUpRight size={14} />
                    <span>
                      {ship.repo} #{ship.number} ·{" "}
                      {new Date(ship.mergedAt).toISOString().slice(0, 10)}
                    </span>
                    <span>{ship.basis}</span>
                  </a>
                </li>
              ))}
            </ul>
            {!found.ships.length && <p>No public merges found.</p>}
            <h2>Achievements</h2>
            <ul>
              {found.achievements.map((item) => (
                <li key={item.id}>
                  <div>
                    {item.title}
                    <span>{item.rule}</span>
                  </div>
                  <b>
                    {item.earned ? (
                      <Check aria-label="Earned" size={18} />
                    ) : (
                      `${item.progress}/${item.target}`
                    )}
                  </b>
                </li>
              ))}
            </ul>
            <h2>Recent competitions</h2>
            {!c ? (
              <p>Run history unavailable.</p>
            ) : !c.history.length ? (
              <p>No runs found{c.limited ? " among the latest 500" : ""}.</p>
            ) : (
              <ul>
                {c.history.map((r, i) => (
                  <li key={i}>
                    {r.days}-day {r.mode}
                    <span>{r.date}</span>
                  </li>
                ))}
              </ul>
            )}
            <h2>README embeds</h2>
            <div className="tools">
              <img src={badge} alt="Island health badge" />
              <Copy
                label="Copy badge Markdown"
                text={`[![Ship or Die](${badge})](${profile})`}
              />
              <Copy
                label="Copy island Markdown"
                text={`[![@${found.user.login}’s island](${location.origin}/api/profiles/${found.user.login}/island.png)](${profile})`}
              />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
