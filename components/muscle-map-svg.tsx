"use client";

import { useMemo, useState } from "react";
import { ChevronRight, Info } from "lucide-react";
import { MUSCLE_GROUPS, type MuscleGroup } from "../lib/muscle-map";
import type { MuscleFreshnessEntry } from "../lib/training-load";
import { bodyBack, bodyFront, type AnatomyPart } from "./anatomy-paths";

const BACK_ONLY_MUSCLES = new Set<MuscleGroup>(["Back", "Glutes", "Hamstrings", "Calves"]);
const PART_GROUP: Partial<Record<string, MuscleGroup>> = {
  chest: "Chest", obliques: "Core", abs: "Core", biceps: "Biceps", triceps: "Triceps",
  trapezius: "Back", "upper-back": "Back", "lower-back": "Back", deltoids: "Shoulders",
  quadriceps: "Quads", hamstring: "Hamstrings", gluteal: "Glutes", calves: "Calves",
};
const pathsFor = (part: AnatomyPart) => [...(part.path.common ?? []), ...(part.path.left ?? []), ...(part.path.right ?? [])];

export type MuscleState = "worked" | "resting" | "rested" | "none";

/** Classified only from observed workout timing and load; never a recovery percentage. */
export function muscleState(entry?: MuscleFreshnessEntry): MuscleState {
  const hours = entry?.hoursSinceTrained;
  if (entry?.lastTrainedDay == null || hours == null) return "none";
  if (hours < 24 || (hours < 48 && ((entry.sessionLoadRatio ?? 0) >= 1.15 || entry.weeklyWorkingSets >= 6))) return "worked";
  if (hours < 72) return "resting";
  return "rested";
}
const STATE_META: Record<MuscleState, { color: string; label: string; pill: string }> = {
  worked: { color: "var(--muscle-strained)", label: "Recently worked", pill: "danger-soft" },
  resting: { color: "var(--muscle-recovering)", label: "Resting", pill: "amber-soft" },
  rested: { color: "var(--muscle-rested)", label: "Rested (3d+)", pill: "teal-soft" },
  none: { color: "var(--muscle-body)", label: "No history", pill: "" },
};
function colorFor(entry?: MuscleFreshnessEntry) {
  return STATE_META[muscleState(entry)].color;
}
function labelFor(entry: MuscleFreshnessEntry) {
  return STATE_META[muscleState(entry)].label;
}
function shortElapsed(entry: MuscleFreshnessEntry) {
  const h = entry.hoursSinceTrained;
  if (h == null) return "—";
  if (h < 1) return "<1h";
  if (h < 48) return `${Math.floor(h)}h`;
  return `${Math.floor(h / 24)}d`;
}
function elapsedLabel(entry: MuscleFreshnessEntry) {
  if (entry.hoursSinceTrained == null) return "No mapped session in 42 days";
  if (entry.hoursSinceTrained < 1) return "Trained less than an hour ago";
  if (entry.hoursSinceTrained < 48) return `Trained ${Math.floor(entry.hoursSinceTrained)}h ago`;
  return `Trained ${Math.floor(entry.hoursSinceTrained / 24)}d ago`;
}

interface MuscleFreshnessMapProps {
  entries: MuscleFreshnessEntry[];
  compact?: boolean;
  onExpandAll?: () => void;
}

export function MuscleFreshnessMap({ entries, compact = false, onExpandAll }: MuscleFreshnessMapProps) {
  const normalized = useMemo<MuscleFreshnessEntry[]>(() => {
    const byMuscle = new Map(entries.map((entry) => [entry.muscle, entry]));
    return MUSCLE_GROUPS.map((muscle) => byMuscle.get(muscle) ?? {
      muscle, freshnessPct: null, status: "unknown", lastTrainedDay: null,
      daysSinceTrained: null, weeklyWorkingSets: 0, recentLoad: 0,
    });
  }, [entries]);
  const mostWorked = [...normalized].sort((a, b) => b.recentLoad - a.recentLoad)[0]?.muscle ?? "Chest";
  const [selected, setSelected] = useState<MuscleGroup>(mostWorked);
  const [side, setSide] = useState<"front" | "back">(BACK_ONLY_MUSCLES.has(mostWorked) ? "back" : "front");
  const byMuscle = new Map(normalized.map((entry) => [entry.muscle, entry]));
  const active = byMuscle.get(selected)!;
  const worked = normalized.filter((entry) => muscleState(entry) === "worked");
  const rested = normalized.filter((entry) => muscleState(entry) === "rested");
  const hasHistory = normalized.some((entry) => muscleState(entry) !== "none");
  const anatomy = side === "front" ? bodyFront : bodyBack;
  const select = (muscle: MuscleGroup, switchSide = false) => {
    setSelected(muscle);
    if (switchSide) setSide(BACK_ONLY_MUSCLES.has(muscle) ? "back" : "front");
  };

  return (
    <div className="muscle-map-wrap">
      <div className="split-row" style={{ alignItems: "center" }}>
        <div className="muscle-view-toggle" role="group" aria-label="Anatomical view">
          {(["front", "back"] as const).map((value) => (
            <button key={value} type="button" aria-pressed={side === value}
              className={`muscle-toggle-btn ${side === value ? "is-active" : ""}`} onClick={() => setSide(value)}>
              {value === "front" ? "Front" : "Back"}
            </button>
          ))}
        </div>
        {onExpandAll && <button type="button" className="silk-chip-btn" onClick={onExpandAll}>
          All muscles <ChevronRight size={13} aria-hidden="true" />
        </button>}
      </div>

      {hasHistory && (
        <div className="muscle-summary-strip">
          {([["Recently worked", worked, "worked"], ["Rested (3d+)", rested, "rested"]] as const).map(([title, list, state]) => (
            <div key={title} className="muscle-summary-row">
              <span className="muscle-summary-title">
                <span className="muscle-chip-dot" style={{ background: STATE_META[state].color }} aria-hidden="true" />
                {title}
              </span>
              <span className="muscle-mini-chips">
                {list.length ? list.map((entry) => (
                  <button key={entry.muscle} type="button" className="muscle-mini-chip" onClick={() => select(entry.muscle, true)}>
                    {entry.muscle} · {shortElapsed(entry)}
                  </button>
                )) : <small className="muted">None</small>}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Condensed Anatomy Stage: Figure Left + Selectable Sets List Right */}
      <div className="muscle-stage muscle-stage-split">
        <div className="muscle-stage-figure">
          <svg viewBox={side === "front" ? "0 70 724 1320" : "724 70 724 1320"}
            className="muscle-svg" role="group" aria-label={`${side === "front" ? "Front" : "Back"} muscle training history; select a group for details`}>
            <title>{`Muscle training history — ${side} view`}</title>
            <desc>Colours show how recently each muscle was trained. They do not show physiological recovery.</desc>
            {anatomy.filter((part) => !PART_GROUP[part.slug]).flatMap((part) => pathsFor(part).map((d, index) => (
              <path key={`${part.slug}-${index}`} d={d} fill="var(--muscle-body)" opacity={0.65} />
            )))}
            {MUSCLE_GROUPS.map((muscle) => {
              const parts = anatomy.filter((part) => PART_GROUP[part.slug] === muscle);
              if (!parts.length) return null;
              const entry = byMuscle.get(muscle)!;
              return <g key={muscle} role="button" tabIndex={0} aria-pressed={selected === muscle}
                aria-label={`${muscle}: ${labelFor(entry)}, ${entry.weeklyWorkingSets} working sets in seven days`}
                className={`muscle-zone ${selected === muscle ? "is-selected" : ""}`}
                onClick={() => select(muscle)} onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(muscle); }
                }}>
                {parts.flatMap((part) => pathsFor(part).map((d, index) => <path key={`${part.slug}-${index}`}
                  d={d} fill={colorFor(entry)} fillOpacity={selected === muscle ? 1 : 0.78}
                  stroke={selected === muscle ? "var(--text)" : "var(--surface)"}
                  strokeWidth={selected === muscle ? 1.5 : 0.6} vectorEffect="non-scaling-stroke" />))}
              </g>;
            })}
          </svg>
        </div>

        <div className="muscle-side-list" aria-label="Muscles and 7-day working sets">
          {normalized.map((entry) => (
            <button
              key={entry.muscle}
              type="button"
              aria-pressed={selected === entry.muscle}
              className={`muscle-side-row ${selected === entry.muscle ? "is-selected" : ""}`}
              onClick={() => select(entry.muscle, true)}
            >
              <span className="muscle-chip-dot" style={{ background: colorFor(entry) }} aria-hidden="true" />
              <span className="muscle-side-name">{entry.muscle}</span>
              <span className="num muscle-side-sets">{shortElapsed(entry)} · {entry.weeklyWorkingSets}s</span>
            </button>
          ))}
        </div>
      </div>

      {/* Selected Muscle Focus Detail */}
      <div className="muscle-detail-bar" aria-live="polite" aria-atomic="true">
        <div className="split-row"><strong>{active.muscle}</strong>
          <span className={`pill ${STATE_META[muscleState(active)].pill}`}>{labelFor(active)}</span>
        </div>
        <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
          <div className="energy-cell"><span>Last trained</span><strong className="num">{active.hoursSinceTrained == null ? "—" : `${shortElapsed(active)} ago`}</strong></div>
          <div className="energy-cell"><span>7d sets</span><strong className="num">{active.weeklyWorkingSets}</strong></div>
          <div className="energy-cell"><span>vs usual</span><strong className="num">{active.sessionLoadRatio != null ? `${active.sessionLoadRatio.toFixed(2)}×` : "—"}</strong></div>
        </div>
        <p className="muted" style={{ fontSize: ".74rem", margin: 0 }}>
          Based on workout timing &amp; set load. Recovery percentage unavailable.
        </p>
      </div>

      {/* Key & Notes Underneath */}
      <div className="muscle-key-row" aria-label="Anatomy color key">
        {[
          ["var(--muscle-strained)", "Recently worked", "<48h"],
          ["var(--muscle-recovering)", "Resting", "1–3d"],
          ["var(--muscle-rested)", "Rested (3d+)", "3d+"],
          ["var(--muscle-body)", "No history", "none logged"],
        ].map(([color, title, sub]) => (
          <div key={title} className="muscle-key-item">
            <span className="muscle-chip-dot" style={{ background: color }} aria-hidden="true" />
            <span>
              <strong>{title}</strong>
              {!compact && <small> ({sub})</small>}
            </span>
          </div>
        ))}
      </div>

      {!compact && (
        <div className="muscle-pacing-banner">
          <span className="muscle-pacing-icon" aria-hidden="true"><Info size={15} /></span>
          <div><strong>Training history, not tissue recovery</strong>
            <p>Exercise names estimate the muscles worked. Sets and elapsed time cannot confirm readiness or repair. Use soreness, performance and how you feel alongside this history.</p>
          </div>
        </div>
      )}
    </div>
  );
}
