import { useEffect, useState } from "react";
import { Header } from "./Runs";
import { ReportAbuse } from "./Ocean";
import { request } from "./project";
import "./guide.css";

function Leaders() {
  const [rows, setRows] = useState<{ login: string; days: number }[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    request("leaderboard")
      .then(setRows)
      .catch(() => setFailed(true));
  }, []);
  return (
    <>
      <h1>Island leaderboard</h1>
      <p>
        Publicly active days in the last 90 UTC days. Only linked islands
        checked in the past 24 hours qualify.
      </p>
      {failed ? (
        <p role="alert">
          Standings unavailable. <a href="/leaderboard">Retry</a>
        </p>
      ) : !rows ? (
        <p aria-live="polite">Loading standings…</p>
      ) : !rows.length ? (
        <p>
          No recent islands yet. <a href="/island">Check yours</a>
        </p>
      ) : (
        rows.map(({ login, days }) => (
          <a className="leader" key={login} href={"/@" + login}>
            <span>#{1 + rows.findIndex((row) => row.days === days)}</span>
            <strong>@{login}</strong>
            <span>{days} / 90</span>
          </a>
        ))
      )}
    </>
  );
}
export function Guide({ page }: { page: string }) {
  return (
    <div className="contest">
      <Header>
        <a href="/ocean">Ocean</a>
        <a href="/island">My island</a>
      </Header>
      <main className="guide">
        {page === "leaderboard" && <Leaders />}
        {page === "support" && (
          <>
            <h1>Help & feedback</h1>
            <h2>Something broken?</h2>
            <p>
              <a href="https://github.com/pc-style/ship-or-die/issues/new/choose">
                Send feedback on GitHub
              </a>
              . Issues are public. Leave out invite links, personal details and
              credentials.
            </p>
            <h2>Abuse or security concerns</h2>
            <p>
              Block a player in the Ocean to stop friend requests. Use GitHub’s
              private reporting form for abuse, security or data removal
              requests. Include the affected handle and what happened.
            </p>
            <ReportAbuse />
          </>
        )}
        {page === "privacy" && (
          <>
            <h1>Privacy</h1>
            <h2>What other people see</h2>
            <p>
              Anyone can look up public GitHub activity. Linked islands show
              your design, activity, rank and recent run dates. The leaderboard
              shows your handle and public active days. Anyone with a run link
              can see its players and scores.
            </p>
            <h2>What we keep</h2>
            <p>
              Vercel serves the site. Convex stores your GitHub ID, handle,
              encrypted grant, settings, connections and run records. Private
              credit is off by default. If enabled, other players see counts by
              run day, not private repository names or links. Your personal
              island includes verified private merges and direct commits.
              TypeSafe Jev checks change, commit and review counts, time to
              merge and whether you merged it yourself. We never send Jev
              private code, titles, commit messages, links or names. We store a
              keyed fingerprint, UTC day and verdict for each.
            </p>
            <p>
              Public snapshots expire after about an hour without refresh. We
              use short-lived hashed network identifiers to limit abuse. Cookies
              keep you signed in and control solo projects. Your browser stores
              preferences and alert history.
            </p>
            <p>
              We send PostHog EU a random per-tab identifier and counts of
              lookups, sign-ins, invites, joins and client errors. These events
              exclude handles and page URLs. Global Privacy Control or Do Not
              Track disables them.
            </p>
            <h2>Leaving</h2>
            <p>
              We keep linked records until you delete your account in{" "}
              <a href="/island#settings">island settings</a>. This removes your
              grant, friendships, customization, participation and credits.
              Blocks may retain your numeric ID. Shared runs, separate solo
              projects and anonymous analytics can remain. Backups expire
              separately. Public lookups can rebuild your island from GitHub.
            </p>
            <p>
              You can also{" "}
              <a href="https://github.com/settings/apps/authorizations">
                revoke access on GitHub
              </a>{" "}
              and clear site data on your device.
            </p>
          </>
        )}
        {page === "terms" && (
          <>
            <h1>Terms of use</h1>
            <p>
              Use your own GitHub account and only share content you have
              permission to publish. Keep private information out of run names
              and solo projects. Treat invite links as shareable.
            </p>
            <h2>Play fair</h2>
            <p>
              Don’t impersonate people, harass other players, manufacture
              activity, evade limits or disrupt the service. We may remove
              abusive content or restrict access.
            </p>
            <h2>Scoring</h2>
            <p>
              Scores are for friendly competition. GitHub limits, outages and
              automated judgments can delay or miss activity. Rankings have no
              cash value. Rules and availability may change.
            </p>
          </>
        )}
        <nav>
          {["leaderboard", "support", "privacy", "terms"]
            .filter((p) => p !== page)
            .map((p) => (
              <a href={"/" + p} key={p}>
                {p}
              </a>
            ))}
        </nav>
      </main>
    </div>
  );
}
