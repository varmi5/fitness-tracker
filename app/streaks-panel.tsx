"use client";

import { useEffect, useRef, useState } from "react";
import { Flame } from "lucide-react";
import type { streaksForAccount } from "../lib/streaks";

type Streaks = Awaited<ReturnType<typeof streaksForAccount>>;

export function StreaksPanel({ day, mealCount, calories, diaryAlcohol, onNotifications }: {
  day: string;
  mealCount: number;
  calories: number | null;
  diaryAlcohol: boolean;
  onNotifications: () => void;
}) {
  const [streaks, setStreaks] = useState<Streaks | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const activeDay = useRef(day);
  activeDay.current = day;

  useEffect(() => {
    const controller = new AbortController();
    setMessage("");
    async function load() {
      try {
        const res = await fetch(`/api/streaks?day=${day}`, { signal: controller.signal, cache: "no-store" });
        if (!res.ok) throw new Error();
        const result = await res.json() as Streaks;
        if (!controller.signal.aborted) setStreaks(result);
      } catch {
        if (!controller.signal.aborted) setMessage("Couldn’t load streaks.");
      }
    }
    void load();
    return () => controller.abort();
  }, [day, mealCount, calories, diaryAlcohol, refresh]);

  useEffect(() => {
    const reload = () => setRefresh((value) => value + 1);
    window.addEventListener("fitnesstrackr:sync", reload);
    return () => window.removeEventListener("fitnesstrackr:sync", reload);
  }, []);

  async function save(drank: boolean | null) {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/streaks", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ day, drank }),
      });
      if (!res.ok) throw new Error();
      const result = await res.json() as Streaks;
      if (activeDay.current === day) {
        setStreaks(result);
        setMessage(drank == null ? "Check-in cleared." : "Check-in saved.");
      } else {
        setRefresh((value) => value + 1);
      }
    } catch {
      if (activeDay.current === day) setMessage("Couldn’t save your check-in. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const entry = streaks?.selectedDay === day ? streaks.selectedDrink : null;
  const source = streaks?.selectedDay === day ? streaks.selectedDrinkSource : null;
  const alcoholFromDiary = source === "diary-alcohol";
  const autoDiaryFree = source === "diary-auto";
  const canEdit = streaks?.selectedDay === day && day <= streaks.today && !busy;
  const date = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <section className="card streaks-card" aria-label="Streaks">
      <div className="split-row">
        <div style={{ display: "inline-flex", alignItems: "center", gap: ".55rem", flexWrap: "wrap" }}>
          <span className="eyebrow" style={{ display: "inline-flex", alignItems: "center", gap: ".3rem" }}>
            <Flame size={14} aria-hidden="true" style={{ color: "var(--accent)" }} /> Streaks
          </span>
          <span className="pill num">{streaks ? `${streaks.foodDays}d food` : "—"}</span>
          <span className="pill teal-soft num">{streaks ? `${streaks.alcoholFreeDays}d no alcohol` : "—"}</span>
        </div>
        <button type="button" className="secondary compact" style={{ minHeight: "30px", padding: ".15rem .55rem", fontSize: ".72rem" }} onClick={onNotifications}>Alerts</button>
      </div>
      <div className="split-row" style={{ gap: ".4rem" }}>
        <button type="button" className="secondary compact" style={{ minHeight: "34px", fontSize: ".78rem" }} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {alcoholFromDiary
            ? `Alcohol in diary · ${date}`
            : autoDiaryFree
              ? `Alcohol-free (from diary) · ${date}`
              : entry === false
                ? `Alcohol-free · ${date}`
                : entry === true
                  ? `Drank · ${date}`
                  : `Alcohol check-in · ${date}`}
        </button>
        {streaks?.lastDrink && (
          <span className="num" style={{ fontSize: ".72rem", color: "var(--muted)" }}>
            Last drink {streaks.daysSinceDrink === 0 ? "today" : `${streaks.daysSinceDrink}d ago`}
          </span>
        )}
      </div>
      {expanded && (
        <div className="streaks-checkin">
          {alcoholFromDiary ? (
            <p className="metric-provenance">Counted from your MCP/food diary drink. Edit or delete the drink to change.</p>
          ) : autoDiaryFree ? (
            <div className="split-row" style={{ gap: ".5rem", flexWrap: "wrap" }}>
              <span className="metric-provenance" style={{ margin: 0 }}>Auto-marked alcohol-free from your {date} food diary.</span>
              <button type="button" className="secondary compact" disabled={!canEdit} onClick={() => void save(true)}>Log alcohol</button>
            </div>
          ) : (
            <>
              <div className="button-row" role="group" aria-label={`Alcohol check-in for ${date}`}>
                <button type="button" className={entry === false ? "compact" : "secondary compact"} aria-pressed={entry === false}
                  disabled={!canEdit} onClick={() => void save(false)}>Alcohol-free</button>
                <button type="button" className={entry === true ? "compact" : "secondary compact"} aria-pressed={entry === true}
                  disabled={!canEdit} onClick={() => void save(true)}>Log alcohol</button>
                {entry !== null && <button type="button" className="secondary compact" disabled={!canEdit} onClick={() => void save(null)}>Clear</button>}
              </div>
              <p className="metric-provenance">Finished tracked days with no drinks auto-count; MCP/diary drinks auto-reset.</p>
            </>
          )}
        </div>
      )}
      {message && <div className="split-row">
        <small role="status">{message}</small>
        {message === "Couldn’t load streaks." && <button type="button" className="secondary compact" onClick={() => setRefresh((value) => value + 1)}>Retry</button>}
      </div>}
    </section>
  );
}
