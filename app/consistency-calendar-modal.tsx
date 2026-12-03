"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Dumbbell, Footprints, X } from "lucide-react";
import { CALORIE_TOLERANCE_KCAL, calorieCalendarStatus, isRunningWorkout, proteinCalendarStatus, stepCalendarStatus, type CalendarStatus } from "../lib/consistency-calendar";
import type { DailyStrainView, HistoryDay, NutritionHistory, NutritionSettings } from "./types";

type AdherenceFilter = "all" | "protein" | "calories" | "steps" | "gym" | "running";
const FILTERS: [AdherenceFilter, string][] = [
  ["all", "All"], ["calories", "Calorie Target"], ["protein", "Protein Goal"],
  ["steps", "Steps"], ["gym", "Gym"], ["running", "Running"],
];

interface ConsistencyCalendarModalProps {
  open: boolean;
  today: string;
  settings: NutritionSettings;
  recentHistory: NutritionHistory;
  stepsThreshold?: number;
  onClose: () => void;
  onJumpToDay: (day: string) => void;
  onOpenStepGoalSettings: () => void;
}

function monthBounds(ym: string): { from: string; to: string; label: string; daysInMonth: number; startDow: number } {
  const [y, m] = ym.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  const daysInMonth = last.getUTCDate();
  const jsDow = first.getUTCDay(); // 0=Sun..6=Sat
  const startDow = (jsDow + 6) % 7; // Mon=0..Sun=6
  const label = first.toLocaleDateString("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });
  return {
    from: `${ym}-01`,
    to: `${ym}-${String(daysInMonth).padStart(2, "0")}`,
    label,
    daysInMonth,
    startDow,
  };
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function ConsistencyCalendarModal({
  open,
  today,
  settings,
  recentHistory,
  stepsThreshold = 10500,
  onClose,
  onJumpToDay,
  onOpenStepGoalSettings,
}: ConsistencyCalendarModalProps) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [filter, setFilter] = useState<AdherenceFilter>("all");
  const [selectedDay, setSelectedDay] = useState(today);
  const [nutritionByDay, setNutritionByDay] = useState<Record<string, HistoryDay>>({});
  const [strainByDay, setStrainByDay] = useState<Record<string, DailyStrainView>>({});
  const [loadedMonth, setLoadedMonth] = useState<string>();
  const [incomplete, setIncomplete] = useState(false);

  const bounds = useMemo(() => monthBounds(month), [month]);
  const through = bounds.to < today ? bounds.to : today;

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    const options = { cache: "no-store" as const, signal: request.signal };
    Promise.all([
      fetch(`/api/nutrition?from=${bounds.from}&to=${through}`, options).then((r) =>
        r.ok ? (r.json() as Promise<NutritionHistory>) : null,
      ),
      fetch(`/api/strain?from=${bounds.from}&to=${through}`, options).then((r) =>
        r.ok ? (r.json() as Promise<{ days?: DailyStrainView[] }>) : null,
      ),
    ])
      .then(([nut, str]) => {
        if (request.signal.aborted) return;
        const nMap: Record<string, HistoryDay> = {};
        for (const d of nut?.days ?? []) nMap[d.day] = d;
        const sMap: Record<string, DailyStrainView> = {};
        for (const d of str?.days ?? []) sMap[d.day] = d;
        if (nut) setNutritionByDay(nMap);
        if (str) setStrainByDay(sMap);
        setIncomplete(!nut || !str);
      })
      .catch(() => {
        if (request.signal.aborted) return;
        setIncomplete(true);
      })
      .finally(() => {
        if (!request.signal.aborted) setLoadedMonth(month);
      });
    return () => request.abort();
  }, [open, month, bounds.from, through, recentHistory]);

  const loading = loadedMonth !== month;

  if (!open) return null;

  const isBulkMode = Boolean(settings.bulkMode);
  const stepGoal = stepsThreshold.toLocaleString("en-GB");

  const cells: (string | null)[] = [
    ...Array.from({ length: bounds.startDow }, () => null),
    ...Array.from({ length: bounds.daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
  ];

  const legend: Record<AdherenceFilter, Partial<Record<CalendarStatus, string>>> = {
    all: {},
    calories: {
      good: isBulkMode ? "At or above target" : "At or below target",
      near: `Within ${CALORIE_TOLERANCE_KCAL} kcal`,
      bad: isBulkMode ? "Below target" : "Over target",
      none: "No calories logged",
    },
    protein: { good: "Goal met", near: "Within 10% of goal", bad: "Below goal", none: "No protein data" },
    steps: { good: `${stepGoal}-step goal met`, bad: "Below step goal", none: "No step data" },
    gym: { good: "Gym workout logged", none: "No gym workout logged" },
    running: { good: "Run logged", none: "No run logged" },
  };

  const dayFlags = (day: string) => {
    const n = nutritionByDay[day];
    const s = strainByDay[day];
    const hasGym = Boolean(s?.activities.some((a) => a.kind === "strength") ||
      n?.workouts?.some((a) => /strength|resistance|weightlifting|weight training/i.test(`${a.exerciseType} ${a.title}`)));
    const hasRunning = Boolean(s?.activities.some((a) => a.kind === "cardio" && isRunningWorkout(a.title)) ||
      n?.workouts?.some((a) => isRunningWorkout(`${a.exerciseType} ${a.title}`)));
    const hasCardio = hasRunning || Boolean(s?.activities.some((a) => a.kind === "cardio"));
    const logged = Boolean(n?.mealCount);
    const steps = n?.energy?.steps ?? s?.totalSteps ?? null;
    const states: Record<Exclude<AdherenceFilter, "all">, CalendarStatus> = {
      calories: calorieCalendarStatus(logged ? n?.totals.calories : null, n?.target, isBulkMode),
      protein: proteinCalendarStatus(logged ? n?.totals.proteinG : null, n?.macroTargets?.proteinG),
      steps: stepCalendarStatus(steps, stepsThreshold),
      gym: hasGym ? "good" : "none",
      running: hasRunning ? "good" : "none",
    };
    return { states, hasGym, hasCardio };
  };

  const selectedNut = nutritionByDay[selectedDay];
  const selectedStrain = strainByDay[selectedDay];
  const selectedSteps = selectedNut?.energy?.steps ?? selectedStrain?.totalSteps ?? null;
  const selectedActivities = selectedStrain?.activities.filter((activity) => filter === "all"
    || (filter === "gym" && activity.kind === "strength")
    || (filter === "running" && activity.kind === "cardio" && isRunningWorkout(activity.title))) ?? [];

  function changeMonth(delta: number) {
    const next = shiftMonth(month, delta);
    setMonth(next);
    setSelectedDay(next === today.slice(0, 7) ? today : `${next}-01`);
  }
  const selectedCalDelta =
    selectedNut && selectedNut.mealCount > 0 && selectedNut.totals.calories != null
      ? Math.round(selectedNut.totals.calories - selectedNut.target)
      : null;

  return (
    <dialog className="modal-backdrop" open aria-label="Consistency Calendar" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-sheet">
        <div className="modal-top">
          <div className="sheet-grabber" />
          <div className="split-row modal-header">
            <h2>Consistency Calendar</h2>
            <button type="button" className="secondary icon-btn modal-close-btn" aria-label="Close calendar" onClick={onClose}>
              <X size={18} />
            </button>
          </div>

          <div className="split-row">
            <button type="button" className="secondary compact home-step-btn" aria-label="Previous month" onClick={() => changeMonth(-1)}>
              <ChevronLeft size={16} />
            </button>
            <strong style={{ fontSize: ".95rem" }}>{bounds.label}</strong>
            <button
              type="button"
              className="secondary compact home-step-btn"
              aria-label="Next month"
              disabled={month >= today.slice(0, 7)}
              onClick={() => changeMonth(1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div className="cal-filter-row" role="group" aria-label="Adherence filter">
            {FILTERS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={filter === key ? "" : "secondary"}
                aria-pressed={filter === key}
                style={{ minHeight: "34px", padding: ".2rem .6rem", fontSize: ".74rem" }}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="modal-body">
          <section className="card" style={{ display: "grid", gap: ".5rem" }}>
            <div className="cal-weekdays">
              {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
                <span key={i}>{d}</span>
              ))}
            </div>
            {loading ? (
              <p className="empty">Loading month…</p>
            ) : (
              <div className="cal-grid">
                {cells.map((day, idx) => {
                  if (!day) return <div key={`empty-${idx}`} />;
                  const f = dayFlags(day);
                  const state = f.states[filter === "all" ? "steps" : filter];
                  const available = day <= today;
                  const description = !available ? "Future date"
                    : filter === "all" ? "" : legend[filter][state] ?? "";
                  const isSelected = day === selectedDay;
                  const dayNum = Number(day.slice(8, 10));
                  return (
                    <button
                      key={day}
                      type="button"
                      className={`cal-cell ${isSelected ? "is-selected" : ""}`}
                      aria-pressed={isSelected}
                      aria-current={day === today ? "date" : undefined}
                      aria-label={description ? `${day}, ${description}` : day}
                      disabled={!available}
                      onClick={() => setSelectedDay(day)}
                    >
                      <span className={`cal-ring num status-${state}`}>{dayNum}</span>
                      {filter === "all" && <>
                        <span className={`cal-cal-bar status-${f.states.calories}`} aria-hidden="true" />
                        <span className="cal-icons">
                          {f.hasGym && <Dumbbell size={9} aria-label="Gym" />}
                          {f.hasCardio && <Footprints size={9} aria-label="Cardio" />}
                        </span>
                      </>}
                    </button>
                  );
                })}
              </div>
            )}
            {!loading && incomplete && <p className="metric-provenance" role="status">Some calendar data couldn’t load. Open the month again to retry.</p>}
            <div className="cal-legend" aria-label="Calendar key">
              {filter === "all" ? <>
                {(["good", "bad"] as const).map((status) => (
                  <span className="cal-legend-item" key={status}>
                    <span className={`cal-legend-dot status-${status}`} aria-hidden="true" />{legend.steps[status]}
                  </span>
                ))}
                {(["good", "near", "bad"] as const).map((status) => (
                  <span className="cal-legend-item" key={status}>
                    <span className={`cal-legend-bar status-${status}`} aria-hidden="true" />{legend.calories[status]}
                  </span>
                ))}
                <span className="cal-legend-item"><Dumbbell size={11} aria-hidden="true" /> Gym · <Footprints size={11} aria-hidden="true" /> Cardio</span>
              </> : Object.entries(legend[filter]).map(([status, label]) => (
                <span className="cal-legend-item" key={status}>
                  <span className={`cal-legend-dot status-${status}`} aria-hidden="true" />{label}
                </span>
              ))}
            </div>
            {filter === "steps" && (
              <button type="button" className="secondary compact" style={{ justifySelf: "start" }} onClick={onOpenStepGoalSettings}>
                Change step goal <ChevronRight size={14} />
              </button>
            )}
          </section>

          <section className="card" style={{ display: "grid", gap: ".55rem" }}>
            <div className="split-row">
              <strong>{selectedDay}</strong>
              <button
                type="button"
                className="secondary compact"
                style={{ minHeight: "32px", fontSize: ".76rem" }}
                onClick={() => {
                  onJumpToDay(selectedDay);
                  onClose();
                }}
              >
                Open in Today <ChevronRight size={14} />
              </button>
            </div>
            {(filter === "all" || filter === "calories" || filter === "protein" || filter === "steps") && (
              <div className="energy-strip cal-detail-strip" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", marginTop: 0 }}>
                {(filter === "all" || filter === "calories") && (
                  <div className="energy-cell">
                    <span>Calories</span>
                    <strong className="num">
                      {selectedNut?.totals.calories != null
                        ? `${Math.round(selectedNut.totals.calories)} / ${selectedNut.target}${
                            selectedCalDelta != null ? ` (${selectedCalDelta > 0 ? "+" : ""}${selectedCalDelta})` : ""
                          }`
                        : "—"}
                    </strong>
                  </div>
                )}
                {filter === "calories" && selectedNut?.deficit != null && (
                  <div className="energy-cell">
                    <span>{selectedNut.provisional ? "Estimated balance so far" : "Estimated energy balance"}</span>
                    <strong className="num">{Math.abs(Math.round(selectedNut.deficit))} kcal {selectedNut.deficit >= 0 ? "deficit" : "surplus"}</strong>
                  </div>
                )}
                {(filter === "all" || filter === "protein") && (
                  <div className="energy-cell">
                    <span>Protein</span>
                    <strong className="num">
                      {selectedNut?.totals.proteinG != null ? `${Math.round(selectedNut.totals.proteinG)}g` : "—"}
                      {filter === "protein" && selectedNut?.macroTargets?.proteinG != null ? ` / ${selectedNut.macroTargets.proteinG}g` : ""}
                    </strong>
                  </div>
                )}
                {(filter === "all" || filter === "steps") && (
                  <div className="energy-cell">
                    <span>Steps</span>
                    <strong className="num">{selectedSteps != null ? selectedSteps.toLocaleString("en-GB") : "—"}</strong>
                  </div>
                )}
                {filter === "all" && (
                  <div className="energy-cell">
                    <span>Strain</span>
                    <strong className="num">{selectedStrain?.overallStrain != null ? Math.round(selectedStrain.overallStrain) : "—"}</strong>
                  </div>
                )}
              </div>
            )}
            {selectedActivities.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: ".35rem" }}>
                {selectedActivities.map((a) => (
                  <span key={a.id} className="pill accent-soft" style={{ fontSize: ".72rem" }}>{a.title}</span>
                ))}
              </div>
            )}
            {(filter === "gym" || filter === "running") && !selectedActivities.length && (
              <p className="metric-provenance">{legend[filter][dayFlags(selectedDay).states[filter]]}</p>
            )}
          </section>
        </div>
      </div>
    </dialog>
  );
}
