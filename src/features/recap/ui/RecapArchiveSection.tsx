import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { SparklesFill, TimeFill } from "@mingcute/react";
import ScrollableRow from "@/shared/ui/ScrollableRow";
import CoverImage from "@/features/covers/ui/CoverImage";
import { useTranslation } from "@/languages";
import type { RecapSnapshot } from "../recapData";
import { useRecapArchive } from "../useRecapArchive";
import { useRecapSeason } from "../useRecapSeason";

function formatMinutes(minutes: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
    Math.round(minutes),
  );
}

function ArchiveCard({ snapshot }: { snapshot: RecapSnapshot }) {
  const navigate = useNavigate();
  const { t, locale } = useTranslation();
  const covers = snapshot.artworkUrls.slice(0, 4);
  return (
    <motion.button
      type="button"
      onClick={() => navigate(`/recap?year=${snapshot.year}`)}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.985 }}
      className="group relative flex w-[248px] shrink-0 cursor-pointer flex-col overflow-hidden rounded-[22px] border border-white/10 bg-[#08060f] text-left outline-none transition-shadow duration-300 hover:shadow-[0_20px_50px_-20px_rgba(0,0,0,0.65)] focus-visible:ring-2 focus-visible:ring-white/70"
      style={{
        background: `radial-gradient(120% 120% at 8% 0%, ${snapshot.shareCard.palette[0]}55, transparent 58%), radial-gradient(100% 120% at 90% 100%, ${snapshot.shareCard.palette[2]}44, transparent 60%), #08060f`,
      }}
      aria-label={`Wavo Recap ${snapshot.year}`}
    >
      <div className="relative h-[132px] w-full overflow-hidden">
        <div className="absolute inset-0 flex items-end justify-center gap-1.5 px-4 pb-3">
          {covers.length > 0 ? (
            covers.map((cover, index) => (
              <div
                key={`${cover}-${index}`}
                className="relative h-[84px] w-[64px] overflow-hidden rounded-[9px] border border-white/15 shadow-[0_10px_24px_rgba(0,0,0,0.35)]"
                style={{ transform: `rotate(${(index - 1.5) * 4}deg)` }}
              >
                <CoverImage src={cover} alt="" fill sizes="64px" className="object-cover" />
              </div>
            ))
          ) : (
            <div className="flex h-full w-full items-center justify-center text-white/30">
              <SparklesFill size={32} />
            </div>
          )}
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-[#08060f] via-transparent to-transparent" />
        <span className="absolute left-3 top-3 rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-white/70 backdrop-blur-md">
          {t("recap.archive.badge")}
        </span>
      </div>

      <div className="flex flex-col gap-1 px-4 pb-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[28px] font-black leading-none tracking-tight text-white">
            {snapshot.year}
          </span>
          <span className="truncate text-[11px] font-medium text-white/55">
            {snapshot.personality.title}
          </span>
        </div>
        <p className="m-0 line-clamp-1 text-[11px] text-white/55">
          {formatMinutes(snapshot.stats.minutes, locale)}{" "}
          {t("recap.experience.minutes_short")} ·{" "}
          {formatMinutes(snapshot.stats.plays, locale)}{" "}
          {t("recap.experience.plays_short")}
        </p>
        <p className="m-0 line-clamp-1 text-[11px] text-white/70">
          {snapshot.stats.topArtists[0]?.name ?? "—"}
        </p>
      </div>
    </motion.button>
  );
}

export default function RecapArchiveSection() {
  const { t } = useTranslation();
  const { season } = useRecapSeason();
  const { snapshots, loading } = useRecapArchive();

  const pastSnapshots = useMemo(
    () =>
      snapshots.filter(
        (snapshot) => !(season.isActive && snapshot.year === season.reportingYear),
      ),
    [snapshots, season.isActive, season.reportingYear],
  );

  if (loading && snapshots.length === 0) return null;
  if (pastSnapshots.length === 0) return null;

  return (
    <section className="mt-[26px]" aria-label={t("recap.archive.title")}>
      <div className="flex items-center justify-between px-8">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2.5">
            <TimeFill className="h-5 w-5 text-rose-400" />
            <h2
              className="m-0 text-[21px] font-semibold leading-tight tracking-tight text-text-primary"
              style={{ fontFamily: "var(--font-inter), sans-serif" }}
            >
              {t("recap.archive.title")}
            </h2>
          </div>
          <p className="m-0 mt-0.5 text-[13px] font-normal text-text-tertiary">
            {t("recap.archive.subtitle")}
          </p>
        </div>
      </div>

      <ScrollableRow className="mt-[12px] flex gap-[14px] overflow-x-auto px-8 pb-[2px]">
        {pastSnapshots.map((snapshot) => (
          <ArchiveCard key={snapshot.year} snapshot={snapshot} />
        ))}
      </ScrollableRow>
    </section>
  );
}
