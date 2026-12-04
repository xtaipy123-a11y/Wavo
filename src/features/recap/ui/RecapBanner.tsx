import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  AlbumFill,
  Music2Fill,
  PlayFill,
  SparklesFill,
  TimeFill,
  User3Fill,
} from "@mingcute/react";
import { useTranslation } from "@/languages";
import { getZonedDateKey } from "@/shared/utils/timezone";
import CoverImage from "@/features/covers/ui/CoverImage";
import { getLocalRecapSnapshot, loadRecapForYear } from "../recapData";
import { useRecapSeason } from "../useRecapSeason";
import { useBannerPalette, type BannerPalette } from "../bannerPalette";
import type { RecapSeason } from "../season";

export type RecapArtwork = {
  /** Song / track artwork from listening history. */
  trackCovers?: string[];
  /** Album artwork from listening history. */
  albumCovers?: string[];
  /** Singer profile pictures. */
  artistImages?: string[];
};

interface RecapBannerProps {
  /** Real artwork from listening history plus discovery fallbacks. */
  artwork?: RecapArtwork;
  className?: string;
}

function withYear(text: string, year: number): string {
  return text.replaceAll("{year}", String(year));
}

function formatMinutes(minutes: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
    Math.round(minutes),
  );
}

type CollageItem = { url: string; kind: "track" | "album" | "artist" };

function CoverCollage({
  items,
  accent,
  mobile = false,
}: {
  items: CollageItem[];
  accent: BannerPalette;
  mobile?: boolean;
}) {
  const positions = mobile
    ? [
        "left-0 top-1 rotate-[-8deg]",
        "left-[22%] top-0 rotate-[4deg]",
        "left-[44%] top-2 rotate-[10deg]",
        "left-[66%] top-0 rotate-[-5deg]",
      ]
    : [
        "left-0 top-0 rotate-[-9deg]",
        "left-[26%] top-[10%] rotate-[4deg]",
        "left-[52%] top-0 rotate-[11deg]",
        "left-[8%] top-[47%] rotate-[7deg]",
        "left-[38%] top-[50%] rotate-[-5deg]",
        "left-[67%] top-[44%] rotate-[13deg]",
      ];

  return (
    <div
      className={
        mobile
          ? "relative h-[112px] w-[260px] shrink-0"
          : "relative h-[238px] w-[336px] shrink-0"
      }
      aria-hidden="true"
    >
      {positions.map((position, index) => {
        const item = items[index];
        const cover = item?.url;
        return (
          <motion.div
            key={`${position}-${index}`}
            className={`absolute ${position} overflow-hidden rounded-[16px] border border-white/15 shadow-[0_18px_50px_rgba(0,0,0,0.45)] ${
              mobile ? "h-[76px] w-[76px]" : "h-[112px] w-[112px]"
            }`}
            animate={{ y: [0, index % 2 === 0 ? -7 : 6, 0] }}
            transition={{
              duration: 6 + index * 0.7,
              repeat: Infinity,
              ease: "easeInOut",
              delay: index * 0.35,
            }}
            style={{
              background: cover
                ? undefined
                : `linear-gradient(135deg, ${accent.from}, ${accent.via} 55%, ${accent.to})`,
            }}
          >
            {cover ? (
              <CoverImage
                src={cover}
                alt=""
                fill
                sizes={mobile ? "76px" : "112px"}
                className="object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-white/80">
                {index % 3 === 0 ? (
                  <Music2Fill size={mobile ? 26 : 36} />
                ) : index % 3 === 1 ? (
                  <AlbumFill size={mobile ? 26 : 36} />
                ) : (
                  <User3Fill size={mobile ? 24 : 34} />
                )}
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-white/10" />
          </motion.div>
        );
      })}
    </div>
  );
}

function CountdownBanner({ season }: { season: RecapSeason }) {
  const { t } = useTranslation();
  const days = season.daysUntilLaunch ?? 0;
  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="px-8 mt-[22px]"
      aria-label={t("recap.countdown.label")}
    >
      <div
        className="relative overflow-hidden rounded-[26px] border border-white/10 px-7 py-6 md:px-10"
        style={{
          background: `radial-gradient(120% 150% at 8% 10%, ${season.copy.accentFrom}55, transparent 58%), radial-gradient(100% 120% at 92% 90%, ${season.copy.accentTo}44, transparent 62%), #08060f`,
        }}
      >
        <div className="relative z-10 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/60">
              <SparklesFill size={14} className="text-white/80" />
              {t("recap.brand")} · {season.reportingYear}
            </div>
            <h2 className="m-0 text-[24px] font-semibold leading-tight tracking-tight text-white md:text-[32px]">
              {days <= 0
                ? t("recap.countdown.today", { year: season.reportingYear })
                : t("recap.countdown.headline", {
                    year: season.reportingYear,
                    days,
                  })}
            </h2>
            <p className="mt-1 text-[13px] text-white/60">
              {t("recap.countdown.subtitle")}
            </p>
          </div>
          <span className="inline-flex h-[42px] items-center gap-2 self-start rounded-full border border-white/15 bg-white/10 px-5 text-[12px] font-semibold uppercase tracking-[0.14em] text-white/80 backdrop-blur-md md:self-auto">
            <TimeFill size={15} />
            {new Intl.DateTimeFormat(undefined, {
              month: "short",
              day: "numeric",
              timeZone: season.timeZone,
            }).format(season.start)}
          </span>
        </div>
      </div>
    </motion.section>
  );
}

export default function RecapBanner({ artwork = {}, className = "" }: RecapBannerProps) {
  const navigate = useNavigate();
  const { t, locale } = useTranslation();
  const { season, loading } = useRecapSeason();
  const stored = getLocalRecapSnapshot(season.reportingYear);
  const [, setRevision] = useState(0);

  // Keep the active season's snapshot fresh at most once per local day. This
  // also guarantees that a complete January snapshot exists for the archive,
  // even if the listener never opens the full recap experience.
  useEffect(() => {
    if (loading || !season.canAccess) return;
    const existing = getLocalRecapSnapshot(season.reportingYear);
    const today = getZonedDateKey(new Date(), season.timeZone);
    if (
      existing &&
      existing.stats.plays > 0 &&
      getZonedDateKey(existing.generatedAt, season.timeZone) === today
    ) {
      return;
    }
    let alive = true;
    void loadRecapForYear(season.reportingYear, "live", {
      timeZone: season.timeZone,
      palette: {
        from: season.copy.accentFrom,
        via: season.copy.accentVia,
        to: season.copy.accentTo,
      },
    })
      .then(() => {
        if (alive) setRevision((value) => value + 1);
      })
      .catch(() => {
        /* The banner still works without a snapshot. */
      });
    return () => {
      alive = false;
    };
  }, [
    loading,
    season.canAccess,
    season.reportingYear,
    season.timeZone,
    season.copy.accentFrom,
    season.copy.accentVia,
    season.copy.accentTo,
  ]);

  const collageItems = useMemo(() => {
    const seen = new Set<string>();
    const pools: Record<CollageItem["kind"], string[]> = {
      track: [],
      album: [],
      artist: [],
    };
    const push = (kind: CollageItem["kind"], url?: string) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      pools[kind].push(url);
    };

    // Admin-selected artwork is featured as an album-style card.
    push("album", season.copy.artworkUrl);
    // Prefer the listener's own history.
    for (const url of artwork.trackCovers ?? []) push("track", url);
    for (const url of artwork.albumCovers ?? []) push("album", url);
    for (const url of artwork.artistImages ?? []) push("artist", url);
    // Snapshot artwork (top tracks/albums) fills any remaining slots.
    for (const url of stored?.artworkUrls ?? []) push("track", url);

    const result: CollageItem[] = [];
    const order: CollageItem["kind"][] = ["track", "album", "artist"];
    for (let round = 0; result.length < 6; round += 1) {
      let added = false;
      for (const kind of order) {
        const url = pools[kind][round];
        if (!url) continue;
        result.push({ url, kind });
        added = true;
        if (result.length >= 6) break;
      }
      if (!added) break;
    }
    return result;
  }, [artwork, season.copy.artworkUrl, stored]);

  // Pull the banner accents straight from the listener's real artwork so the
  // background shifts with their year in music instead of staying fixed.
  const artworkUrls = useMemo(
    () => collageItems.map((item) => item.url),
    [collageItems],
  );
  const fallbackPalette = useMemo(
    () => ({
      from: season.copy.accentFrom,
      via: season.copy.accentVia,
      to: season.copy.accentTo,
    }),
    [season.copy.accentFrom, season.copy.accentVia, season.copy.accentTo],
  );
  const palette = useBannerPalette(artworkUrls, fallbackPalette);

  if (loading) return null;
  if (season.phase === "before") {
    return season.showCountdown ? <CountdownBanner season={season} /> : null;
  }
  if (!season.canAccess) return null;

  const headline = withYear(season.copy.headline, season.reportingYear);
  const subtitle = withYear(season.copy.subtitle, season.reportingYear);
  const badge = withYear(season.copy.badgeLabel, season.reportingYear);
  const cta = withYear(season.copy.ctaLabel, season.reportingYear);
  const hasListening = Boolean(stored && stored.stats.plays > 0);
  const minutesLabel = hasListening
    ? `${formatMinutes(stored!.stats.minutes, locale)} ${t("recap.experience.minutes_short")}`
    : null;
  const artistLabel = hasListening ? stored?.stats.topArtists[0]?.name : undefined;

  return (
    <motion.section
      className={`px-8 mt-[22px] ${className}`}
      initial={{ opacity: 0, y: 22, scale: 0.995 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
      aria-label={`${headline} — ${cta}`}
    >
      <motion.button
        type="button"
        data-recap-banner="true"
        onClick={() => navigate("/recap")}
        whileHover={{ scale: 1.004 }}
        whileTap={{ scale: 0.994 }}
        className="group relative block w-full cursor-pointer overflow-hidden rounded-[28px] border border-white/10 text-left outline-none transition-shadow duration-300 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-bg-primary"
        style={{
          background: `linear-gradient(135deg, ${palette.from}2e, #07050f 46%, ${palette.to}33)`,
          boxShadow: `0 24px 80px -32px ${palette.via}88, inset 0 1px 0 rgba(255,255,255,0.08)`,
        }}
      >
        {/* Layered gradients derived from the listener's artwork */}
        <div
          className="pointer-events-none absolute inset-0"
          aria-hidden="true"
          style={{
            background: `radial-gradient(130% 140% at 4% 8%, ${palette.from}88, transparent 58%), radial-gradient(100% 120% at 78% 16%, ${palette.via}70, transparent 60%), radial-gradient(120% 150% at 92% 100%, ${palette.to}78, transparent 64%)`,
          }}
        />
        <motion.div
          className="pointer-events-none absolute -left-20 -top-28 h-[340px] w-[340px] rounded-full blur-3xl"
          style={{ background: palette.from, opacity: 0.34 }}
          animate={{ x: [0, 26, 0], y: [0, 18, 0], scale: [1, 1.12, 1] }}
          transition={{ duration: 11, repeat: Infinity, ease: "easeInOut" }}
          aria-hidden="true"
        />
        <motion.div
          className="pointer-events-none absolute -right-16 bottom-[-120px] h-[320px] w-[320px] rounded-full blur-3xl"
          style={{ background: palette.to, opacity: 0.3 }}
          animate={{ x: [0, -22, 0], y: [0, -14, 0], scale: [1, 1.08, 1] }}
          transition={{ duration: 13, repeat: Infinity, ease: "easeInOut" }}
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.16]"
          aria-hidden="true"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.16) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.16) 1px, transparent 1px)",
            backgroundSize: "56px 56px",
            maskImage:
              "radial-gradient(120% 100% at 20% 10%, black 10%, transparent 72%)",
            WebkitMaskImage:
              "radial-gradient(120% 100% at 20% 10%, black 10%, transparent 72%)",
          }}
        />

        <div className="relative z-10 flex min-h-[286px] flex-col justify-between gap-7 p-7 md:min-h-[304px] md:flex-row md:items-center md:p-10">
          <div className="flex max-w-[610px] flex-col">
            <div className="mb-4 flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-white/85 backdrop-blur-md">
                <SparklesFill size={12} />
                {t("recap.brand")}
              </span>
              <span className="inline-flex items-center rounded-full bg-white px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-black">
                {badge}
              </span>
            </div>

            <h2
              className="m-0 max-w-[590px] text-[30px] font-black uppercase leading-[0.96] tracking-[-0.045em] text-white sm:text-[38px] md:text-[52px]"
              style={{ fontFamily: "var(--font-inter), sans-serif" }}
            >
              {headline}
            </h2>
            <p className="mt-3 max-w-[460px] text-[14px] leading-relaxed text-white/68 md:text-[15px]">
              {subtitle}
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <span className="inline-flex h-[46px] items-center gap-2.5 rounded-full bg-white px-6 text-[12px] font-bold uppercase tracking-[0.12em] text-black shadow-[0_12px_30px_rgba(0,0,0,0.3)] transition-transform duration-200 group-hover:translate-x-1">
                <PlayFill size={15} />
                {cta}
                <span className="text-[15px] leading-none">→</span>
              </span>
              {(minutesLabel || artistLabel) && (
                <span className="text-[11px] font-medium text-white/55">
                  {minutesLabel}
                  {minutesLabel && artistLabel ? " · " : ""}
                  {artistLabel}
                </span>
              )}
            </div>
          </div>

          <div className="hidden md:block">
            <CoverCollage items={collageItems} accent={palette} />
          </div>
          <div className="md:hidden">
            <CoverCollage items={collageItems} accent={palette} mobile />
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between border-t border-white/10 px-7 py-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/45 md:px-10">
          <span>{t("recap.banner.footer")}</span>
          <span>{season.reportingYear}</span>
        </div>
      </motion.button>
    </motion.section>
  );
}
