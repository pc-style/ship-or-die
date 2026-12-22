export function landscape(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")!;
  const unit = canvas.clientWidth < 650 ? 2 : 3;
  const w = (canvas.width = Math.round(canvas.clientWidth / unit)),
    h = (canvas.height = Math.round(canvas.clientHeight / unit)),
    sea = Math.round(h * 0.48);
  let seed = 17;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function bar(x: number, y: number, length: number, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(length), 1);
  }
  function cloud(x: number, y: number, size: number) {
    // Keep every lobe inside the cloud so its ends round off instead of being cut.
    const lobes = Array.from({ length: 11 }, (_, i) => {
      const r = random() * 0.09 + 0.05 + 0.13 * Math.sin(i * 0.31);
      return [r + (i / 10) * (1 - 2 * r), r];
    });
    for (let i = 0; i < size; i++) {
      const height = Math.floor(
        size *
          Math.max(
            ...lobes.map(([p, r]) =>
              Math.sqrt(Math.max(0, r * r - (i / size - p) ** 2)),
            ),
          ),
      );
      ctx.fillStyle = "#fffaf1a6";
      ctx.fillRect(Math.floor(x + i), Math.floor(y - height), 1, height);
      ctx.fillStyle = "#f6ddd776";
      ctx.fillRect(
        Math.floor(x + i),
        Math.floor(y - height * 0.54),
        1,
        Math.floor(height * 0.54),
      );
    }
    bar(x - size * 0.1, y, size * 1.3, "#fffaf1ba");
    bar(x + size * 0.35, y + 2, size * 0.6, "#fffaf180");
  }
  cloud(-w * 0.05, h * 0.32, Math.min(w * 0.2, h * 0.36));
  cloud(w * 0.86, h * 0.26, Math.min(w * 0.17, h * 0.31));
  cloud(w * 0.73, h * 0.41, w * 0.065);
  cloud(w * 0.15, h * 0.42, w * 0.055);
  for (let i = 0; i < w; i++) {
    const edge = Math.abs((2 * i) / w - 1),
      peak =
        Math.max(0, edge - 0.52) *
        (0.12 +
          0.04 * Math.sin(i * 0.1) +
          0.048 * Math.sin(i * 0.047) +
          random() * 0.015);
    ctx.fillStyle = "#8cb9c373";
    ctx.fillRect(i, sea, 1, -Math.floor(peak * h));
  }
  bar(0, sea, w, "#fff4cfb0");
  for (let i = 0; i < w * 4; i++) {
    const x = random() * w,
      d = random() ** 2,
      y = sea + 1 + d * (h - sea);
    const alpha =
      (0.08 + 0.55 * Math.exp(-d * 16)) * (0.2 + random()) * (1 - d * 0.8);
    bar(
      x,
      y,
      1 + random() * (5 + 14 * d),
      random() < 0.72
        ? `rgba(215,255,249,${alpha})`
        : `rgba(0,53,94,${alpha * 0.6})`,
    );
  }
}
