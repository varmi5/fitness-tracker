const spelling: Record<string, string> = {
  yoghurt: "yogurt", dal: "dhal", potatoes: "potato", tomatoes: "tomato",
  choc: "chocolate", chocs: "chocolate", lite: "light", fries: "fries", frozen: "frozen",
};
const linkingWords = new Set(["a", "of", "and", "n", "the"]);
const distinctFoods = new Set(["bread", "bream"]);

export function normaliseFoodText(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

export function foodSearchWords(value: string) {
  return normaliseFoodText(value)
    .replace(/^on (?=hot |protein |whey )/, "optimum nutrition ")
    .replace(/\bjacket(?:s)?\b/g, "jacket")
    .replace(/\b(?:ready )?baked jacket\b/g, "jacket")
    .replace(/\bbaked potato(?:es)?\b|\bpotato(?:es)? baked\b/g, "jacket potato")
    .replace(/\bjacket\b(?! potato(?:es)?\b)/g, "jacket potato")
    .split(" ").filter((word) => word && !linkingWords.has(word))
    .map((word) => spelling[word] ?? (word.length >= 4 && /^[a-z]+[^su]s$/.test(word) && !word.endsWith("ss") ? word.slice(0, -1) : word));
}

function near(a: string, b: string) {
  if (a.length < 3 || b.length < 3 || /\d/.test(a + b) || Math.abs(a.length - b.length) > 1) return false;
  if (distinctFoods.has(a) && distinctFoods.has(b)) return false;
  let first = 0;
  while (first < Math.min(a.length, b.length) && a[first] === b[first]) first++;
  if (a.length === b.length) {
    return a.slice(first + 1) === b.slice(first + 1) ||
      (a[first] === b[first + 1] && a[first + 1] === b[first] && a.slice(first + 2) === b.slice(first + 2));
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.slice(first) === long.slice(first + 1);
}

/** Exact and partial token scores stay separate from typo matches. */
export function foodWordScore(candidates: readonly string[], terms: readonly string[]) {
  if (!terms.length) return 0;
  const used = new Set<number>();
  let penalty = 0;
  for (const term of terms) {
    let best = Infinity;
    let index = -1;
    for (const [i, word] of candidates.entries()) {
      if (used.has(i)) continue;
      const score = word === term ? 0 : term.length >= 3 && word.startsWith(term) ? 5 : near(term, word) ? 30 : Infinity;
      if (score < best) { best = score; index = i; }
      if (best === 0) break;
    }
    if (index < 0) return Infinity;
    used.add(index);
    penalty += best;
  }
  if (terms.length > 1 && penalty >= 30 && used.size > 1 && Math.max(...used) - Math.min(...used) > terms.length) return Infinity;
  if (penalty < 30 && candidates.join(" ").includes(terms.join(" "))) penalty -= 1;
  const buriedSingleWord = terms.length === 1 && !used.has(0) ? 0.4 : 0;
  return penalty + buriedSingleWord + Math.min(0.9, Math.max(0, candidates.length - terms.length) / 25);
}

export function foodMatchScore(name: string, query: string) {
  return foodWordScore(foodSearchWords(name), foodSearchWords(query));
}
