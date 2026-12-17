import { useEffect, useRef, useState } from "react";
import { Bell, BellRing } from "lucide-react";
import {
  friendAlerts,
  islandAlerts,
  raceAlerts,
  type Race,
  type Notice,
} from "./activityAlerts";
import type { ActivityFound } from "./publicActivity";
import "./notifications.css";

type Props = { user: number } & (
  | { people: Parameters<typeof friendAlerts>[0] }
  | { race: Race }
  | { island: ActivityFound }
);

export function Notifications(props: Props) {
  if ("island" in props && props.user !== props.island.user.id) return null;
  const source =
    "people" in props
      ? "Friend ships"
      : "race" in props
        ? "Overtakes"
        : "Island risk and weekly recap";
  const storageKey = `ship-or-die:alerts:${props.user}:${source}`;
  return (
    <Alerts
      key={storageKey}
      source={source}
      storageKey={storageKey}
      {...props}
    />
  );
}

function Alerts(props: Props & { source: string; storageKey: string }) {
  const { source, storageKey, user } = props;
  const supported =
    window.isSecureContext && typeof Notification === "function";
  const [expired, setExpired] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState("");
  const [notices, setNotices] = useState<Notice[]>([]);
  const active = useRef(false);
  const known = useRef(new Map<number, Set<number>>());
  const previous = useRef<Race>(undefined);
  const current = useRef<Notification>(undefined);

  useEffect(() => {
    active.current = true;
    function sync() {
      try {
        const on =
          supported &&
          Notification.permission === "granted" &&
          localStorage.getItem(storageKey) === "on";
        setEnabled(on);
        if (!on) current.current?.close();
      } catch {
        setError("Browser storage unavailable");
      }
    }
    sync();
    const accounts = new BroadcastChannel("ship-or-die-account");
    function stop() {
      active.current = false;
      current.current?.close();
    }
    accounts.onmessage = () => {
      stop();
      setExpired(true);
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("pagehide", stop);
    window.addEventListener("pageshow", restore);
    return () => {
      stop();
      accounts.close();
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("pageshow", restore);
    };
  }, [storageKey, supported]);

  async function toggle() {
    try {
      if (!enabled && Notification.permission === "default")
        await Notification.requestPermission();
      if (
        !active.current ||
        (!enabled && Notification.permission !== "granted")
      ) {
        setError("Alerts not allowed. Check site permissions.");
        return;
      }
      localStorage.setItem(storageKey, enabled ? "off" : "on");
      if (enabled) current.current?.close();
      setError("");
      setEnabled(!enabled);
    } catch {
      setError("Browser alerts unavailable");
    }
  }

  const people = "people" in props ? props.people : undefined;
  const race = "race" in props ? props.race : undefined;
  const island = "island" in props ? props.island : undefined;
  useEffect(() => {
    if (!active.current) return;
    const next = people
      ? friendAlerts(people, known.current)
      : race
        ? raceAlerts(user, race, previous.current)
        : islandAlerts(island!);
    previous.current = race;
    if (island || next.length) setNotices(next);
    if (!next.length || !supported || !enabled) return;
    try {
      if (
        Notification.permission !== "granted" ||
        localStorage.getItem(storageKey) !== "on"
      )
        return;
      const key = storageKey + ":seen";
      const seen: string[] = JSON.parse(localStorage.getItem(key) || "[]");
      const fresh = next.filter((n) => !seen.includes(n.id));
      if (!fresh.length) return;
      const alert = new Notification("Ship or Die", {
        body: fresh.map((n) => n.text).join("\n"),
        tag: storageKey,
      });
      alert.onclick = () => {
        window.focus();
        alert.close();
      };
      current.current = alert;
      localStorage.setItem(
        key,
        JSON.stringify([...seen, ...fresh.map((n) => n.id)].slice(-64)),
      );
    } catch {
      setError("Browser alerts unavailable");
    }
  }, [island, people, race, user, storageKey, supported, enabled]);

  useEffect(() => {
    if (island || !notices.length) return;
    const timer = setTimeout(() => setNotices([]), 15000);
    return () => clearTimeout(timer);
  }, [island, notices]);

  if (expired) return null;
  return (
    <div className="activity-alerts">
      <div aria-live="polite">
        {notices.map((n) => (
          <div key={n.id}>{n.text}</div>
        ))}
      </div>
      {supported && (
        <button type="button" aria-pressed={enabled} onClick={toggle}>
          {enabled ? <BellRing size={15} /> : <Bell size={15} />}
          {source} · Browser alerts {enabled ? "on" : "off"}
        </button>
      )}
      {supported && (
        <small aria-live="polite">
          {error || (enabled ? "While this page is open" : "")}
        </small>
      )}
    </div>
  );
}
