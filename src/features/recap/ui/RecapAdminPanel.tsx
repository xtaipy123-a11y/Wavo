import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { CheckLine, Refresh1Line, SparklesFill } from "@mingcute/react";
import Button from "@/shared/ui/Button";
import ToggleSwitch from "@/shared/ui/ToggleSwitch";
import { useToast } from "@/shared/ui";
import { useTranslation } from "@/languages";
import { readLocalRecapConfig, saveRecapConfig } from "../recapConfig";
import { formatRecapDateRange, type RecapSeasonConfig } from "../season";
import { useRecapAdmin } from "../useRecapAdmin";
import { useRecapSeason } from "../useRecapSeason";

const inputClass =
  "w-full rounded-lg border border-border-alpha-15 bg-bg-secondary px-2.5 py-1.5 text-[12px] text-text-primary outline-none focus:border-text-tertiary";

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1 text-[11px] font-medium text-text-tertiary">
      <span>{label}</span>
      {children}
    </label>
  );
}

export default function RecapAdminPanel() {
  const { t, locale } = useTranslation();
  const { admin, loading } = useRecapAdmin();
  const { season, config } = useRecapSeason();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState<RecapSeasonConfig>(() => readLocalRecapConfig());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm(config);
  }, [config]);

  if (loading || !admin) return null;

  const update = <K extends keyof RecapSeasonConfig>(
    key: K,
    value: RecapSeasonConfig[K],
  ) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const handleSave = async () => {
    setBusy(true);
    try {
      const result = await saveRecapConfig(form, { cloud: true });
      toast(
        result.savedToCloud
          ? t("recap.admin.saved_cloud")
          : t("recap.admin.saved_local"),
        "success",
      );
    } catch {
      toast(t("recap.admin.save_failed"), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      await saveRecapConfig({}, { cloud: true });
      setForm({});
      toast(t("recap.admin.reset_done"), "success");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-border-primary/60 bg-bg-panel px-4 py-3 dark:border-transparent dark:bg-white/[0.035]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="m-0 flex items-center gap-1.5 text-[13px] font-semibold text-text-primary">
            <SparklesFill size={14} className="text-rose-400" />
            {t("recap.admin.title")}
          </h4>
          <p className="mb-3 mt-1 text-[12px] leading-relaxed text-text-tertiary">
            {t("recap.admin.description")}
          </p>
        </div>
        <span className="rounded-full bg-border-alpha-14 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-text-secondary">
          {season.phase}
        </span>
      </div>

      <div className="mb-3 grid grid-cols-1 gap-2 rounded-xl bg-bg-secondary/60 p-2.5 text-[11px] text-text-secondary sm:grid-cols-2">
        <div>
          <span className="block text-[10px] uppercase tracking-[0.1em] text-text-tertiary">
            {t("recap.admin.resolved_year")}
          </span>
          <strong className="text-[13px] text-text-primary">
            {season.reportingYear}
          </strong>
        </div>
        <div>
          <span className="block text-[10px] uppercase tracking-[0.1em] text-text-tertiary">
            {t("recap.admin.resolved_window")}
          </span>
          <strong className="text-[12px] text-text-primary">
            {formatRecapDateRange(season, locale)}
          </strong>
        </div>
        <div>
          <span className="block text-[10px] uppercase tracking-[0.1em] text-text-tertiary">
            {t("recap.admin.timezone")}
          </span>
          <strong className="text-[12px] text-text-primary">{season.timeZone}</strong>
        </div>
        <div>
          <span className="block text-[10px] uppercase tracking-[0.1em] text-text-tertiary">
            {t("recap.admin.access")}
          </span>
          <strong className="text-[12px] text-text-primary">
            {season.canAccess ? t("recap.admin.access_open") : t("recap.admin.access_closed")}
          </strong>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Field label={t("recap.admin.launch_date")}>
          <input
            type="date"
            className={inputClass}
            value={form.launchDate ?? ""}
            onChange={(event) => update("launchDate", event.target.value)}
          />
        </Field>
        <Field label={t("recap.admin.end_date")}>
          <input
            type="date"
            className={inputClass}
            value={form.endDate ?? ""}
            onChange={(event) => update("endDate", event.target.value)}
          />
        </Field>
        <Field label={t("recap.admin.reporting_year")}>
          <input
            type="number"
            min={2000}
            max={2100}
            className={inputClass}
            placeholder={String(season.reportingYear)}
            value={form.reportingYear ?? ""}
            onChange={(event) =>
              update(
                "reportingYear",
                event.target.value ? Number(event.target.value) : undefined,
              )
            }
          />
        </Field>
        <Field label={t("recap.admin.timezone_override")}>
          <input
            type="text"
            className={inputClass}
            placeholder={season.timeZone}
            value={form.timeZone ?? ""}
            onChange={(event) => update("timeZone", event.target.value)}
          />
        </Field>
        <Field label={t("recap.admin.headline")}>
          <input
            type="text"
            className={inputClass}
            value={form.headline ?? ""}
            placeholder={season.copy.headline}
            onChange={(event) => update("headline", event.target.value)}
          />
        </Field>
        <Field label={t("recap.admin.subtitle")}>
          <input
            type="text"
            className={inputClass}
            value={form.subtitle ?? ""}
            placeholder={season.copy.subtitle}
            onChange={(event) => update("subtitle", event.target.value)}
          />
        </Field>
        <Field label={t("recap.admin.cta")}>
          <input
            type="text"
            className={inputClass}
            value={form.ctaLabel ?? ""}
            placeholder={season.copy.ctaLabel}
            onChange={(event) => update("ctaLabel", event.target.value)}
          />
        </Field>
        <Field label={t("recap.admin.badge")}>
          <input
            type="text"
            className={inputClass}
            value={form.badgeLabel ?? ""}
            placeholder={season.copy.badgeLabel}
            onChange={(event) => update("badgeLabel", event.target.value)}
          />
        </Field>
        <Field label={t("recap.admin.artwork")}>
          <input
            type="url"
            className={inputClass}
            value={form.artworkUrl ?? ""}
            placeholder="https://…"
            onChange={(event) => update("artworkUrl", event.target.value)}
          />
        </Field>
        <Field label={t("recap.admin.countdown_days")}>
          <input
            type="number"
            min={1}
            max={60}
            className={inputClass}
            value={form.countdownDays ?? 7}
            onChange={(event) =>
              update("countdownDays", Number(event.target.value) || 7)
            }
          />
        </Field>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {(
          [
            ["accentFrom", season.copy.accentFrom],
            ["accentVia", season.copy.accentVia],
            ["accentTo", season.copy.accentTo],
          ] as const
        ).map(([key, fallback]) => (
          <Field key={key} label={t(`recap.admin.${key}`)}>
            <div className="flex items-center gap-2">
              <input
                type="color"
                className="h-[32px] w-[42px] cursor-pointer rounded-md border border-border-alpha-15 bg-transparent p-0.5"
                value={form[key] || fallback}
                onChange={(event) => update(key, event.target.value)}
              />
              <input
                type="text"
                className={inputClass}
                value={form[key] ?? ""}
                placeholder={fallback}
                onChange={(event) => update(key, event.target.value)}
              />
            </div>
          </Field>
        ))}
      </div>

      <div className="mt-3 flex flex-col gap-2 rounded-xl bg-bg-secondary/50 p-2.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12px] text-text-secondary">
            {t("recap.admin.visible")}
          </span>
          <ToggleSwitch
            checked={form.visible !== false}
            onChange={(checked) => update("visible", checked)}
            ariaLabel={t("recap.admin.visible")}
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12px] text-text-secondary">
            {t("recap.admin.published")}
          </span>
          <ToggleSwitch
            checked={form.published !== false}
            onChange={(checked) => update("published", checked)}
            ariaLabel={t("recap.admin.published")}
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12px] text-text-secondary">
            {t("recap.admin.countdown_enabled")}
          </span>
          <ToggleSwitch
            checked={form.countdownEnabled === true}
            onChange={(checked) => update("countdownEnabled", checked)}
            ariaLabel={t("recap.admin.countdown_enabled")}
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="primary"
          size="sm"
          type="button"
          disabled={busy}
          onClick={() => void handleSave()}
        >
          <CheckLine size={14} />
          {t("recap.admin.save")}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          type="button"
          disabled={busy}
          onClick={() => void handleReset()}
        >
          <Refresh1Line size={14} />
          {t("recap.admin.reset")}
        </Button>
        {season.canAccess && (
          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => navigate("/recap")}
          >
            <SparklesFill size={14} />
            {t("recap.admin.preview")}
          </Button>
        )}
      </div>

      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="mt-2 text-[10px] leading-relaxed text-text-tertiary"
      >
        {t("recap.admin.hint")}
      </motion.p>
    </section>
  );
}
