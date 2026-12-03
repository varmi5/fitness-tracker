export const CALORIE_TOLERANCE_KCAL = 50;
export const STEP_GOAL_TOLERANCE_PERCENT = 3;

export type CalendarStatus = "good" | "near" | "bad" | "none";

export function calorieCalendarStatus(calories: number | null | undefined, target: number | null | undefined, bulk: boolean): CalendarStatus {
  if (calories == null || target == null || target <= 0) return "none";
  const miss = bulk ? target - calories : calories - target;
  return miss <= 0 ? "good" : miss <= CALORIE_TOLERANCE_KCAL ? "near" : "bad";
}

export function proteinCalendarStatus(protein: number | null | undefined, target: number | null | undefined): CalendarStatus {
  if (protein == null || target == null || target <= 0) return "none";
  return protein >= target ? "good" : protein >= target * 0.9 ? "near" : "bad";
}

export function stepCalendarStatus(steps: number | null | undefined, target: number): CalendarStatus {
  if (steps == null) return "none";
  return steps * 100 >= target * (100 - STEP_GOAL_TOLERANCE_PERCENT) ? "good" : "bad";
}

export function isRunningWorkout(title: string) {
  return /\b(?:run(?:ning|s)?|jog(?:ging|s)?|sprint(?:ing|s)?)\b/i.test(title);
}
