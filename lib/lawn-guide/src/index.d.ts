// Type declarations for the plain-JS lawn guide package.

export type IssueKey = "bare" | "weeds" | "dry" | "thin" | "shade";
export type TreatmentType = "fertilizer" | "weedKiller" | "seed";
export type TreatmentWhen = "thisWeek" | "1-2weeks" | "3-4weeks";
export interface Treatment {
  type: TreatmentType;
  /** "unknown" is treated as "thisWeek". */
  when: TreatmentWhen | "unknown";
}

export interface GuideIssue {
  label: string;
  keywords: string[];
  tip: string;
  weeks: number[];
}

export interface GrassType {
  label: string;
  season: "cool" | "warm" | "unknown";
  mow: { height: string; frequency: string };
  water: { amount: string; timing: string };
  fertilize: string;
  dormant: { mow: string; water: string; fertilize: string };
}

export interface LawnGuide {
  grassTypes: Record<string, GrassType>;
  issues: Record<IssueKey, GuideIssue>;
  regions: Record<string, { name: string; climate: string }>;
  climateNotes: Record<string, string>;
  seedingMonths: Record<GrassType["season"], number[]>;
  noFeedingMonths: Record<GrassType["season"], number[]>;
  dormantMonths: Record<GrassType["season"], Record<string, number[]>>;
  treatments: Record<TreatmentType, { label: string; past: string }>;
  treatmentWhen: Record<TreatmentWhen, { label: string; phrase: string; daysAgo: number }>;
  treatmentRules: {
    fertilizer: { noFertilizerWeeks: number };
    weedKiller: { noWeedKillerWeeks: number; noSeedingWeeks: number };
    seed: { noWeedKillerOnSeededSpots: boolean; noMowingSeededSpots: boolean };
  };
  treatmentText: { labelWarning: string; seededMow: string; weedsHandPull: string; noWeedKillerOnSeed: string };
  weatherRules: {
    dryDayMaxRain: number;
    heavyRain: number;
    reduceWateringRain: number;
    noFeedRain: number;
    feedRainWindowDays: number;
    noFeedBelowF: number;
  };
  weatherText: { reduceWatering: string; unavailable: string };
  pageLimits: {
    waitSlowNoticeSeconds: number;
    waitMaxSeconds: number;
    analysisStepSeconds: number[];
    rewriteMaxChars: number;
    maxRewrites: number;
  };
}

export declare const lawnGuide: LawnGuide;

export declare function detectIssues(
  currentDescription: string,
  desiredDescription: string,
): Array<GuideIssue & { key: IssueKey }>;

export interface RuleBasedPlanWeek {
  week: number;
  title: string;
  mow: string;
  water: string;
  fertilize: string;
  extra: string[];
}

export interface RuleBasedPlan {
  summary: string;
  /** One sentence on what recent treatments rule out, or "". */
  treatmentNote: string;
  region: { name: string; climate: string };
  grassLabel: string;
  issues: Array<GuideIssue & { key: IssueKey }>;
  weeks: RuleBasedPlanWeek[];
}

export declare function generatePlan(inputs: {
  zip: string;
  grassType: string;
  /** YYYY-MM-DD; defaults to the local date. */
  today?: string;
  currentDescription?: string;
  desiredDescription?: string;
  currentPhotoCount?: number;
  desiredPhotoCount?: number;
  issueKeys?: string[];
  treatments?: Treatment[];
  /** Live forecast; only week 1 uses it. Omit or null when unavailable. */
  forecast?: Forecast | null;
}): RuleBasedPlan;

// planRules.js
export declare const MONTHS: string[];
export declare const RESEED_REMINDER: string;
export type PlanTopic = "seeding" | "weeds" | "shade";
export declare const TOPIC_PATTERNS: Record<PlanTopic, { allowedBy: IssueKey[]; allowedByTreatment: TreatmentType[]; pattern: RegExp }>;
export declare const PLAN_WEEKS: number;
export declare function weekList(weeks: number[]): string;
export interface PlanWeekDates {
  week: number;
  start: Date;
  end: Date;
  dates: string;
}
export declare function seasonOf(date: Date): string;
export declare function planWeeks(today: string): PlanWeekDates[];
export declare function seedingWeek(today: string, season: GrassType["season"], blocked?: number[]): number | null;
export declare function isDormant(grassType: string, zip: string, date: Date): boolean;
export declare function weeklyWateringIn(week: { water: string; extra: string[] }): string | null;
export declare function feedingAllowed(grassType: string, zip: string, date: Date): boolean;
export declare function saysNoFeeding(text: string): boolean;
export declare function titleSeasonMismatch(title: string, week: PlanWeekDates): string | null;
export declare function amountsIn(text: string): string[];
export declare function allowedAmounts(grassType: string, issueKeys: string[], extraText?: string): Set<string>;

// treatments.js
export interface BlockedWeeks {
  fertilizer: number[];
  weedKiller: number[];
  /** Only the weeks blocked by the wait after weed killer (not by new seed). */
  weedKillerFromSpray: number[];
  seeding: number[];
  seedApplied: boolean;
}
export interface PlanWeekText {
  week: number;
  mow: string;
  water: string;
  fertilize: string;
  extra: string[];
}
export type BlockedAction = "fertilizer" | "weedKiller" | "seeding";
export declare function normalizeWhen(when: string | undefined): TreatmentWhen;
export declare function normalizeTreatments(list: Array<{ type: string; when?: string }> | undefined): Array<{ type: TreatmentType; when: TreatmentWhen }>;
export declare function blockedWeeks(treatments: Treatment[] | undefined): BlockedWeeks;
export declare function treatmentNote(treatments: Treatment[] | undefined): string;
export declare function treatmentRuleLines(treatments: Treatment[] | undefined): string[];
export declare function actionsInWeek(week: Omit<PlanWeekText, "week">): Record<BlockedAction, string | null>;
export declare function blockedActionWeeks(
  plan: { weeks: PlanWeekText[] },
  blocked: BlockedWeeks,
  options?: { weedsConfirmed?: boolean; seedingConfirmed?: boolean },
): Array<{ action: BlockedAction; weeks: number[]; example: string }>;
export declare function treatmentViolations(
  plan: { weeks: PlanWeekText[] },
  treatments: Treatment[] | undefined,
  options?: { weedsConfirmed?: boolean; seedingConfirmed?: boolean },
): Array<{ check: string; fix: string }>;
export declare function issueTipForWeek(key: IssueKey, week: number, blocked: BlockedWeeks): string;

// weatherRules.js
export interface ForecastDay {
  date: string; // YYYY-MM-DD
  high: number; // °F
  low: number; // °F
  rain: number; // inches
  rainChance: number | null; // %
}
export interface Forecast {
  days: ForecastDay[];
}
export interface Week1WeatherDay extends ForecastDay {
  name: string;
  dry: boolean;
  mowOk: boolean;
  feedOk: boolean;
  afterHeavy: boolean;
  nearHeavyRain: boolean;
  frost: boolean;
}
export interface Week1Weather {
  days: Week1WeatherDay[];
  totalRain: number;
  reduceWatering: boolean;
  mowDays: string[];
  feedDays: string[];
}
export declare const DAY_NAMES: string[];
export declare function dayName(ymd: string): string;
export declare function week1Weather(forecast: Forecast | null | undefined, today: string): Week1Weather | null;
export declare function forecastLines(weather: Week1Weather | null): string[];
export declare function forecastAmountText(weather: Week1Weather | null): string;
export declare function recommendedDays(text: string): string[];
export declare function namedDays(text: string): string[];
export declare function weatherViolations(
  plan: { weeks: Array<PlanWeekText & { title: string; why?: string }> },
  weather: Week1Weather | null,
  options?: { week1Dormant?: boolean },
): Array<{ check: string; fix: string }>;
