import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeftLine, SparklesFill, TimeFill } from "@mingcute/react";
import Button from "@/shared/ui/Button";
import { useTranslation } from "@/languages";
import RecapArchiveSection from "./RecapArchiveSection";
import RecapExperience from "./RecapExperience";
import { loadRecapForYear, type RecapSnapshot } from "../recapData";
import { formatRecapDateRange } from "../season";
import { useRecapSeason } from "../useRecapSeason";

type PageState = "loading" | "ready" | "unavailable" | "error";

function parseYear(value: string | null): number | null {
  if (!value) return null;
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  return year;
}

export default function RecapPage() {
  const { t, locale } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { season, loading: seasonLoading } = useRecapSeason();
  const [state, setState] = useState<PageState>("loading");
  const [snapshot, setSnapshot] = useState<RecapSnapshot | null>(null);
  const [revision, setRevision] = useState(0);

  const requestedYear = parseYear(searchParams.get("year"));
  const activeYear = season.reportingYear;

  const mode = useMemo<"live" | "archive" | null>(() => {
    if (seasonLoading) return null;
    if (requestedYear !== null) {
      if (requestedYear > activeYear) return null;
      if (requestedYear === activeYear) {
        if (season.canAccess) return "live";
        if (season.phase === "ended") return "archive";
        return null;
      }
      return "archive";
    }
    return season.canAccess ? "live" : null;
  }, [activeYear, requestedYear, season.canAccess, season.phase, seasonLoading]);

  const year = requestedYear ?? (season.canAccess ? activeYear : null);

  useEffect(() => {
    if (seasonLoading) return;
    if (!year || !mode) {
      setSnapshot(null);
      setState("unavailable");
      return;
    }
    let alive = true;
    setState("loading");
    void loadRecapForYear(year, mode, {
      timeZone: season.timeZone,
      palette: {
        from: season.copy.accentFrom,
        via: season.copy.accentVia,
        to: season.copy.accentTo,
      },
    })
      .then((loaded) => {
        if (!alive) return;
        if (!loaded) {
          setSnapshot(null);
          setState("unavailable");
          return;
        }
        setSnapshot(loaded);
        setState("ready");
      })
      .catch(() => {
        if (alive) setState("error");
      });
    return () => {
      alive = false;
    };
  }, [
    mode,
    revision,
    season.copy.accentFrom,
    season.copy.accentTo,
    season.copy.accentVia,
    season.timeZone,
    seasonLoading,
    year,
  ]);

  if (state === "ready" && snapshot) {
    return (
      <RecapExperience
        snapshot={snapshot}
        mode={mode ?? "live"}
        onClose={() => navigate("/")}
      />
    );
  }

  if (state === "loading" || seasonLoading) {
    return (
      <div
        data-theme="dark"
        className="fixed inset-0 z-[75] flex flex-col items-center justify-center gap-5 bg-[#05040a] text-white"
      >
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 3.2, repeat: Infinity, ease: "linear" }}
          className="relative flex h-[72px] w-[72px] items-center justify-center rounded-full border border-white/15"
        >
          <span className="absolute inset-2 rounded-full border border-dashed border-white/20" />
          <SparklesFill size={26} className="text-white/80" />
        </motion.div>
        <div className="text-center">
          <p className="m-0 text-[10px] font-bold uppercase tracking-[0.24em] text-white/45">
            {t("recap.brand")}
          </p>
          <p className="m-0 mt-1 text-[14px] text-white/75">
            {t("recap.loading")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-bg-primary px-0 pb-12 pt-10">
      <div className="mx-auto max-w-[720px] px-8">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          className="overflow-hidden rounded-[26px] border border-border-primary/60 bg-bg-panel p-7 dark:border-transparent dark:bg-white/[0.035] md:p-9"
        >
          <span className="inline-flex items-center gap-1.5 rounded-full bg-border-alpha-14 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-text-secondary">
            <TimeFill size={12} />
            {t("recap.brand")} · {activeYear}
          </span>
          <h1 className="m-0 mt-4 text-[26px] font-bold tracking-tight text-text-primary md:text-[32px]">
            {state === "error"
              ? t("recap.unavailable.error_title")
              : season.phase === "before"
                ? t("recap.unavailable.before_title")
                : season.phase === "ended"
                  ? t("recap.unavailable.ended_title")
                  : t("recap.unavailable.hidden_title")}
          </h1>
          <p className="mt-2 max-w-[560px] text-[13px] leading-relaxed text-text-secondary">
            {state === "error"
              ? t("recap.unavailable.error_body")
              : season.phase === "before"
                ? t("recap.unavailable.before_body", { year: activeYear })
                : season.phase === "ended"
                  ? t("recap.unavailable.ended_body", {
                      start: new Intl.DateTimeFormat(locale, {
                        month: "long",
                        year: "numeric",
                        timeZone: season.timeZone,
                      }).format(season.start),
                    })
                  : t("recap.unavailable.hidden_body")}
          </p>
          {season.phase === "before" && (
            <p className="mt-3 text-[12px] font-medium text-text-tertiary">
              {formatRecapDateRange(season, locale)}
            </p>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <Button
              variant="primary"
              size="sm"
              type="button"
              onClick={() => navigate("/")}
            >
              <ArrowLeftLine size={14} />
              {t("recap.unavailable.back_home")}
            </Button>
            {state === "error" && (
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => setRevision((value) => value + 1)}
              >
                {t("recap.unavailable.retry")}
              </Button>
            )}
          </div>
        </motion.div>
      </div>

      <div className="mx-auto mt-6 max-w-[1200px]">
        <RecapArchiveSection />
      </div>
    </div>
  );
}
