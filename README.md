# Ship or Die

[![Checks](https://github.com/pc-style/ship-or-die/actions/workflows/checks.yml/badge.svg)](https://github.com/pc-style/ship-or-die/actions/workflows/checks.yml)

[Ship or Die](https://ship-or-die.pcstyle.dev) turns your public GitHub activity into a pixel-art island. Explore friends’ islands on the [Ocean](https://ship-or-die.pcstyle.dev/ocean), replay 90 days of activity, or race friends to merge pull requests.

Sign in and open **My island → Customize** to change the scenery, wildlife, village, and boat. A first qualifying PR unlocks a buoy, merges on three distinct UTC days unlock a kite, and ten unique merged PRs unlock a galleon. Only merges credited in runs count toward rewards.

[![pc-style’s island](https://ship-or-die.pcstyle.dev/api/profiles/pc-style/island.png)](https://ship-or-die.pcstyle.dev/@pc-style)

Open your public island and copy the README embed to show your own island. You can also save a PNG or export a replay in supported browsers.

[Leaderboard](https://ship-or-die.pcstyle.dev/leaderboard) · [Privacy](https://ship-or-die.pcstyle.dev/privacy) · [Terms](https://ship-or-die.pcstyle.dev/terms) · [Support](https://ship-or-die.pcstyle.dev/support) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Local preview

Use Node 26 and npm. Install with `npm ci`, then leave `CONVEX_AGENT_MODE=anonymous npx convex dev` running in a separate terminal. Once Convex creates `.env.local`, run the following once to set the same random secret on the local backend and server:

```sh
key=$(openssl rand -hex 32)
printf '%s' "$key" | CONVEX_AGENT_MODE=anonymous npx convex env set SERVER_KEY && printf '\nSERVER_KEY=%s\n' "$key" >> .env.local
unset key
```

Run `npm run build && npm start`. The default port is 4173. Run `npm test` for deadline, proof and Convex tests. Rebuild after frontend edits.

The startup board compares public launches and their impact. Follow each change back to its source. In production, Convex signs a request to `/api/releases/sync` every 30 minutes. Set `TYPESAFE_API_KEY` only on the production server. Jev checks the title and excerpt for each new or edited change. The server groups related announcements and stores verdicts in Convex. Page views never call Jev. A saved snapshot supports local previews and outages. Incomplete periods stay unranked. Launches never count as PRs.

Choose **New run**, sign in with GitHub and invite one to seven friends. Keep the run link. Only the host can start. Linked accounts sync during active runs. You can also post a public PR manually. Each human-authored PR merged to the current default branch counts once per run for its author. Self-merges count. The optional line threshold adds insertions and deletions. Without OAuth, local users can verify their GitHub identity with a temporary public gist and post manually.

Private credit starts off. Turn it on under **My island** for future merges in private repositories accessible to the GitHub App. Your island counts verified merges and direct commits to default branches, even between runs. Commits that arrived through your own PR count once, as the merge. Runs only score merges. Public profiles and activity rankings stay public-only. Spectators see the participant, run day and count. They never receive private repository names, links, exact times or diff sizes. Disconnecting stops future sync and deletes the stored grant. Lifetime flags reward unique merges and distinct UTC days across runs.

Private sync needs `TYPESAFE_API_KEY` on the server. Jev receives only counts of lines added and removed, files, commits and reviews, minutes open and a self-merge flag. For a commit it receives only lines and files changed. A fake score of 0.90 or higher excludes the work everywhere. If verification fails, sync retries before granting credit. Run deadlines still apply.

Race ranks by PR count. Each 24-hour window from the host's start counts as one active day if you merged at least once in it. Three consecutive misses kill an island. Race allows recovery. Survival eliminates players permanently and ends when at most one remains or time runs out.

Ranked results stay open for verification for ten minutes at the finish and after each Survival day from day three onward. Only merges before the cutoff qualify during that minute. GitHub search can lag, so post public PRs manually if needed before verification ends.

For a solo project, visit `/solo` and choose a public GitHub repository and cadence. The public page fades after one missed deadline and dies after three. Post a new commit URL from the original browser to revive it. Open the link in another browser to see the read-only view.

## Vercel and hosted Convex

Use the Vite preset and keep the build command in `vercel.json`. Scope `CONVEX_DEPLOY_KEY` to the matching environment: a preview key for preview builds, a production key only for production. The Convex CLI supplies the deployment URL to the client and server builds. Never include `.env.local`, `.convex` or the orb workspace in an upload.

For each environment configure a separate random `SERVER_KEY` (64 hex digits from `openssl rand -hex 32`). Only production gets `APP_ORIGIN` (stable HTTPS origin without a trailing slash), `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Register `/api/runs/github/callback` on that origin in the GitHub App. Grant read access to pull requests, contents and metadata. Preview builds share the `ship-or-die-review` Convex deployment and use manual posting. Restrict preview secrets to trusted builds.

The Vercel build sends only `SERVER_KEY` and `APP_ORIGIN` to the chosen Convex deployment over stdin. A conflicting value stops the build. Keep the key stable: changing it invalidates edit cookies, encrypted GitHub grants and PR fingerprints. Convex checks for active participants every minute and signs a request to `/api/runs/sync` when needed. Deployment protection must allow that route. Local development uses a server timer instead.

## Limits

- Competition sessions last 30 days. Reconnect the same GitHub account to resume.
- Solo edit access lasts one year. Keep the link and cookie. Solo verifies public repository activity without checking ownership or authorship. Projects require changed files and a commit dated since the last update or creation.
- GitHub limits unauthenticated requests by IP. For higher limits set `GITHUB_PUBLIC_READ_TOKEN` on the Node server only. Use a dedicated token with read-only access to public repositories only.
