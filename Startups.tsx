import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ArrowUpRight } from "lucide-react";
import type {
  EvidencePayload,
  Launch,
  Methodology,
  Payload,
  Row,
  ShipEvidence,
} from "./releases.ts";
import { launchesFor, week, weekIndex } from "./launchWindow";
import { request } from "./project";
import { NotFound } from "./Trouble";
import "./startups.css";

function startupUrl(row: Row) {
  return `/startups/${row.id}?weeks=${row.weeks.length}`;
}

const Marks = createContext<Payload["marks"]>({});
function StartupMark({ id, name = id }: { id: string; name?: string }) {
  const src = useContext(Marks)[id] ?? `/startup-${id}.svg`;
  return <MarkImage key={src} src={src} name={name} />;
}
function MarkImage({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <span className="startup-mark initial" aria-hidden="true">
      {name.charAt(0).toUpperCase()}
    </span>
  ) : (
    <img
      className="startup-mark"
      src={src}
      alt=""
      width="20"
      height="20"
      onError={() => setFailed(true)}
    />
  );
}

function moveLabel(change: number) {
  return change > 0
    ? `Up ${change} since last week.`
    : change < 0
      ? `Down ${-change} since last week.`
      : "No rank change since last week.";
}
function Movement({ change }: { change?: number }) {
  if (change === undefined) return null;
  return (
    <small
      className={`move${change > 0 ? " up" : change < 0 ? " down" : ""}`}
      title={moveLabel(change)}
      aria-label={moveLabel(change)}
    >
      {change > 0 ? `↑${change}` : change < 0 ? `↓${-change}` : "–"}
    </small>
  );
}

const tiers = { 1: "Minor", 3: "Improvement", 5: "Major" } as const;
const score = (n: number) => n.toFixed(2);

function Evidence({
  launch,
  proof,
  method,
}: {
  launch: Launch;
  proof?: ShipEvidence | "loading" | "error";
  method: Methodology;
}) {
  const [full, setFull] = useState(false);
  return (
    <details className="evidence">
      <summary>Evidence</summary>
      {proof === "loading" || proof === undefined ? (
        <p>
          {proof ? "Loading evidence…" : "No saved excerpt for this launch."}
        </p>
      ) : proof === "error" ? (
        <p>Could not load evidence. Try again later.</p>
      ) : (
        <>
          {proof.excerpt && (
            <>
              <blockquote className={full ? undefined : "clamp"}>
                {proof.excerpt}
              </blockquote>
              {proof.excerpt.length > 420 && (
                <button type="button" onClick={() => setFull(!full)}>
                  {full ? "Show less" : "Show full excerpt"}
                </button>
              )}
            </>
          )}
          <p>
            TypeSafe Jev ·{" "}
            {launch.points === null
              ? "Impact pending"
              : `${tiers[launch.points]} (${launch.points} ${launch.points === 1 ? "pt" : "pts"})`}
            . Shipped {score(proof.shipped)}, needs {score(method.shippedMin)}+.
            Model listing {score(proof.listing)}, must stay under{" "}
            {score(method.listingBelow)}.
          </p>
          <p>
            <a href={proof.url} {...external}>
              Original source
            </a>{" "}
            · {channels[proof.channel]}. Verified from the primary source
            excerpt. Cross-posts count once.
          </p>
        </>
      )}
    </details>
  );
}

const channels = { changelog: "Changelog", blog: "Blog", x: "X" } as const;
function date(iso: string, year = false) {
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: year ? "numeric" : undefined,
  });
}
const external = { target: "_blank", rel: "noreferrer" };
const list = (names: string[]) =>
  new Intl.ListFormat("en-US", { type: "conjunction" }).format(names);

function impact(points: Launch["points"]) {
  if (points === null) return "Impact pending";
  return `${{ 1: "Minor", 3: "Improvement", 5: "Major" }[points]} · ${points} ${points === 1 ? "point" : "points"}`;
}

function Sources({ launch }: { launch: Launch }) {
  return (
    <span className="sources">
      {launch.sources.map(({ channel, url, at }, i) => (
        <a
          key={url}
          href={url}
          {...external}
          aria-label={`${launch.title}, ${channels[channel]}, source ${i + 1}, ${date(at, true)}`}
          title={`${channels[channel]} · ${date(at, true)}`}
        >
          {channels[channel]} <ArrowUpRight size={12} />
        </a>
      ))}
    </span>
  );
}

function weekLabel(row: Row, start: number, i: number) {
  const count = row.weeks[i];
  const partial =
    row.pendingWeeks?.includes(i) ||
    start + i * week < Date.parse(row.since) ||
    start + (i + 1) * week > Date.parse(row.asOf);
  if (partial && !count) return "Incomplete history";
  return `${count} ${count === 1 ? "launch" : "launches"}${partial ? " recorded, incomplete history" : ""}`;
}

type Proofs = EvidencePayload | "loading" | "error";
function proofFor(proofs: Proofs, id: string) {
  return typeof proofs === "string"
    ? proofs
    : proofs.evidence.find((e) => e.id === id);
}

function History({
  row,
  own,
  now,
  proofs,
  method,
  move,
  ranks,
}: {
  row: Row;
  own: Launch[];
  now: number;
  proofs: Proofs;
  method: Methodology;
  move?: number;
  ranks: { day: string; rank: number | null }[];
}) {
  const [selected, select] = useState<number | null>(null);
  const weeks = row.weeks.length;
  const start = now - weeks * week;
  const day = (i: number) => date(new Date(start + i * week).toISOString());
  const range = (i: number) => `${day(i)} – ${day(i + 1)}`;
  const incomplete = (i: number) =>
    row.pendingWeeks?.includes(i) ||
    start + i * week < Date.parse(row.since) ||
    start + (i + 1) * week > Date.parse(row.asOf);
  const visible =
    selected === null
      ? own
      : own.filter((l) => weekIndex(Date.parse(l.at), now, weeks) === selected);
  const peak = Math.max(1, ...row.weeks);
  const heading =
    selected === null ? "Launches" : `${range(selected)} · ${visible.length}`;
  return (
    <div className="history">
      <aside>
        <h2>Last {weeks} weeks</h2>
        <div className="total">
          <strong>{row.launches}</strong>{" "}
          {row.launches === 1 ? "launch" : "launches"}
        </div>
        <div
          className="chart"
          role="group"
          aria-label="Filter launches by week"
        >
          {row.weeks.map((count, i) => {
            const label = `${range(i)} UTC: ${weekLabel(row, start, i)}`;
            return (
              <button
                key={i}
                className={incomplete(i) ? "incomplete" : undefined}
                title={label}
                aria-label={label}
                aria-pressed={selected === i}
                onClick={(event) => {
                  select(selected === i ? null : i);
                  const list = document.getElementById("launch-list")!;
                  const top = list.getBoundingClientRect().top;
                  if (top < 0) list.scrollIntoView();
                  else if (top > innerHeight - 120)
                    event.currentTarget.scrollIntoView({ block: "start" });
                }}
              >
                {incomplete(i) && !count ? "–" : count}
                <i
                  className={count ? undefined : "empty"}
                  style={{ height: `${(count / peak) * 70}px` }}
                />
              </button>
            );
          })}
        </div>
        <div className="bounds">
          <span>{day(0)}</span>
          <span>{day(weeks)}</span>
        </div>
        <dl>
          <div>
            <dt>Rank</dt>
            <dd>
              {row.rank ? `#${row.rank}` : "Unranked"}{" "}
              <Movement change={move} />
            </dd>
          </div>
          <div>
            <dt>Active weeks</dt>
            <dd>
              {row.activeWeeks}/{weeks}
            </dd>
          </div>
          <div>
            <dt>Impact</dt>
            <dd>{row.points ?? "Pending"}</dd>
          </div>
          <div>
            <dt>Cross-posts found</dt>
            <dd>{row.crossPosted}</dd>
          </div>
          {!row.partial && (
            <div>
              <dt>Median gap</dt>
              <dd>
                {row.medianGap === null
                  ? "–"
                  : row.medianGap < 1
                    ? "Under a day"
                    : `${row.medianGap} ${row.medianGap === 1 ? "day" : "days"}`}
              </dd>
            </div>
          )}
        </dl>
        {row.sampled ? (
          <p>
            {row.id==='blacksmith'?'Only stable Docker Builder v2 releases are covered.':row.id==='gt'?'Only the CLI, Next.js and React packages are covered.':`We track ${row.name} through its blog and selected X posts. Some launches may be missing.`}
          </p>
        ) : (
          Date.parse(row.since) > start && (
            <p>
              History starts {date(row.since, true)}. This period is incomplete.
            </p>
          )
        )}
        {!row.live && (
          <p>Saved {date(row.asOf, true)}. Newer launches may be missing.</p>
        )}
        {!!row.pendingWeeks?.length && (
          <p>Some releases still need checking. Only verified changes count.</p>
        )}
        {row.id === "convex" && (
          <p>Only product releases count, not closed feature requests.</p>
        )}
        {!!ranks.length && (
          <div className="ranks">
            <h3>Rank history</h3>
            <ol>
              {ranks.map((r) => (
                <li key={r.day}>
                  <time dateTime={r.day}>{date(r.day, true)}</time>
                  <span>{r.rank ? `#${r.rank}` : "Unranked"}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </aside>
      <div id="launch-list">
        <h2>
          <span aria-live="polite">{heading}</span>
          {selected === null ? (
            <small>
              {day(0)} – {day(weeks)} UTC
            </small>
          ) : (
            <button
              onClick={() => {
                document
                  .querySelector<HTMLButtonElement>(
                    '.chart [aria-pressed="true"]',
                  )
                  ?.focus();
                select(null);
              }}
            >
              Show all
            </button>
          )}
        </h2>
        {selected !== null && incomplete(selected) ? (
          <p>Incomplete week. Some launches may be missing.</p>
        ) : (
          !visible.length && (
            <p>
              No verified launches this {selected === null ? "period" : "week"}.
            </p>
          )
        )}
        <ol>
          {visible.map((l, i) => (
            <li key={l.id} data-launch={l.id}>
              <time
                className={
                  l.at.slice(0, 10) === visible[i - 1]?.at.slice(0, 10)
                    ? "repeat"
                    : ""
                }
                dateTime={l.at}
              >
                {date(l.at)}
              </time>
              <div>
                <a href={l.url} {...external}>
                  {l.title}
                </a>
                <small className="impact">{impact(l.points)}</small>
                <Evidence
                  launch={l}
                  proof={proofFor(proofs, l.id)}
                  method={method}
                />
              </div>
              <Sources launch={l} />
            </li>
          ))}
        </ol>
        {typeof proofs !== "string" && !!proofs.excluded.length && (
          <details className="excluded">
            <summary>
              Not counted · {proofs.excluded.length} in the last 12 weeks
            </summary>
            <p>
              Jev read these official posts and did not find a usable product
              change, or found a model listing.
            </p>
            <ul>
              {proofs.excluded.map((e) => (
                <li key={e.url + e.title}>
                  <a href={e.url} {...external}>
                    {e.title}
                  </a>{" "}
                  <small>
                    {date(e.at)} · {channels[e.channel]} ·{" "}
                    {e.reason === "listing"
                      ? `Model listing ${score(e.listing)}, limit under ${score(method.listingBelow)}`
                      : `Shipped ${score(e.shipped)}, needs ${score(method.shippedMin)}+`}
                  </small>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}

function Side({ row, own }: { row: Row; own: Launch[] }) {
  const stats: [string, string][] = [
    ["Rank", row.rank ? `#${row.rank}` : "Unranked"],
    ["Active weeks", `${row.activeWeeks}/${row.weeks.length}`],
    ["Launches", String(row.launches)],
    ["Impact", String(row.points ?? "Pending")],
  ];
  return (
    <div className="side">
      <h3>
        <a className="startup-name" href={startupUrl(row)}>
          <StartupMark id={row.id} />
          {row.name}
        </a>
      </h3>
      <dl>
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {row.partial ? (
        <p>Incomplete history. Only verified launches shown.</p>
      ) : (
        own.length === 0 && <p>No launches in this window.</p>
      )}
      <ol>
        {own.slice(0, 6).map((l) => (
          <li key={l.id}>
            <a href={l.url} {...external}>
              {l.title} <ArrowUpRight size={13} />
            </a>
            <span className="meta">
              <time dateTime={l.at}>{date(l.at)}</time>
              <span>{impact(l.points)}</span>
              <Sources launch={l} />
            </span>
          </li>
        ))}
      </ol>
      {own.length > 6 && (
        <p>
          <a href={startupUrl(row)}>View all {own.length} launches →</a>
        </p>
      )}
    </div>
  );
}

export function Startups({ id }: { id?: string }) {
  const [data, setData] = useState<Payload>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [user, setUser] = useState<string | null>(null);
  const [weeks, setWeeks] = useState<"4" | "12">(() =>
    new URLSearchParams(location.search).get("weeks") === "12" ? "12" : "4",
  );
  const [picked, setPicked] = useState<[string, string]>();
  useEffect(() => {
    setError("");
    request("releases?format=impact").then(setData, (e) =>
      setError(e instanceof Error ? e.message : "Could not load launches."),
    );
  }, [revision]);
  useEffect(() => {
    request("runs/me").then(
      (r) => setUser(r.user?.login ?? null),
      () => {},
    );
  }, []);
  const rows = data?.boards[weeks] ?? [];
  const pair = picked ?? [rows[0]?.id, rows[1]?.id];
  const now = data ? Date.parse(data.now) : 0;
  const start = now - Number(weeks) * week;
  const selected = rows.find((row) => row.id === id);
  const fallback = data?.feeds.filter(
    (f) => (!id || f.startup === id) && f.channel !== "x" && !f.live,
  );
  const [proofs, setProofs] = useState<Proofs>("loading");
  useEffect(() => {
    if (!id) return;
    setProofs("loading");
    request(`releases/evidence/${encodeURIComponent(id)}`).then(setProofs, () =>
      setProofs("error"),
    );
  }, [id, revision]);
  const [methodOpen, setMethodOpen] = useState(
    () => location.hash === "#methodology",
  );
  useEffect(() => {
    const sync = () => {
      if (location.hash !== "#methodology") return;
      setMethodOpen(true);
      document.getElementById("methodology")?.scrollIntoView();
    };
    addEventListener("hashchange", sync);
    if (data) sync();
    return () => removeEventListener("hashchange", sync);
  }, [!!data]);
  const movement = data?.rankings?.movement[weeks] ?? {};
  const rankHistory = (startup: string) =>
    (data?.rankings?.history ?? []).map((h) => ({
      day: h.day,
      rank: h.ranks[weeks][startup] ?? null,
    }));
  if (id && data && !selected)
    return (
      <NotFound
        title="Startup not found"
        text="This startup isn’t on the board."
      >
        <a href={`/startups?weeks=${weeks}`}>All startups</a>
      </NotFound>
    );
  return (
    <Marks.Provider value={data?.marks ?? {}}>
      <div className="startups">
        <title>{`${selected?.name ?? "Startup"} launches · Ship or Die`}</title>
        <div className="sea">
          <header>
            <a className="brand" href="/">
              <img width="36" height="36" src="/ship-or-die.svg" alt="" />
              Ship or Die
            </a>
            <section>
              <a href="/solo">Track project</a>
              <a href="/runs">Compete</a>
              <a className="post" href="/island">
                {user ? "My island" : "Sign in"}
              </a>
            </section>
          </header>
          <div className="intro">
            {id ? (
              <>
                <a href={`/startups?weeks=${weeks}`}>← All startups</a>
                <div className="identity">
                  <h1 className="startup-name">
                    {selected && <StartupMark id={selected.id} />}
                    {selected?.name ?? "Launch history"}
                  </h1>
                  {selected && (
                    <a href={selected.site} {...external}>
                      {new URL(selected.site).hostname}{" "}
                      <ArrowUpRight size={14} />
                    </a>
                  )}
                </div>
              </>
            ) : (
              <>
                <h1>Startup launches</h1>
                <p>
                  Ranked by active weeks, then by impact points. Separate from
                  PR runs. <a href="#methodology">Methodology</a>
                </p>
              </>
            )}
          </div>
        </div>
        <main>
          <div className="toolbar">
            <span>
              {!data
                ? ""
                : fallback?.length
                  ? `${fallback.length} ${fallback.length === 1 ? "feed" : "feeds"} from saved copy`
                  : `Updated ${new Date(data.now).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`}
            </span>
            <div className="switch" role="group" aria-label="Rolling window">
              {(["4", "12"] as const).map((w) => (
                <button
                  key={w}
                  aria-pressed={weeks === w}
                  onClick={() => {
                    const url = new URL(location.href);
                    url.searchParams.set("weeks", w);
                    history.replaceState(null, "", url);
                    setWeeks(w);
                  }}
                >
                  {w} weeks
                </button>
              ))}
            </div>
          </div>
          {error ? (
            <p role="alert">
              {error}{" "}
              <button onClick={() => setRevision((r) => r + 1)}>
                Try again
              </button>
            </p>
          ) : !data ? (
            <p className="wait">Loading launches…</p>
          ) : selected ? (
            <History
              key={weeks}
              row={selected}
              own={launchesFor(data.launches, selected.id, start, now)}
              now={now}
              proofs={proofs}
              method={data.methodology}
              move={movement[selected.id]}
              ranks={rankHistory(selected.id)}
            />
          ) : (
            <>
              <table aria-label={`Launch leaderboard, last ${weeks} weeks`}>
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Startup</th>
                    <th>Active weeks</th>
                    <th>Launches</th>
                    <th>Impact</th>
                    <th>Latest</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.rank ?? "–"} <Movement change={movement[r.id]} />
                      </td>
                      <td>
                        <a className="startup-name" href={startupUrl(r)}>
                          <StartupMark id={r.id} />
                          {r.name}
                        </a>
                        {r.partial && (
                          <small>
                            Unranked ·{" "}
                            {r.pendingWeeks?.length
                              ? "checks pending"
                              : r.live && !r.sampled
                                ? `since ${date(r.since)}`
                                : "partial history"}
                          </small>
                        )}
                        {!r.live && <small>Saved {date(r.asOf)}</small>}
                      </td>
                      <td>
                        <span className="count">{r.activeWeeks}</span>
                        <span className="weeks" aria-hidden="true">
                          {r.weeks.map((count, i) => (
                            <i
                              key={i}
                              className={count ? "active" : ""}
                              title={`Week of ${date(new Date(start + i * week).toISOString())}: ${weekLabel(r, start, i)}`}
                            />
                          ))}
                        </span>
                      </td>
                      <td>{r.launches}</td>
                      <td>{r.points ?? "Pending"}</td>
                      <td>
                        {r.latest && (
                          <>
                            <a href={r.latest.url} {...external}>
                              {r.latest.title}
                            </a>
                            <small>{date(r.latest.at)}</small>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h2>Compare</h2>
              <div className="pickers">
                {[0, 1].map((i) => (
                  <div key={i}>
                    <StartupMark id={pair[i]} />
                    <select
                      aria-label={i ? "Second startup" : "First startup"}
                      value={pair[i]}
                      onChange={(e) => {
                        const next: [string, string] = [pair[0], pair[1]];
                        next[i] = e.target.value;
                        setPicked(next);
                      }}
                    >
                      {rows.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
              <div className="compare">
                {pair.map((id, i) => {
                  const row = rows.find((r) => r.id === id);
                  return (
                    row && (
                      <Side
                        key={i}
                        row={row}
                        own={launchesFor(data.launches, row.id, start, now)}
                      />
                    )
                  );
                })}
              </div>
            </>
          )}
          {data && (!id || selected) && (
            <details
              id="methodology"
              open={methodOpen}
              onToggle={(e) => setMethodOpen(e.currentTarget.open)}
            >
              <summary>How launches and impact count</summary>
              <p>
                <strong>Admission.</strong> TypeSafe Jev (
                {data.methodology.model}) checks each release title and excerpt
                for a concrete user-facing change. A release counts when its
                shipped score is at least {score(data.methodology.shippedMin)}{" "}
                and its model-listing score stays under{" "}
                {score(data.methodology.listingBelow)}. Model listings,
                tutorials, pricing promos, recaps and bump-only packages do not
                count.
              </p>
              <p>
                <strong>Deduplication.</strong> Bundled digests split into
                single launches. Previews, GA follow-ups and cross-posts across
                changelog, blog and X count once, at first availability.
              </p>
              <p>
                <strong>Impact.</strong> Points measure observable user scope
                (Minor 1, Improvement 3, Major 5), not company size, hype or
                marketing copy. Jev scores each launch once.
              </p>
              <p>
                <strong>Ranking.</strong> Active rolling weeks rank first, total
                impact points second. Ties share a rank; partial or sampled
                histories stay unranked. Movement compares with the ranking
                saved a week earlier, only when it used the same startups,
                sources and Jev policies.
              </p>
              <p>
                Titles and links belong to each company. Feeds refresh every 30
                minutes; a feed that fails shows its saved copy.
                {!!data.methodology.sampledX.length &&
                  ` We check a sample of X posts from ${list(data.methodology.sampledX)}, so cross-post counts only reflect the sources listed below.`}{" "}
                Each launch links its evidence and Jev’s scores.
              </p>
              <ul>
                {data.feeds
                  .filter((f) => !id || f.startup === id)
                  .map((f) => (
                    <li key={f.url}>
                      {rows.find((r) => r.id === f.startup)?.name} ·{" "}
                      <a href={f.url} {...external}>
                        {channels[f.channel]}
                      </a>{" "}
                      · {f.live ? "Live" : `Saved ${date(f.asOf, true)}`} ·
                      since {date(f.since, true)}
                    </li>
                  ))}
              </ul>
              <p>
                <small>
                  Admission policy {data.methodology.policy.slice(0, 12)} ·
                  impact policy {data.methodology.impactPolicy.slice(0, 12)}
                </small>
              </p>
            </details>
          )}
          {data && (!id || selected) && (
            <>
              <Suggest kind="release" rows={rows} startup={selected?.id} />
              {!id && <Suggest kind="startup" rows={rows} />}
            </>
          )}
        </main>
      </div>
    </Marks.Provider>
  );
}

const suggestCopy = {
  release: {
    title: "Report a missing release",
    help: "Share an official release link we missed. Links are reviewed manually and are never fetched automatically.",
    submit: "Submit report",
    done: "Report saved for review. Verified launches appear after review and scoring.",
  },
  startup: {
    title: "Suggest a startup",
    help: "Submit a company with a public changelog or release feed. Suggestions are reviewed before appearing on the board.",
    submit: "Submit suggestion",
    done: "Suggestion saved for review. Unverified entries are not added automatically.",
  },
};

function Suggest({
  kind,
  rows,
  startup,
}: {
  kind: "release" | "startup";
  rows: Row[];
  startup?: string;
}) {
  const copy = suggestCopy[kind];
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const form = useRef<HTMLFormElement>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setMessage(undefined);
    try {
      const { status } = await request("releases/suggestions", {
        kind,
        ...fields,
      });
      setMessage({
        ok: true,
        text:
          status === "duplicate"
            ? "This entry is already queued or on the board."
            : copy.done,
      });
      form.current?.reset();
    } catch (e) {
      setMessage({
        ok: false,
        text:
          e instanceof Error
            ? e.message
            : "Could not save your submission. Try again.",
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="suggest">
      <summary>{copy.title}</summary>
      <p>{copy.help}</p>
      <form ref={form} onSubmit={submit}>
        {kind === "release" ? (
          <>
            <label>
              Startup
              <select name="startup" required defaultValue={startup}>
                {rows.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Official release URL
              <input
                name="url"
                type="url"
                required
                maxLength={500}
                pattern="https://.*"
                placeholder="https://example.com/changelog/release"
              />
            </label>
            <label>
              Release date (optional)
              <input name="date" type="date" />
            </label>
            <label>
              What shipped
              <input
                name="note"
                required
                maxLength={280}
                placeholder="Short summary of the user-facing change"
              />
            </label>
          </>
        ) : (
          <>
            <label>
              Startup name
              <input name="name" required maxLength={60} />
            </label>
            <label>
              Official changelog or release URL
              <input
                name="url"
                type="url"
                required
                maxLength={500}
                pattern="https://.*"
                placeholder="https://example.com/changelog"
              />
            </label>
            <label>
              Notes (optional)
              <input name="note" maxLength={280} />
            </label>
          </>
        )}
        <label className="trap" aria-hidden="true">
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
        <button className="post" disabled={busy}>
          {copy.submit}
        </button>
        {message && (
          <p aria-live="polite" className={message.ok ? "ok" : "error"}>
            {message.text}
          </p>
        )}
      </form>
    </details>
  );
}
