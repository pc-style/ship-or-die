import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  Anchor,
  Skull,
  TreePalm,
  LockKeyhole,
  LifeBuoy,
  Wind,
  Sailboat,
  Sun,
  Cloud,
  Fish,
  Waves,
  Castle,
  Lamp,
  Mountain,
  PawPrint,
  House,
  Package,
  Shuffle,
  Ban,
  Paintbrush,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import type { ActivityFound } from "./publicActivity";
import { trophies, type ShippingStats } from "./rewards";
import {
  flags,
  aircraft,
  particles,
  ridges,
  beaches,
  trims,
  fish,
  corals,
  floats,
  towers,
  cargo,
  skies,
  horizons,
  seas,
  seasons,
  cliffs,
  paths,
  walls,
  lights,
  sails,
  hulls,
  groves,
  gardens,
  pets,
  position,
  seascape,
  type Appearance,
  type Village,
} from "./seascape";
import { islandFrame } from "./islandFrame";
import { request } from "./project";
import "./world.css";

export function Sea({
  villages,
  map = false,
  voyage,
  children,
}: {
  villages: Village[];
  map?: boolean;
  voyage?: { index: number; start: number };
  children?: (width: number) => ReactNode;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(420);
  const frame = useRef({ villages, voyage });
  useLayoutEffect(() => {
    frame.current = { villages, voyage };
  }, [villages, voyage]);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const resize = new ResizeObserver(() =>
      setWidth(
        Math.max(
          280,
          Math.round((210 * canvas.clientWidth) / canvas.clientHeight),
        ),
      ),
    );
    resize.observe(canvas);
    return () => resize.disconnect();
  }, []);
  useLayoutEffect(() => {
    const canvas = ref.current!,
      paint = seascape(canvas);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let id = 0,
      last = -100,
      previous: typeof frame.current | undefined;
    function tick(t: number) {
      const current = frame.current;
      if (t - last >= 50 && (!reduced.matches || previous !== current)) {
        const { villages, voyage } = current;
        paint(
          reduced.matches ? 0 : t / 1000,
          villages,
          map,
          voyage?.index ?? 0,
          voyage ? Math.min(1, Math.max(0, (t - voyage.start) / 300)) : 0,
        );
        last = t;
        previous = current;
      }
      id = requestAnimationFrame(tick);
    }
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(id);
      if (entry.isIntersecting) tick(performance.now());
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(id);
    };
  }, [width, map]);
  return (
    <div className={"seascape" + (map ? " map" : "")}>
      <canvas aria-hidden="true" ref={ref} width={width} height={210} />
      {children?.(width)}
    </div>
  );
}

const buildings = [
  "Windmill",
  "Harbor hall",
  "Lighthouse",
  "Workshop",
  "Boathouse",
  "Chart house",
  "Fish market",
  "Lookout",
];
const trophyIcons = { buoy: LifeBuoy, kite: Wind, galleon: Sailboat };
const decorations = [
  ["palms", "Palms", TreePalm],
  ["statue", "Statue", Skull],
  ["dock", "Dock", Anchor],
  ["lanterns", "Lanterns", Lamp],
] as const;
function paints(names: string[], colors: (string | string[])[]) {
  return names.map((name, i) => {
    const color = colors[i];
    const background =
      typeof color === "string" ? color : `linear-gradient(${color.join(",")})`;
    return { name, preview: <span style={{ background }} /> };
  });
}
function sprites(art: typeof pets) {
  return art.map(({ name, width, height, pixels }) => ({
    name,
    preview: pixels.length ? (
      <svg
        width="26"
        height="26"
        viewBox={`0 0 ${width} ${height}`}
        shapeRendering="crispEdges"
        aria-hidden
      >
        {pixels.map(({ x, y, color }, i) => (
          <rect key={i} x={x} y={y} width={1} height={1} fill={color} />
        ))}
      </svg>
    ) : (
      <Ban size={19} />
    ),
  }));
}
const trimNames = ["Red", "Gold", "Mint", "Blue", "Violet", "Pink", "Ink"];
const sections = [
  [
    "Scene",
    Sun,
    [
      [
        "sky",
        "Sky",
        paints(
          [
            "Dawn",
            "Noon",
            "Sunset",
            "Twilight",
            "Midnight",
            "Peach",
            "Mist",
            "Violet",
          ],
          skies,
        ),
      ],
      ["horizon", "Horizon", sprites(horizons)],
      [
        "sea",
        "Water",
        paints(
          [
            "Lagoon",
            "Jade",
            "Cobalt",
            "Midnight",
            "Berry",
            "Coral",
            "Glacier",
            "Amethyst",
          ],
          seas,
        ),
      ],
    ],
  ],
  [
    "Air",
    Cloud,
    [
      ["aircraft", "Flyover", sprites(aircraft)],
      ["particles", "Drift", sprites(particles)],
      [
        "ridge",
        "Distant hills",
        paints(
          [
            "Auto",
            "Alpine",
            "Forest",
            "Mesa",
            "Cherry",
            "Lilac",
            "Dusk",
            "Silhouette",
          ],
          ridges,
        ),
      ],
    ],
  ],
  [
    "Land",
    Mountain,
    [
      [
        "season",
        "Season",
        paints(
          [
            "Summer",
            "Blossom",
            "Autumn",
            "Winter",
            "Tropics",
            "Lilac",
            "Dunes",
            "Moonlit",
          ],
          seasons.map((s) => [s.leaves[3], s.turf[0]]),
        ),
      ],
      [
        "cliff",
        "Cliffs",
        paints(
          [
            "Clay",
            "Slate",
            "Canyon",
            "Sandstone",
            "Ice",
            "Geode",
            "Moss",
            "Volcanic",
          ],
          cliffs,
        ),
      ],
      [
        "path",
        "Paths",
        paints(
          [
            "Sand",
            "Marble",
            "Brick",
            "Stone",
            "Timber",
            "Rose",
            "Glass",
            "Gold",
          ],
          paths,
        ),
      ],
    ],
  ],
  [
    "Coast",
    Waves,
    [
      [
        "beach",
        "Beach",
        paints(
          [
            "Sand",
            "Pearl",
            "Ochre",
            "Clay",
            "Shell",
            "Jade",
            "Slate",
            "Basalt",
          ],
          beaches,
        ),
      ],
      [
        "foam",
        "Foam",
        paints(["Sea glass", ...trimNames], ["#d6ffe0", ...trims.slice(1)]),
      ],
      [
        "tide",
        "Shallows",
        paints(["Auto", ...trimNames], ["#67e0c2", ...trims.slice(1)]),
      ],
    ],
  ],
  [
    "Reef",
    Fish,
    [
      ["fish", "Sea life", sprites(fish)],
      ["coral", "Reef bed", sprites(corals)],
      ["float", "Afloat", sprites(floats)],
    ],
  ],
  [
    "Nature",
    PawPrint,
    [
      ["grove", "Trees", sprites(groves)],
      ["garden", "Garden", sprites(gardens)],
      ["pet", "Companion", sprites(pets)],
    ],
  ],
  [
    "Town",
    House,
    [
      [
        "roof",
        "Roofs",
        paints(
          [
            "Clay",
            "Lagoon",
            "Vermilion",
            "Rose",
            "Lavender",
            "Jade",
            "Honey",
            "Slate",
          ],
          [
            "#f5823f",
            "#61acb7",
            "#ef5334",
            "#9e5164",
            "#9b81b1",
            "#38b883",
            "#ffbe27",
            "#465477",
          ],
        ),
      ],
      [
        "wall",
        "Walls",
        paints(
          [
            "Cream",
            "Chalk",
            "Salmon",
            "Sky",
            "Mint",
            "Lilac",
            "Timber",
            "Charcoal",
          ],
          walls,
        ),
      ],
      [
        "light",
        "Windows",
        paints(
          ["Amber", "Ivory", "Ember", "Ice", "Lime", "Pink", "Violet", "Dark"],
          lights,
        ),
      ],
    ],
  ],
  [
    "Port",
    Castle,
    [
      ["tower", "Tower", sprites(towers)],
      ["cargo", "Cargo", sprites(cargo)],
      [
        "bunting",
        "Bunting",
        [
          { name: "None", preview: <Ban size={19} /> },
          ...paints(trimNames, trims.slice(1)),
        ],
      ],
    ],
  ],
  [
    "Boat",
    Sailboat,
    [
      [
        "flag",
        "Flags",
        paints(
          ["Red", "Gold", "Mint", "Violet", "Ink", "Pink", "White", "Blue"],
          flags,
        ),
      ],
      [
        "sail",
        "Sails",
        paints(
          ["Rust", "Blue", "Teal", "Purple", "Gold", "Rose", "Black", "White"],
          sails,
        ),
      ],
      [
        "hull",
        "Hull",
        paints(
          ["Oak", "Navy", "Ivory", "Red", "Pine", "Plum", "Brass", "Denim"],
          hulls,
        ),
      ],
    ],
  ],
  ["Decor", Package, []],
] as const;

export function World({
  activity: a,
  appearance,
  onSave,
  stats,
}: {
  activity: ActivityFound;
  appearance?: Appearance | null;
  onSave: (appearance: Appearance) => void;
  stats?: ShippingStats;
}) {
  const original: Appearance = {
    season: 0,
    roof: (a.user.id % 5) as Appearance["roof"],
    flag: 0,
  };
  const [section, setSection] = useState(0);
  const [draft, edit] = useState<Appearance>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const style = appearance ?? undefined;
  async function save() {
    if (!draft) return;
    setSaving(true);
    setError("");
    try {
      await request("runs/settings", {
        actor: a.user.id,
        action: "customize",
        appearance: draft,
      });
      onSave(draft);
      edit(undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  const today = a.calendar.length - 1;
  const seen = `island-reveal:${a.user.id}`;
  const [intro, setIntro] = useState(() => {
    if (
      a.status !== "active" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return false;
    try {
      return !localStorage.getItem(seen);
    } catch {
      return false;
    }
  });
  const firstActive = a.calendar.findIndex((entry) => entry.total > 0);
  const [selected, select] = useState(0),
    [day, seek] = useState(intro ? Math.max(0, firstActive - 1) : today),
    [playing, play] = useState(intro),
    [replay, setReplay] = useState(intro);
  const landmarks = a.landmarks ?? [];
  const index = selected % Math.max(1, landmarks.length),
    site = landmarks[index];
  const current = a.calendar[day];
  const { village, days, merges } = islandFrame(a, day, draft ?? style);
  const visible = village.buildings;
  const date = new Date(current.date).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  function finish() {
    play(false);
    seek(today);
    setIntro(false);
    setReplay(false);
  }
  useEffect(() => {
    if (!intro) return;
    try {
      localStorage.setItem(seen, "1");
    } catch {
      /* Storage is optional. */
    }
  }, [intro, seen]);
  useEffect(() => {
    if (!replay) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") finish();
    }
    window.addEventListener("keydown", escape);
    motion.addEventListener("change", finish);
    return () => {
      window.removeEventListener("keydown", escape);
      motion.removeEventListener("change", finish);
    };
  }, [replay, today]);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(
      () => {
        if (!document.hidden) seek((d) => Math.min(today, d + (intro ? 3 : 1)));
      },
      intro ? 90 : 12000 / (today + 1),
    );
    return () => clearInterval(id);
  }, [playing, intro, today]);
  useEffect(() => {
    if (day !== today) return;
    if (intro) finish();
    else play(false);
  }, [day, intro, today]);
  const toggle = () => {
    if (day === today) seek(0);
    setIntro(false);
    play(
      !playing &&
        (replay || !matchMedia("(prefers-reduced-motion: reduce)").matches),
    );
    setReplay(true);
  };
  return (
    <div className="village">
      <Sea villages={[village]}>
        {(width) =>
          !draft &&
          !replay &&
          visible.map((i) => {
            const [x, y] = position(i, village);
            return (
              <button
                key={i}
                aria-label={buildings[i] + ": " + landmarks[i].repo}
                aria-pressed={index === i}
                className="plot"
                onClick={() => select(i)}
                style={{
                  left: `${50 + (x * 100) / width}%`,
                  top: `${61 + ((y - (i === 2 ? 31 : i === 1 || i === 0 ? 18 : 10)) * 100) / 210}%`,
                  height: i === 2 ? "30%" : i === 0 || i === 1 ? "18%" : "12%",
                  width: `${3200 / width}%`,
                }}
              >
                {i === index && <span>{landmarks[i].repo.split("/")[1]}</span>}
              </button>
            );
          })
        }
      </Sea>
      {stats && !draft && !replay && (
        <button
          className="customize"
          onClick={() => {
            setError("");
            edit(style ?? original);
          }}
        >
          <Paintbrush size={16} /> Customize
        </button>
      )}
      {draft && stats ? (
        <div className="island-paint">
          <div
            className="paint-sections"
            role="tablist"
            aria-label="Customize island"
          >
            {sections.map(([title, Icon], i) => (
              <button
                key={title}
                role="tab"
                id={`paint-${i}`}
                aria-selected={section === i}
                aria-controls="paint-options"
                tabIndex={section === i ? 0 : -1}
                onKeyDown={(event) => {
                  const count = sections.length;
                  const next = new Map([
                    ["ArrowLeft", (i + count - 1) % count],
                    ["ArrowRight", (i + 1) % count],
                    ["ArrowDown", (i + 5) % count],
                    ["ArrowUp", (i + count - 5) % count],
                    ["Home", 0],
                    ["End", count - 1],
                  ]).get(event.key);
                  if (next === undefined) return;
                  event.preventDefault();
                  setSection(next);
                  document.getElementById(`paint-${next}`)?.focus();
                }}
                onClick={() => setSection(i)}
              >
                <Icon size={18} />
                {title}
              </button>
            ))}
          </div>
          <div
            className="paint-panel"
            role="tabpanel"
            id="paint-options"
            aria-labelledby={`paint-${section}`}
          >
            {sections[section][2].map(([key, label, choices]) => (
              <div
                className="swatches"
                role="group"
                aria-label={label}
                key={key}
              >
                <strong>{label}</strong>
                <small>{choices[draft[key] ?? 0].name}</small>
                {choices.map(({ name, preview }, i) => (
                  <button
                    key={name}
                    title={name}
                    aria-label={name}
                    aria-pressed={(draft[key] ?? 0) === i}
                    disabled={saving}
                    onClick={() => edit({ ...draft, [key]: i })}
                  >
                    {preview}
                  </button>
                ))}
              </div>
            ))}
            {!visible.length && sections[section][0] === "Town" && (
              <small>
                Town colors appear when your first repo gets a building.
              </small>
            )}
            {sections[section][0] === "Decor" && (
              <>
                <div
                  className="decorations"
                  role="group"
                  aria-label="Decorations"
                >
                  {decorations.map(([key, label, Icon]) => (
                    <button
                      key={key}
                      aria-pressed={!!draft[key]}
                      disabled={saving}
                      onClick={() => edit({ ...draft, [key]: !draft[key] })}
                    >
                      <Icon size={17} /> {label}
                    </button>
                  ))}
                </div>
                <div className="reward-heading">
                  Run rewards
                  <small>Only merges scored in runs count</small>
                </div>
                <div
                  className="decorations trophies"
                  role="group"
                  aria-label="Run rewards"
                >
                  {trophies.map(({ key, label, reward }) => {
                    const count = stats[reward.metric];
                    const locked = count < reward.goal;
                    const Icon = locked ? LockKeyhole : trophyIcons[key];
                    return (
                      <button
                        key={key}
                        disabled={locked || saving}
                        aria-pressed={!!draft[key]}
                        onClick={() => edit({ ...draft, [key]: !draft[key] })}
                      >
                        <b>
                          <Icon size={15} /> {label}
                        </b>
                        <small>
                          {locked
                            ? `${count}/${reward.goal} ${reward.metric === "days" ? "days (UTC)" : reward.goal === 1 ? "PR" : "PRs"}`
                            : draft[key]
                              ? "Equipped"
                              : "Equip"}
                        </small>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
          <div className="paint-actions">
            <button disabled={saving} onClick={() => edit(original)}>
              Reset all
            </button>
            <button
              disabled={saving}
              title="Shuffle all styles and decorations"
              onClick={() => {
                const next = { ...draft };
                for (const [, , rows] of sections)
                  for (const [key, , choices] of rows)
                    next[key] = Math.floor(
                      Math.random() * choices.length,
                    ) as Appearance["roof"];
                for (const [key] of decorations)
                  next[key] = Math.random() < 0.5;
                edit(next);
              }}
            >
              <Shuffle size={15} /> Shuffle all
            </button>
            <button disabled={saving} onClick={() => edit(undefined)}>
              Cancel
            </button>
            <button className="post" disabled={saving} onClick={save}>
              {saving ? "Saving…" : "Save island"}
            </button>
          </div>
        </div>
      ) : (
        <div className="village-bar">
          {replay ? (
            <>
              <button
                aria-label={playing ? "Pause replay" : "Play replay"}
                onClick={toggle}
              >
                {playing ? (
                  <Pause size={17} />
                ) : day === today ? (
                  <RotateCcw size={17} />
                ) : (
                  <Play size={17} />
                )}
              </button>
              <input
                aria-label="Replay date"
                aria-valuetext={date}
                type="range"
                min={0}
                max={today}
                value={day}
                onChange={(e) => {
                  setIntro(false);
                  play(false);
                  seek(e.target.valueAsNumber);
                }}
              />
              <button onClick={finish}>{intro ? "Skip" : "Today"}</button>
              <div className="recap">
                <strong>{date}</strong> ·{" "}
                {intro
                  ? `${days} active ${days === 1 ? "day" : "days"} · ${merges} merged${a.partial ? " · Partial" : ""}`
                  : current.total
                    ? `${current.commits} commits · ${current.opened} opened · ${current.merged} merged`
                    : current.complete
                      ? "No public activity"
                      : "Activity unknown"}
                {!intro && !current.complete && current.total > 0
                  ? " · Partial"
                  : ""}
              </div>
            </>
          ) : (
            <>
              {site ? (
                <>
                  <div className="repo">
                    <a
                      href={`https://github.com/${site.repo}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {site.repo} <ArrowUpRight size={14} />
                    </a>
                    <small>
                      {buildings[index]} · {site.commits} commits ·{" "}
                      {site.opened} opened · {site.merged} merged
                    </small>
                  </div>
                  {landmarks.length > 1 && (
                    <div className="switcher">
                      <button
                        aria-label="Previous repo"
                        onClick={() =>
                          select(
                            (index + landmarks.length - 1) % landmarks.length,
                          )
                        }
                      >
                        <ChevronLeft size={17} />
                      </button>
                      <span>
                        {index + 1}/{landmarks.length}
                      </span>
                      <button
                        aria-label="Next repo"
                        onClick={() => select((index + 1) % landmarks.length)}
                      >
                        <ChevronRight size={17} />
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <span className="repo">
                  {a.status === "inactive"
                    ? "No public ships yet."
                    : `${days} active days`}
                </span>
              )}
              <button className="post" onClick={toggle}>
                <Play size={14} fill="currentColor" /> Replay 90 days
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
