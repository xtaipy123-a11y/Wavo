import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolvePlaybackStream } from "@/features/player/engine/streamResolver";
import type { RecapSnapshot } from "./recapData";

/**
 * Background soundtrack for the Wavo Recap.
 *
 * The recap is meant to feel like a short film, so while it is open we play
 * quiet snippets of songs the listener actually played that year. Snippets are
 * resolved through the normal playback pipeline, which means YouTube,
 * SoundCloud and uploaded tracks all work.
 */

export type RecapSoundtrackTrack = {
  id: string;
  title: string;
  artists?: string;
};

const SNIPPET_MS = 9_000;
const GAP_MS = 700;
const TARGET_VOLUME = 0.16;
const FADE_IN_MS = 700;
const FADE_OUT_MS = 600;
const STORAGE_KEY = "wavo_recap_sound_enabled_v1";

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function readSoundEnabled(): boolean {
  if (typeof localStorage === "undefined") return true;
  try {
    return localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

export class RecapSoundtrack {
  private readonly queue: RecapSoundtrackTrack[];
  private readonly onTrackChange?: (track: RecapSoundtrackTrack | null) => void;

  private audio: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private abort: AbortController | null = null;
  private fadeFrame: number | null = null;
  private timeout: number | null = null;
  private cursor = 0;
  private generation = 0;
  private stopped = false;

  constructor(
    tracks: RecapSoundtrackTrack[],
    options: {
      onTrackChange?: (track: RecapSoundtrackTrack | null) => void;
    } = {},
  ) {
    this.queue = shuffle(tracks);
    this.onTrackChange = options.onTrackChange;
  }

  start(): void {
    if (this.stopped || this.queue.length === 0) return;
    void this.playNext();
  }

  stop(): void {
    this.stopped = true;
    this.generation += 1;
    this.abort?.abort();
    this.abort = null;
    this.clearTimers();
    this.disposeAudio();
    this.onTrackChange?.(null);
  }

  /**
   * Skips the current snippet and starts a different song. Used when the
   * listener moves to another recap chapter so every "Next" feels scored.
   */
  advance(): void {
    if (this.stopped) return;
    // Bump the generation so a stream that is still resolving cannot start
    // playing after the skip (and cannot schedule its own follow-up).
    this.generation += 1;
    this.clearTimers();
    this.abort?.abort();
    this.abort = null;
    if (!this.audio) {
      void this.playNext();
      return;
    }
    this.fadeTo(0, 180);
    this.timeout = window.setTimeout(() => {
      this.timeout = null;
      void this.playNext();
    }, 180);
  }

  private clearTimers(): void {
    if (this.fadeFrame !== null) {
      window.cancelAnimationFrame(this.fadeFrame);
      this.fadeFrame = null;
    }
    if (this.timeout !== null) {
      window.clearTimeout(this.timeout);
      this.timeout = null;
    }
  }

  private revokeObjectUrl(): void {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  private disposeAudio(): void {
    if (this.audio) {
      try {
        this.audio.pause();
      } catch {
        /* ignore */
      }
      this.audio.src = "";
      this.audio = null;
    }
    this.revokeObjectUrl();
  }

  private fadeTo(target: number, durationMs: number): void {
    if (!this.audio) return;
    if (this.fadeFrame !== null) {
      window.cancelAnimationFrame(this.fadeFrame);
      this.fadeFrame = null;
    }
    const audio = this.audio;
    const from = audio.volume;
    const startedAt = performance.now();
    const clampedTarget = Math.max(0, Math.min(1, target));

    const step = () => {
      if (this.audio !== audio) return;
      const progress = Math.min(1, (performance.now() - startedAt) / durationMs);
      audio.volume = from + (clampedTarget - from) * progress;
      if (progress < 1) {
        this.fadeFrame = window.requestAnimationFrame(step);
      } else {
        this.fadeFrame = null;
      }
    };
    this.fadeFrame = window.requestAnimationFrame(step);
  }

  private scheduleNext(delayMs: number): void {
    if (this.stopped) return;
    this.timeout = window.setTimeout(() => {
      this.timeout = null;
      void this.playNext();
    }, delayMs);
  }

  private fadeOutAndNext(): void {
    if (this.stopped) return;
    this.fadeTo(0, FADE_OUT_MS);
    this.timeout = window.setTimeout(() => {
      this.timeout = null;
      this.disposeAudio();
      this.scheduleNext(GAP_MS);
    }, FADE_OUT_MS);
  }

  private async playNext(): Promise<void> {
    if (this.stopped || this.queue.length === 0) return;

    this.clearTimers();
    this.disposeAudio();

    const generation = this.generation;
    const track = this.queue[this.cursor % this.queue.length];
    this.cursor += 1;
    if (!track) return;

    this.onTrackChange?.(track);

    const controller = new AbortController();
    this.abort = controller;

    try {
      const stream = await resolvePlaybackStream(
        {
          id: track.id,
          title: track.title,
          artists: track.artists ?? "",
          durationMs: 0,
        },
        controller.signal,
      );

      if (this.stopped || generation !== this.generation) return;

      const audio = new Audio();
      this.audio = audio;
      audio.preload = "auto";
      audio.volume = 0;

      if (stream.blob) {
        this.objectUrl = URL.createObjectURL(stream.blob);
        audio.src = this.objectUrl;
      } else {
        audio.src = stream.url;
      }

      // Start somewhere inside the song instead of always at the intro.
      audio.addEventListener(
        "loadedmetadata",
        () => {
          if (this.audio !== audio) return;
          const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
          if (duration > 20) {
            const start = Math.min(duration * 0.35, duration - 20);
            try {
              audio.currentTime = Math.max(0, start);
            } catch {
              /* seeking is best effort */
            }
          }
        },
        { once: true },
      );

      audio.addEventListener(
        "ended",
        () => {
          if (this.audio === audio) this.fadeOutAndNext();
        },
        { once: true },
      );

      audio.addEventListener(
        "error",
        () => {
          if (this.audio === audio) this.scheduleNext(1_200);
        },
        { once: true },
      );

      await audio.play();

      if (this.stopped || generation !== this.generation || this.audio !== audio) {
        if (this.audio === audio) this.disposeAudio();
        else {
          try {
            audio.pause();
          } catch {
            /* ignore */
          }
        }
        return;
      }

      this.fadeTo(TARGET_VOLUME, FADE_IN_MS);
      this.timeout = window.setTimeout(() => {
        this.timeout = null;
        this.fadeOutAndNext();
      }, SNIPPET_MS);
    } catch (error) {
      if (this.stopped || generation !== this.generation) return;
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        // Autoplay is blocked. Stay silent instead of retrying in a loop.
        this.stopped = true;
        this.disposeAudio();
        this.onTrackChange?.(null);
        return;
      }
      this.scheduleNext(1_200);
    }
  }
}

export function useRecapSoundtrack(
  snapshot: RecapSnapshot,
  enabled: boolean,
  chapter = 0,
): {
  currentTrack: RecapSoundtrackTrack | null;
  available: boolean;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
} {
  const [soundEnabled, setSoundEnabledState] = useState(readSoundEnabled);
  const [currentTrack, setCurrentTrack] =
    useState<RecapSoundtrackTrack | null>(null);
  const soundtrackRef = useRef<RecapSoundtrack | null>(null);
  const lastChapterRef = useRef(chapter);

  const tracks = useMemo<RecapSoundtrackTrack[]>(
    () =>
      snapshot.stats.topTracks
        .filter((track) => Boolean(track.id))
        .map((track) => ({
          id: track.id,
          title: track.name,
          artists: track.subtitle,
        })),
    [snapshot],
  );

  const active = enabled && soundEnabled && tracks.length > 0;

  useEffect(() => {
    if (!active) {
      soundtrackRef.current = null;
      return;
    }
    const soundtrack = new RecapSoundtrack(tracks, {
      onTrackChange: setCurrentTrack,
    });
    soundtrackRef.current = soundtrack;
    // The chapter that is already open should not trigger an extra skip.
    lastChapterRef.current = chapter;
    soundtrack.start();
    return () => {
      soundtrack.stop();
      soundtrackRef.current = null;
      setCurrentTrack(null);
    };
    // `chapter` is intentionally omitted: it only seeds the skip guard above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, tracks]);

  // Every chapter change gets its own song. This makes "Next" feel scored and
  // guarantees a different snippet even when the listener advances quickly.
  useEffect(() => {
    if (lastChapterRef.current === chapter) return;
    lastChapterRef.current = chapter;
    if (!active) return;
    soundtrackRef.current?.advance();
  }, [active, chapter]);

  const setSoundEnabled = useCallback((next: boolean) => {
    setSoundEnabledState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);

  return {
    currentTrack,
    available: tracks.length > 0,
    soundEnabled,
    setSoundEnabled,
  };
}
