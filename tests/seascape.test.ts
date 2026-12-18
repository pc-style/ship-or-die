import { createCanvas } from "@napi-rs/canvas";
import { expect, it } from "vitest";
import { seascape, type Village } from "../seascape.ts";

// Hair, face and shirt colours of the villagers who walk around the island.
const villager = ["#443433", "#ffdbc0", "#db4731", "#317c9f"];

function frame(village: Village, time: number) {
  const sea = createCanvas(400, 210);
  seascape(
    sea as unknown as HTMLCanvasElement,
    createCanvas(248, 154) as unknown as HTMLCanvasElement,
  )(time, [village], false, 0, 0);
  const { data } = sea.getContext("2d").getImageData(0, 0, 400, 210);
  return (x: number, y: number) => {
    const i = (y * 400 + x) * 4;
    return `#${[data[i], data[i + 1], data[i + 2]]
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("")}`;
  };
}

function hasVillager(pixel: (x: number, y: number) => string) {
  for (let y = 0; y < 210; y++)
    for (let x = 0; x < 400; x++)
      if (villager.includes(pixel(x, y))) return true;
  return false;
}

it("clears the path below the clock house without removing the surrounding trees", () => {
  const village = { seed: 17, growth: 90, buildings: [0, 1, 2, 3, 4, 5] };
  const built = frame(village, 1.5);
  const vacant = frame({ ...village, buildings: [0, 2, 3, 4, 5] }, 1.5);
  expect(built(209, 125)).toBe("#ebc172");
  expect(vacant(209, 125)).not.toBe("#ebc172");
});

// These frames were picked where a villager walks behind something. Before
// the island was drawn back-to-front, the villager showed on top of it.
it("hides a villager walking behind a house", () => {
  const pixel = frame(
    { seed: 17, growth: 90, buildings: [0, 1, 2, 3, 4, 5] },
    1.5,
  );
  expect(hasVillager(pixel)).toBe(true);
  expect(villager).not.toContain(pixel(231, 137));
});

it("keeps a villager visible over the grass beside a house", () => {
  const pixel = frame(
    { seed: 16, growth: 90, buildings: [0, 1, 2, 3, 4, 5, 6, 7] },
    46.7,
  );
  expect(pixel(181, 144)).toBe("#317c9f");
});

it("hides a villager walking behind the statue in the water", () => {
  const pixel = frame(
    {
      seed: 17,
      growth: 90,
      buildings: [],
      appearance: { statue: true } as Village["appearance"],
    },
    0,
  );
  expect(hasVillager(pixel)).toBe(true);
  expect(villager).not.toContain(pixel(135, 145));
});
