import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeftLine,
  CloseLine,
  CopyLine,
  DownloadLine,
  Music2Fill,
  PlayFill,
  PlaylistLine,
  Refresh1Line,
  SparklesFill,
  TimeFill,
} from "@mingcute/react";
import { VolumeCross, VolumeLoud } from "@solar-icons/react";
import { useTranslation } from "@/languages";
import { useToast } from "@/shared/ui";
import CoverImage from "@/features/covers/ui/CoverImage";
import { playerEngine } from "@/features/player/engine/playerEngine";
import { usePlayerStore } from "@/features/player/store/playerStore";
import {
  getRecapProgress,
  markRecapCompleted,
  saveRecapProgress,
  type RecapRankedItem,
  type RecapSnapshot,
} from "../recapData";
import { useRecapSoundtrack } from "../recapSoundtrack";
import {
  RECAP_PLAYLIST_LIMIT,
  createRecapTopPlaylist,
} from "../recapPlaylist";
import { findRecapPlaylistForYear } from "../recapPlaylistRegistry";
import { useRecapCardPrefs } from "../recapCardPrefs";
import { useRecapArtistImage } from "../useRecapArtistImage";
import { useRecapListeningAge } from "../useRecapListeningAge";
import type { Track } from "@/shared/types";
import {
  RECAP_CARD_DESIGNS,
  RECAP_CARD_UNITS,
  copyRecapShareCard,
  downloadRecapShareCard,
  drawRecapShareCard,
  formatRecapMetric,
  recapShareCaption,
  type RecapCardLabels,
  type RecapCardOptions,
} from "../shareCard";

interface RecapExperienceProps {
  snapshot: RecapSnapshot;
  mode: "live" | "archive";
  onClose: () => void;
}

const TOTAL_CHAPTERS = 8;

function toPlayableTrack(item: RecapRankedItem): Track {
  const artistLabel = item.subtitle?.trim() || "Unknown Artist";
  const artistList = artistLabel
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => ({ id: name, name }));
  const durationMs =
    item.plays > 0
      ? Math.max(30_000, Math.round((item.minutes / item.plays) * 60_000))
      : 180_000;
  return {
    id: item.id,
    title: item.name,
    artists: artistLabel,
    artistList,
    coverUrl: item.coverUrl ?? "",
    durationMs,
    playCount: item.plays,
  };
}

function toRecapQueue(tracks: RecapRankedItem[]): Track[] {
  return tracks
    .filter((track) => Boolean(track.id))
    .map((track) => toPlayableTrack(track));
}


function formatNumber(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
    Math.round(value),
  );
}

function formatHours(minutes: number, locale: string): string {
  const hours = minutes / 60;
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: hours >= 100 ? 0 : 1,
  }).format(hours);
}

function translatedOrFallback(
  t: (key: string) => string,
  key: string,
  fallback: string,
): string {
  const value = t(key);
  return value === key ? fallback : value;
}

function monthLabels(locale: string): string[] {
  return Array.from({ length: 12 }, (_, index) =>
    new Intl.DateTimeFormat(locale, { month: "short" }).format(
      new Date(2024, index, 1),
    ),
  );
}

function RankRow({
  item,
  rank,
  suffix,
  locale,
  onActivate,
  actionLabel,
  actionIcon,
}: {
  item: RecapRankedItem;
  rank: number;
  suffix: string;
  locale: string;
  onActivate?: () => void;
  actionLabel?: string;
  actionIcon?: ReactNode;
}) {
  const { t } = useTranslation();
  const content = (
    <>
      <span className="w-6 shrink-0 text-center text-[12px] font-bold text-white/35">
        {String(rank).padStart(2, "0")}
      </span>
      <div className="relative h-[46px] w-[46px] shrink-0 overflow-hidden rounded-[9px] bg-white/10">
        {item.coverUrl ? (
          <CoverImage src={item.coverUrl} alt="" fill sizes="46px" className="object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-white/35">
            <Music2Fill size={18} />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="m-0 truncate text-[13px] font-semibold text-white">{item.name}</p>
        <p className="m-0 truncate text-[11px] text-white/45">
          {item.subtitle ||
            `${formatNumber(item.plays, locale)} ${t("recap.experience.plays_short")}`}
        </p>
      </div>
      {onActivate && (
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-white/60 transition group-hover:border-white/25 group-hover:bg-white/15 group-hover:text-white">
          {actionIcon ?? <PlayFill size={12} />}
        </span>
      )}
      <span className="shrink-0 text-[11px] font-medium text-white/55">
        {formatNumber(item.minutes, locale)} {suffix}
      </span>
    </>
  );

  if (onActivate) {
    return (
      <button
        type="button"
        onClick={onActivate}
        title={actionLabel}
        aria-label={actionLabel}
        className="group flex w-full items-center gap-3 rounded-xl border border-white/8 bg-white/[0.035] px-3 py-2.5 text-left transition hover:border-white/15 hover:bg-white/[0.07]"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.035] px-3 py-2.5">
      {content}
    </div>
  );
}

function MonthlyChart({
  months,
  labels,
  accent,
  selectedIndex,
  onSelect,
}: {
  months: number[];
  labels: string[];
  accent: string;
  selectedIndex?: number | null;
  onSelect?: (index: number) => void;
}) {
  const max = Math.max(...months, 1);
  const topIndex = months.indexOf(Math.max(...months));
  const activeIndex = selectedIndex ?? topIndex;
  return (
    <div className="mt-8 w-full">
      <div className="flex h-[130px] items-end gap-1.5 md:gap-2.5">
        {months.map((minutes, index) => (
          <button
            key={labels[index]}
            type="button"
            onClick={() => onSelect?.(index)}
            aria-pressed={activeIndex === index}
            aria-label={`${labels[index]}: ${Math.round(minutes)}`}
            className="group flex flex-1 flex-col items-center gap-2 rounded-lg py-1 outline-none transition hover:bg-white/[0.04]"
          >
            <div className="flex h-[104px] w-full items-end">
              <motion.div
                initial={{ height: 0 }}
                animate={{ height: `${Math.max(4, (minutes / max) * 100)}%` }}
                transition={{ duration: 0.7, delay: index * 0.035, ease: [0.16, 1, 0.3, 1] }}
                className="w-full rounded-t-[4px]"
                style={{
                  background:
                    index === activeIndex
                      ? `linear-gradient(180deg, ${accent}, ${accent}66)`
                      : "rgba(255,255,255,0.14)",
                  boxShadow:
                    index === activeIndex ? `0 0 24px ${accent}55` : undefined,
                }}
              />
            </div>
            <span
              className={`text-[9px] uppercase tracking-wide transition ${
                index === activeIndex
                  ? "text-white/80"
                  : "text-white/30 group-hover:text-white/55"
              }`}
            >
              {labels[index]}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function SharePreview({
  snapshot,
  options,
  label,
}: {
  snapshot: RecapSnapshot;
  options: RecapCardOptions;
  label: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // Serialize redraws so a slow image load for an old selection can never
  // paint over the newest design/unit the user picked.
  const drawChain = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawChain.current = drawChain.current
      .catch(() => undefined)
      .then(() => drawRecapShareCard(canvas, snapshot, options));
  }, [snapshot, options]);

  return (
    <canvas
      ref={canvasRef}
      aria-label={label}
      className="h-auto w-full max-w-[280px] rounded-[24px] border border-white/15 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)]"
    />
  );
}

export default function RecapExperience({ snapshot, mode, onClose }: RecapExperienceProps) {
  const { t, locale } = useTranslation();
  const { toast } = useToast();
  const navigate = useNavigate();
  const year = snapshot.year;
  const total = TOTAL_CHAPTERS;
  const progress = useMemo(() => getRecapProgress(year), [year]);
  const [index, setIndex] = useState(() => {
    if (progress.completed) return 0;
    return Math.min(Math.max(0, progress.chapter), TOTAL_CHAPTERS - 1);
  });
  const indexRef = useRef(index);
  const [busyShare, setBusyShare] = useState(false);
  const [busyPlaylist, setBusyPlaylist] = useState(false);
  const [savedPlaylistId, setSavedPlaylistId] = useState<string | null>(
    () => findRecapPlaylistForYear(year)?.id ?? null,
  );
  const [cardPrefs, setCardPrefs] = useRecapCardPrefs();
  const listeningAge = useRecapListeningAge(snapshot);
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [selectedDecade, setSelectedDecade] = useState<number | null>(null);
  const recapQueue = useMemo(
    () => toRecapQueue(snapshot.stats.topTracks),
    [snapshot.stats.topTracks],
  );
  const topArtistName = snapshot.stats.topArtists[0]?.name;
  const artistImageUrl = useRecapArtistImage(topArtistName);

  // The recap brings its own soundtrack. Pause whatever was playing so the
  // snippets are not layered over the listener's current queue, then restore
  // playback when the recap closes.
  useEffect(() => {
    const wasPlaying = usePlayerStore.getState().status === "playing";
    if (wasPlaying) playerEngine.pause();
    return () => {
      if (wasPlaying && usePlayerStore.getState().status === "paused") {
        void playerEngine.resume();
      }
    };
  }, []);

  // The soundtrack belongs to the story chapters. Stop it on the final share
  // chapter so the music does not linger once the recap is over.
  const { currentTrack, available, soundEnabled, setSoundEnabled } =
    useRecapSoundtrack(snapshot, index < total - 1, index);

  const palette = snapshot.shareCard.palette;
  const labels = useMemo(() => monthLabels(locale), [locale]);
  const topMonthIndex = useMemo(() => {
    const max = Math.max(...snapshot.stats.byMonth, 0);
    return max > 0 ? snapshot.stats.byMonth.indexOf(max) : 0;
  }, [snapshot.stats.byMonth]);

  const personalityTitle = translatedOrFallback(
    t,
    `recap.personality.${snapshot.personality.id}.title`,
    snapshot.personality.title,
  );
  const personalityDescription = translatedOrFallback(
    t,
    `recap.personality.${snapshot.personality.id}.description`,
    snapshot.personality.description,
  );

  const cardLabels = useMemo<RecapCardLabels>(
    () => ({
      brand: t("recap.card.brand"),
      myYear: t("recap.card.my_year"),
      topSong: t("recap.card.top_song"),
      topArtists: t("recap.card.top_artists"),
      personality: t("recap.card.personality"),
      empty: t("recap.card.empty"),
      footer: t("recap.card.footer"),
      unitLabels: {
        minutes: t("recap.card.unit_minutes_label"),
        hours: t("recap.card.unit_hours_label"),
        days: t("recap.card.unit_days_label"),
        weeks: t("recap.card.unit_weeks_label"),
      },
    }),
    [t],
  );

  const cardOptions = useMemo<RecapCardOptions>(
    () => ({
      design: cardPrefs.design,
      unit: cardPrefs.unit,
      locale,
      labels: cardLabels,
      personalityTitle,
      personalityDescription,
      artistImageUrl,
    }),
    [
      artistImageUrl,
      cardLabels,
      cardPrefs.design,
      cardPrefs.unit,
      locale,
      personalityDescription,
      personalityTitle,
    ],
  );

  const shareCaption = useMemo(() => {
    const value = formatRecapMetric(snapshot.stats.minutes, cardPrefs.unit, locale);
    const topArtist = snapshot.stats.topArtists[0];
    const topTrack = snapshot.stats.topTracks[0];
    return [
      t(`recap.card.caption_${cardPrefs.unit}`, { value }),
      topArtist ? t("recap.card.caption_artist", { artist: topArtist.name }) : null,
      topTrack ? t("recap.card.caption_song", { song: topTrack.name }) : null,
      listeningAge.status === "ready"
        ? t("recap.card.caption_age", { age: listeningAge.result.age })
        : null,
      t("recap.card.caption_personality", { personality: personalityTitle }),
    ]
      .filter(Boolean)
      .join(" · ");
  }, [cardPrefs.unit, listeningAge, locale, personalityTitle, snapshot.stats, t]);

  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  useEffect(() => {
    return () => {
      saveRecapProgress(year, { chapter: indexRef.current });
    };
  }, [year]);

  const goTo = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(total - 1, next));
      setIndex(clamped);
      saveRecapProgress(year, { chapter: clamped });
    },
    [total, year],
  );

  const finish = useCallback(() => {
    markRecapCompleted(year, total - 1);
    setIndex(total - 1);
  }, [total, year]);

  const replay = useCallback(() => {
    const current = getRecapProgress(year);
    saveRecapProgress(year, {
      chapter: 0,
      completed: true,
      replayCount: current.replayCount + 1,
    });
    setIndex(0);
  }, [year]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const onControl = Boolean(
        target?.closest("button, a, input, textarea, select, [role='button']"),
      );
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowRight" || (event.key === " " && !onControl)) {
        event.preventDefault();
        if (index < total - 1) goTo(index + 1);
        else finish();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goTo(index - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [finish, goTo, index, onClose, total]);

  const handleDownload = async () => {
    setBusyShare(true);
    try {
      const ok = await downloadRecapShareCard(snapshot, cardOptions);
      toast(
        ok ? t("recap.experience.card_downloaded") : t("recap.experience.card_failed"),
        ok ? "success" : "error",
      );
    } finally {
      setBusyShare(false);
    }
  };

  const handleCopyCard = async () => {
    setBusyShare(true);
    try {
      const result = await copyRecapShareCard(snapshot, cardOptions, shareCaption);
      if (result === "image") toast(t("recap.experience.card_copied"), "success");
      else if (result === "text") toast(t("recap.experience.caption_copied"), "success");
      else toast(t("recap.experience.copy_failed"), "error");
    } finally {
      setBusyShare(false);
    }
  };

  const handleCopyCaption = async () => {
    try {
      await navigator.clipboard.writeText(recapShareCaption(snapshot, shareCaption));
      toast(t("recap.experience.caption_copied"), "success");
    } catch {
      toast(t("recap.experience.copy_failed"), "error");
    }
  };

  const playlistCount = Math.min(
    RECAP_PLAYLIST_LIMIT,
    snapshot.stats.topTracks.length,
  );

  const handleSavePlaylist = async () => {
    if (busyPlaylist || playlistCount === 0) return;
    if (savedPlaylistId) {
      navigate(
        `/recap/playlist?id=${encodeURIComponent(savedPlaylistId)}&year=${year}`,
      );
      return;
    }
    setBusyPlaylist(true);
    try {
      const result = await createRecapTopPlaylist(snapshot, {
        title: t("recap.experience.playlist_title", {
          year: snapshot.year,
          count: playlistCount,
        }),
        description: t("recap.experience.playlist_description", {
          year: snapshot.year,
        }),
      });
      setSavedPlaylistId(result.playlistId);
      toast(
        t("recap.experience.playlist_saved", { count: result.added }),
        "success",
        {
          action: {
            label: t("recap.experience.playlist_open"),
            onClick: () =>
              navigate(
                `/recap/playlist?id=${encodeURIComponent(result.playlistId)}&year=${year}`,
              ),
          },
        },
      );
    } catch {
      toast(t("recap.experience.playlist_failed"), "error");
    } finally {
      setBusyPlaylist(false);
    }
  };

  const playRecapTrack = useCallback(
    (item: RecapRankedItem) => {
      if (!item.id) return;
      const track = toPlayableTrack(item);
      const queue = recapQueue.length > 0 ? recapQueue : [track];
      void playerEngine.playTrack(track, queue, "recap", item.coverUrl ?? null);
    },
    [recapQueue],
  );

  const openArtist = useCallback(
    (id: string | undefined) => {
      if (!id) return;
      navigate(`/artist?id=${encodeURIComponent(id)}`);
    },
    [navigate],
  );

  const hours = formatHours(snapshot.stats.minutes, locale);
  const metricValue = formatRecapMetric(
    snapshot.stats.minutes,
    cardPrefs.unit,
    locale,
  );
  const metricUnitLabel = t(`recap.card.unit_${cardPrefs.unit}_label`);
  const metricUnitShort = t(`recap.card.unit_${cardPrefs.unit}`);
  const activeDays = Object.keys(snapshot.stats.byDay).length;
  const topArtist = snapshot.stats.topArtists[0];
  const topTrack = snapshot.stats.topTracks[0];
  const topAlbum = snapshot.stats.topAlbums[0];
  const maxGenreMinutes = Math.max(
    ...snapshot.stats.topGenres.slice(0, 4).map((genre) => genre.minutes),
    1,
  );

  const chapter = (() => {
    if (index === 0) {
      return (
        <div className="flex flex-col items-center text-center">
          <span className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/8 px-4 py-1.5 text-[10px] font-bold uppercase tracking-[0.22em] text-white/75 backdrop-blur-md">
            <SparklesFill size={13} />
            {t("recap.brand")}
          </span>
          <h1
            className="m-0 text-[64px] font-black leading-[0.85] tracking-[-0.06em] text-white sm:text-[92px] md:text-[128px]"
            style={{ fontFamily: "var(--font-inter), sans-serif" }}
          >
            {year}
          </h1>
          <p className="mt-4 max-w-[520px] text-[16px] leading-relaxed text-white/70 md:text-[18px]">
            {t("recap.experience.intro_subtitle")}
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-2.5">
            <span className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-[11px] text-white/70">
              {metricValue} {metricUnitShort}
            </span>
            <span className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-[11px] text-white/70">
              {snapshot.stats.uniqueArtists} {t("recap.experience.artists_short")}
            </span>
            <span className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-[11px] text-white/70">
              {snapshot.stats.plays} {t("recap.experience.plays_short")}
            </span>
          </div>
          <p className="mt-6 text-[10px] uppercase tracking-[0.18em] text-white/30">
            {t("recap.experience.swipe_hint")}
          </p>
          {snapshot.stats.plays === 0 && (
            <p className="mt-6 max-w-[440px] rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-[12px] leading-relaxed text-white/55">
              {t("recap.experience.empty_body")}
            </p>
          )}
        </div>
      );
    }

    if (index === 1) {
      return (
        <div className="w-full">
          <p className="m-0 text-[11px] font-bold uppercase tracking-[0.2em] text-white/45">
            {t("recap.experience.chapter_minutes")}
          </p>
          <h2 className="m-0 mt-2 text-[24px] font-semibold tracking-tight text-white md:text-[32px]">
            {t("recap.experience.minutes_title")}
          </h2>
          <div className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-2">
            <span className="text-[72px] font-black leading-none tracking-[-0.05em] text-white md:text-[112px]">
              {metricValue}
            </span>
            <span className="mb-2 text-[15px] text-white/55">
              {metricUnitLabel}
            </span>
          </div>
          {cardPrefs.unit !== "hours" && (
            <p className="mt-2 text-[14px] text-white/55">
              {t("recap.experience.hours_equivalent", { hours })}
            </p>
          )}
          <MonthlyChart
            months={snapshot.stats.byMonth}
            labels={labels}
            accent={palette[0]}
            selectedIndex={selectedMonth}
            onSelect={setSelectedMonth}
          />
          <p className="mt-3 text-center text-[12px] text-white/55">
            {t("recap.experience.month_minutes", {
              month: labels[selectedMonth ?? topMonthIndex],
              minutes: formatNumber(
                snapshot.stats.byMonth[selectedMonth ?? topMonthIndex] ?? 0,
                locale,
              ),
            })}
          </p>
          <p className="mt-1 text-center text-[10px] uppercase tracking-[0.14em] text-white/30">
            {t("recap.experience.chart_hint")}
          </p>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              [t("recap.experience.active_days"), activeDays],
              [t("recap.experience.plays_label"), snapshot.stats.plays],
              [t("recap.experience.top_month"), labels[topMonthIndex]],
              [t("recap.experience.unique_albums"), snapshot.stats.uniqueAlbums],
            ].map(([label, value]) => (
              <div
                key={String(label)}
                className="rounded-xl border border-white/8 bg-white/[0.035] px-3 py-2.5"
              >
                <span className="block text-[18px] font-bold text-white">{value}</span>
                <span className="text-[10px] uppercase tracking-wide text-white/40">
                  {label}
                </span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (index === 2) {
      return (
        <div className="w-full">
          <p className="m-0 text-[11px] font-bold uppercase tracking-[0.2em] text-white/45">
            {t("recap.experience.chapter_artists")}
          </p>
          <h2 className="m-0 mt-2 text-[24px] font-semibold tracking-tight text-white md:text-[32px]">
            {t("recap.experience.artists_title")}
          </h2>
          {topArtist ? (
            <>
              <div className="mt-6 flex items-center gap-5">
                <div className="relative h-[124px] w-[124px] shrink-0 overflow-hidden rounded-[24px] border border-white/15 shadow-[0_20px_60px_-15px_rgba(0,0,0,0.7)] md:h-[164px] md:w-[164px]">
                  {topArtist.coverUrl ? (
                    <CoverImage
                      src={topArtist.coverUrl}
                      alt=""
                      fill
                      sizes="164px"
                      className="object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-white/10 text-white/40">
                      <Music2Fill size={40} />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="m-0 text-[11px] uppercase tracking-[0.18em] text-white/40">
                    #1
                  </p>
                  <p className="m-0 truncate text-[28px] font-black tracking-tight text-white md:text-[40px]">
                    {topArtist.name}
                  </p>
                  <p className="m-0 mt-1 text-[13px] text-white/55">
                    {formatNumber(topArtist.minutes, locale)}{" "}
                    {t("recap.experience.minutes_short")} · {topArtist.plays}{" "}
                    {t("recap.experience.plays_short")}
                  </p>
                  <p className="m-0 mt-3 text-[12px] text-white/40">
                    {t("recap.experience.artist_share", {
                      percent: Math.round(snapshot.stats.topArtistShare),
                    })}
                  </p>
                  {topArtist.id && (
                    <button
                      type="button"
                      onClick={() => openArtist(topArtist.id)}
                      className="mt-3 inline-flex h-[32px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 text-[11px] font-semibold text-white/75 transition hover:bg-white/10"
                    >
                      {t("recap.experience.open_artist")}
                      <ArrowLeftLine size={12} className="rotate-180" />
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-6 grid gap-2">
                {snapshot.stats.topArtists.slice(1, 5).map((artist, row) => (
                  <RankRow
                    key={artist.id}
                    item={artist}
                    rank={row + 2}
                    suffix={t("recap.experience.minutes_short")}
                    locale={locale}
                    onActivate={
                      artist.id ? () => openArtist(artist.id) : undefined
                    }
                    actionLabel={t("recap.experience.open_artist")}
                    actionIcon={
                      <ArrowLeftLine size={12} className="rotate-180" />
                    }
                  />
                ))}
              </div>
            </>
          ) : (
            <EmptyChapter text={t("recap.experience.no_artists")} />
          )}
        </div>
      );
    }

    if (index === 3) {
      return (
        <div className="w-full">
          <p className="m-0 text-[11px] font-bold uppercase tracking-[0.2em] text-white/45">
            {t("recap.experience.chapter_tracks")}
          </p>
          <h2 className="m-0 mt-2 text-[24px] font-semibold tracking-tight text-white md:text-[32px]">
            {t("recap.experience.tracks_title")}
          </h2>
          {topTrack ? (
            <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-end">
              <div className="relative h-[150px] w-[150px] shrink-0 overflow-hidden rounded-[22px] border border-white/15 shadow-[0_24px_70px_-18px_rgba(0,0,0,0.8)]">
                {topTrack.coverUrl ? (
                  <CoverImage
                    src={topTrack.coverUrl}
                    alt=""
                    fill
                    sizes="150px"
                    className="object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-white/10 text-white/40">
                    <Music2Fill size={38} />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <p className="m-0 text-[11px] uppercase tracking-[0.18em] text-white/40">
                  #1
                </p>
                <p className="m-0 text-[26px] font-black leading-tight tracking-tight text-white md:text-[38px]">
                  {topTrack.name}
                </p>
                <p className="m-0 mt-1 truncate text-[13px] text-white/55">
                  {topTrack.subtitle || "—"}
                </p>
                <p className="m-0 mt-2 text-[12px] text-white/40">
                  {topTrack.plays} {t("recap.experience.plays_short")} ·{" "}
                  {formatNumber(topTrack.minutes, locale)}{" "}
                  {t("recap.experience.minutes_short")}
                </p>
                <button
                  type="button"
                  onClick={() => playRecapTrack(topTrack)}
                  className="mt-3 inline-flex h-[34px] items-center gap-2 rounded-full bg-white px-4 text-[11px] font-semibold text-black transition hover:opacity-90"
                >
                  <PlayFill size={12} />
                  {t("recap.experience.play_track")}
                </button>
              </div>
            </div>
          ) : null}
          <div className="mt-6 grid gap-2">
            {snapshot.stats.topTracks.slice(topTrack ? 1 : 0, 6).map((track, row) => (
              <RankRow
                key={track.id}
                item={track}
                rank={row + (topTrack ? 2 : 1)}
                suffix={t("recap.experience.minutes_short")}
                locale={locale}
                onActivate={() => playRecapTrack(track)}
                actionLabel={t("recap.experience.play_track")}
              />
            ))}
            {snapshot.stats.topTracks.length === 0 && (
              <EmptyChapter text={t("recap.experience.no_tracks")} />
            )}
          </div>
        </div>
      );
    }

    if (index === 4) {
      return (
        <div className="w-full">
          <p className="m-0 text-[11px] font-bold uppercase tracking-[0.2em] text-white/45">
            {t("recap.experience.chapter_albums")}
          </p>
          <h2 className="m-0 mt-2 text-[24px] font-semibold tracking-tight text-white md:text-[32px]">
            {t("recap.experience.albums_title")}
          </h2>
          {snapshot.stats.topAlbums.length > 0 ? (
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {snapshot.stats.topAlbums.slice(0, 6).map((album, row) => (
                <div key={album.id} className="min-w-0">
                  <div className="relative aspect-square w-full overflow-hidden rounded-[14px] border border-white/10 bg-white/10">
                    {album.coverUrl ? (
                      <CoverImage
                        src={album.coverUrl}
                        alt=""
                        fill
                        sizes="180px"
                        className="object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-white/35">
                        <Music2Fill size={30} />
                      </div>
                    )}
                    <span className="absolute left-2 top-2 rounded-full bg-black/50 px-1.5 py-0.5 text-[9px] font-bold text-white/80 backdrop-blur">
                      #{row + 1}
                    </span>
                  </div>
                  <p className="m-0 mt-2 truncate text-[12px] font-semibold text-white">
                    {album.name}
                  </p>
                  <p className="m-0 truncate text-[10px] text-white/45">
                    {album.subtitle ||
                      `${formatNumber(album.minutes, locale)} ${t("recap.experience.minutes_short")}`}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <EmptyChapter text={t("recap.experience.no_albums")} />
          )}
          {topAlbum && (
            <p className="mt-5 text-[12px] text-white/45">
              {t("recap.experience.album_note", { album: topAlbum.name })}
            </p>
          )}
        </div>
      );
    }

    if (index === 5) {
      return (
        <div className="w-full">
          <p className="m-0 text-[11px] font-bold uppercase tracking-[0.2em] text-white/45">
            {t("recap.experience.chapter_personality")}
          </p>
          <h2 className="m-0 mt-2 text-[30px] font-black leading-tight tracking-tight text-white md:text-[48px]">
            {personalityTitle}
          </h2>
          <p className="mt-3 max-w-[640px] text-[14px] leading-relaxed text-white/65 md:text-[16px]">
            {personalityDescription}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {[
              snapshot.stats.topGenres[0]?.name,
              snapshot.stats.topArtists[0]?.name,
              snapshot.stats.uniqueArtists > 0
                ? `${snapshot.stats.uniqueArtists} ${t("recap.experience.artists_short")}`
                : null,
            ]
              .filter((trait): trait is string => Boolean(trait))
              .map((trait) => (
                <span
                  key={trait}
                  className="rounded-full border border-white/12 bg-white/[0.06] px-3 py-1.5 text-[11px] text-white/65"
                >
                  {trait}
                </span>
              ))}
          </div>

          <div className="mt-8 max-w-[620px] space-y-3">
            {snapshot.stats.topGenres.slice(0, 4).map((genre) => (
              <div key={genre.id}>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="capitalize text-white/70">{genre.name}</span>
                  <span className="text-white/35">
                    {Math.round((genre.minutes / Math.max(1, snapshot.stats.minutes)) * 100)}%
                  </span>
                </div>
                <div className="h-[6px] overflow-hidden rounded-full bg-white/10">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{
                      width: `${Math.max(3, (genre.minutes / maxGenreMinutes) * 100)}%`,
                    }}
                    transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                    className="h-full rounded-full"
                    style={{
                      background: `linear-gradient(90deg, ${palette[0]}, ${palette[1]})`,
                    }}
                  />
                </div>
              </div>
            ))}
            {snapshot.stats.topGenres.length === 0 && (
              <p className="text-[12px] text-white/40">
                {t("recap.experience.no_genres")}
              </p>
            )}
          </div>
        </div>
      );
    }

    if (index === 6) {
      const result = listeningAge.status === "ready" ? listeningAge.result : null;
      const decadeList = result?.decades ?? [];
      const dominantDecade = decadeList.length
        ? decadeList.reduce((best, entry) =>
            entry.share > best.share ? entry : best,
          )
        : null;
      const activeDecade =
        decadeList.find((entry) => entry.decade === selectedDecade) ??
        dominantDecade;
      const maxDecadeShare = Math.max(
        ...decadeList.map((entry) => entry.share),
        0.0001,
      );

      return (
        <div className="w-full">
          <p className="m-0 text-[11px] font-bold uppercase tracking-[0.2em] text-white/45">
            {t("recap.experience.chapter_listening_age")}
          </p>
          <h2 className="m-0 mt-2 text-[24px] font-semibold tracking-tight text-white md:text-[32px]">
            {t("recap.experience.listening_age_title")}
          </h2>

          {listeningAge.status === "loading" && (
            <div className="mt-10 flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/12 bg-white/[0.025] px-6 py-14 text-center">
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ duration: 2.4, repeat: Infinity, ease: "linear" }}
                className="text-white/40"
              >
                <TimeFill size={28} />
              </motion.div>
              <p className="m-0 mt-4 text-[13px] text-white/50">
                {t("recap.experience.listening_age_loading")}
              </p>
            </div>
          )}

          {listeningAge.status === "unavailable" && (
            <div className="mt-10 flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/12 bg-white/[0.025] px-6 py-12 text-center">
              <TimeFill size={28} className="text-white/25" />
              <p className="m-0 mt-3 text-[14px] font-semibold text-white/70">
                {t("recap.experience.listening_age_unavailable")}
              </p>
              <p className="m-0 mt-2 max-w-[420px] text-[12px] leading-relaxed text-white/45">
                {t("recap.experience.listening_age_unavailable_body")}
              </p>
            </div>
          )}

          {result && (
            <>
              <div className="mt-6 flex flex-col items-start gap-5 sm:flex-row sm:items-end">
                <motion.div
                  initial={{ scale: 0.7, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 180, damping: 16 }}
                  className="flex items-end gap-2"
                >
                  <span className="text-[96px] font-black leading-[0.8] tracking-[-0.06em] text-white md:text-[132px]">
                    {result.age}
                  </span>
                  <span className="mb-3 text-[14px] text-white/50">
                    {t("recap.experience.listening_age_years")}
                  </span>
                </motion.div>
                <div className="max-w-[420px] pb-1">
                  <p className="m-0 text-[14px] leading-relaxed text-white/70">
                    {t("recap.experience.listening_age_body", {
                      age: result.age,
                    })}
                  </p>
                  <p className="m-0 mt-2 text-[12px] text-white/45">
                    {t("recap.experience.listening_age_era", {
                      start: result.eraStart,
                      end: result.eraEnd,
                    })}
                  </p>
                </div>
              </div>

              <div className="mt-8 rounded-2xl border border-white/8 bg-white/[0.03] p-4">
                <div className="flex h-[128px] items-end gap-2">
                  {decadeList.map((entry) => {
                    const active = activeDecade?.decade === entry.decade;
                    return (
                      <button
                        key={entry.decade}
                        type="button"
                        onClick={() => setSelectedDecade(entry.decade)}
                        aria-pressed={active}
                        className="group flex flex-1 flex-col items-center gap-2 rounded-lg py-1 outline-none transition hover:bg-white/[0.04]"
                      >
                        <div className="flex h-[92px] w-full items-end">
                          <motion.div
                            initial={{ height: 0 }}
                            animate={{
                              height: `${Math.max(
                                6,
                                (entry.share / maxDecadeShare) * 100,
                              )}%`,
                            }}
                            transition={{
                              duration: 0.6,
                              ease: [0.16, 1, 0.3, 1],
                            }}
                            className="w-full rounded-t-[5px]"
                            style={{
                              background: active
                                ? `linear-gradient(180deg, ${palette[0]}, ${palette[2]})`
                                : "rgba(255,255,255,0.14)",
                              boxShadow: active
                                ? `0 0 22px ${palette[0]}55`
                                : undefined,
                            }}
                          />
                        </div>
                        <span
                          className={`text-[9px] uppercase tracking-wide transition ${
                            active
                              ? "text-white/80"
                              : "text-white/30 group-hover:text-white/55"
                          }`}
                        >
                          {t("recap.experience.decade_label", {
                            decade: entry.decade,
                          })}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {activeDecade && (
                  <p className="m-0 mt-3 text-center text-[12px] text-white/55">
                    {t("recap.experience.listening_age_decade_share", {
                      decade: t("recap.experience.decade_label", {
                        decade: activeDecade.decade,
                      }),
                      percent: Math.round(activeDecade.share * 100),
                    })}
                  </p>
                )}
              </div>

              <p className="m-0 mt-4 text-[11px] text-white/35">
                {t("recap.experience.listening_age_basis", {
                  count: result.trackCount,
                  percent: Math.round(result.coverage * 100),
                })}
              </p>
            </>
          )}
        </div>
      );
    }

    return (
      <div className="flex w-full flex-col items-center text-center">
        <p className="m-0 text-[11px] font-bold uppercase tracking-[0.2em] text-white/45">
          {t("recap.experience.chapter_share")}
        </p>
        <h2 className="m-0 mt-2 text-[26px] font-semibold tracking-tight text-white md:text-[34px]">
          {t("recap.experience.share_title")}
        </h2>
        <p className="mt-2 max-w-[520px] text-[13px] leading-relaxed text-white/55">
          {mode === "archive"
            ? t("recap.experience.share_archive_note")
            : t("recap.experience.share_body")}
        </p>

        <div className="mt-5 flex w-full max-w-[560px] flex-col gap-3">
          <div>
            <p className="m-0 text-[10px] font-bold uppercase tracking-[0.18em] text-white/40">
              {t("recap.experience.card_design")}
            </p>
            <div className="mt-1.5 flex flex-wrap justify-center gap-1.5">
              {RECAP_CARD_DESIGNS.map((design) => {
                const active = cardPrefs.design === design;
                return (
                  <button
                    key={design}
                    type="button"
                    onClick={() => setCardPrefs({ design })}
                    aria-pressed={active}
                    className={`h-[32px] rounded-full px-3.5 text-[11px] font-semibold transition ${
                      active
                        ? "bg-white text-black"
                        : "border border-white/15 bg-white/[0.05] text-white/65 hover:bg-white/10"
                    }`}
                  >
                    {t(`recap.card.design_${design}`)}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <p className="m-0 text-[10px] font-bold uppercase tracking-[0.18em] text-white/40">
              {t("recap.experience.card_unit")}
            </p>
            <div className="mt-1.5 flex flex-wrap justify-center gap-1.5">
              {RECAP_CARD_UNITS.map((unit) => {
                const active = cardPrefs.unit === unit;
                return (
                  <button
                    key={unit}
                    type="button"
                    onClick={() => setCardPrefs({ unit })}
                    aria-pressed={active}
                    className={`h-[32px] rounded-full px-3.5 text-[11px] font-semibold transition ${
                      active
                        ? "bg-white text-black"
                        : "border border-white/15 bg-white/[0.05] text-white/65 hover:bg-white/10"
                    }`}
                  >
                    {t(`recap.card.unit_${unit}`)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-6 flex w-full flex-col items-center gap-6 lg:flex-row lg:items-center lg:justify-center">
          <SharePreview
            snapshot={snapshot}
            options={cardOptions}
            label={t("recap.experience.share_title")}
          />
          <div className="flex w-full max-w-[300px] flex-col gap-2">
            {playlistCount > 0 && (
              <button
                type="button"
                disabled={busyPlaylist}
                onClick={() => void handleSavePlaylist()}
                className="inline-flex h-[42px] items-center justify-center gap-2 rounded-full bg-white px-5 text-[12px] font-semibold text-black transition hover:opacity-90 disabled:opacity-50"
              >
                {savedPlaylistId ? (
                  <SparklesFill size={15} />
                ) : (
                  <PlaylistLine size={15} />
                )}
                {savedPlaylistId
                  ? t("recap.experience.playlist_open")
                  : busyPlaylist
                    ? t("recap.experience.playlist_saving")
                    : t("recap.experience.save_playlist", {
                        count: playlistCount,
                      })}
              </button>
            )}
            <button
              type="button"
              disabled={busyShare}
              onClick={() => void handleDownload()}
              className={`inline-flex h-[42px] items-center justify-center gap-2 rounded-full px-5 text-[12px] font-semibold transition hover:opacity-90 disabled:opacity-50 ${
                playlistCount > 0
                  ? "border border-white/15 bg-white/[0.06] text-white"
                  : "bg-white text-black"
              }`}
            >
              <DownloadLine size={15} />
              {t("recap.experience.download_card")}
            </button>
            <button
              type="button"
              disabled={busyShare}
              onClick={() => void handleCopyCard()}
              className="inline-flex h-[42px] items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-5 text-[12px] font-semibold text-white transition hover:bg-white/10 disabled:opacity-50"
            >
              <CopyLine size={15} />
              {t("recap.experience.copy_card")}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyCaption()}
              className="inline-flex h-[42px] items-center justify-center gap-2 rounded-full border border-white/15 bg-transparent px-5 text-[12px] font-semibold text-white/80 transition hover:bg-white/[0.06]"
            >
              <CopyLine size={15} />
              {t("recap.experience.copy_caption")}
            </button>
            <button
              type="button"
              onClick={replay}
              className="inline-flex h-[42px] items-center justify-center gap-2 rounded-full border border-white/15 bg-transparent px-5 text-[12px] font-semibold text-white/80 transition hover:bg-white/[0.06]"
            >
              <Refresh1Line size={15} />
              {t("recap.experience.replay")}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-[42px] items-center justify-center gap-2 rounded-full border border-white/15 bg-transparent px-5 text-[12px] font-semibold text-white/80 transition hover:bg-white/[0.06]"
            >
              <ArrowLeftLine size={15} />
              {t("recap.experience.back_home")}
            </button>
          </div>
        </div>
      </div>
    );
  })();

  if (typeof document === "undefined") return null;
  // Render inside the transformed app window so the recap covers the whole
  // window while the native window controls (z-index 80) stay clickable.
  const portalTarget =
    document.querySelector(".wavo-window") ?? document.body;

  return createPortal(
    <div
      data-theme="dark"
      data-recap-experience="true"
      className="fixed inset-0 z-[75] overflow-y-auto bg-[#05040a] text-white"
    >
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {snapshot.artworkUrls.slice(0, 4).map((cover, index) => (
          <div
            key={`${cover}-${index}`}
            className="absolute overflow-hidden rounded-[40px] opacity-[0.16] blur-3xl"
            style={{
              width: "42vw",
              height: "42vw",
              left: `${(index % 2) * 58 - 8}%`,
              top: `${Math.floor(index / 2) * 48 - 10}%`,
              transform: `rotate(${index * 8 - 12}deg) scale(1.2)`,
            }}
          >
            <CoverImage src={cover} alt="" fill sizes="42vw" className="object-cover" />
          </div>
        ))}
        <div
          className="absolute inset-0"
          style={{
            background: `radial-gradient(120% 100% at 12% 0%, ${palette[0]}44, transparent 58%), radial-gradient(100% 100% at 90% 100%, ${palette[2]}3d, transparent 62%), linear-gradient(180deg, rgba(5,4,10,0.4), #05040a 68%)`,
          }}
        />
        <motion.div
          className="absolute left-[8%] top-[12%] h-[300px] w-[300px] rounded-full blur-3xl"
          style={{ background: palette[0], opacity: 0.18 }}
          animate={{ x: [0, 30, 0], y: [0, 20, 0] }}
          transition={{ duration: 14, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.div
          className="absolute bottom-[4%] right-[6%] h-[340px] w-[340px] rounded-full blur-3xl"
          style={{ background: palette[2], opacity: 0.16 }}
          animate={{ x: [0, -24, 0], y: [0, -18, 0] }}
          transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
        />
      </div>

      <div className="relative z-10 flex min-h-full flex-col">
        <header className="flex items-center justify-between gap-3 px-4 pb-2 pt-5 md:px-8 md:pt-6">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-white/80 transition hover:bg-white/10"
            aria-label={t("recap.experience.close")}
          >
            <CloseLine size={17} />
          </button>
          <div className="flex min-w-0 flex-col items-center">
            <span className="text-[10px] font-bold uppercase tracking-[0.24em] text-white/50">
              {t("recap.brand")}
            </span>
            <span className="text-[12px] font-semibold text-white/85">
              {year} {mode === "archive" ? `· ${t("recap.experience.archive")}` : ""}
            </span>
            {soundEnabled && currentTrack && (
              <span className="max-w-[200px] truncate text-[10px] text-white/40 md:max-w-[320px]">
                {t("recap.experience.now_playing")} · {currentTrack.title}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {available && index < total - 1 && (
              <button
                type="button"
                onClick={() => setSoundEnabled(!soundEnabled)}
                aria-pressed={soundEnabled}
                aria-label={t(
                  soundEnabled
                    ? "recap.experience.sound_off"
                    : "recap.experience.sound_on",
                )}
                title={t(
                  soundEnabled
                    ? "recap.experience.sound_off"
                    : "recap.experience.sound_on",
                )}
                className={`inline-flex h-[38px] w-[38px] items-center justify-center rounded-full border border-white/12 bg-white/[0.06] transition hover:bg-white/10 ${
                  soundEnabled ? "text-white/85" : "text-white/40"
                }`}
              >
                {soundEnabled ? (
                  <VolumeLoud size={16} weight="Bold" />
                ) : (
                  <VolumeCross size={16} />
                )}
              </button>
            )}
            <div className="flex h-[38px] min-w-[38px] items-center justify-center rounded-full border border-white/12 bg-white/[0.06] px-3 text-[11px] font-semibold text-white/70">
              {index + 1}/{total}
            </div>
          </div>
        </header>

        <div className="mx-4 h-[3px] overflow-hidden rounded-full bg-white/10 md:mx-8">
          <motion.div
            className="h-full rounded-full"
            style={{
              background: `linear-gradient(90deg, ${palette[0]}, ${palette[1]}, ${palette[2]})`,
            }}
            animate={{ width: `${((index + 1) / total) * 100}%` }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          />
        </div>

        <main className="flex flex-1 items-center justify-center px-4 py-8 md:px-10">
          <div className="w-full max-w-[980px]">
            <AnimatePresence mode="wait">
              <motion.div
                key={index}
                initial={{ opacity: 0, y: 26 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -22 }}
                transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.12}
                dragSnapToOrigin
                onDragEnd={(_, info) => {
                  const swipe = info.offset.x + info.velocity.x * 0.12;
                  if (swipe < -80) {
                    if (index < total - 1) goTo(index + 1);
                    else finish();
                  } else if (swipe > 80) {
                    goTo(index - 1);
                  }
                }}
                className="flex min-h-[420px] items-center justify-center"
              >
                {chapter}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        <footer className="sticky bottom-0 z-20 flex items-center justify-between gap-3 border-t border-white/8 bg-[#05040a]/80 px-4 py-3 backdrop-blur-xl md:px-8">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => goTo(index - 1)}
            className="inline-flex h-[40px] items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-4 text-[11px] font-semibold text-white/70 transition hover:bg-white/[0.08] disabled:pointer-events-none disabled:opacity-30"
          >
            <ArrowLeftLine size={14} />
            {t("recap.experience.back")}
          </button>

          <div className="hidden items-center gap-1.5 sm:flex">
            {Array.from({ length: total }, (_, dot) => (
              <button
                key={dot}
                type="button"
                onClick={() => goTo(dot)}
                aria-label={`${t("recap.experience.chapter")} ${dot + 1}`}
                className={`h-1.5 rounded-full transition-all ${
                  dot === index
                    ? "w-6 bg-white"
                    : "w-1.5 bg-white/25 hover:bg-white/50"
                }`}
              />
            ))}
          </div>

          {index < total - 1 ? (
            <button
              type="button"
              onClick={() => goTo(index + 1)}
              className="inline-flex h-[40px] items-center gap-2 rounded-full bg-white px-5 text-[11px] font-semibold text-black transition hover:opacity-90"
            >
              {index === 0 ? (
                <>
                  <PlayFill size={14} />
                  {t("recap.experience.start")}
                </>
              ) : (
                <>
                  {t("recap.experience.next")}
                  <ArrowLeftLine size={14} className="rotate-180" />
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={finish}
              className="inline-flex h-[40px] items-center gap-2 rounded-full bg-white px-5 text-[11px] font-semibold text-black transition hover:opacity-90"
            >
              <SparklesFill size={14} />
              {t("recap.experience.finish")}
            </button>
          )}
        </footer>
      </div>
    </div>,
    portalTarget,
  );
}

function EmptyChapter({ text }: { text: string }) {
  return (
    <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/12 bg-white/[0.025] px-6 py-12 text-center">
      <TimeFill size={28} className="text-white/25" />
      <p className="m-0 mt-3 max-w-[360px] text-[13px] leading-relaxed text-white/45">
        {text}
      </p>
    </div>
  );
}
