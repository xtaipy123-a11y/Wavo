import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeftLine,
  Music2Fill,
  PlayFill,
  SparklesFill,
  TimeFill,
  User3Fill,
} from "@mingcute/react";
import { LuListPlus, LuShuffle } from "react-icons/lu";
import { useToast } from "@/shared/ui";
import CoverImage from "@/features/covers/ui/CoverImage";
import SongCardWithMenu from "@/features/player/ui/SongCardWithMenu";
import { OfflineDownloadButton } from "@/features/downloads/OfflineDownloadButton";
import { playerEngine } from "@/features/player";
import { useTranslation } from "@/languages";
import { usePlaylist } from "@/features/library/hooks";
import {
  DEFAULT_RECAP_PLAYLIST_PALETTE,
  getRecapPlaylistMeta,
  type RecapPlaylistPalette,
} from "../recapPlaylistRegistry";

function parseYear(value: string | null): number | null {
  if (!value) return null;
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  return year;
}

function isCssColor(value: string | undefined): value is string {
  if (!value) return false;
  if (typeof CSS === "undefined" || typeof CSS.supports !== "function") {
    return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value);
  }
  try {
    return CSS.supports("color", value);
  } catch {
    return false;
  }
}

function resolvePalette(
  palette: RecapPlaylistPalette | undefined,
): RecapPlaylistPalette {
  const fallback = DEFAULT_RECAP_PLAYLIST_PALETTE;
  return [
    isCssColor(palette?.[0]) ? palette[0] : fallback[0],
    isCssColor(palette?.[1]) ? palette[1] : fallback[1],
    isCssColor(palette?.[2]) ? palette[2] : fallback[2],
  ];
}

function formatTotalDuration(
  ms: number,
  t: (key: string, values?: Record<string, string | number>) => string,
): string | null {
  if (!Number.isFinite(ms) || ms < 60_000) return null;
  const totalMinutes = Math.round(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return `${hours} ${t("playlist.hr")} ${minutes} ${t("playlist.min")}`;
  }
  return `${totalMinutes} ${t("playlist.min")}`;
}

function MissingState({
  title,
  body,
  action,
  onAction,
}: {
  title: string;
  body: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="flex min-h-full items-center justify-center px-6 py-16">
      <div className="w-full max-w-[440px] rounded-[26px] border border-border-primary/60 bg-bg-panel p-8 text-center dark:border-transparent dark:bg-white/[0.035]">
        <div className="mx-auto flex h-[64px] w-[64px] items-center justify-center rounded-full bg-gradient-to-br from-[#ff2d6f] via-[#8b5cf6] to-[#22d3ee] text-white shadow-[0_18px_50px_-18px_rgba(139,92,246,0.9)]">
          <SparklesFill size={26} />
        </div>
        <h1 className="mt-5 text-[22px] font-bold tracking-tight text-text-primary">
          {title}
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-text-secondary">
          {body}
        </p>
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex h-[38px] items-center justify-center gap-2 rounded-full bg-btn-primary-bg px-5 text-[13px] font-semibold text-btn-primary-text transition hover:opacity-90"
        >
          <ArrowLeftLine size={15} />
          {action}
        </button>
      </div>
    </div>
  );
}

export default function RecapPlaylistPage() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const id = searchParams.get("id");
  const requestedYear = parseYear(searchParams.get("year"));
  const { data, isLoading, error } = usePlaylist(id);

  const meta = useMemo(
    () => (id ? getRecapPlaylistMeta(id, data?.title) : null),
    [id, data?.title],
  );
  const year = requestedYear ?? meta?.year ?? new Date().getFullYear();
  const palette = resolvePalette(meta?.palette);
  const [accentFrom, accentVia, accentTo] = palette;

  const tracks = data?.tracks ?? [];
  const coverUrl = data?.coverUrl || tracks[0]?.coverUrl || "";
  const context = `recap:${id ?? year}`;
  const totalDurationMs = tracks.reduce(
    (sum, track) => sum + (track.durationMs || 0),
    0,
  );
  const durationLabel = formatTotalDuration(totalDurationMs, t);

  const openRecap = () => navigate(`/recap?year=${year}`);
  const openLibrary = () => navigate("/library?tab=playlists");

  const playFrom = (index: number) => {
    const track = tracks[index];
    if (!track) return;
    playerEngine.playTrack(track, tracks, context, coverUrl);
  };

  const handlePlayAll = () => {
    if (!tracks.length) return;
    playerEngine.clearQueue();
    playerEngine.playTrack(tracks[0], tracks, context, coverUrl);
  };

  const handleShuffle = () => {
    if (!tracks.length) return;
    playerEngine.clearQueue();
    void playerEngine.playShuffled(tracks, context, coverUrl);
  };

  const handleAddToQueue = () => {
    if (!tracks.length) return;
    for (const track of tracks) playerEngine.addToQueue(track);
    toast(t("recap.playlist_page.added_to_queue"), "info", {
      description: data?.title,
    });
  };

  if (!id) {
    return (
      <MissingState
        title={t("recap.playlist_page.missing_title")}
        body={t("recap.playlist_page.missing_body")}
        action={t("recap.playlist_page.back")}
        onAction={openLibrary}
      />
    );
  }

  if (isLoading && !data) {
    return (
      <div className="flex min-h-full items-center justify-center px-6 py-16">
        <div className="flex flex-col items-center gap-4">
          <div className="relative flex h-[64px] w-[64px] items-center justify-center rounded-full border border-border-alpha-14">
            <motion.span
              className="absolute inset-0 rounded-full border border-dashed border-text-tertiary/40"
              animate={{ rotate: 360 }}
              transition={{ duration: 4, repeat: Infinity, ease: "linear" }}
            />
            <SparklesFill size={22} className="text-text-secondary" />
          </div>
          <p className="text-[13px] text-text-secondary">
            {t("recap.playlist_page.loading")}
          </p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <MissingState
        title={t("recap.playlist_page.missing_title")}
        body={t("recap.playlist_page.missing_body")}
        action={t("recap.playlist_page.back")}
        onAction={openLibrary}
      />
    );
  }

  return (
    <div className="relative min-h-full overflow-hidden px-4 pb-16 pt-5 md:px-8 md:pt-7">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[520px] overflow-hidden"
        aria-hidden="true"
      >
        <div
          className="absolute -left-24 -top-28 h-[340px] w-[340px] rounded-full opacity-40 blur-[130px]"
          style={{ background: accentFrom }}
        />
        <div
          className="absolute left-1/3 -top-40 h-[380px] w-[380px] rounded-full opacity-30 blur-[150px]"
          style={{ background: accentVia }}
        />
        <div
          className="absolute -right-16 -top-24 h-[320px] w-[320px] rounded-full opacity-30 blur-[130px]"
          style={{ background: accentTo }}
        />
      </div>

      <div className="relative mx-auto max-w-[1100px]">
        <button
          type="button"
          onClick={openLibrary}
          className="inline-flex items-center gap-2 rounded-full border border-border-alpha-14 bg-bg-panel/60 px-3 py-1.5 text-[12px] font-medium text-text-secondary backdrop-blur transition hover:bg-border-alpha-14 hover:text-text-primary"
        >
          <ArrowLeftLine size={14} />
          {t("recap.playlist_page.back")}
        </button>

        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="relative mt-4 overflow-hidden rounded-[30px] border border-white/10 bg-[#08060f] text-white shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)]"
        >
          <div
            className="pointer-events-none absolute inset-0 opacity-70"
            aria-hidden="true"
            style={{
              background: `radial-gradient(120% 120% at 0% 0%, ${accentFrom}66 0%, transparent 55%), radial-gradient(100% 100% at 100% 0%, ${accentTo}55 0%, transparent 50%), radial-gradient(90% 90% at 50% 120%, ${accentVia}55 0%, transparent 55%)`,
            }}
          />
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.07]"
            aria-hidden="true"
            style={{
              backgroundImage:
                "radial-gradient(circle at 1px 1px, white 1px, transparent 0)",
              backgroundSize: "22px 22px",
            }}
          />

          <div className="relative grid gap-6 p-5 sm:grid-cols-[190px_1fr] sm:items-end md:gap-8 md:p-9">
            <div className="relative mx-auto aspect-square w-full max-w-[190px] overflow-hidden rounded-[24px] border border-white/15 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)] sm:mx-0">
              {coverUrl ? (
                <CoverImage
                  src={coverUrl}
                  alt={data.title}
                  fill
                  sizes="(max-width: 640px) 60vw, 190px"
                  className="object-cover"
                  unoptimized
                />
              ) : (
                <div
                  className="flex h-full w-full items-center justify-center"
                  style={{
                    background: `linear-gradient(135deg, ${accentFrom}, ${accentVia} 50%, ${accentTo})`,
                  }}
                >
                  <SparklesFill size={42} className="text-white/85" />
                </div>
              )}
              <span className="absolute inset-x-2 bottom-2 inline-flex items-center justify-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.18em] text-white/90 backdrop-blur-md">
                <SparklesFill size={10} />
                {t("recap.playlist_page.eyebrow")}
              </span>
            </div>

            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-white/70">
                <SparklesFill size={11} />
                {t("recap.playlist_page.eyebrow")} · {year}
              </span>
              <h1 className="mt-3 text-[26px] font-bold leading-[1.05] tracking-tight text-white md:text-[36px]">
                {data.title}
              </h1>
              <p className="mt-2 max-w-[620px] text-[13px] leading-relaxed text-white/65">
                {data.description ||
                  t("recap.playlist_page.subtitle", { year })}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px] font-medium text-white/70">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1">
                  <Music2Fill size={12} />
                  {t("recap.playlist_page.track_count", {
                    count: tracks.length,
                  })}
                </span>
                {durationLabel && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1">
                    <TimeFill size={12} />
                    {durationLabel}
                  </span>
                )}
                {tracks[0]?.artists && (
                  <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1">
                    <User3Fill size={12} />
                    <span className="truncate">{tracks[0].artists}</span>
                  </span>
                )}
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePlayAll}
                  disabled={tracks.length === 0}
                  className="inline-flex h-[40px] items-center justify-center gap-2 rounded-full bg-white px-5 text-[13px] font-semibold text-black transition hover:bg-white/90 disabled:pointer-events-none disabled:opacity-50"
                >
                  <PlayFill size={16} />
                  {t("recap.playlist_page.play_all")}
                </button>
                <button
                  type="button"
                  onClick={handleShuffle}
                  disabled={tracks.length === 0}
                  className="inline-flex h-[40px] items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 text-[13px] font-semibold text-white transition hover:bg-white/10 disabled:pointer-events-none disabled:opacity-50"
                >
                  <LuShuffle size={15} />
                  {t("recap.playlist_page.shuffle")}
                </button>
                <button
                  type="button"
                  onClick={handleAddToQueue}
                  disabled={tracks.length === 0}
                  title={t("recap.playlist_page.add_to_queue")}
                  aria-label={t("recap.playlist_page.add_to_queue")}
                  className="inline-flex h-[40px] w-[40px] items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-white transition hover:bg-white/10 disabled:pointer-events-none disabled:opacity-50"
                >
                  <LuListPlus size={16} />
                </button>
                <button
                  type="button"
                  onClick={openRecap}
                  className="inline-flex h-[40px] items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 text-[13px] font-semibold text-white transition hover:bg-white/10"
                >
                  <SparklesFill size={14} />
                  {t("recap.playlist_page.open_recap")}
                </button>
              </div>
            </div>
          </div>
        </motion.section>

        <section className="mt-8">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="m-0 text-[15px] font-semibold tracking-tight text-text-primary">
              {t("recap.playlist_page.tracklist")}
              <span className="ml-2 text-[12px] font-normal text-text-tertiary">
                {t("recap.playlist_page.track_count", { count: tracks.length })}
              </span>
            </h2>
            <OfflineDownloadButton tracks={tracks} compact />
          </div>

          <div className="rounded-[20px] border border-border-alpha-10 bg-bg-panel/50 p-1.5 dark:border-white/[0.06] dark:bg-white/[0.02]">
            {tracks.map((track, index) => (
              <SongCardWithMenu
                key={track.playlistItemId ?? track.id}
                id={track.id}
                title={track.title}
                artists={track.artists}
                artistId={track.artistId}
                artistList={track.artistList}
                coverUrl={track.coverUrl || coverUrl}
                playlistId={id}
                playlistItemId={track.playlistItemId}
                playlistTitle={data.title}
                trackNumber={index + 1}
                durationMs={track.durationMs}
                explicit={track.explicit}
                onPlay={() => playFrom(index)}
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
