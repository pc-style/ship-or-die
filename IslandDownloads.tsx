import { useEffect, useRef, useState } from "react";
import { Download, Film } from "lucide-react";
import type { ActivityFound } from "./publicActivity";
import { seascape, type Appearance } from "./seascape";
import { islandFrame } from "./islandFrame";

function card(a: ActivityFound, appearance?: Appearance) {
  const scene = document.createElement("canvas");
  scene.width = 400;
  scene.height = 210;
  const paint = seascape(scene);
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 780;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const end = a.calendar.length - 1;
  function draw(day = end, seconds = 0) {
    const { village, days, merges } = islandFrame(a, day, appearance);
    paint(seconds, [village], false, 0, 0);
    ctx.drawImage(scene, 0, 0, 1200, 630);
    ctx.fillStyle = "#fcfbf7";
    ctx.fillRect(0, 630, 1200, 150);
    ctx.fillStyle = "#165c61";
    ctx.fillRect(0, 630, (1200 * (day + 1)) / (end + 1), 7);
    ctx.textAlign = "left";
    ctx.fillStyle = "#183742";
    ctx.font = "760 42px DM, sans-serif";
    ctx.fillText(`@${a.user.login}`, 40, 698, 820);
    ctx.font = "550 30px DM, sans-serif";
    const commits = a.calendar
      .slice(0, day + 1)
      .reduce((n, d) => n + d.commits, 0);
    ctx.fillText(
      `${days} active ${days === 1 ? "day" : "days"} · ${commits} commits · ${merges} PRs merged${a.partial ? " · Partial" : ""}`,
      40,
      746,
      740,
    );
    ctx.textAlign = "right";
    ctx.font = "760 34px DM, sans-serif";
    ctx.fillText("Ship or Die", 1160, 698);
    ctx.fillStyle = "#516367";
    ctx.font = "550 26px DM, sans-serif";
    ctx.fillText(
      `Day ${day + 1}/${end + 1} · ${a.calendar[day].date}`,
      1160,
      746,
    );
  }
  return { canvas, draw, end };
}

async function record(
  { canvas, draw, end }: ReturnType<typeof card>,
  signal: AbortSignal,
) {
  const stream = canvas.captureStream(20);
  let frame = 0;
  try {
    const mimeType = ["video/webm;codecs=vp8", "video/webm", "video/mp4"].find(
      (type) => MediaRecorder.isTypeSupported(type),
    );
    const recorder = new MediaRecorder(
      stream,
      mimeType ? { mimeType } : undefined,
    );
    const chunks: Blob[] = [];
    return await new Promise<Blob>((resolve, reject) => {
      let finished = false;
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
      recorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data);
      };
      recorder.onerror = reject;
      recorder.onstop = () => {
        if (!finished || !chunks.length) reject(new Error("Incomplete replay"));
        else
          resolve(
            new Blob(chunks, { type: chunks[0].type || recorder.mimeType }),
          );
      };
      recorder.start();
      const start = performance.now();
      let last = -50;
      function tick(now: number) {
        try {
          const elapsed = now - start;
          if (elapsed - last >= 50) {
            draw(Math.min(end, Math.floor(elapsed / 70)), elapsed / 1000);
            last = elapsed;
          }
          if (elapsed < end * 70 + 1000) frame = requestAnimationFrame(tick);
          else {
            finished = true;
            recorder.stop();
          }
        } catch (error) {
          reject(error);
        }
      }
      tick(start);
    });
  } finally {
    cancelAnimationFrame(frame);
    stream.getTracks().forEach((track) => track.stop());
  }
}

export function IslandDownloads({
  activity,
  appearance,
}: {
  activity: ActivityFound;
  appearance?: Appearance;
}) {
  const [busy, setBusy] = useState<"card" | "video">();
  const [error, setError] = useState("");
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const supported =
    typeof MediaRecorder !== "undefined" &&
    typeof HTMLCanvasElement.prototype.captureStream === "function";

  async function download(kind: "card" | "video") {
    const controller = new AbortController();
    current.current = controller;
    setBusy(kind);
    setError("");
    function hide() {
      if (document.hidden && kind === "video") {
        controller.abort();
        setError("Keep this tab visible to save a replay.");
      }
    }
    document.addEventListener("visibilitychange", hide);
    try {
      const output = card(activity, appearance);
      output.draw();
      const blob =
        kind === "video"
          ? await record(output, controller.signal)
          : await new Promise<Blob | null>((resolve) =>
              output.canvas.toBlob(resolve),
            );
      if (controller.signal.aborted) return;
      if (!blob?.size) throw new Error("Empty export");
      const ext =
        kind === "card" ? "png" : blob.type.includes("mp4") ? "mp4" : "webm";
      const link = document.createElement("a");
      link.download = `${activity.user.login}-island.${ext}`;
      link.href = URL.createObjectURL(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      if (!controller.signal.aborted)
        setError(
          kind === "video"
            ? "Couldn’t record this replay. Download the PNG instead."
            : "Couldn’t save the PNG. Try again.",
        );
    } finally {
      document.removeEventListener("visibilitychange", hide);
      current.current = null;
      setBusy(undefined);
    }
  }
  return (
    <>
      <button disabled={!!busy} onClick={() => download("card")}>
        <Download size={16} />
        Save PNG
      </button>
      {supported ? (
        <button
          disabled={busy === "card"}
          onClick={() =>
            busy === "video" ? current.current?.abort() : download("video")
          }
        >
          <Film size={16} />
          {busy === "video" ? "Cancel recording" : "Save replay video"}
        </button>
      ) : (
        <small>Replay video unavailable in this browser.</small>
      )}
      {error && <small role="alert">{error}</small>}
    </>
  );
}
