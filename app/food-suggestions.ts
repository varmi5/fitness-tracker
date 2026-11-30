"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { calculateFoodPortion, type FoodDefinition } from "../lib/food-catalogue-model";
import type { FoodResult, FoodView } from "../lib/food-discovery";
import type { MealItemInput } from "../lib/nutrition-model";
import type { FoodLibrary } from "./types";

export interface FoodChoice {
  key: string;
  name: string;
  detail: string;
  source: string;
  items: MealItemInput[];
  food?: FoodDefinition;
  savedFoodId?: string;
  isFavourite?: boolean;
  history?: FoodResult["history"];
  ingredients?: string;
  cookingMethod?: string;
}

export function definitionChoice(food: FoodDefinition, savedFoodId?: string, isFavourite = false, prior?: MealItemInput): FoodChoice {
  const oldPortion = !food.details?.usualPortion && prior?.amount ? food.portions.find((portion) => portion.id === prior.portionId || (!prior.portionId && portion.id === prior.unit)) : undefined;
  const portion = oldPortion ?? food.portions.find((p) => p.id === food.defaultPortionId) ?? food.portions[0];
  const amount = oldPortion ? prior!.amount! : portion.defaultAmount;
  const item = calculateFoodPortion(food, portion.id, amount);
  const detail = ["g", "ml", "kg", "l", "oz"].includes(portion.unit) ? `${amount} ${portion.unit}` :
    amount === 1 ? portion.label : `${amount} × ${portion.label}`;
  return { key: savedFoodId ?? food.id, name: item.name, detail, source: food.source, items: [{ ...item, savedFoodId: savedFoodId ?? null }],
    food, savedFoodId, isFavourite };
}

function choiceFor(result: FoodResult): FoodChoice {
  const savedFoodId = result.savedFoodId ?? undefined;
  const common = { key: result.id, history: result.history, isFavourite: result.isFavourite,
    savedFoodId, ingredients: result.ingredients, cookingMethod: result.cookingMethod };
  if (result.templateItems?.length) return { name: result.name, source: "Meal template", detail: `${result.templateItems.length} items`,
    items: result.templateItems, ...common };
  return { ...definitionChoice(result.food!, savedFoodId, result.isFavourite, result.history?.item), ...common };
}

type SearchValue = { key: string; library: FoodLibrary };
type Page = { key: string; results: FoodResult[]; cursor: string | null };
type Completion = { key: string; stage: "loading" | "done" | "failed" };

export function useFoodSuggestions(query: string, view: FoodView, enabled = true) {
  const text = query.trim().slice(0, 100);
  const key = JSON.stringify([view, text.toLowerCase()]);
  const [local, setLocal] = useState<SearchValue | null>(null);
  const [online, setOnline] = useState<SearchValue | null>(null);
  const [localStatus, setLocalStatus] = useState<Completion | null>(null);
  const [onlineStatus, setOnlineStatus] = useState<Completion | null>(null);
  const [more, setMore] = useState<Page | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const cache = useRef(new Map<string, { value: FoodLibrary; expires: number }>());
  const pages = useRef<AbortController | null>(null);
  const fetchProducts = view === "all" && text.length >= 3;

  useEffect(() => {
    const invalidate = () => { cache.current.clear(); setRevision((v) => v + 1); };
    window.addEventListener("fitnesstrackr:sync", invalidate);
    window.addEventListener("focus", invalidate);
    return () => {
      window.removeEventListener("fitnesstrackr:sync", invalidate);
      window.removeEventListener("focus", invalidate);
    };
  }, []);

  useEffect(() => {
    pages.current?.abort();
    pages.current = null;
    setMore(null); setLoadingMore(false); setPageError(null);
    if (!enabled) return;
    const abort = new AbortController();
    const params = new URLSearchParams({ q: text, view });
    const timers: ReturnType<typeof setTimeout>[] = [];
    function fetchStage(extended: boolean, delay: number) {
      const setStatus = extended ? setOnlineStatus : setLocalStatus;
      const setValue = extended ? setOnline : setLocal;
      const cacheKey = key + (extended ? ":products" : "");
      const cached = cache.current.get(cacheKey);
      if (cached && cached.expires > Date.now()) {
        setValue({ key, library: cached.value });
        setStatus({ key, stage: "done" });
        return;
      }
      setValue((value) => value?.key === key ? value : null);
      setStatus({ key, stage: "loading" });
      timers.push(setTimeout(async () => {
        try {
          const request = new URLSearchParams(params);
          if (extended) request.set("products", "1");
          const res = await fetch(`/api/foods?${request}`, { signal: abort.signal, cache: "no-store" });
          if (!res.ok) throw new Error("Search is unavailable");
          const library: FoodLibrary = await res.json();
          if (abort.signal.aborted) return;
          if (!library.providerMessage) {
            cache.current.delete(cacheKey);
            if (cache.current.size >= 30) cache.current.delete(cache.current.keys().next().value!);
            cache.current.set(cacheKey, { value: library, expires: Date.now() + 20_000 });
          }
          setValue({ key, library });
          setStatus({ key, stage: "done" });
        } catch {
          if (!abort.signal.aborted) setStatus({ key, stage: "failed" });
        }
      }, delay));
    }
    fetchStage(false, text ? 160 : 0);
    if (fetchProducts) fetchStage(true, 650);
    return () => { timers.forEach(clearTimeout); abort.abort(); pages.current?.abort(); };
  }, [key, text, view, enabled, fetchProducts, revision]);

  const localLibrary = local?.key === key ? local.library : null;
  const onlineLibrary = fetchProducts && online?.key === key && onlineStatus?.key === key && onlineStatus.stage === "done" ? online.library : null;
  const library = onlineLibrary ?? localLibrary;
  const extra = more?.key === key ? more : null;
  const nextCursor = extra ? extra.cursor : (library?.nextCursor ?? null);
  const productSearching = enabled && fetchProducts && (onlineStatus?.key !== key || onlineStatus.stage === "loading");
  const failed = enabled && !library && localStatus?.key === key && localStatus.stage === "failed";
  const suggestions = useMemo(() => {
    const combined = [...(library?.results ?? []), ...(extra?.results ?? [])];
    const unique = new Map(combined.map((result) => [result.id, result]));
    return [...unique.values()].map(choiceFor);
  }, [library, extra]);

  async function loadMore() {
    if (!enabled || !nextCursor || pages.current || productSearching) return;
    const abort = new AbortController();
    pages.current = abort;
    setLoadingMore(true); setPageError(null);
    try {
      const params = new URLSearchParams({ q: text, view, cursor: nextCursor });
      if (onlineLibrary && !onlineLibrary.providerMessage) params.set("products", "1");
      const res = await fetch(`/api/foods?${params}`, { signal: abort.signal, cache: "no-store" });
      if (!res.ok) throw new Error("Couldn’t load more foods.");
      const value: FoodLibrary = await res.json();
      if (!abort.signal.aborted) setMore((old) => ({ key, results: [...(old?.key === key ? old.results : []), ...value.results], cursor: value.nextCursor }));
    } catch {
      if (!abort.signal.aborted) setPageError("Couldn’t load more foods. Try again.");
    } finally {
      if (pages.current === abort) { pages.current = null; setLoadingMore(false); }
    }
  }

  return {
    suggestions, library, searching: enabled && !library && !failed, productSearching, failed,
    providerMessage: onlineLibrary?.providerMessage ?? (onlineStatus?.key === key && onlineStatus.stage === "failed"
      ? "Branded search is unavailable. Your foods and UK catalogue still work." : null),
    refresh: () => { cache.current.clear(); setRevision((v) => v + 1); },
    loadMore, loadingMore, nextCursor, pageError,
  };
}
