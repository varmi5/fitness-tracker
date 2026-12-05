"use client";

import { foodEmoji } from "../lib/food-emoji";
import { diaryMealContainsAlcohol } from "../lib/alcohol-diary";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CalendarDays, Camera, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Copy, Images, Plus, Trash2, TrendingUp, X } from "lucide-react";
import { CalorieSlider, EnergyBalanceScale } from "../components/bevel-widgets";
import {
  MealCategoryIcon,
  ScaleWeighedIcon,
  SparklePhotoIcon,
} from "../components/icons";
import type { DailyNutritionView, MealRecord } from "../lib/nutrition-data";
import { addDays, isCalorieGoalMet, newestMealsFirst } from "../lib/nutrition-model";
import {
  CATEGORY_LABELS,
  fmtGram,
  fmtKcal,
  mealMethodSummary,
  METHOD_LABELS,
  type NutritionHistory,
  type NutritionSettings,
  type TrackerSnapshot,
} from "./types";

import { StreaksPanel } from "./streaks-panel";

const NutritionTrends = dynamic(() => import("./nutrition-trends").then((m) => m.NutritionTrends), {
  ssr: false,
  loading: () => <p className="empty">Loading nutrition trends…</p>,
});

interface NutritionViewProps {
  today: string;
  selectedDay: string;
  dayView: DailyNutritionView;
  history30: NutritionHistory;
  tracker: TrackerSnapshot;
  settings: NutritionSettings;
  busy: boolean;
  loading: boolean;
  onSelectDay: (day: string) => void;
  onLogMeal: () => void;
  onStreakNotifications: () => void;
  onEditMeal: (meal: MealRecord) => void;
  onDuplicateMeal: (id: string, targetDay?: string) => void;
  onMoveMeal: (id: string, targetDay: string) => void;
  onDeleteMeal: (id: string, name: string) => void;
  onSaveMealPhoto: (id: string, photoData: string | null) => Promise<boolean>;
}

interface GalleryPhotoItem {
  id: string;
  localDay: string;
  localTime: string;
  name: string;
  category: MealRecord["category"];
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fibreG: number | null;
  qualityScore?: number | null;
  qualityGrade?: string | null;
  photoData: string;
}

async function compressImageFileToDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not load photo."));
      el.src = objectUrl;
    });
    const maxDim = 1080;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || maxDim) * scale));
    const h = Math.max(1, Math.round((img.height || maxDim) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable.");
    ctx.drawImage(img, 0, 0, w, h);
    const webp = canvas.toDataURL("image/webp", 0.82);
    if (webp.startsWith("data:image/webp")) return webp;
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function summarizeWindow(history: NutritionHistory, fromDay: string) {
  const slice = history.days.filter((d) => d.day >= fromDay);
  const foodComplete = slice.filter((d) => d.diaryComplete && d.totals.calories != null);
  const foodLogged = slice.filter((d) => d.mealCount > 0 && d.totals.calories != null);
  const burnDays = slice.filter((d) => d.energy?.totalKcal != null);
  const comparable = slice.filter((d) => !d.provisional && d.deficit != null);

  const avg = (nums: (number | null)[]) => {
    const valid = nums.filter((n): n is number => n != null);
    return valid.length ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : null;
  };
  const netDeficit = comparable.length
    ? Math.round(comparable.reduce((sum, d) => sum + (d.deficit ?? 0), 0))
    : null;

  const intakeSource = foodComplete.length > 0 ? foodComplete : foodLogged;
  const usingTodayFallback = foodComplete.length === 0 && foodLogged.length > 0;

  return {
    totalDays: slice.length,
    comparableDays: comparable.length,
    completeNutritionDays: foodComplete.length,
    loggedDays: foodLogged.length,
    burnDays: burnDays.length,
    usingTodayFallback,
    netDeficit,
    avgDeficit: avg(comparable.map((d) => d.deficit)),
    avgIntake: avg(intakeSource.map((d) => d.totals.calories)),
    avgBurn: avg(burnDays.map((d) => d.energy?.totalKcal ?? null)),
    avgProtein: avg(intakeSource.map((d) => d.totals.proteinG)),
    avgFibre: avg(intakeSource.map((d) => d.totals.fibreG)),
  };
}

export function NutritionView({
  today,
  selectedDay,
  dayView,
  history30,
  tracker,
  settings,
  busy,
  loading,
  onSelectDay,
  onLogMeal,
  onStreakNotifications,
  onEditMeal,
  onDuplicateMeal,
  onMoveMeal,
  onDeleteMeal,
  onSaveMealPhoto,
}: NutritionViewProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveTargetDay, setMoveTargetDay] = useState(selectedDay);
  const [subView, setSubView] = useState<"diary" | "gallery" | "trends">("diary");
  const [galleryPhotos, setGalleryPhotos] = useState<GalleryPhotoItem[]>([]);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [activeGalleryIndex, setActiveGalleryIndex] = useState<number | null>(null);
  const touchStartX = useRef<number | null>(null);
  const [photoBusyId, setPhotoBusyId] = useState<string | null>(null);
  const [balanceWindow, setBalanceWindow] = useState<"7d" | "30d">("7d");
  const [burnMode, setBurnMode] = useState<"watch" | "custom">("watch");

  useEffect(() => {
    if (subView !== "gallery") {
      setActiveGalleryIndex(null);
      return;
    }
    let cancelled = false;
    setGalleryLoading(true);
    fetch("/api/nutrition?gallery=1")
      .then((res) => (res.ok ? res.json() : { photos: [] }))
      .then((data) => {
        if (!cancelled) setGalleryPhotos(Array.isArray(data?.photos) ? data.photos : []);
      })
      .catch(() => {
        if (!cancelled) setGalleryPhotos([]);
      })
      .finally(() => {
        if (!cancelled) setGalleryLoading(false);
      });
    return () => { cancelled = true; };
  }, [subView, dayView]);

  useEffect(() => {
    if (subView !== "gallery" || activeGalleryIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        setActiveGalleryIndex((i) => (i == null ? null : Math.max(0, i - 1)));
      } else if (e.key === "ArrowRight") {
        setActiveGalleryIndex((i) => (i == null ? null : Math.min(galleryPhotos.length - 1, i + 1)));
      } else if (e.key === "Escape") {
        setActiveGalleryIndex(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [subView, activeGalleryIndex, galleryPhotos.length]);

  async function handleMealPhotoChange(mealId: string, file: File | undefined) {
    if (!file) return;
    setPhotoBusyId(mealId);
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      await onSaveMealPhoto(mealId, dataUrl);
    } finally {
      setPhotoBusyId(null);
    }
  }

  useEffect(() => {
    try {
      const savedMode = window.localStorage.getItem("fitnesstrackr:balanceBurnMode");
      if (savedMode === "custom" || savedMode === "watch") setBurnMode(savedMode);
    } catch { /* ignore storage errors */ }
  }, []);

  function updateBurnMode(next: "watch" | "custom") {
    setBurnMode(next);
    try { window.localStorage.setItem("fitnesstrackr:balanceBurnMode", next); } catch { /* ignore */ }
  }

  const savedManualTdee = settings.latestManualTdee ?? null;
  const manualTdees = settings.manualTdees;
  const customTdeeActive = burnMode === "custom" && savedManualTdee != null && savedManualTdee > 0;

  const effectiveHistory30 = useMemo(() => {
    if (!customTdeeActive || savedManualTdee == null) return history30;
    return {
      ...history30,
      days: history30.days.map((d) => {
        const dayTdee = manualTdees?.find((m) => m.effectiveFrom <= d.day)?.totalKcal ?? null;
        if (dayTdee == null) return d;
        return {
          ...d,
          energy: {
            day: d.day,
            activeKcal: d.energy?.activeKcal ?? null,
            steps: d.energy?.steps ?? null,
            activeZoneMinutes: d.energy?.activeZoneMinutes ?? null,
            weightKg: d.energy?.weightKg ?? null,
            distanceMeters: d.energy?.distanceMeters ?? null,
            floors: d.energy?.floors ?? null,
            syncedAt: d.energy?.syncedAt ?? null,
            totalKcal: dayTdee,
            source: "manual" as const,
            complete: true,
          },
          deficit: d.totals.calories != null ? Math.round(dayTdee - d.totals.calories) : null,
          provisional: !d.diaryComplete && d.day === today,
        };
      }),
    };
  }, [customTdeeActive, history30, manualTdees, savedManualTdee, today]);

  const isBulkMode = Boolean(settings.bulkMode);
  const dayGoalMet = isCalorieGoalMet(dayView.totals.calories, dayView.target, isBulkMode);

  const formattedDate = new Date(`${selectedDay}T12:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  // 7-day interactive strip ending today (or ending selectedDay if older)
  const historyByDay = new Map(history30.days.map((d) => [d.day, d]));
  const anchorEnd = selectedDay <= today ? today : selectedDay;
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(anchorEnd, i - 6));

  const weekSummary = summarizeWindow(effectiveHistory30, addDays(today, -6));
  const monthSummary = summarizeWindow(effectiveHistory30, addDays(today, -29));

  const calPct =
    dayView.totals.calories == null || dayView.target <= 0
      ? 0
      : Math.round((dayView.totals.calories / dayView.target) * 100);
  const sliderStatus =
    dayView.remaining == null
      ? isBulkMode
        ? `${fmtKcal(dayView.target)} to target`
        : `${fmtKcal(dayView.target)} left`
      : isBulkMode
        ? dayView.remaining > 0
          ? `${fmtKcal(dayView.remaining)} under`
          : `${fmtKcal(Math.abs(dayView.remaining))} over · met`
        : dayView.remaining >= 0
          ? `${fmtKcal(dayView.remaining)} left`
          : `${fmtKcal(Math.abs(dayView.remaining))} over`;

  const diaryContent = (
    <>
      {/* Sleek Bevel Calorie Intake Linear Slider */}
      <CalorieSlider
        title="Calorie Intake"
        consumedText={fmtKcal(dayView.totals.calories)}
        targetText={`${fmtKcal(dayView.target)} kcal`}
        statusText={sliderStatus}
        fillPct={calPct}
        isOnTarget={dayGoalMet}
        isBulkMode={isBulkMode}
        headerRight={
          <div style={{ display: "inline-flex", alignItems: "center", gap: ".35rem" }}>
            {dayView.nutritionScore.grade && (
              <span className={`pill score-pill-${dayView.nutritionScore.grade}`} style={{ fontSize: ".7rem" }}>
                Heuristic {dayView.nutritionScore.score} ({dayView.nutritionScore.grade})
              </span>
            )}
            <span
              className="num"
              style={{
                fontSize: ".8rem",
                fontWeight: 650,
                color: dayGoalMet === null ? "var(--muted)" : dayGoalMet ? "var(--status-good)" : "var(--status-bad)",
              }}
            >
              {sliderStatus}
            </span>
          </div>
        }
        macros={[
          {
            label: "Protein",
            valueText: fmtGram(dayView.totals.proteinG),
            pct:
              dayView.totals.proteinG != null && dayView.macroTargets.proteinG > 0
                ? Math.round((dayView.totals.proteinG / dayView.macroTargets.proteinG) * 100)
                : 0,
            color: "var(--macro-protein)",
          },
          {
            label: "Fibre",
            valueText: fmtGram(dayView.totals.fibreG),
            pct:
              dayView.totals.fibreG != null && dayView.macroTargets.fibreG > 0
                ? Math.round((dayView.totals.fibreG / dayView.macroTargets.fibreG) * 100)
                : 0,
            color: "var(--macro-fibre)",
          },
          {
            label: "Carbs",
            valueText: fmtGram(dayView.totals.carbsG),
            pct:
              dayView.totals.carbsG != null && dayView.macroTargets.carbsG > 0
                ? Math.round((dayView.totals.carbsG / dayView.macroTargets.carbsG) * 100)
                : 0,
            color: "var(--macro-carbs)",
          },
          {
            label: "Fat",
            valueText: fmtGram(dayView.totals.fatG),
            pct:
              dayView.totals.fatG != null && dayView.macroTargets.fatG > 0
                ? Math.round((dayView.totals.fatG / dayView.macroTargets.fatG) * 100)
                : 0,
            color: "var(--macro-fat)",
          },
        ]}
      />

      {/* 7-Day Energy Balance Scale promoted right below Calories */}
      <EnergyBalanceScale
        title={customTdeeActive && savedManualTdee != null ? `7-Day Energy Balance · TDEE ${savedManualTdee.toLocaleString("en-GB")}` : "7-Day Energy Balance"}
        avgDeficitKcal={weekSummary.avgDeficit}
        isBulkMode={isBulkMode}
        pairedDays={weekSummary.comparableDays}
        totalDays={weekSummary.totalDays}
        onClick={() => setSubView("trends")}
      />

      <StreaksPanel day={selectedDay} mealCount={dayView.meals.length} calories={dayView.totals.calories}
        diaryAlcohol={dayView.meals.some(diaryMealContainsAlcohol)} onNotifications={onStreakNotifications} />

      {/* Chronological Meal Diary */}
      <section style={{ display: "grid", gap: ".55rem" }} aria-label="Meal diary">
        <div className="split-row">
          <h2 className="section-title">Food Log</h2>
          <span style={{ fontSize: ".8rem", color: "var(--muted)" }}>
            {dayView.meals.length} {dayView.meals.length === 1 ? "meal" : "meals"}
          </span>
        </div>

        {dayView.meals.length === 0 ? (
          <div className="card">
            <p className="empty" style={{ padding: "1.1rem 0" }}>
              No meals logged for {selectedDay}. Unlogged days are excluded from weekly averages.
            </p>
          </div>
        ) : (
          newestMealsFirst(dayView.meals).map((meal) => {
            const isOpen = Boolean(expanded[meal.id]);
            const method = mealMethodSummary(meal);
            return (
              <article className="meal-card" key={meal.id} style={{ padding: ".72rem .85rem" }}>
                <button
                  type="button"
                  className="meal-toggle-head"
                  aria-expanded={isOpen}
                  onClick={() => setExpanded((p) => ({ ...p, [meal.id]: !isOpen }))}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="meal-title-row">
                      <span className="pill" style={{ fontSize: ".68rem", minHeight: "22px", padding: ".05rem .45rem" }}>
                        <MealCategoryIcon category={meal.category} size={11} />
                        {CATEGORY_LABELS[meal.category]}
                      </span>
                      {diaryMealContainsAlcohol(meal) && <span className="pill amber-soft" style={{ fontSize: ".68rem", minHeight: "22px", padding: ".05rem .45rem" }}>Alcohol</span>}
                      <span className="num" style={{ fontSize: ".74rem", color: "var(--muted)" }}>{meal.localTime}</span>
                    </div>
                    <strong style={{ display: "block", marginTop: ".24rem", fontSize: ".94rem" }}>
                      <span aria-hidden="true">{foodEmoji(meal.name, meal.category)}</span> {meal.name}
                    </strong>
                    <div className="meal-chip-row num">
                      <span>P {fmtGram(meal.totals.proteinG)}</span>
                      <span>C {fmtGram(meal.totals.carbsG)}</span>
                      <span>F {fmtGram(meal.totals.fatG)}</span>
                      <span>Fib {fmtGram(meal.totals.fibreG)}</span>
                    </div>
                  </div>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: ".45rem", flexShrink: 0 }}>
                    {meal.photoData && (
                      <img
                        src={meal.photoData}
                        alt=""
                        style={{ width: "38px", height: "38px", borderRadius: ".45rem", objectFit: "cover", border: "1px solid var(--border)" }}
                      />
                    )}
                    <div className="meal-kcal">
                      <strong className="num">{fmtKcal(meal.totals.calories)} kcal</strong>
                      {meal.totals.calMin != null && meal.totals.calMax != null && (
                        <small className="num">{fmtKcal(meal.totals.calMin)}–{fmtKcal(meal.totals.calMax)}</small>
                      )}
                    </div>
                    {isOpen ? <ChevronUp size={15} style={{ color: "var(--muted)" }} /> : <ChevronDown size={15} style={{ color: "var(--muted)" }} />}
                  </div>
                </button>

                {isOpen && (
                  <div className="meal-items-box" style={{ marginTop: ".55rem", paddingTop: ".5rem", borderTop: "1px solid var(--border)" }}>
                    <div className="meal-meta" style={{ marginBottom: ".45rem" }}>
                      <span className={`pill ${method === "weighed" ? "accent-soft" : method === "photo_estimate" ? "amber-soft" : ""}`}>
                        {method === "weighed" ? <ScaleWeighedIcon size={12} /> : <SparklePhotoIcon size={12} />}
                        {METHOD_LABELS[method]}
                      </span>
                      <span className={`pill score-pill-${meal.qualityScore.grade}`}>
                        {meal.qualityScore.score == null ? "Unassessed" : `Heuristic ${meal.qualityScore.score} · ${meal.qualityScore.grade ?? "—"}`}
                      </span>
                    </div>
                    {meal.items.map((item) => (
                      <div className="item-row" key={item.id}>
                        <div>
                          <div>
                            <strong><span aria-hidden="true">{foodEmoji(item.name)}</span> {item.name}</strong>
                            {item.amount != null && (
                              <span className="num" style={{ color: "var(--muted)", marginLeft: ".4rem" }}>
                                {item.amount} {item.portionLabel ? `× ${item.portionLabel}` : item.unit}
                              </span>
                            )}
                          </div>
                          <div className="item-sub">
                            <span className="pill">{METHOD_LABELS[item.estimationMethod]}</span>
                            <span className="num">P {fmtGram(item.proteinG)}</span>
                            <span className="num">Fib {fmtGram(item.fibreG)}</span>
                            <span className="num">C {fmtGram(item.carbsG)}</span>
                            <span className="num">F {fmtGram(item.fatG)}</span>
                          </div>
                        </div>
                        <div className="num" style={{ textAlign: "right", flexShrink: 0 }}>
                          <strong>{item.calories == null ? "—" : `${fmtKcal(item.calories)} kcal`}</strong>
                          {item.calMin != null && item.calMax != null && (
                            <div style={{ fontSize: ".72rem", color: "var(--muted)" }}>
                              {fmtKcal(item.calMin)}–{fmtKcal(item.calMax)}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                    {(meal.cookingMethod || meal.ingredients || meal.notes) && (
                      <div style={{ fontSize: ".8rem", color: "var(--muted)", borderTop: "1px solid var(--border)", paddingTop: ".45rem" }}>
                        {meal.cookingMethod && <div>Cooking: {meal.cookingMethod}</div>}
                        {meal.ingredients && <div>Ingredients: {meal.ingredients}</div>}
                        {meal.notes && <div>Notes: {meal.notes}</div>}
                      </div>
                    )}
                    {meal.photoData && (
                      <div style={{ margin: ".45rem 0", display: "grid", gap: ".35rem" }}>
                        <img
                          src={meal.photoData}
                          alt={meal.name}
                          style={{ width: "100%", maxHeight: "220px", borderRadius: ".6rem", objectFit: "cover", border: "1px solid var(--border)" }}
                        />
                      </div>
                    )}
                    <div className="button-row" style={{ marginTop: ".5rem" }}>
                      <button type="button" className="secondary compact" onClick={() => onEditMeal(meal)}>Edit</button>
                      <label className="secondary compact" style={{ display: "inline-flex", alignItems: "center", gap: ".3rem", cursor: photoBusyId === meal.id || busy ? "wait" : "pointer", margin: 0 }}>
                        <Camera size={14} /> {photoBusyId === meal.id ? "Saving…" : meal.photoData ? "Change photo" : "Add photo"}
                        <input
                          type="file"
                          accept="image/*"
                          disabled={busy || photoBusyId === meal.id}
                          style={{ display: "none" }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            void handleMealPhotoChange(meal.id, f);
                          }}
                        />
                      </label>
                      {meal.photoData && (
                        <button
                          type="button"
                          className="secondary compact"
                          disabled={busy || photoBusyId === meal.id}
                          onClick={() => void onSaveMealPhoto(meal.id, null)}
                          aria-label={`Remove photo from ${meal.name}`}
                        >
                          <X size={14} /> Photo
                        </button>
                      )}
                      <button type="button" className="secondary compact" disabled={busy} onClick={() => onDuplicateMeal(meal.id, selectedDay)}>
                        <Copy size={14} /> Duplicate
                      </button>
                      <button
                        type="button"
                        className="secondary compact"
                        onClick={() => {
                          setMovingId(movingId === meal.id ? null : meal.id);
                          setMoveTargetDay(selectedDay);
                        }}
                      >
                        Move date
                      </button>
                      <button
                        type="button"
                        className="danger compact"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm(`Delete "${meal.name}" from ${selectedDay}?`)) onDeleteMeal(meal.id, meal.name);
                        }}
                        aria-label={`Delete ${meal.name}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    {movingId === meal.id && (
                      <div className="date-nav" style={{ borderTop: "1px solid var(--border)", paddingTop: ".55rem", marginTop: ".45rem" }}>
                        <input type="date" value={moveTargetDay} onChange={(e) => e.target.value && setMoveTargetDay(e.target.value)} />
                        <button type="button" className="compact" disabled={busy} onClick={() => { onMoveMeal(meal.id, moveTargetDay); setMovingId(null); }}>
                          Move to {moveTargetDay}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>
      <p className="metric-provenance">Food scores are rough heuristics · missing nutrients stay blank.</p>
    </>
  );

  // Dedicated Food Gallery View
  if (subView === "gallery") {
    const activePhoto = activeGalleryIndex != null ? (galleryPhotos[activeGalleryIndex] ?? null) : null;
    if (activePhoto && activeGalleryIndex != null) {
      const canPrev = activeGalleryIndex > 0;
      const canNext = activeGalleryIndex < galleryPhotos.length - 1;
      return (
        <>
          <div className="page-header" style={{ marginBottom: ".2rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: ".5rem", width: "100%", justifyContent: "space-between" }}>
              <button
                type="button"
                className="secondary compact"
                onClick={() => setActiveGalleryIndex(null)}
                style={{ minHeight: "36px" }}
              >
                <ArrowLeft size={16} /> Back
              </button>
              <span className="num" style={{ fontSize: ".84rem", fontWeight: 600, color: "var(--muted)" }}>
                {activeGalleryIndex + 1} / {galleryPhotos.length}
              </span>
              <button
                type="button"
                className="secondary compact"
                style={{ minHeight: "36px" }}
                onClick={() => {
                  onSelectDay(activePhoto.localDay);
                  setActiveGalleryIndex(null);
                  setSubView("diary");
                }}
              >
                Open day
              </button>
            </div>
          </div>

          <section
            style={{
              position: "relative",
              background: "#111",
              borderRadius: ".85rem",
              overflow: "hidden",
              border: "1px solid var(--border)",
              touchAction: "pan-y",
            }}
            onTouchStart={(e) => {
              touchStartX.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              if (touchStartX.current == null) return;
              const deltaX = (e.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
              touchStartX.current = null;
              if (deltaX > 40 && canPrev) setActiveGalleryIndex(activeGalleryIndex - 1);
              else if (deltaX < -40 && canNext) setActiveGalleryIndex(activeGalleryIndex + 1);
            }}
          >
            <img
              src={activePhoto.photoData}
              alt={activePhoto.name}
              style={{ width: "100%", maxHeight: "62vh", objectFit: "contain", display: "block", margin: "0 auto" }}
            />
            {canPrev && (
              <button
                type="button"
                aria-label="Previous meal photo"
                onClick={() => setActiveGalleryIndex(activeGalleryIndex - 1)}
                style={{
                  position: "absolute",
                  left: ".55rem",
                  top: "50%",
                  transform: "translateY(-50%)",
                  width: "38px",
                  height: "38px",
                  borderRadius: "999px",
                  border: "1px solid rgba(255,255,255,.25)",
                  background: "rgba(0,0,0,.55)",
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                  padding: 0,
                }}
              >
                <ChevronLeft size={20} />
              </button>
            )}
            {canNext && (
              <button
                type="button"
                aria-label="Next meal photo"
                onClick={() => setActiveGalleryIndex(activeGalleryIndex + 1)}
                style={{
                  position: "absolute",
                  right: ".55rem",
                  top: "50%",
                  transform: "translateY(-50%)",
                  width: "38px",
                  height: "38px",
                  borderRadius: "999px",
                  border: "1px solid rgba(255,255,255,.25)",
                  background: "rgba(0,0,0,.55)",
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                  padding: 0,
                }}
              >
                <ChevronRight size={20} />
              </button>
            )}
          </section>

          <section className="card" style={{ display: "grid", gap: ".6rem" }} aria-label="Meal nutrition metrics">
            <div style={{ display: "flex", alignItems: "center", gap: ".4rem", flexWrap: "wrap" }}>
              <span className="pill" style={{ fontSize: ".7rem" }}>
                <MealCategoryIcon category={activePhoto.category} size={12} />
                {CATEGORY_LABELS[activePhoto.category]}
              </span>
              <span className="num" style={{ fontSize: ".78rem", color: "var(--muted)" }}>
                {activePhoto.localDay} · {activePhoto.localTime}
              </span>
              {activePhoto.qualityGrade && (
                <span className={`pill score-pill-${activePhoto.qualityGrade}`} style={{ fontSize: ".7rem" }}>
                  Heuristic {activePhoto.qualityScore ?? "—"} · {activePhoto.qualityGrade}
                </span>
              )}
            </div>
            <h2 style={{ fontSize: "1.05rem", margin: 0 }}>{activePhoto.name}</h2>
            <div className="energy-strip" style={{ gridTemplateColumns: "repeat(5, minmax(0, 1fr))", marginTop: 0 }}>
              <div className="energy-cell">
                <span>Calories</span>
                <strong className="num">{fmtKcal(activePhoto.calories)}</strong>
              </div>
              <div className="energy-cell">
                <span>Protein</span>
                <strong className="num">{fmtGram(activePhoto.proteinG)}</strong>
              </div>
              <div className="energy-cell">
                <span>Carbs</span>
                <strong className="num">{fmtGram(activePhoto.carbsG)}</strong>
              </div>
              <div className="energy-cell">
                <span>Fat</span>
                <strong className="num">{fmtGram(activePhoto.fatG)}</strong>
              </div>
              <div className="energy-cell">
                <span>Fibre</span>
                <strong className="num">{fmtGram(activePhoto.fibreG)}</strong>
              </div>
            </div>
          </section>
        </>
      );
    }

    return (
      <>
        <div className="page-header" style={{ marginBottom: ".2rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: ".6rem", width: "100%", justifyContent: "space-between" }}>
            <button
              type="button"
              className="secondary compact"
              onClick={() => setSubView("diary")}
              style={{ minHeight: "36px" }}
            >
              <ArrowLeft size={16} /> Back
            </button>
            <h1 style={{ fontSize: "1.2rem", margin: 0, letterSpacing: "-0.02em", flex: 1, textAlign: "center" }}>
              Food Gallery
            </h1>
            <div style={{ minWidth: "56px" }} />
          </div>
        </div>

        {galleryLoading ? (
          <p className="card" role="status">Loading plate photos…</p>
        ) : galleryPhotos.length === 0 ? (
          <div className="card">
            <p className="empty" style={{ padding: "1.25rem 0" }}>
              No plated meal photos saved yet. Add a photo on any meal card, or enable ChatGPT plate photos in Settings → AI Assistants.
            </p>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: ".65rem" }}>
            {galleryPhotos.map((item, idx) => (
              <button
                type="button"
                key={item.id}
                className="card"
                style={{ padding: 0, overflow: "hidden", textAlign: "left", display: "grid", cursor: "pointer" }}
                onClick={() => setActiveGalleryIndex(idx)}
              >
                <img
                  src={item.photoData}
                  alt={item.name}
                  style={{ width: "100%", aspectRatio: "4 / 3", objectFit: "cover", display: "block" }}
                />
                <div style={{ padding: ".5rem .6rem", display: "grid", gap: ".2rem" }}>
                  <strong style={{ fontSize: ".85rem", lineHeight: 1.25 }}>{item.name}</strong>
                  <div className="num" style={{ fontSize: ".74rem", color: "var(--muted)" }}>
                    {item.localDay} · {item.localTime}
                  </div>
                  <div className="num" style={{ fontSize: ".76rem", fontWeight: 600 }}>
                    {fmtKcal(item.calories)} kcal · P {fmtGram(item.proteinG)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </>
    );
  }

  // Dedicated Full-Page Energy Balance & Trends Drill-Down (7d / 30d toggle + Intake vs Output graphs)
  if (subView === "trends") {
    const activeStats = balanceWindow === "7d" ? weekSummary : monthSummary;
    return (
      <>
        <div className="page-header" style={{ marginBottom: ".2rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: ".6rem", width: "100%", justifyContent: "space-between" }}>
            <button
              type="button"
              className="secondary compact"
              onClick={() => setSubView("diary")}
              style={{ minHeight: "36px" }}
            >
              <ArrowLeft size={16} /> Back
            </button>
            <h1 style={{ fontSize: "1.2rem", margin: 0, letterSpacing: "-0.02em", flex: 1, textAlign: "center" }}>
              Energy Balance
            </h1>
            <div style={{ minWidth: "56px" }} />
          </div>
        </div>

        <div className="segments" role="tablist" aria-label="Energy balance window">
          <button
            type="button"
            role="tab"
            aria-selected={balanceWindow === "7d"}
            aria-pressed={balanceWindow === "7d"}
            onClick={() => setBalanceWindow("7d")}
          >
            7 Days
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={balanceWindow === "30d"}
            aria-pressed={balanceWindow === "30d"}
            onClick={() => setBalanceWindow("30d")}
          >
            30 Days
          </button>
        </div>

        <section className="card" style={{ display: "grid", gap: ".4rem", padding: ".72rem .9rem" }} aria-label="Energy burn source">
          <div className="split-row" style={{ gap: ".5rem", flexWrap: "wrap" }}>
            <span className="eyebrow">Burn basis</span>
            <div className="segments" role="group" aria-label="Energy balance burn basis">
              <button type="button" aria-pressed={burnMode === "watch"} onClick={() => updateBurnMode("watch")}>Watch / Fitbit</button>
              <button type="button" aria-pressed={burnMode === "custom"} onClick={() => updateBurnMode("custom")}>
                {savedManualTdee != null ? `Manual TDEE (${savedManualTdee.toLocaleString("en-GB")})` : "Manual TDEE"}
              </button>
            </div>
          </div>
          {burnMode === "custom" && savedManualTdee == null && (
            <p className="metric-provenance">No Manual TDEE saved yet — set one in Settings → Goals &amp; Profile → Manual TDEE.</p>
          )}
        </section>

        <EnergyBalanceScale
          title={`${balanceWindow === "7d" ? "7-Day" : "30-Day"} Energy Balance${customTdeeActive && savedManualTdee != null ? ` · TDEE ${savedManualTdee.toLocaleString("en-GB")}` : ""}`}
          avgDeficitKcal={activeStats.avgDeficit}
          isBulkMode={isBulkMode}
          pairedDays={activeStats.comparableDays}
          totalDays={activeStats.totalDays}
        />

        <section className="card" style={{ display: "grid", gap: ".55rem" }}>
          <span className="eyebrow">{balanceWindow === "7d" ? "7-Day" : "30-Day"} Intake vs Output</span>
          <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
            <div className="energy-cell">
              <span>Avg Intake</span>
              <strong className="num">{fmtKcal(activeStats.avgIntake)}</strong>
            </div>
            <div className="energy-cell">
              <span>Avg Burn</span>
              <strong className="num">{fmtKcal(activeStats.avgBurn)}</strong>
            </div>
            <div className="energy-cell">
              <span>Avg Protein</span>
              <strong className="num">{activeStats.avgProtein == null ? "—" : `${activeStats.avgProtein} g`}</strong>
            </div>
          </div>
        </section>

        <NutritionTrends history={effectiveHistory30} tracker={tracker} trackingMode={settings.trackingMode} weightPreference={settings.sourceSettings?.weight} bulkMode={isBulkMode} proteinTargetG={dayView.macroTargets.proteinG} span={balanceWindow === "7d" ? 7 : 30} onSpanChange={(next) => setBalanceWindow(next === 7 ? "7d" : "30d")} />
      </>
    );
  }

  return (
    <>
      <div className="page-header" style={{ marginBottom: ".15rem" }}>
        <div className="page-header-title">
          <h1 style={{ fontSize: "1.45rem", letterSpacing: "-0.03em" }}>Nutrition</h1>
          <div className="page-sub">
            <span>{formattedDate}</span>
          </div>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="secondary compact"
            onClick={() => setSubView("gallery")}
          >
            <Images size={15} /> Gallery
          </button>
          <button
            type="button"
            className="secondary compact"
            onClick={() => setSubView("trends")}
          >
            <TrendingUp size={15} /> Trends
          </button>
          <button type="button" className="compact" onClick={onLogMeal}>
            <Plus size={16} /> Add
          </button>
        </div>
      </div>

      {/* 7-Day Interactive Week Strip + Date Picker */}
      <section className="card" aria-label="Calendar navigation" style={{ display: "grid", gap: ".65rem" }}>
        <div className="week-strip">
          {weekDays.map((dayStr) => {
            const dObj = new Date(`${dayStr}T12:00:00Z`);
            const dow = dObj.toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "narrow" });
            const dom = dObj.getUTCDate();
            const entry = historyByDay.get(dayStr);
            const cal = entry?.totals.calories;
            const tgt = entry?.target ?? dayView.target;
            const fillPct = cal != null && tgt > 0 ? Math.min(100, Math.round((cal / tgt) * 100)) : 0;
            const goalMet = isCalorieGoalMet(cal, tgt, isBulkMode);
            return (
              <button
                type="button"
                key={dayStr}
                className={`week-cell ${dayStr === selectedDay ? "selected" : ""}`}
                onClick={() => onSelectDay(dayStr)}
              >
                <span className="week-cell-dow">{dow}</span>
                <span className="week-cell-day num">{dom}</span>
                <span className="week-mini-bar">
                  <i style={{ width: `${fillPct}%`, background: goalMet === false ? "var(--status-bad)" : "var(--status-good)" }} />
                </span>
              </button>
            );
          })}
        </div>

        <div className="date-nav">
          <button
            type="button"
            className="secondary compact"
            aria-label="Previous day"
            onClick={() => onSelectDay(addDays(selectedDay, -1))}
          >
            <ChevronLeft size={18} />
          </button>
          <label style={{ flex: 1, minWidth: 0 }}>
            <span className="sr-only">Select date</span>
            <input
              type="date"
              aria-label="Select diary date"
              value={selectedDay}
              onChange={(e) => {
                if (e.target.value) onSelectDay(e.target.value);
              }}
            />
          </label>
          <button
            type="button"
            className="secondary compact"
            aria-label="Next day"
            onClick={() => onSelectDay(addDays(selectedDay, 1))}
          >
            <ChevronRight size={18} />
          </button>
          {selectedDay !== today && (
            <button type="button" className="secondary compact" onClick={() => onSelectDay(today)}>
              <CalendarDays size={15} /> Today
            </button>
          )}
        </div>
      </section>

      {loading ? (
        <p className="card" role="status">
          Loading diary…
        </p>
      ) : (
        <>{diaryContent}</>
      )}
    </>
  );
}
