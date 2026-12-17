import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { seascape, type Village } from "./seascape.ts";

GlobalFonts.registerFromPath(
  "node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2",
  "DM",
);

export async function socialImage(
  title: string,
  caption: string,
  village?: Village,
) {
  const sea = createCanvas(400, 210);
  const paint = seascape(
    sea as unknown as HTMLCanvasElement,
    createCanvas(248, 154) as unknown as HTMLCanvasElement,
  );
  paint(
    0,
    [village ?? { seed: 17, growth: 85, buildings: [0, 1, 2, 3, 4, 5] }],
    false,
    0,
    0,
  );

  const canvas = createCanvas(1200, 630);
  const c = canvas.getContext("2d");
  c.imageSmoothingEnabled = false;
  c.drawImage(sea, 0, 0, 1200, 630);
  const shade = c.createLinearGradient(0, 0, 0, 630);
  shade.addColorStop(0, "#102b38d9");
  shade.addColorStop(0.36, "#102b3800");
  shade.addColorStop(0.79, "#102b3800");
  shade.addColorStop(1, "#102b38cf");
  c.fillStyle = shade;
  c.fillRect(0, 0, 1200, 630);
  c.textAlign = "center";
  c.fillStyle = "white";
  let size = 72;
  do {
    c.font = `800 ${size}px DM`;
    size -= 2;
  } while (size >= 30 && c.measureText(title).width > 1100);
  c.fillText(title, 600, 89, 1100);
  c.font = "700 34px DM";
  c.fillText(caption, 600, 603, 1100);
  return canvas.encode("png");
}
