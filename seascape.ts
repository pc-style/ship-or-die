import type { Infer } from "convex/values";
import type { appearance } from "./convex/schema";

export type Appearance = Infer<typeof appearance>;
export const flags = [
  "#ed4b31",
  "#ffc132",
  "#13b7a4",
  "#6444c2",
  "#273047",
  "#ff71ad",
  "#faffed",
  "#1585e8",
];
export const skies = [
  ["#58b9d9", "#a6e5ec", "#ffedbe", "#ffb786"],
  ["#2562db", "#4baefd", "#96defa", "#dcfff8"],
  ["#6c519e", "#dc6494", "#ff9c6d", "#ffdb73"],
  ["#100f38", "#2f286b", "#554796", "#ec9fc5"],
  ["#041932", "#073452", "#17627d", "#45bda4"],
  ["#f56986", "#ffac98", "#ffdac3", "#fff7cf"],
  ["#48677a", "#7b9baa", "#b3ccd0", "#f7eedd"],
  ["#3c2667", "#9850c5", "#e183ec", "#ffd5e7"],
];
export const seas = [
  ["#68d4ce", "#29b6bb", "#127f99", "#0b4968"],
  ["#83f1d3", "#2bc69e", "#128679", "#06545c"],
  ["#85cbff", "#328bf3", "#2551b1", "#142969"],
  ["#645fbb", "#3c4b92", "#232557", "#0c1332"],
  ["#e981a0", "#b05290", "#6f396e", "#3a234d"],
  ["#ffcd78", "#f48559", "#bc4953", "#612f4e"],
  ["#c8fbff", "#87d6f1", "#569dbc", "#345c84"],
  ["#7766d4", "#5c399c", "#391b65", "#20123f"],
];
export const cliffs = [
  ["#694439", "#92563c", "#c67b49", "#d49853"],
  ["#303548", "#48495b", "#68758c", "#a2acba"],
  ["#803727", "#b44c2d", "#ed783b", "#f8a763"],
  ["#684a3f", "#be9560", "#e2bd7e", "#ffe3a1"],
  ["#305773", "#4485a5", "#87cce1", "#d4fffc"],
  ["#3e295c", "#673b86", "#a566bd", "#da9dee"],
  ["#133f49", "#246261", "#3f947d", "#8dc798"],
  ["#271e30", "#45263a", "#8d342f", "#ff651f"],
];
export const paths = [
  "#ebc172",
  "#ffecd5",
  "#c36a4b",
  "#8589a1",
  "#5d403d",
  "#e793ac",
  "#61cbbd",
  "#ffdb3d",
];
export const walls = [
  "#ffe0a1",
  "#fffbed",
  "#f59785",
  "#a9d4fa",
  "#91e2c0",
  "#dcb6ec",
  "#a96c4e",
  "#505369",
];
export const lights = [
  "#ffbb4b",
  "#fffadb",
  "#ff6a3d",
  "#69e5ff",
  "#57ff9c",
  "#f78fe3",
  "#b39cff",
  "#392f40",
];
export const hulls = [
  "#4c3230",
  "#1e2b45",
  "#fdf0cf",
  "#b43928",
  "#14655f",
  "#8357a3",
  "#d79128",
  "#4171ab",
];
export const sails = [
  "#da5734",
  "#216cba",
  "#238975",
  "#7841b2",
  "#e19621",
  "#e03b88",
  "#232439",
  "#fffbdf",
];
export const seasons = [
  {
    turf: ["#92c750", "#488547", "#c6df52"],
    leaves: ["#174b46", "#236344", "#388540", "#77af40", "#bddc57"],
  },
  {
    turf: ["#a7d77c", "#518960", "#ddec88"],
    leaves: ["#763659", "#ae4464", "#e46b91", "#ff9db6", "#ffe5da"],
  },
  {
    turf: ["#edb359", "#ab6338", "#ffda76"],
    leaves: ["#6d3333", "#a53726", "#d95520", "#fa8428", "#ffc04c"],
  },
  {
    turf: ["#ecfaff", "#629ac4", "#b8e6fa"],
    leaves: ["#254865", "#396594", "#6ea3c7", "#badff4", "#ffffff"],
  },
  {
    turf: ["#5bd2a4", "#195c52", "#97f0a1"],
    leaves: ["#12394b", "#126359", "#138774", "#26c58b", "#a2ef82"],
  },
  {
    turf: ["#b69ce9", "#644786", "#f2c2ff"],
    leaves: ["#392750", "#604389", "#8660cf", "#bf84f7", "#ffbbf7"],
  },
  {
    turf: ["#f8d68a", "#b3704b", "#ffedaf"],
    leaves: ["#6e3e31", "#965932", "#c89b3e", "#ecb930", "#fff68a"],
  },
  {
    turf: ["#536587", "#312e54", "#7c83ad"],
    leaves: ["#141c39", "#203353", "#28587c", "#358bc5", "#74faff"],
  },
];
// The picker and the scene share the same pixel art. Rows run from top to bottom.
function sprite(name: string, pattern: string, colors: string[]) {
  const rows = pattern.split("/");
  const width = Math.max(...rows.map((row) => row.length));
  const pixels = rows.flatMap((row, y) =>
    Array.from(row, (ch, x) => ({ x, y, color: colors[Number(ch)] })).filter(
      (p) => p.color,
    ),
  );
  return { name, width, height: rows.length, pixels };
}
const empty = sprite("None", ".", []);
const inks = [
  "#252643",
  "#ef4a39",
  "#ffbf37",
  "#fff4d9",
  "#339c91",
  "#804530",
  "#7195bc",
  "#db82d8",
  "#704aaf",
  "#92d65c",
];
export const aircraft = [
  empty,
  sprite(
    "Balloon",
    "..111../.13131./1131311/1131311/.13131./..111../..0.0../..555..",
    inks,
  ),
  sprite("Blimp", "...66666../6.6333336/6663333336/6.6666666/...0550", inks),
  sprite("Saucer", "...444.../..43334../.6666666./020202020/..00000..", inks),
  sprite(
    "Biplane",
    "..11111../1...5...0/111222110/.000000.0/..11111../...0.0...",
    inks,
  ),
  sprite(
    "Sky whale",
    "....33..../0....3..../66.6666666/.666663066/..6333333/...66",
    inks,
  ),
  sprite(
    "Paper plane",
    ".......33/....3333./.333633../..6633.../..6.3....",
    inks,
  ),
  sprite(
    "Flying castle",
    "..1...1../..0...0../.666.666./.3033303./.3330333./444444444/.5555555./..55.55../..5......",
    inks,
  ),
];
export const particles = [
  empty,
  sprite("Snow", ".3./333/.3.", inks),
  sprite("Petals", "77./.77", inks),
  sprite("Fireflies", "22/23", inks),
  sprite("Leaves", "..9/.99/44.", inks),
  sprite("Stardust", "..2../..3../23332/..3../..2..", inks),
  sprite("Embers", ".2/21/1.", inks),
  sprite("Bubbles", ".33./3..6/6..6/.66.", inks),
];
export const fish = [
  empty,
  sprite("Clownfish", "...1131./1.113131/11113130/1.113131/...1131.", inks),
  sprite("Shark", "...6..../..66..../6.66666./66666606/6.33333.", inks),
  sprite("Octopus", "..777../.77777./.70707./..777../7787877/7.7.7.7", inks),
  sprite("Turtle", "..4.4.../.49994.4/44949440/.44444../..4.4...", inks),
  sprite("Stingray", "....0.../...00.../00000003/...00.../....0...", inks),
  sprite("Goldfish", "2..22../2222220/2.22222/...11..", inks),
  sprite("Jellyfish", "..888../.87778./8773778/8888888/.7.7.7./7.7.7..", inks),
];
export const corals = [
  empty,
  sprite("Fan coral", "..1...1/1.1.1.1/111.111/..111../...1...", inks),
  sprite("Kelp", "..9../4.94./9494./.9449/..44.", inks),
  sprite("Clam", "..33../.3773./883388/.8888.", inks),
  sprite("Starfish", "...2.../..222../2222222/..121../.1...1.", inks),
  sprite("Anemone", "7.7.7/.777./87878/.888.", inks),
  sprite("Crystal", "..3.../.36.3./.66.6./68668./.8888.", inks),
  sprite("Sponges", "..22../2.21.2/212122/11111.", inks),
];
export const floats = [
  empty,
  sprite("Duck", "....22./....202/2...221/222222./.2222..", inks),
  sprite("Bottle", "....5/...34/..34./.344./.44..", inks),
  sprite("Raft", "...5../...52./...522/555555/252525", inks),
  sprite("Lily pad", "..737../.97779./4999944/.44444.", inks),
  sprite("Beach ball", "..33../.3311./333111/662211/.6622./..66..", inks),
  sprite("Iceberg", "...3.../..336../.33366./3336666/6666666", inks),
  sprite("Paper boat", "...3.../..33.../.333.../3333333/.66666.", inks),
];
export const towers = [
  empty,
  sprite(
    "Lighthouse",
    "...1.../..111../.00000./..323../.00000./..333../..111../..333../.11111./.33333./.33033./0000000",
    inks,
  ),
  sprite(
    "Watchtower",
    "...5.../..555../.55555./0000000/.5...5./.55555./..5.5../.55.55./.5...5.",
    inks,
  ),
  sprite(
    "Pagoda",
    "...2.../..111../0000000/..121../.11111./0000000/.12121./.11111./0000000/.11011.",
    inks,
  ),
  sprite(
    "Radio mast",
    "...1.../.6.0.6./.66666./...0.../..606../..0.0../.60006./.0...0.",
    inks,
  ),
  sprite(
    "Clock tower",
    "...4.../..444../.44444./.53335./.53035./.53305./.55555./.53235./.53035.",
    inks,
  ),
  sprite(
    "Obelisk",
    "..2../.282./.808./.808./.808./.808./.808./82228/00000",
    inks,
  ),
  sprite(
    "Observatory",
    ".....00/....66./..666../.63366./6666666/0000000/.33333./.30303./.33333./.33033.",
    inks,
  ),
];
export const cargo = [
  empty,
  sprite("Treasure", ".55555./5222225/0002000/5552555/5555555", inks),
  sprite("Barrel", ".555./00000/52525/52525/00000/.555.", inks),
  sprite("Crate", "55555/52525/55255/52525/55555", inks),
  sprite("Campfire", "...1.../..11.1./.11211./.12221./..222../5500055", inks),
  sprite("Picnic", "..555../.5...5./3913313/2222222/.55555.", inks),
  sprite("Gem pile", "...3.../..387../.36873./3678873/2222222", inks),
  sprite("Parcels", "..2.2../.11211./.11211./7724434/7724434", inks),
];
export const trims = [
  "#fff4d9",
  "#ff6350",
  "#ffca39",
  "#72f1cb",
  "#73cdff",
  "#ac85fb",
  "#ff91cd",
  "#272743",
];
export const beaches = [
  "#ffe5a2",
  "#fffaf0",
  "#e49453",
  "#b8674a",
  "#f2a0b0",
  "#a4cdb0",
  "#8594b5",
  "#332d3e",
];
export const ridges = [
  ["#7fb7b8", "#559da5"],
  ["#b9e2ed", "#739eba"],
  ["#a9d879", "#326454"],
  ["#ffba80", "#ac4e53"],
  ["#fca7c1", "#b55378"],
  ["#bb97eb", "#573771"],
  ["#7280ab", "#343758"],
  ["#424058", "#191529"],
];
const fur = (color: string, accent: string) => [
  "#29263b",
  color,
  accent,
  "#fff4dc",
  "#ed8074",
];
export const pets = [
  empty,
  sprite(
    "Ginger cat",
    ".0...0.../.10.01.../.11111..0/0111110.1/0103100.1/0134330.2/.0111101./.0121210./.00.00...",
    fur("#fa9536", "#a94420"),
  ),
  sprite(
    "Bunny",
    ".00.00./.34.43./.34.43./.33.33./0333330/0303030/0334330/.03330./.33.33.",
    fur("#cec4d8", "#b280aa"),
  ),
  sprite(
    "Frog",
    ".000.000./.303.303./011111110/011111110/010000010/.1333331./110...011",
    fur("#70c83d", "#338843"),
  ),
  sprite(
    "Penguin",
    "..000../.01110./0111110/0131310/0303030/0332330/1033301/1033301/.00000./.22.22.",
    fur("#344975", "#ffb51c"),
  ),
  sprite(
    "Fox",
    "0.....0.../01...10.../0211120..3/0111110.33/0301030.11/.330330.21/..1311.11./..121111../..00.00...",
    fur("#ec592c", "#923633"),
  ),
  sprite(
    "Crab",
    "1.1.....1.1/111.0.0.111/.1.31313.1./..1111111../.212222212./1.1.....1.1",
    fur("#ff5031", "#b32b23"),
  ),
  sprite(
    "Dragon",
    ".2...2..../.12.21...2/.11111..22/0103101.12/011111121./.0333111.2/..1312111./..00.00...",
    fur("#32bd9e", "#7953ba"),
  ),
];
const green = [
  "#16433d",
  "#367449",
  "#64ad43",
  "#a1d852",
  "#ffe8ac",
  "#874632",
];
export const groves = [
  sprite(
    "Oak",
    "..33.../.3322../3322221/2222111/1221110/.11100./...5.../...5...",
    green,
  ),
  sprite(
    "Pine",
    "...3.../..332../..321../.32221./..221../.22211./2221110/.11100./...5...",
    green,
  ),
  sprite(
    "Cypress",
    "..3../.332./.321./.321./.321./.221./.221./.210./.110./..5..",
    green,
  ),
  sprite(
    "Willow",
    "..3322../.332221./33222211/32121110/21.55.10/21.55..0/1..55..0/...55...",
    green,
  ),
  sprite(
    "Bamboo",
    "...2..3./.3.2.32./.2.1..2./3212..1./.2.2332./.1.1..2./.2.2..1./.2.2..2./.1.1..1.",
    green,
  ),
  sprite(
    "Cactus",
    "...32../...21../.3.21.3/.2.21.2/.212112/..121../...21../...10..",
    green,
  ),
  sprite(
    "Mushroom",
    "..2222../.242224./22224222/21111110/..4444../..4544../..4444../.544445.",
    ["#64294d", "#a52d35", "#f54c38", "#ffa944", "#fff0bb", "#98503b"],
  ),
  sprite(
    "Crystal",
    "...4..../..432.../..432.3./.3432142/42332121/32221110/.211100.",
    ["#483685", "#6450c8", "#8975ef", "#5eeaff", "#f4fcff"],
  ),
];
const skyInk = [
  "#273555",
  "#ffaa36",
  "#ffde6e",
  "#a9cffa",
  "#9661d2",
  "#e75d48",
  "#22b5a4",
];
export const horizons = [
  sprite(
    "Sun",
    "....1..../.1.....1./...111.../..12221../1.12221.1/..12221../...111.../.1.....1./....1....",
    skyInk,
  ),
  sprite(
    "Crescent",
    "..33.../.30...2/330..../330..../330..../.330..0/..33330/...000.",
    skyInk,
  ),
  sprite(
    "Saturn",
    "...111.../..12221../.122221.4/.1222444./..44411../4441111../..5115...",
    skyInk,
  ),
  sprite(
    "Eclipse",
    "..111../.10001./1000001/1000001/1000001/.10001./..111..",
    skyInk,
  ),
  sprite(
    "Twin suns",
    ".55..111./555512221/.55.12221/....12221/.....111.",
    skyInk,
  ),
  sprite(
    "Rainbow",
    "...555.../..52225../.5266625./526444625/264...462/64.....46",
    skyInk,
  ),
  sprite(
    "Meteors",
    "......3.3/.....3.3./....3.3../...3.3.../..21..3../.21213.../..21..2..",
    skyInk,
  ),
  sprite(
    "Aurora",
    "...6..4../..63..46./.463.3464/3463464.3/364.64..3/64..4....",
    skyInk,
  ),
];
export const gardens = [
  empty,
  sprite(
    "Daisies",
    "..33../.3223./.3223./..33../1.0.1./.101../..0...",
    fur("#4ca53a", "#ffb520"),
  ),
  sprite(
    "Tulips",
    "2.2.2/22222/.222./..0.1/1.01./.10..",
    fur("#2b8643", "#ed2757"),
  ),
  sprite(
    "Sunflowers",
    ".222./20002/20002/.222./..1../1.1.1/.111./..1..",
    fur("#337b34", "#ffbd15"),
  ),
  sprite(
    "Lavender",
    "..2../.22.2/222.2/2.2.1/1.1.1/.111./..1..",
    fur("#337752", "#9743dd"),
  ),
  sprite(
    "Pumpkins",
    "..1.../.2222./212212/212212/.2222.",
    fur("#ad4513", "#ff8e19"),
  ),
  sprite(
    "Berries",
    "..11../.1121./121112/112121/.1111.",
    fur("#256044", "#ff345a"),
  ),
  sprite(
    "Reeds",
    "..2.../2.2..2/2.1..2/1.1.11/11111./.111..",
    fur("#457746", "#b97321"),
  ),
];
const lantern = sprite(
  "Lanterns",
  "..0../.000./.212./.232./.212./.000./..0../..0..",
  fur("#ffba40", "#ed432c"),
);
export type Village = {
  appearance?: Appearance;
  seed: number;
  growth: number;
  buildings: number[];
  weather?: number | null;
  celebration?: number;
};
export const sites = [
  [-57, 1],
  [-13, -11],
  [53, -5],
  [22, 10],
  [-30, 15],
  [72, 9],
  [-79, 10],
  [19, -16],
];
export const ports = [
  [0.5, 0.54],
  [0.2, 0.31],
  [0.78, 0.29],
  [0.8, 0.77],
  [0.19, 0.78],
];
export function growth(days: number, merges: number, repos: number) {
  return Math.min(90, days + Math.sqrt(merges) * 3 + Math.min(8, repos) * 6);
}
export function position(i: number, village: Village) {
  const [x, y] = sites[i];
  const width = Math.round(33 + Math.sqrt(village.growth / 90) * 70);
  return [
    Math.floor(x * (village.seed % 2 ? -1 : 1) * Math.min(width / 90, 1)),
    Math.floor(y + Math.sin(village.seed + i) * 4),
  ];
}
export function seascape(
  canvas: HTMLCanvasElement,
  tile = document.createElement("canvas"),
) {
  let c = canvas.getContext("2d")!;
  const H = canvas.height,
    W = canvas.width;
  let T = 0,
    miss = 0;
  const roofs = [
    ["#843b32", "#c34d2c", "#f5823f", "#ffc16d"],
    ["#3b4166", "#3f6982", "#61acb7", "#a5e7db"],
    ["#543936", "#913d35", "#ef5334", "#ffa464"],
    ["#5d3b59", "#9e5164", "#eb9162", "#ffdc85"],
    ["#373e65", "#695485", "#9b81b1", "#d4b5cc"],
    ["#16474d", "#187064", "#38b883", "#acf698"],
    ["#844728", "#c2821e", "#ffbe27", "#fff192"],
    ["#171b2d", "#282c45", "#465477", "#9ba2c4"],
  ];
  const sin = Math.sin,
    cos = Math.cos,
    f = Math.floor,
    rand = (i: number) => {
      let n = sin(i * 127.1 + 17) * 43873;
      return n - f(n);
    },
    mix = (a: number, b: number, t: number) => a + (b - a) * t;
  function r(
    x: number,
    y: number,
    w: number,
    h: number,
    color: string | CanvasGradient,
  ) {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function oval(x: number, y: number, w: number, h: number, color: string) {
    for (let i = -h; i <= h; i++) {
      let a = Math.round(w * Math.sqrt(1 - (i * i) / h / h));
      r(x - a, y + i, 2 * a + 1, 1, color);
    }
  }
  function drawSprite(
    art: ReturnType<typeof sprite>,
    x: number,
    y: number,
    size: number,
    leaves?: string[],
  ) {
    for (const pixel of art.pixels) {
      const index = leaves ? green.indexOf(pixel.color) : -1;
      r(
        x + (pixel.x - Math.floor(art.width / 2)) * size,
        y + (pixel.y - art.height) * size,
        size,
        size,
        index >= 0 && index < 4 && leaves ? leaves[index + 1] : pixel.color,
      );
    }
  }
  function gradient(y: number, h: number, colors: string[], x = 0, width = W) {
    let g = c.createLinearGradient(0, y, 0, y + h);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    r(x, y, width, h, g);
  }
  function cloud(x: number, y: number, s: number, seed: number) {
    // Snap once so the puffs keep their shape while the cloud drifts.
    x = Math.round(x);
    const puffs = Array.from({ length: 10 }, (_, i) => ({
      x: (i - 5) * 6 * s,
      w: 12 * s,
      h: (3 + rand(i + 1 + seed * 10) * 7) * 1.6 * s,
    }));
    const left = Math.round(-42 * s),
      right = Math.round(36 * s);
    for (let i = left; i <= right; i++) {
      const top = Math.max(
        ...puffs.map(
          (p) => p.h * Math.sqrt(Math.max(0, 1 - ((i - p.x) / p.w) ** 2)),
        ),
      );
      r(x + i, y - Math.round(top), 1, Math.round(top), "#fff7dc");
    }
    r(x + left - 1, y, right - left + 3, 2, "#ffedcc");
    r(x - Math.round(29 * s), y + 3, 35 * s, 1, "#fff6d5");
  }
  function ocean(map: boolean, style?: Appearance) {
    let horizon = map ? 0 : f(H * 0.414),
      sun = W * 0.75;
    if (!map) {
      const sky = style?.sky ?? 0,
        effect = style?.horizon ?? 0;
      const night = sky === 3 || sky === 4;
      gradient(0, horizon, skies[sky]);
      if (night || effect === 6) {
        for (let i = 0; i < W / 3; i++) {
          const x = rand(i) * W,
            y = rand(i + 948) * horizon;
          r(x, y, 1, 1, "#fffadd");
          if (sin(i + T) > 0.97) {
            r(x - 1, y, 3, 1, "#ffffcc");
            r(x, y - 1, 1, 3, "#ffffcc");
          }
        }
      }
      const cy = horizon - (effect ? 38 : 23);
      if (effect === 5) {
        const bands = [
          "#ff6460",
          "#ffa950",
          "#fff189",
          "#7bed99",
          "#5ac2ff",
          "#c899ff",
        ];
        for (let x = -75; x <= 75; x++) {
          const y = horizon - 63 * Math.sqrt(1 - (x / 75) ** 2);
          bands.forEach((color, j) => r(sun + x, y + j * 2, 1, 2, color));
        }
      } else if (effect === 7) {
        for (let x = 0; x < W; x += 2) {
          const y = 31 + sin(x / 25 + T * 0.3) * 11 + cos(x / 51) * 13;
          gradient(
            y,
            30 + sin(x * 0.55) * 6,
            ["#84ffd800", "#72ffbfaa", "#94f9ff00"],
            x,
            2,
          );
        }
      } else if (effect === 6) {
        for (let j = 0; j < 5; j++) {
          const x = (rand(j + 60) * W + T * 21) % (W + 50),
            y = 11 + rand(j + 400) * 48;
          for (let i = 0; i < 33; i++)
            r(x - i, y - i * 0.28, 2, 1, i < 6 ? "#fffed8" : "#ffeda688");
          oval(x, y, 2, 2, "#fffcec");
        }
      } else {
        oval(sun, cy, 18, 18, "#fff1b988");
        oval(sun, cy, 15, 15, effect === 2 ? "#ffb26c" : "#fff9d0");
        if (effect === 1) oval(sun + 6, cy - 5, 14, 14, skies[sky][1]);
        if (effect === 2) {
          for (let i = -28; i <= 28; i++)
            r(sun + i, cy - i * 0.32, 1, 4, "#ffefb9");
        }
        if (effect === 3) oval(sun, cy, 13, 13, "#251e46");
        if (effect === 4) oval(sun - 29, cy - 15, 9, 9, "#ff9b86");
      }
      for (let i = 0; i < (night ? 0 : 6); i++)
        cloud(
          ((W * (i * 0.23 + 0.04) + T * (1 + (i % 3) * 0.4)) % (W + 110)) - 55,
          16 + f(rand(2 + i) * 43),
          0.4 + rand(i) * 0.65,
          i,
        );
      for (let k = 0; k < 2; k++)
        for (let x = 0; x < W; x++) {
          let v = x / W;
          let h =
            (0.8 +
              sin(x / 16 + k * 2) * 0.27 +
              cos(x / 8) * 0.11 +
              sin(x / 4) * 0.05 +
              rand(x) * 0.07) *
            (Math.max(0, Math.abs(v - 0.5) - 0.18) * 89 + 3) *
            (k ? 0.49 : 1);
          r(
            x,
            horizon - f(h),
            1,
            f(h),
            style?.ridge
              ? ridges[style.ridge][k]
              : sky
                ? seas[style?.sea ?? 0][k + 2]
                : ridges[0][k],
          );
        }
      if (style?.aircraft)
        drawSprite(
          aircraft[style.aircraft],
          W * 0.36 + sin(T * 0.2) * 16,
          26 + sin(T) * 2,
          2,
        );
      if (style?.particles) {
        const rising = [3, 6, 7].includes(style.particles);
        for (let i = 0; i < W / 15; i++) {
          const y = (rand(i + 70) * horizon + T * 6) % horizon;
          drawSprite(
            particles[style.particles],
            rand(i + 44) * W + sin(T + i) * 6,
            rising ? horizon - y : y,
            1,
          );
        }
      }
      for (let i = 0; i < 7; i++) {
        let x = W * 0.18 + ((i * 11 + T * 3) % 75),
          y = 30 + rand(i) * 18 + sin(T + i) * 2;
        r(x, y, 1, 1, "#345973");
        for (let j of [-1, 1])
          r(x + j * 2 - 1, y - 1 + Math.round(sin(T * 4 + i)), 3, 1, "#345973");
      }
    }
    gradient(
      horizon,
      H - horizon,
      map
        ? ["#65ccc7", "#219fad", "#17698a", "#123f61"]
        : seas[style?.sea ?? 0],
    );
    for (let i = 0; i < 1050; i++) {
      let depth = rand(i + 90),
        y = horizon + depth * (H - horizon),
        x = rand(i + 1234) * W + sin(T * 1.6 + i) * 3,
        w = 1 + rand(i + 333) * 10;
      let light = !map && Math.abs(x - sun) < depth * 50 + 13;
      r(
        x,
        y,
        w,
        1,
        light && i % 2 ? "#ffedb67a" : i % 3 ? "#c4ffef28" : "#05437121",
      );
      if (i % 47 === 0 && sin(T * 2 + i) > 0.15) {
        r(x, y - 1, 1, 3, "#fffcd1");
        r(x - 1, y, 3, 1, "#fffcd1");
      }
    }
    if (!map) r(0, horizon, W, 1, "#ffefc1");
  }
  function tree(x: number, y: number, s: number, i: number, season: number) {
    c.save();
    c.translate(f(x), f(y));
    c.scale(s, s);
    r(-1, -12, 3, 13, "#73422f");
    r(-1, -9, 1, 9, "#de9456");
    let colors =
      i % 5 || season === 3
        ? seasons[season].leaves
        : ["#6d4833", "#a34f2d", "#d9702e", "#f5ac3f", "#ffdc6d"];
    for (let j = 0; j < 5; j++) {
      let w = 8 - j;
      oval(-j * 0.6, -10 - j * 2, w, 7 - (j % 2), colors[j]);
      for (let k = 0; k < 8; k++)
        r(
          rand(i * j + k) * w * 2 - w - 2,
          -10 - j * 2 + rand(k + i) * 7 - 3,
          2,
          2,
          colors[Math.max(0, j - 1)],
        );
    }
    c.restore();
  }
  function flag(x: number, y: number, color: string) {
    r(x, y - 14, 1, 15, "#483536");
    for (let i = 0; i < 10; i++) {
      let h = 5 - f(i / 3);
      r(x + i + 1, y - 14 + sin(i * 0.6 - T * 5), 1, h, color);
    }
  }
  function house(
    x: number,
    y: number,
    i: number,
    p: number,
    color: string,
    style?: Appearance,
  ) {
    c.save();
    c.translate(x, y);
    let a = roofs[p],
      ink = "#422f32",
      w = i === 1 ? 15 : 10,
      h = i === 1 ? 18 : 12;
    if (i === 2) {
      for (let j = 0; j < 38; j++) {
        let w = 8 - f(j / 10);
        r(-w, -j, 2 * w, 1, ink);
        r(
          1 - w,
          -j,
          2 * w - 2,
          1,
          j % 14 < 6
            ? style?.wall
              ? walls[style.wall]
              : "#dc5436"
            : "#fff1bb",
        );
        r(
          w - 4,
          -j,
          3,
          1,
          j % 14 < 6 ? (style?.wall ? "#271b3855" : "#9c3931") : "#cfaf8c",
        );
        if (j % 12 < 4) r(-3, -j, 2, 1, ink);
      }
      r(-9, -39, 18, 3, ink);
      r(-6, -49, 12, 10, ink);
      r(-5, -48, 10, 8, lights[style?.light ?? 0]);
      r(-3, -47, 5, 6, "#fffcd9");
      r(2, -48, 1, 8, ink);
      for (let j = 0; j < 7; j++)
        r(j - 7, -49 - j, 15 - j * 2, 1, j < 2 ? ink : a[2]);
      flag(0, -55, color);
      if (miss < 2) {
        let g = c.createRadialGradient(0, -44, 1, 0, -44, 13);
        g.addColorStop(0, "#ffffbc99");
        g.addColorStop(1, "#ffbe5500");
        r(-13, -57, 26, 26, g);
      }
      c.restore();
      return;
    }
    if (i === 0) {
      h = 24;
      w = 8;
    }
    r(-w, -h, w * 2, h + 1, ink);
    r(-w + 1, 1 - h, w * 2 - 2, h - 2, walls[style?.wall ?? 0]);
    r(w - 6, 1 - h, 5, h - 2, style?.wall ? "#271b3855" : "#cf8c55");
    r(-w, -4, w * 2, 3, "#a5603e");
    r(-3, -9, 6, 10, ink);
    r(-2, -8, 4, 8, "#995035");
    r(1, -5, 1, 1, "#ffcc54");
    for (let j of [-1, 1]) {
      r(j * (w - 4) - 2, -h + 3, 4, 5, ink);
      r(j * (w - 4) - 1, -h + 4, 2, 3, lights[style?.light ?? 0]);
    }
    r(w - 7, -h - 12, 4, 11, ink);
    r(w - 6, -h - 11, 2, 10, "#a95236");
    if (miss === 0)
      for (let k = 0; k < 4; k++) {
        let b = (T * 6 + k * 5) % 20;
        r(
          w - 6 + b * 0.4 + sin(b * 0.6),
          -h - 13 - b,
          2 + b / 5,
          2 + b / 8,
          "#fff8db99",
        );
      }
    for (let j = 0; j < w + 3; j++) {
      let z = w + 3 - j;
      r(-z, -h - j + 2, z * 2 + 1, 1, ink);
      r(1 - z, -h - j + 2, 2 * z - 1, 1, a[j % 4 === 0 ? 0 : 1]);
      r(1 - z, -h - j + 2, z, 1, a[j % 4 === 0 ? 1 : 2]);
      r(1 - z, -h - j + 2, 2, 1, a[3]);
    }
    if (i === 1 || i === 7) flag(0, -h - w, color);
    if (i === 1) {
      oval(0, -h - 5, 4, 4, ink);
      oval(0, -h - 5, 3, 3, "#fff0b4");
      r(0, -h - 7, 1, 3, ink);
      r(0, -h - 5, 2, 1, ink);
    }
    if (i === 0) {
      for (let j = 0; j < 4; j++) {
        let t = (j * Math.PI) / 2 + T * (miss >= 2 ? 0 : 0.66);
        for (let k = 0; k < 19; k++) {
          let xx = cos(t) * k,
            yy = sin(t) * k - 21;
          if (k > 5)
            for (let z = 1; z < 5; z++)
              r(
                xx + sin(t) * z,
                yy - cos(t) * z,
                2,
                2,
                k % 5 ? "#fff2c1" : "#c48454",
              );
          r(xx, yy, 2, 2, ink);
        }
      }
      oval(0, -21, 3, 3, ink);
      oval(0, -21, 2, 2, "#e47d3d");
    }
    c.restore();
  }
  function palm(x: number, y: number, side: number) {
    for (let j = 0; j < 29; j++) {
      const bend = side * 8 * (1 - cos(j / 18));
      r(x + bend - 2, y - j, 5, 1, "#563335");
      r(x + bend - 1, y - j, 2, 1, j % 4 ? "#eda451" : "#985032");
    }
    x += side * 8;
    y -= 28;
    for (const dir of [-1, 1]) {
      for (let leaf = 0; leaf < 3; leaf++) {
        const length = [12, 17, 11][leaf];
        for (let j = 0; j < length; j++) {
          const t = j / length;
          const top =
            y + t * (leaf * 9 - 10 + sin(T * 2 + x)) - 6 * sin(t * Math.PI);
          r(x + dir * j, top, 2, 5 - 3 * t, "#104946");
          r(
            x + dir * j,
            top,
            2,
            j % 4 ? 3 : 1,
            ["#a8d749", "#5ab641", "#1e924c"][leaf],
          );
        }
      }
      oval(x + dir * 2, y + 2, 2, 2, "#87412b");
      r(x + dir * 2, y + 1, 1, 1, "#ffbc43");
    }
  }
  function statue(x: number, y: number) {
    const stone = "#465864";
    oval(x, y, 15, 3, "#d4fff0");
    oval(x, y - 1, 13, 3, stone);
    r(x - 9, y - 10, 18, 10, stone);
    r(x - 8, y - 9, 11, 8, "#8da5a3");
    r(x - 11, y - 12, 22, 4, stone);
    r(x - 10, y - 12, 19, 2, "#e5dfae");
    oval(x, y - 22, 10, 9, stone);
    oval(x - 1, y - 23, 8, 7, "#e5dfae");
    r(x - 6, y - 18, 12, 6, stone);
    for (const offset of [-5, -1, 3]) r(x + offset, y - 18, 3, 5, "#e5dfae");
    for (const offset of [-5, 4]) oval(x + offset, y - 22, 2, 2, "#273344");
    r(x - 1, y - 19, 2, 2, stone);
    r(x - 5, y - 28, 7, 2, "#fffbd6");
  }
  function galleon(x: number, y: number, color: string) {
    const wood = "#482c30",
      gold = "#ffbc43";
    oval(x, y + 7, 24, 1, "#adfff4");
    for (const mast of [-12, 0, 12]) {
      const top = y - (mast ? 25 : 35);
      r(x + mast - 1, top, 2, y - top, wood);
      for (let j = 0; j < 2; j++) {
        const row = top + 5 + j * (mast ? 9 : 13);
        r(x + mast - 6, row, 13, 1, wood);
        for (let i = 1; i <= (mast ? 7 : 11); i++) {
          const left = x + mast - 5 - sin(i * 0.33 + T * 0.6);
          r(left, row + i, 10, 1, "#fff2bd");
          r(left + 7, row + i, 3, 1, "#e9a553");
          r(left + 3, row + i, 2, 1, color);
        }
      }
    }
    flag(x, y - 25, color);
    r(x - 22, y - 6, 10, 7, wood);
    r(x - 22, y - 6, 10, 2, gold);
    for (let i = 0; i < 8; i++)
      r(x - 22 + i, y + i, 45 - i * 2, 1, i === 1 || i === 6 ? gold : wood);
    for (let i = -13; i < 15; i += 5) r(x + i, y + 3, 2, 2, "#ffed8d");
  }
  tile.width = 248;
  tile.height = 154;
  function island(x: number, y: number, scale: number, village: Village) {
    const decor = village.appearance,
      path = paths[decor?.path ?? 0];
    const p = village.appearance?.roof ?? village.seed % 5,
      season = village.appearance?.season ?? 0,
      { turf } = seasons[season],
      color = flags[village.appearance?.flag ?? 0],
      d = village.growth;
    let out = c;
    c = tile.getContext("2d")!;
    c.clearRect(0, 0, 248, 154);
    c.save();
    c.translate(124, 94);
    let w = Math.round(33 + Math.sqrt(d / 90) * 70),
      h = Math.round(w * 0.29),
      seed = village.seed * 19;
    oval(0, 9, w + 10, h + 10, "#09577666");
    oval(
      0,
      5,
      w + 7,
      h + 7,
      decor?.tide
        ? trims[decor.tide]
        : decor?.sea
          ? seas[decor.sea][0]
          : "#67e0c2",
    );
    oval(0, 4, w + 4, h + 5, decor?.foam ? trims[decor.foam] : "#d6ffe0");
    for (let i = -w; i <= w; i++) {
      let a = Math.sqrt(1 - (i * i) / (w * w)),
        v = f(
          a * h + 2 * sin(i * 0.16 + seed) + sin(i * 0.38) * 1.5 + rand(i) * 2,
        ),
        b = f(-a * h + 3 * sin(i * 0.14 + seed)),
        l = f(8 + a * 5 + 2 * sin(i * 0.4));
      r(i, b, 1, v + l - b, "#a36845");
      r(i, v + l - 4, 1, 5, beaches[decor?.beach ?? 0]);
      r(
        i,
        v,
        1,
        l - 4,
        cliffs[decor?.cliff ?? 0][f(rand(f((i + seed) / 4)) * 4)],
      );
      r(i, b, 1, Math.max(0, v - b), turf[0]);
      r(i, v - 3, 1, 5, turf[1]);
      r(i, v - 3, 1, 2, turf[2]);
      r(i, b, 1, 2, "#e3e56c");
    }
    for (let i = 0; i < 340; i++) {
      let xx = (rand(i + seed) - 0.5) * 1.85 * w,
        yy = (rand(i + 234) - 0.5) * 1.5 * h;
      if ((xx / w) ** 2 + (yy / h) ** 2 < 0.84)
        r(
          xx,
          yy,
          1 + rand(i) * 3,
          1,
          season
            ? turf[i % 2 ? 2 : 0]
            : ["#6ca540", "#c9db4e", "#a5cf41", "#ffefa2", "#72b64e"][i % 5],
        );
    }
    if (d > 0) {
      for (let i = 0; i < 64; i++) {
        let a = (i / 64) * 6.283;
        r(sin(a) * w * 0.6, cos(a) * h * 0.36, 7, 4, path);
      }
      for (let j = 0; j < h + 5; j++) {
        r(2 + sin(j * 0.2) * 3, j - 5, 7, 2, path);
      }
    }
    if (d > 0 || decor?.dock) {
      const end = decor?.dock ? 51 : h + 6;
      for (let i = Math.min(0, f((h - 29) / 2)); 25 + i * 2 < end; i++) {
        r(0, 25 + i * 2, 14, 2, "#774833");
        r(0, 25 + i * 2, 14, 1, "#e4aa64");
        if (i % 4 === 0)
          for (let a of [0, 12]) {
            r(a, 22 + i * 2, 2, 7, "#503831");
            r(a, 22 + i * 2, 2, 2, "#ffd284");
          }
      }
    }
    if (decor?.dock) {
      r(-22, 42, 45, 12, "#583635");
      for (let j = 0; j < 11; j++) {
        r(-21 + j * 4, 43, 3, 9, j % 2 ? "#d58743" : "#ecae60");
        r(-21 + j * 4, 43, 3, 1, "#ffdf90");
      }
      for (const x of [-21, 19]) {
        r(x, 35, 3, 21, "#482f30");
        r(x - 2, 31, 7, 8, "#482f30");
        r(x - 1, 32, 5, 6, "#ffa32e");
        r(x, 33, 3, 4, "#fff8ae");
      }
    }
    if (decor?.buoy) {
      const y = 42 + sin(T * 2) * 2;
      oval(-98, y, 10, 1, "#d4fff0");
      oval(-98, y - 3, 6, 4, "#b53824");
      r(-102, y - 14, 8, 11, "#fb542d");
      r(-102, y - 10, 8, 4, "#fff8da");
      r(-100, y - 18, 4, 4, "#55333c");
      r(-100, y - 20, 4, 4, sin(T * 3) > 0 ? "#fff6a6" : "#ffa127");
    }
    if (decor?.galleon) galleon(88, 46 + sin(T * 1.6) * 2, color);
    if (decor?.kite) {
      const x = -89 + 5 * sin(T * 0.8),
        y = -73 + 4 * cos(T);
      for (let i = 0; i < -y; i++) {
        const t = i / -y;
        r(mix(x, -w * 0.45, t) - 7 * sin(t * Math.PI), y + i, 1, 1, "#785248");
      }
      for (let i = -11; i <= 11; i++) {
        const edge = 9 - Math.abs(i) * 0.75;
        r(x - edge, y + i, edge, 1, i < 0 ? "#ffca3b" : "#e34a28");
        r(x, y + i, edge, 1, i < 0 ? "#f34735" : "#ffef94");
      }
      for (let i = 0; i < 18; i++)
        r(
          x - i + 2 * sin(i * 0.5 - T * 3),
          y + 11 + i,
          3,
          2,
          i % 6 < 3 ? "#ef4132" : "#ffcf53",
        );
    }
    // Paint ground patches first, then sort upright sprites by their feet.
    const layered: [number, () => void][] = [];
    const plots = village.buildings.map((i) => {
      const [x, y] = position(i, village);
      const radius = i === 1 ? 20 : 15;
      oval(x + 3, y, radius, 4, "#47783c");
      layered.push([y, () => house(x, y, i, p, color, decor)]);
      return { x, y, radius };
    });
    const trees = Math.min(34, Math.ceil(d * 0.43));
    const grove = decor?.grove && groves[decor.grove];
    for (
      let j = 0;
      j < (grove ? Math.max(3, Math.ceil(trees * 0.58)) : trees);
      j++
    ) {
      let xx = (rand(j + seed + 16) - 0.5) * w * 1.82,
        yy = -h * 0.42 + rand(j + 4) * h * 0.8;
      if (Math.abs(xx) > w * 0.72) yy += 4;
      else yy -= h * 0.4;
      // Keep the foundation and the approach to each door clear.
      if (
        plots.some(
          ({ x, y, radius }) => yy >= y - 4 && Math.abs(xx - x) < radius,
        )
      )
        continue;
      if (grove) {
        layered.push([
          Math.round(yy),
          () =>
            drawSprite(grove, xx, yy, j % 3 ? 3 : 2, seasons[season].leaves),
        ]);
      } else {
        const size = 0.62 + rand(j + 2) * 0.8;
        oval(
          f(xx) + 3 * size,
          f(yy),
          Math.round(8 * size),
          Math.round(2 * size),
          "#3d773f",
        );
        layered.push([f(yy), () => tree(xx, yy, size, j + seed, season)]);
      }
    }
    if (decor?.palms) {
      for (const side of [-1, 1]) {
        const x = side * Math.round(w * 0.9);
        oval(x, 4, 6, 2, "#376348");
        layered.push([4, () => palm(x, 4, side)]);
      }
    }
    for (let j = 0; j < Math.min(6, d / 9); j++) {
      let xx = sin(T * 0.4 + j * 5) * w * 0.66,
        yy = 15 + sin(j + T * 0.5) * 4;
      layered.push([
        yy + 3,
        () => {
          r(xx, yy - 4, 3, 5, "#443433");
          r(xx, yy - 3, 3, 3, "#ffdbc0");
          r(xx, yy, 3, 3, j % 2 ? "#317c9f" : "#db4731");
        },
      ]);
    }
    if (decor?.tower) {
      const art = towers[decor.tower],
        x = w * 0.83;
      layered.push([
        11,
        () => {
          oval(x, 11, 9, 3, "#34283b66");
          drawSprite(art, x, 11, 2);
        },
      ]);
    }
    if (decor?.garden) {
      const garden = gardens[decor.garden];
      for (const side of [-1, 1]) {
        for (let i = 15; i < w * 0.82; i += 10) {
          const y = h * Math.sqrt(1 - (i / w) ** 2) - 2;
          layered.push([y, () => drawSprite(garden, side * i, y, 1)]);
        }
      }
    }
    if (decor?.lanterns) {
      for (const side of [-1, 1])
        layered.push([
          h * 0.86,
          () => drawSprite(lantern, side * w * 0.47, h * 0.86, 2),
        ]);
    }
    if (decor?.cargo) {
      const art = cargo[decor.cargo];
      layered.push([h + 3, () => drawSprite(art, -w * 0.3, h + 3, 2)]);
    }
    if (decor?.pet) {
      const art = pets[decor.pet],
        x = 4 + sin(T * 0.7) * w * 0.21;
      layered.push([
        h - 2,
        () => {
          oval(x, h - 2, 9, 2, "#38263769");
          drawSprite(art, x, h - 2 - Math.abs(sin(T * 3)) * 2, 2);
        },
      ]);
    }
    // The statue stands in the water in front of the island.
    if (decor?.statue) {
      const x = -Math.round(w * 0.59);
      layered.push([h + 17, () => statue(x, h + 17)]);
    }
    if (village.appearance && !village.buildings.includes(1))
      layered.push([0, () => flag(0, 0, color)]);
    layered.sort((a, b) => a[0] - b[0]);
    for (const [, draw] of layered) draw();
    if (decor?.bunting) {
      for (const x of [-25, 25]) r(x, -49, 1, 49, "#533634");
      for (let x = -25; x <= 25; x++) {
        const y = -49 + 6 * cos(x / 16);
        r(x, y, 1, 1, "#38273b");
        const size = 4 - Math.abs(((x + 28) % 8) - 4);
        if (size) r(x, y + 1, 1, size, trims[decor.bunting]);
      }
    }
    if (decor?.fish)
      drawSprite(
        fish[decor.fish],
        -62 + sin(T * 0.65) * 13,
        52 + cos(T) * 3,
        2,
      );
    if (decor?.coral) {
      for (const side of [-1, 1])
        for (let j = 0; j < 3; j++)
          drawSprite(
            corals[decor.coral],
            side * (w + 3 - j * 8),
            15 + j * 5,
            j === 1 ? 2 : 1,
          );
    }
    if (decor?.float)
      drawSprite(floats[decor.float], 60, 48 + sin(T * 2) * 2, 2);
    c.restore();
    c = out;
    c.imageSmoothingEnabled = scale < 1;
    c.drawImage(
      tile,
      f(x - scale * 124),
      f(y - scale * 94),
      Math.round(248 * scale),
      Math.round(154 * scale),
    );
  }
  function boat(x: number, y: number, s: number, style?: Appearance) {
    c.save();
    c.translate(f(x), f(y + sin(T * 2)));
    c.scale(s, s);
    for (let j = 0; j < 6; j++)
      r(
        -14 + j,
        j,
        28 - 2 * j,
        1,
        j === 1 ? "#e69854" : hulls[style?.hull ?? 0],
      );
    r(-1, -26, 2, 27, "#392f31");
    for (let i = 1; i <= 19; i++) {
      r(1, i - 22, f(i * 0.6), 1, "#fff3cd");
      r(
        -1 - f(i * 0.53),
        i - 22,
        f(i * 0.53),
        1,
        i % 7 < 3 ? sails[style?.sail ?? 0] : "#ffdb92",
      );
    }
    r(0, -26, 7, 3, flags[style?.flag ?? 0]);
    r(-16, 6, 31, 1, "#e3ffed");
    c.restore();
  }
  function fireworks(x: number, y: number, age: number, color: string) {
    if (age < 0 || age > 1.65) return;
    const t = age - 0.45;
    if (t < 0) {
      const tip = y + 190 * t * t;
      for (let i = 0; i < 7; i++)
        r(x + sin(i + T * 18), tip + i * 2, 1, 2, i < 2 ? "#fff9ce" : color);
      return;
    }
    c.save();
    const glow = c.createRadialGradient(x, y, 0, x, y, 33);
    glow.addColorStop(0, color + "99");
    glow.addColorStop(1, color + "00");
    c.globalAlpha = Math.max(0, 1 - t);
    r(x - 33, y - 33, 66, 66, glow);
    for (let i = 0; i < 28; i++) {
      const angle = (i * Math.PI) / 14;
      for (let j = 0; j < 4; j++) {
        const u = t - j * 0.04;
        if (u < 0) continue;
        const radius =
          (1 - Math.exp(-3 * u)) * (i % 2 ? 17 : 29) * (0.8 + rand(i) * 0.35);
        c.globalAlpha =
          Math.max(0, Math.min(1, (1.2 - t) * 2)) * (1 - j * 0.19);
        r(
          x + cos(angle) * radius,
          y + sin(angle) * radius + 13 * u * u,
          j > 1 ? 1 : 2,
          j > 1 ? 1 : 2,
          j === 0 && i % 3 ? "#fffbe0" : color,
        );
      }
    }
    c.restore();
  }
  function flotilla(index: number, age: number) {
    const [a, b] = ports[index],
      x = a * W,
      y = b * H;
    const side = a < 0.5 ? -1 : 1;
    const scale = Math.min(1, W / 400);
    for (let i = 0; i < 3; i++) {
      const t = (age - i * 0.31) / 3.6;
      if (t < 0 || t > 1) continue;
      const bow = mix(W / 2, x + side * 42 * scale, t);
      const hull =
        mix(H * 0.54 + 27, y + 28 * scale, t) +
        sin(t * Math.PI) * (b < 0.5 ? 18 : 6) +
        i * 5;
      c.save();
      c.globalAlpha = Math.min(1, t * 7, (1 - t) * 6);
      for (let j = 0; j < 16; j++) {
        r(
          bow - side * (8 + j * 1.6),
          hull + 3 + sin(j + T * 9) * 2,
          3,
          1,
          j % 3 ? "#fffbcd" : "#78eded",
        );
      }
      boat(bow, hull, (i === 0 ? 0.96 : 0.66) * scale);
      c.restore();
    }
    const sky = y - 32;
    fireworks(x - side * 47 * scale, sky, age - 0.35, "#ffb12e");
    fireworks(x + side * 42 * scale, sky + 5, age - 0.96, "#ff6176");
    fireworks(x - side * 67 * scale, sky + 10, age - 1.75, "#59ffef");
    fireworks(x + side * 35 * scale, sky - 2, age - 2.35, "#ffd349");
  }
  return (
    time: number,
    villages: Village[],
    map: boolean,
    destination: number,
    progress: number,
  ) => {
    T = time;
    miss = map ? 0 : (villages[0].weather ?? 0);
    ocean(map, villages[0]?.appearance);
    if (map) {
      // Fade the water to dusk once, even if several friends ship together.
      let dusk = 0;
      for (const village of villages) {
        if (village.celebration === undefined) continue;
        const age = time - village.celebration;
        dusk = Math.max(dusk, Math.min(1, age / 0.75, (4.25 - age) / 0.9));
      }
      if (dusk) r(0, 0, W, H, `rgba(11, 16, 64, ${dusk * 0.74})`);
      const [x, y] = ports[0];
      villages.forEach((_, i) => {
        const [a, b] = ports[i];
        for (let k = 1; k < 25; k++) {
          const u = k / 25;
          r(
            mix(x, a, u) * W,
            mix(y, b, u) * H + sin(u * Math.PI) * 10,
            2,
            1,
            i === destination ? "#ffe593" : "#fff4c690",
          );
        }
      });
      villages.forEach((v, i) => {
        miss = v.weather ?? 0;
        c.save();
        if (v.weather === null) c.filter = "saturate(40%)";
        else if (miss) c.filter = `brightness(${1 - miss * 0.15})`;
        island(ports[i][0] * W, ports[i][1] * H, Math.min(W / 920, 0.53), v);
        c.restore();
      });
      const [a, b] = ports[destination];
      boat(
        mix(x, a, progress) * W + 7,
        mix(y, b, progress) * H + 24 + sin(progress * Math.PI) * 10,
        0.68,
        villages[0]?.appearance,
      );
      villages.forEach((v, i) => {
        if (v.celebration === undefined || !time) return;
        const elapsed = time - v.celebration;
        if (elapsed >= 0 && elapsed < 4.25) flotilla(i, elapsed);
      });
    } else {
      island(W / 2, H * 0.61, 1, villages[0]);
      boat(W / 2 + 35, H * 0.61 + 49, 0.86, villages[0].appearance);
      boat(
        W * 0.08 + sin(T * 0.35) * 6,
        H * 0.55,
        0.44,
        villages[0].appearance,
      );
      if (villages[0].weather === null) r(0, 0, W, H, "#9baebc66");
      if (miss) {
        r(0, 0, W, H, `rgba(18,25,61,${miss * 0.13})`);
        for (let i = 0; i < miss * 75; i++) {
          let x = (rand(i) * W - ((T * 30) % W) + W) % W,
            y = (rand(i + 65) * H + T * 100) % H;
          r(x, y, 1, 4, "#bbecff80");
          r(x - 1, y + 4, 1, 3, "#bbecff70");
        }
      }
    }
  };
}
