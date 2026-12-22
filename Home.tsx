import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { islandPath, request } from "./project";
import { landscape } from "./landscape";
import { measure } from "./measure";
import "./home.css";

const labels = ["Alive", "Fading", "Dying", "Dead"];
export function Home() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState(0);
  const [login, setLogin] = useState("");
  useEffect(() => {
    const resize = new ResizeObserver(() => landscape(canvas.current!));
    resize.observe(canvas.current!);
    request("runs/me")
      .then(({ user }) => setLogin(user?.login ?? ""))
      .catch(() => setLogin(""));
    return () => resize.disconnect();
  }, []);
  return (
    <>
      <main className="panorama">
        <canvas ref={canvas} aria-hidden="true" />
        <header>
          <a className="brand" href="/">
            <img src="/skull.svg" alt="" />
            Ship or Die
          </a>
          <nav>
            <a href="/runs">Compete</a>
            <a href="/ocean">Ocean</a>
            <a href="/startups">Startups</a>
            <a className="login" href="/island">
              {login ? `@${login}` : "Sign in"}
            </a>
          </nav>
        </header>
        <img
          className="island"
          src={`/island-${stage}.png`}
          alt={`Island preview: ${labels[stage]}`}
        />
        <a
          className="roadmap"
          href="https://roadmap.gdlev.dev/"
          target="_blank"
          rel="noopener"
          aria-label="RoadMap: turn your goals into a pixel map"
        >
          <img src="/roadmap.svg" alt="" />
          <span>
            RoadMap <ArrowUpRight size={13} />
          </span>
        </a>
        <section>
          <h1>Find your island</h1>
          <p>
            Replay 90 days of public GitHub activity. Sail to your friends’
            islands.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(
                new FormData(e.currentTarget).get("username"),
              );
              measure("island_lookup");
              location.assign(islandPath(name, login));
            }}
          >
            <img src="/github.svg" width="23" height="23" alt="" />
            <input
              aria-label="GitHub username"
              name="username"
              placeholder="GitHub username"
              required
              pattern="\s*@?[A-Za-z0-9][A-Za-z0-9\-]{0,38}\s*"
              title="Enter a GitHub username, not a URL"
              autoCapitalize="none"
              spellCheck={false}
            />
            <button aria-label="View island">
              <span>View island</span>
              <ArrowRight size={18} />
            </button>
          </form>
          <div className="timeline">
            Preview missed deadlines
            <div className="rail">
              {labels.map((label, i) => (
                <i key={label} style={{ left: `${(i * 100) / 3}%` }} />
              ))}
              <span
                className="handle"
                style={{ left: `${(stage * 100) / 3}%` }}
              />
              <input
                type="range"
                aria-label="Preview missed deadlines"
                min="0"
                max="3"
                value={stage}
                aria-valuetext={`${labels[stage]}, ${stage} missed`}
                onChange={(e) => setStage(e.target.valueAsNumber)}
              />
            </div>
            <div className="labels">
              {labels.map((label, i) => (
                <button
                  key={label}
                  aria-pressed={stage === i}
                  onClick={() => setStage(i)}
                >
                  {label}
                  <small>{i ? `${i} missed` : "On time"}</small>
                </button>
              ))}
            </div>
          </div>
        </section>
        <footer>
          <nav aria-label="Site">
            <a href="/leaderboard">Leaderboard</a>
            <a href="/support">Support</a>
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
          </nav>
        </footer>
      </main>
    </>
  );
}
