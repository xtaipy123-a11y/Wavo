import { useEffect, useMemo, useRef, useState } from "react";
import { getCoverElement, preloadCoverArt } from "@/features/covers/lib/coverArt";

export type BannerPalette = {
  from: string;
  via: string;
  to: string;
};

type Hsl = { h: number; s: number; l: number };
type Candidate = Hsl & { score: number };

const paletteCache = new Map<string, BannerPalette>();

function rgbToHsl(r: number, g: number, b: number): Hsl {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  switch (max) {
    case r:
      h = (g - b) / d + (g < b ? 6 : 0);
      break;
    case g:
      h = (b - r) / d + 2;
      break;
    default:
      h = (r - g) / d + 4;
      break;
  }
  return { h: h / 6, s, l };
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  let r: number;
  let g: number;
  let b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p: number, q: number, t: number) => {
      let value = t;
      if (value < 0) value += 1;
      if (value > 1) value -= 1;
      if (value < 1 / 6) return p + (q - p) * 6 * value;
      if (value < 1 / 2) return q;
      if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

function toHex({ h, s, l }: Hsl): string {
  // Keep extracted accents vivid and readable on the dark banner surface.
  const tuned: Hsl = {
    h,
    s: Math.max(0.62, Math.min(0.95, s)),
    l: Math.max(0.46, Math.min(0.62, l)),
  };
  const [r, g, b] = hslToRgb(tuned.h, tuned.s, tuned.l);
  return `#${[r, g, b]
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")}`;
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 1;
  return Math.min(diff, 1 - diff);
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  const ready = getCoverElement(url);
  if (ready) return Promise.resolve(ready);

  // Reuse the shared cover loader so the banner never issues an extra request
  // and gets the CORS-decoded element (direct CDN or proxy fallback).
  return preloadCoverArt(url).then(() => getCoverElement(url) ?? null);
}

function sampleImage(image: HTMLImageElement): Candidate[] {
  const size = 48;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return [];

  try {
    context.drawImage(image, 0, 0, size, size);
  } catch {
    return [];
  }

  let pixels: Uint8ClampedArray;
  try {
    pixels = context.getImageData(0, 0, size, size).data;
  } catch {
    // Tainted canvas (image without CORS headers).
    return [];
  }

  const candidates: Candidate[] = [];
  for (let index = 0; index < pixels.length; index += 4) {
    const alpha = pixels[index + 3];
    if (alpha < 200) continue;
    const { h, s, l } = rgbToHsl(
      pixels[index],
      pixels[index + 1],
      pixels[index + 2],
    );
    if (s < 0.22 || l < 0.14 || l > 0.86) continue;
    const vibrancy = s * (1 - Math.abs(l - 0.5) * 1.4);
    if (vibrancy <= 0) continue;
    candidates.push({ h, s, l, score: vibrancy * vibrancy });
  }
  return candidates;
}

function pickPalette(candidates: Candidate[]): BannerPalette | null {
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const chosen: Candidate[] = [];

  for (const candidate of sorted) {
    if (
      chosen.every(
        (picked) => hueDistance(picked.h, candidate.h) >= 0.1,
      )
    ) {
      chosen.push(candidate);
    }
    if (chosen.length === 3) break;
  }

  if (chosen.length === 0) return null;
  while (chosen.length < 3) {
    const base = chosen[chosen.length - 1];
    chosen.push({
      ...base,
      h: (base.h + (chosen.length === 1 ? 0.08 : -0.1) + 1) % 1,
    });
  }

  return {
    from: toHex(chosen[0]),
    via: toHex(chosen[1]),
    to: toHex(chosen[2]),
  };
}

async function extractPalette(urls: string[]): Promise<BannerPalette | null> {
  const unique = Array.from(new Set(urls.filter(Boolean))).slice(0, 5);
  if (unique.length === 0) return null;

  const images = await Promise.all(unique.map(loadImage));
  const candidates: Candidate[] = [];
  for (const image of images) {
    if (image) candidates.push(...sampleImage(image));
  }
  return pickPalette(candidates);
}

/**
 * Derives banner accent colors from the listener's real artwork so the recap
 * banner feels like it belongs to their year instead of using fixed accents.
 * Falls back to the configured accents when artwork cannot be sampled.
 */
export function useBannerPalette(
  urls: string[],
  fallback: BannerPalette,
): BannerPalette {
  const key = urls.join("\u0000");
  const urlsRef = useRef(urls);
  urlsRef.current = urls;

  const [extracted, setExtracted] = useState<BannerPalette | null>(
    () => paletteCache.get(key) ?? null,
  );

  useEffect(() => {
    const cached = paletteCache.get(key);
    if (cached) {
      setExtracted(cached);
      return;
    }

    setExtracted(null);
    let alive = true;
    void extractPalette(urlsRef.current).then((palette) => {
      if (!palette) return;
      paletteCache.set(key, palette);
      if (alive) setExtracted(palette);
    });
    return () => {
      alive = false;
    };
  }, [key]);

  return extracted ?? fallback;
}
