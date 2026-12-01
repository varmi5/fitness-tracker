// PostgreSQL and JavaScript both use these patterns. Avoid engine-specific word boundaries.
function wordPattern(choices: string[]) {
  return new RegExp(`(^|[^a-z0-9])(${choices.join("|")})([^a-z0-9]|$)`, "i");
}

const namedDrink = wordPattern([
  "beers?|lagers?|ales?|ipas?|stouts?|pilsners?|guinness|ciders?",
  "heineken|stella artois|peroni|carling|budweiser|madri|madrí|strongbow|magners",
  "wines?|champagne|prosecco|cava|sangria",
  "vodka|gin|whisk(?:y|ey|ies|eys)|bourbon|tequila|mezcal|rum|brandy|cognac|liqueurs?|sake|soju",
  "hard seltzer|hard kombucha|alcohol(?:ic)? (?:drinks?|beverages?|cocktails?)",
  "margaritas?|mojitos?|martinis?|negronis?|aperol spritz",
]);
// A standalone pub order can imply beer. A pint used as a unit, such as a pint of milk, cannot.
export const alcoholDrinkName = new RegExp(
  `${namedDrink.source}|^[ \t]*(?:(?:a|one|half[ -]a|[0-9]+) +)?pints?[.!]?[ \t]*$`, "i",
);

export const alcoholNameExclusion = wordPattern([
  "alcohol[ -]?free|non[ -]?alcoholic|no[ -]?alcohol|zero[ -]?alcohol|dealcoholi[sz]ed|virgin|mocktails?",
  "0[.,]0+|0 *%|guinness (?:0|zero)",
  "ginger beer|ginger ale|root beer|butter[ -]?beer|sparkling (?:apple )?cider",
  "wine gums?|vinegar|cooking wine|batter(?:ed)?|braised|marinad(?:e|ed)|sauces?|grav(?:y|ies)|extract",
  "breads?|cakes?|chocolates|ice cream|raisins?|flavou?ring",
]);

export function isAlcoholDiaryItem(name: string) {
  return alcoholDrinkName.test(name) && !alcoholNameExclusion.test(name);
}

export function diaryMealContainsAlcohol(meal: { items: { name: string }[] } | undefined) {
  return meal?.items.some((item) => isAlcoholDiaryItem(item.name)) ?? false;
}
