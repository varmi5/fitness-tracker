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
  const alcoholFromDiary = streaks?.selectedDay === day && streaks.selectedDrinkFromDiary;
  const canEdit = streaks?.selectedDay === day && day <= streaks.today && !busy;
  const date = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <section className="card streaks-card" aria-label="Streaks">
      <div className="split-row">
        <h2 className="section-title"><Flame size={18} aria-hidden="true" /> Streaks</h2>
        <button type="button" className="secondary compact" onClick={onNotifications}>Notifications</button>
      </div>
      <div className="streaks-counts">
        <div><strong className="num">{streaks ? `${streaks.foodDays}d` : "—"}</strong><span>Food logging</span></div>
        <div><strong className="num">{streaks ? `${streaks.alcoholFreeDays}d` : "—"}</strong><span>Alcohol-free</span></div>
      </div>
      <button type="button" className="secondary compact" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {alcoholFromDiary ? `Alcohol in diary · ${date}` : `Alcohol check-in for ${date}`}
      </button>
      {expanded && (
        <div className="streaks-checkin">
          {alcoholFromDiary ? <p className="metric-provenance">Counted from your food diary. Edit or remove the drink there to correct this check-in.</p> : <div className="button-row" role="group" aria-label={`Alcohol check-in for ${date}`}>
            <button type="button" className={entry === false ? "compact" : "secondary compact"} aria-pressed={entry === false}
              disabled={!canEdit} onClick={() => void save(false)}>Alcohol-free</button>
            <button type="button" className={entry === true ? "compact" : "secondary compact"} aria-pressed={entry === true}
              disabled={!canEdit} onClick={() => void save(true)}>Log alcohol</button>
            {entry !== null && <button type="button" className="secondary compact" disabled={!canEdit} onClick={() => void save(null)}>Clear</button>}
          </div>}
          <p className="metric-provenance">Alcohol-free streaks count consecutive days you check in.</p>
          {streaks?.lastDrink && <p className="metric-provenance">Last drink logged {streaks.lastDrink}{streaks.daysSinceDrink === 0 ? " · today" : ` · ${streaks.daysSinceDrink}d ago`}</p>}
        </div>
      )}
      {message && <div className="split-row">
        <small role="status">{message}</small>
        {message === "Couldn’t load streaks." && <button type="button" className="secondary compact" onClick={() => setRefresh((value) => value + 1)}>Retry</button>}
      </div>}
    </section>
  );
}
