import type { RecapPersonality, RecapShareCard, RecapSnapshot, RecapStats } from "./recapData";
import { getCoverElement, preloadCoverArt } from "@/features/covers/lib/coverArt";

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1350;
const FONT = "Inter, system-ui, sans-serif";

export const RECAP_CARD_DESIGNS = ["aurora", "editorial", "pulse"] as const;
export type RecapCardDesign = (typeof RECAP_CARD_DESIGNS)[number];

export const RECAP_CARD_UNITS = ["minutes", "hours", "days", "weeks"] as const;
export type RecapCardUnit = (typeof RECAP_CARD_UNITS)[number];

export type RecapCardLabels = {
  brand: string;
  myYear: string;
  topSong: string;
  topArtists: string;
  personality: string;
  empty: string;
  footer: string;
  unitLabels: Record<RecapCardUnit, string>;
};

export const DEFAULT_RECAP_CARD_LABELS: RecapCardLabels = {
  brand: "WAVO RECAP",
  myYear: "MY YEAR IN MUSIC",
  topSong: "TOP SONG",
  topArtists: "TOP ARTISTS",
  personality: "LISTENING PERSONALITY",
  empty: "Your first recap is waiting.",
  footer: "wavo",
  unitLabels: {
    minutes: "MINUTES LISTENED",
    hours: "HOURS LISTENED",
    days: "DAYS LISTENED",
    weeks: "WEEKS LISTENED",
  },
};

export type RecapCardOptions = {
  design?: RecapCardDesign;
  unit?: RecapCardUnit;
  locale?: string;
  labels?: Partial<RecapCardLabels>;
  personalityTitle?: string;
  personalityDescription?: string;
  /** Optional artist profile image resolved from search. */
  artistImageUrl?: string;
};

type ResolvedCardOptions = {
  design: RecapCardDesign;
  unit: RecapCardUnit;
  locale: string;
  labels: RecapCardLabels;
  personalityTitle: string;
  personalityDescription: string;
  artistImageUrl?: string;
};

type CardImages = {
  cover: HTMLImageElement | null;
  artist: HTMLImageElement | null;
};

const UNIT_DIVISOR: Record<RecapCardUnit, number> = {
  minutes: 1,
  hours: 60,
  days: 1440,
  weeks: 10080,
};

export function formatNumber(value: number, locale = "en"): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
    Math.round(value),
  );
}

/** Converts listening minutes into the unit picked for the share card. */
export function formatRecapMetric(
  minutes: number,
  unit: RecapCardUnit,
  locale = "en",
): string {
  const raw = minutes / UNIT_DIVISOR[unit];
  const maximumFractionDigits =
    unit === "minutes" ? 0 : raw >= 100 ? 0 : 1;
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits,
    minimumFractionDigits: 0,
  }).format(raw);
}

function resolveOptions(options: RecapCardOptions = {}): ResolvedCardOptions {
  return {
    design: options.design ?? "aurora",
    unit: options.unit ?? "minutes",
    locale: options.locale ?? "en",
    labels: {
      ...DEFAULT_RECAP_CARD_LABELS,
      ...options.labels,
      unitLabels: {
        ...DEFAULT_RECAP_CARD_LABELS.unitLabels,
        ...options.labels?.unitLabels,
      },
    },
    personalityTitle: options.personalityTitle ?? "",
    personalityDescription: options.personalityDescription ?? "",
    artistImageUrl: options.artistImageUrl,
  };
}

export function buildRecapShareCard(
  stats: RecapStats,
  personality: RecapPersonality,
  palette: { from: string; via: string; to: string },
): RecapShareCard {
  return {
    id: `recap-${stats.year}`,
    palette: [palette.from, palette.via, palette.to],
    headline: `My Wavo Recap ${stats.year}`,
    caption: [
      `${formatNumber(stats.minutes)} minutes of music`,
      stats.topArtists[0] ? `Top artist: ${stats.topArtists[0].name}` : null,
      stats.topTracks[0] ? `Top song: ${stats.topTracks[0].name}` : null,
      `Listening personality: ${personality.title}`,
    ]
      .filter(Boolean)
      .join(" · "),
    generatedAt: new Date().toISOString(),
  };
}

export function recapShareCaption(
  snapshot: RecapSnapshot,
  caption?: string,
): string {
  return `${snapshot.shareCard.headline}\n${caption ?? snapshot.shareCard.caption}\n#WavoRecap`;
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  if (typeof context.roundRect === "function") {
    context.beginPath();
    context.roundRect(x, y, width, height, radius);
    return;
  }
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function wrapText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function setFont(
  context: CanvasRenderingContext2D,
  weight: number,
  size: number,
): void {
  context.font = `${weight} ${size}px ${FONT}`;
}

function setFittedFont(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  weight: number,
  size: number,
  minSize = 42,
): void {
  let current = size;
  while (current > minSize) {
    setFont(context, weight, current);
    if (context.measureText(text).width <= maxWidth) return;
    current -= 4;
  }
  setFont(context, weight, minSize);
}

function drawWrapped(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
): void {
  const lines = wrapText(context, text, maxWidth).slice(0, maxLines);
  lines.forEach((line, index) => {
    context.fillText(line, x, y + index * lineHeight);
  });
}

function drawAuroraBackground(
  context: CanvasRenderingContext2D,
  palette: [string, string, string],
): void {
  const base = context.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  base.addColorStop(0, "#07040f");
  base.addColorStop(0.55, "#0d0718");
  base.addColorStop(1, "#05030a");
  context.fillStyle = base;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const glowA = context.createRadialGradient(140, 180, 20, 140, 180, 680);
  glowA.addColorStop(0, `${palette[0]}cc`);
  glowA.addColorStop(0.55, `${palette[0]}22`);
  glowA.addColorStop(1, `${palette[0]}00`);
  context.fillStyle = glowA;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const glowB = context.createRadialGradient(980, 1040, 30, 980, 1040, 720);
  glowB.addColorStop(0, `${palette[2]}aa`);
  glowB.addColorStop(0.55, `${palette[2]}1f`);
  glowB.addColorStop(1, `${palette[2]}00`);
  context.fillStyle = glowB;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const glowC = context.createRadialGradient(760, 280, 10, 760, 280, 520);
  glowC.addColorStop(0, `${palette[1]}88`);
  glowC.addColorStop(1, `${palette[1]}00`);
  context.fillStyle = glowC;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  context.save();
  context.globalAlpha = 0.08;
  context.strokeStyle = "#ffffff";
  context.lineWidth = 1;
  for (let x = 0; x <= CARD_WIDTH; x += 90) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, CARD_HEIGHT);
    context.stroke();
  }
  for (let y = 0; y <= CARD_HEIGHT; y += 90) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(CARD_WIDTH, y);
    context.stroke();
  }
  context.restore();
}

function drawEditorialBackground(
  context: CanvasRenderingContext2D,
  palette: [string, string, string],
): void {
  context.fillStyle = "#f6f1e8";
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const wash = context.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  wash.addColorStop(0, `${palette[0]}22`);
  wash.addColorStop(0.5, "#f6f1e800");
  wash.addColorStop(1, `${palette[2]}1f`);
  context.fillStyle = wash;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  context.fillStyle = palette[0];
  context.fillRect(0, 0, 18, CARD_HEIGHT);

  context.save();
  context.globalAlpha = 0.06;
  context.strokeStyle = "#17130f";
  context.lineWidth = 1;
  for (let x = 54; x <= CARD_WIDTH; x += 90) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, CARD_HEIGHT);
    context.stroke();
  }
  for (let y = 0; y <= CARD_HEIGHT; y += 90) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(CARD_WIDTH, y);
    context.stroke();
  }
  context.restore();
}

function drawPulseBackground(
  context: CanvasRenderingContext2D,
  palette: [string, string, string],
): void {
  context.fillStyle = "#05030a";
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const band = context.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  band.addColorStop(0, `${palette[0]}44`);
  band.addColorStop(0.45, `${palette[1]}22`);
  band.addColorStop(1, `${palette[2]}55`);
  context.fillStyle = band;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  context.save();
  context.translate(CARD_WIDTH / 2, CARD_HEIGHT / 2);
  context.rotate(-0.32);
  context.translate(-CARD_WIDTH / 2, -CARD_HEIGHT / 2);
  const stripes = [
    { offset: -260, height: 190, color: palette[0], alpha: 0.22 },
    { offset: 120, height: 130, color: palette[1], alpha: 0.18 },
    { offset: 520, height: 240, color: palette[2], alpha: 0.2 },
  ];
  for (const stripe of stripes) {
    context.globalAlpha = stripe.alpha;
    context.fillStyle = stripe.color;
    context.fillRect(0, stripe.offset, CARD_WIDTH, stripe.height);
  }
  context.restore();

  const glow = context.createRadialGradient(900, 220, 20, 900, 220, 620);
  glow.addColorStop(0, `${palette[1]}99`);
  glow.addColorStop(1, `${palette[1]}00`);
  context.fillStyle = glow;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
}

function drawCover(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  x: number,
  y: number,
  size: number,
  radius: number,
  palette: [string, string, string],
  title: string,
): void {
  context.save();
  roundedRect(context, x, y, size, size, radius);
  context.clip();
  if (image) {
    context.drawImage(image, x, y, size, size);
  } else {
    const gradient = context.createLinearGradient(x, y, x + size, y + size);
    gradient.addColorStop(0, palette[0]);
    gradient.addColorStop(0.55, palette[1]);
    gradient.addColorStop(1, palette[2]);
    context.fillStyle = gradient;
    context.fillRect(x, y, size, size);
    context.fillStyle = "rgba(255,255,255,0.85)";
    setFont(context, 800, size * 0.34);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText((title || "♪").slice(0, 1).toUpperCase(), x + size / 2, y + size / 2);
    context.textAlign = "left";
    context.textBaseline = "alphabetic";
  }
  context.restore();
}

function drawAvatar(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  centerX: number,
  centerY: number,
  radius: number,
  name: string,
  accent: string,
): void {
  context.save();
  context.beginPath();
  context.arc(centerX, centerY, radius, 0, Math.PI * 2);
  context.clip();
  if (image) {
    const size = radius * 2;
    context.drawImage(image, centerX - radius, centerY - radius, size, size);
  } else {
    context.fillStyle = accent;
    context.fillRect(centerX - radius, centerY - radius, radius * 2, radius * 2);
    context.fillStyle = "rgba(255,255,255,0.9)";
    setFont(context, 800, radius * 0.9);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText((name || "?").slice(0, 1).toUpperCase(), centerX, centerY + 1);
    context.textAlign = "left";
    context.textBaseline = "alphabetic";
  }
  context.restore();
}

function drawDivider(
  context: CanvasRenderingContext2D,
  y: number,
  color: string,
): void {
  context.fillStyle = color;
  context.fillRect(84, y, 912, 2);
}

function drawTopSong(
  context: CanvasRenderingContext2D,
  snapshot: RecapSnapshot,
  images: CardImages,
  palette: [string, string, string],
  options: {
    coverX: number;
    coverY: number;
    coverSize: number;
    titleX: number;
    titleY: number;
    titleMaxWidth: number;
    titleColor: string;
    titleSize: number;
    metaColor: string;
    metaSize: number;
    avatarRadius: number;
    labelColor: string;
    labelY: number;
    label: string;
    emptyText: string;
  },
): void {
  const track = snapshot.stats.topTracks[0];
  const artist = snapshot.stats.topArtists[0];
  const artistName = track?.subtitle || artist?.name || "";

  context.fillStyle = options.labelColor;
  setFont(context, 600, 22);
  context.fillText(options.label, 84, options.labelY);

  if (!track) {
    context.fillStyle = options.metaColor;
    setFont(context, 500, 30);
    context.fillText(options.emptyText, 84, options.labelY + 46);
    return;
  }

  drawCover(
    context,
    images.cover,
    options.coverX,
    options.coverY,
    options.coverSize,
    Math.round(options.coverSize * 0.16),
    palette,
    track.name,
  );

  context.fillStyle = options.titleColor;
  setFont(context, 700, options.titleSize);
  drawWrapped(
    context,
    track.name,
    options.titleX,
    options.titleY,
    options.titleMaxWidth,
    Math.round(options.titleSize * 1.16),
    2,
  );

  const avatarY = options.coverY + options.coverSize - options.avatarRadius - 4;
  const avatarX = options.coverX + options.avatarRadius + 8;
  drawAvatar(
    context,
    images.artist,
    avatarX,
    avatarY,
    options.avatarRadius,
    artistName,
    palette[0],
  );
  context.strokeStyle = "rgba(255,255,255,0.55)";
  context.lineWidth = 2;
  context.beginPath();
  context.arc(avatarX, avatarY, options.avatarRadius, 0, Math.PI * 2);
  context.stroke();

  context.fillStyle = options.metaColor;
  setFont(context, 600, options.metaSize);
  context.fillText(
    artistName.slice(0, 34),
    avatarX + options.avatarRadius + 16,
    avatarY + Math.round(options.metaSize * 0.36),
  );
}

function drawRankedArtists(
  context: CanvasRenderingContext2D,
  snapshot: RecapSnapshot,
  options: {
    startY: number;
    rowGap: number;
    nameColor: string;
    indexColor: string;
    fontSize: number;
  },
): void {
  const artists = snapshot.stats.topArtists.slice(0, 3);
  artists.forEach((artist, index) => {
    const y = options.startY + index * options.rowGap;
    context.fillStyle = options.indexColor;
    setFont(context, 700, Math.round(options.fontSize * 0.72));
    context.fillText(String(index + 1).padStart(2, "0"), 84, y);
    context.fillStyle = options.nameColor;
    setFont(context, 600, options.fontSize);
    context.fillText(artist.name.slice(0, 30), 138, y);
  });
}

function drawPersonality(
  context: CanvasRenderingContext2D,
  options: ResolvedCardOptions,
  colors: { label: string; title: string },
  labelY: number,
  titleY: number,
): void {
  context.fillStyle = colors.label;
  setFont(context, 600, 22);
  context.fillText(options.labels.personality, 84, labelY);
  context.fillStyle = colors.title;
  setFont(context, 800, 34);
  context.fillText(options.personalityTitle.slice(0, 42), 84, titleY);
}

function drawFooter(
  context: CanvasRenderingContext2D,
  options: ResolvedCardOptions,
  color: string,
): void {
  context.fillStyle = color;
  setFont(context, 600, 22);
  context.textAlign = "right";
  context.fillText(options.labels.footer, CARD_WIDTH - 84, CARD_HEIGHT - 48);
  context.textAlign = "left";
}

function drawAuroraCard(
  context: CanvasRenderingContext2D,
  snapshot: RecapSnapshot,
  options: ResolvedCardOptions,
  images: CardImages,
): void {
  const palette = snapshot.shareCard.palette as [string, string, string];
  drawAuroraBackground(context, palette);

  context.fillStyle = "rgba(255,255,255,0.72)";
  setFont(context, 600, 26);
  context.fillText(options.labels.brand, 84, 118);

  context.fillStyle = "#ffffff";
  setFont(context, 900, 188);
  context.fillText(String(snapshot.year), 72, 340);

  context.fillStyle = "rgba(255,255,255,0.82)";
  setFont(context, 500, 32);
  context.fillText(options.labels.myYear, 84, 400);

  const metric = formatRecapMetric(
    snapshot.stats.minutes,
    options.unit,
    options.locale,
  );
  context.fillStyle = "#ffffff";
  setFittedFont(context, metric, 900, 800, 118, 54);
  context.fillText(metric, 78, 566);
  context.fillStyle = "rgba(255,255,255,0.62)";
  setFont(context, 500, 30);
  context.fillText(options.labels.unitLabels[options.unit], 84, 612);

  drawDivider(context, 664, "rgba(255,255,255,0.16)");

  drawTopSong(context, snapshot, images, palette, {
    coverX: 84,
    coverY: 748,
    coverSize: 150,
    titleX: 262,
    titleY: 806,
    titleMaxWidth: 720,
    titleColor: "#ffffff",
    titleSize: 42,
    metaColor: "rgba(255,255,255,0.72)",
    metaSize: 28,
    avatarRadius: 24,
    labelColor: "rgba(255,255,255,0.56)",
    labelY: 720,
    label: options.labels.topSong,
    emptyText: options.labels.empty,
  });

  drawDivider(context, 952, "rgba(255,255,255,0.16)");

  context.fillStyle = "rgba(255,255,255,0.56)";
  setFont(context, 600, 22);
  context.fillText(options.labels.topArtists, 84, 1006);
  drawRankedArtists(context, snapshot, {
    startY: 1062,
    rowGap: 54,
    nameColor: "#ffffff",
    indexColor: "rgba(255,255,255,0.38)",
    fontSize: 34,
  });

  drawPersonality(
    context,
    options,
    { label: "rgba(255,255,255,0.56)", title: "#ffffff" },
    1232,
    1276,
  );
  drawFooter(context, options, "rgba(255,255,255,0.42)");
}

function drawEditorialCard(
  context: CanvasRenderingContext2D,
  snapshot: RecapSnapshot,
  options: ResolvedCardOptions,
  images: CardImages,
): void {
  const palette = snapshot.shareCard.palette as [string, string, string];
  drawEditorialBackground(context, palette);

  context.fillStyle = "#17130f";
  setFont(context, 600, 24);
  context.fillText(options.labels.brand, 84, 118);

  context.fillStyle = "#17130f";
  setFont(context, 900, 180);
  context.fillText(String(snapshot.year), 72, 332);

  context.fillStyle = "#6b6259";
  setFont(context, 500, 30);
  context.fillText(options.labels.myYear, 84, 390);

  const metric = formatRecapMetric(
    snapshot.stats.minutes,
    options.unit,
    options.locale,
  );
  context.fillStyle = palette[0];
  setFittedFont(context, metric, 900, 800, 112, 52);
  context.fillText(metric, 78, 552);
  context.fillStyle = "#6b6259";
  setFont(context, 500, 28);
  context.fillText(options.labels.unitLabels[options.unit], 84, 598);

  drawDivider(context, 648, "rgba(23,19,15,0.14)");

  drawTopSong(context, snapshot, images, palette, {
    coverX: 84,
    coverY: 734,
    coverSize: 158,
    titleX: 274,
    titleY: 792,
    titleMaxWidth: 708,
    titleColor: "#17130f",
    titleSize: 42,
    metaColor: "#5d544b",
    metaSize: 28,
    avatarRadius: 24,
    labelColor: "#6b6259",
    labelY: 706,
    label: options.labels.topSong,
    emptyText: options.labels.empty,
  });

  drawDivider(context, 938, "rgba(23,19,15,0.14)");

  context.fillStyle = "#6b6259";
  setFont(context, 600, 22);
  context.fillText(options.labels.topArtists, 84, 992);
  drawRankedArtists(context, snapshot, {
    startY: 1048,
    rowGap: 54,
    nameColor: "#17130f",
    indexColor: "rgba(23,19,15,0.35)",
    fontSize: 34,
  });

  drawPersonality(
    context,
    options,
    { label: "#6b6259", title: "#17130f" },
    1218,
    1262,
  );
  drawFooter(context, options, "rgba(23,19,15,0.45)");
}

function drawPulseCard(
  context: CanvasRenderingContext2D,
  snapshot: RecapSnapshot,
  options: ResolvedCardOptions,
  images: CardImages,
): void {
  const palette = snapshot.shareCard.palette as [string, string, string];
  drawPulseBackground(context, palette);

  context.fillStyle = "rgba(255,255,255,0.75)";
  setFont(context, 600, 26);
  context.fillText(options.labels.brand, 84, 118);

  context.fillStyle = "#ffffff";
  setFont(context, 900, 180);
  context.fillText(String(snapshot.year), 72, 332);

  context.fillStyle = palette[1];
  setFont(context, 600, 30);
  context.fillText(options.labels.myYear, 84, 390);

  const metric = formatRecapMetric(
    snapshot.stats.minutes,
    options.unit,
    options.locale,
  );
  const pill = context.createLinearGradient(72, 440, 1008, 590);
  pill.addColorStop(0, `${palette[0]}dd`);
  pill.addColorStop(1, `${palette[2]}dd`);
  context.fillStyle = pill;
  roundedRect(context, 72, 438, 936, 152, 40);
  context.fill();

  context.fillStyle = "#ffffff";
  setFittedFont(context, metric, 600, 800, 104, 48);
  context.fillText(metric, 112, 532);
  context.fillStyle = "rgba(255,255,255,0.78)";
  setFont(context, 600, 24);
  context.fillText(options.labels.unitLabels[options.unit], 114, 572);

  drawTopSong(context, snapshot, images, palette, {
    coverX: 84,
    coverY: 708,
    coverSize: 220,
    titleX: 336,
    titleY: 770,
    titleMaxWidth: 640,
    titleColor: "#ffffff",
    titleSize: 46,
    metaColor: "rgba(255,255,255,0.75)",
    metaSize: 30,
    avatarRadius: 26,
    labelColor: "rgba(255,255,255,0.6)",
    labelY: 680,
    label: options.labels.topSong,
    emptyText: options.labels.empty,
  });

  drawDivider(context, 952, "rgba(255,255,255,0.18)");

  context.fillStyle = "rgba(255,255,255,0.6)";
  setFont(context, 600, 22);
  context.fillText(options.labels.topArtists, 84, 1006);
  drawRankedArtists(context, snapshot, {
    startY: 1060,
    rowGap: 52,
    nameColor: "#ffffff",
    indexColor: "rgba(255,255,255,0.4)",
    fontSize: 32,
  });

  drawPersonality(
    context,
    options,
    { label: "rgba(255,255,255,0.6)", title: palette[1] },
    1226,
    1270,
  );
  drawFooter(context, options, "rgba(255,255,255,0.45)");
}

function loadCardImage(url: string | undefined): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  const ready = getCoverElement(url);
  if (ready) return Promise.resolve(ready);
  return preloadCoverArt(url)
    .then(() => getCoverElement(url) ?? null)
    .catch(() => null);
}

export async function drawRecapShareCard(
  canvas: HTMLCanvasElement,
  snapshot: RecapSnapshot,
  options: RecapCardOptions = {},
): Promise<void> {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return;

  const resolved = resolveOptions(options);
  const topTrack = snapshot.stats.topTracks[0];
  const [cover, artist] = await Promise.all([
    loadCardImage(topTrack?.coverUrl),
    loadCardImage(resolved.artistImageUrl),
  ]);
  const images: CardImages = { cover, artist };

  context.textBaseline = "alphabetic";
  context.textAlign = "left";

  if (resolved.design === "editorial") {
    drawEditorialCard(context, snapshot, resolved, images);
  } else if (resolved.design === "pulse") {
    drawPulseCard(context, snapshot, resolved, images);
  } else {
    drawAuroraCard(context, snapshot, resolved, images);
  }
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), "image/png");
    } catch {
      resolve(null);
    }
  });
}

export async function downloadRecapShareCard(
  snapshot: RecapSnapshot,
  options: RecapCardOptions = {},
): Promise<boolean> {
  if (typeof document === "undefined") return false;
  const canvas = document.createElement("canvas");
  await drawRecapShareCard(canvas, snapshot, options);
  const blob = await canvasToBlob(canvas);
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `Wavo-Recap-${snapshot.year}.png`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return true;
}

export async function copyRecapShareCard(
  snapshot: RecapSnapshot,
  options: RecapCardOptions = {},
  caption?: string,
): Promise<"image" | "text" | false> {
  if (typeof navigator === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    await drawRecapShareCard(canvas, snapshot, options);
    const blob = await canvasToBlob(canvas);
    const ClipboardItemCtor = (window as unknown as { ClipboardItem?: typeof ClipboardItem })
      .ClipboardItem;
    if (blob && ClipboardItemCtor && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItemCtor({ "image/png": blob }),
      ]);
      return "image";
    }
  } catch {
    /* Fall back to text below. */
  }
  try {
    await navigator.clipboard.writeText(recapShareCaption(snapshot, caption));
    return "text";
  } catch {
    return false;
  }
}
