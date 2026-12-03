/**
 * Runs the cases in evaluation/test-cases.json against the two API endpoints
 * and writes evaluation/results.md.
 *
 * For each case:
 *   1. POST /api/analyze-yard with the case input.
 *   2. Confirm the issues marked "present" and every recent treatment (form
 *      answers merged with detected ones), as the review screen pre-checks them.
 *   3. POST /api/generate-plan with those, the detected goals, and a fixed
 *      forecast (x-weather-fixture header, so runs are repeatable).
 *   4. For a "rewrite" case, POST /api/generate-plan again with the first plan
 *      and the change request (the "Not quite right?" box).
 *   5. Check every "expect" rule against the final plan and record PASS/FAIL.
 *
 * Usage: pnpm --filter @workspace/scripts run test-cases
 * Env:   API_BASE_URL (default http://localhost:80/api)
 *        TODAY        (YYYY-MM-DD, default: this machine's local date; a case's own "today" wins)
 * Exits with code 1 if any rule fails.
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  lawnGuide,
  planWeeks,
  seasonOf,
  feedingAllowed,
  saysNoFeeding,
  titleSeasonMismatch,
  amountsIn,
  allowedAmounts,
  TOPIC_PATTERNS,
  weeklyWateringIn,
  isDormant,
  normalizeTreatments,
  treatmentRuleLines,
  actionsInWeek,
  week1Weather,
  forecastAmountText,
  weatherViolations,
  recommendedDays,
  type PlanTopic,
} from "@workspace/lawn-guide";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CASES_FILE = path.join(ROOT, "evaluation/test-cases.json");
const RESULTS_FILE = path.join(ROOT, "evaluation/results.md");
const API = (process.env.API_BASE_URL ?? "http://localhost:80/api").replace(/\/$/, "");

type IssueKey = "bare" | "weeds" | "dry" | "thin" | "shade";
type Status = "present" | "absent" | "unclear";
type Topic = PlanTopic;

type ExpectRule =
  | { rule: "issue"; key: IssueKey; status: Status | "not-present" }
  | { rule: "noIssuePresent" }
  | { rule: "noWeekTitle"; title: string }
  | { rule: "planExcludes"; topics: Topic[] }
  | { rule: "feedingTiming" }
  | { rule: "seasonTitles" }
  | { rule: "amountsFromGuide" }
  | { rule: "noWeeklyWatering"; weeks: number[] }
  | { rule: "planSource"; source: "ai" | "fallback" }
  /** The yard reader found this treatment, with evidence quoted from currentDescription. */
  | { rule: "treatmentDetected"; type: TreatmentType }
  /** None of these plan weeks recommends the action. */
  | { rule: "treatmentBlocked"; action: "fertilizer" | "weedKiller" | "seeding"; weeks: number[] }
  /** The plan's treatment sentence exists and mentions each phrase. */
  | { rule: "treatmentNote"; mentions: string[] }
  /** One of the week-1 weather checks shared with the server. */
  | { rule: "weather"; check: "forecast-days" | "weather-fertilizer" | "mow-dry-day" }
  /** The forecast failed: the plan still came back, with the "weather unavailable" note. */
  | { rule: "weatherUnavailable" }
  /** Rewrite: watering steps changed from the first plan to hose/rain-based advice. */
  | { rule: "rewriteWater" }
  /** Rewrite: the plan has a request note (matching the pattern, if given). */
  | { rule: "requestNote"; pattern?: string };

type TreatmentType = "fertilizer" | "weedKiller" | "seed";
type When = "thisWeek" | "1-2weeks" | "3-4weeks" | "unknown";
interface Treatment { type: TreatmentType; when: When }
interface ForecastDay { date: string; high: number; low: number; rain: number; rainChance: number | null }

interface TestCase {
  id: string;
  name: string;
  /** Ask the server to skip the AI and return the rule-based plan (dev-only header). */
  skipAi?: boolean;
  /** The plan date (YYYY-MM-DD); default TODAY or this machine's date. */
  today?: string;
  /** Recent treatments answered on the form. */
  treatments?: Treatment[];
  /**
   * Week-1 forecast fixture: "fail" (lookup failed), { "rainOn": { "2": 1.2 } }
   * (dry mild days except these 1-based days' rain in inches), or nothing (all
   * dry mild days).
   */
  weather?: "fail" | { rainOn?: Record<string, number> };
  /** "Not quite right?" request applied to the first plan. */
  rewrite?: string;
  input: { zip: string; grassType: string; currentDescription: string; desiredDescription: string };
  expect: ExpectRule[];
}

interface Analysis {
  source: "ai" | "fallback";
  issues: Array<{ key: IssueKey; status: Status; evidence: string; severity: string }>;
  goals: string[];
  otherConcerns: string[];
  recentTreatments?: Array<{ type: TreatmentType; evidence: string; when: When }>;
}

interface Plan {
  source: "ai" | "fallback";
  summary: string;
  treatmentNote?: string;
  requestNote?: string;
  weather?: { status: "live" | "unavailable"; note?: string; days?: ForecastDay[] };
  weeks: Array<{ week: number; title: string; mow: string; water: string; fertilize: string; extra: string[]; why?: string }>;
}

interface CheckResult {
  pass: boolean;
  text: string;
}

function localToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

/** The forecast fixture for a case: null when it should fail. */
function fixtureFor(tc: TestCase, today: string): { days: ForecastDay[] } | null {
  if (tc.weather === "fail") return null;
  const rainOn = tc.weather?.rainOn ?? {};
  return {
    days: Array.from({ length: 7 }, (_, i) => {
      const rain = rainOn[String(i + 1)] ?? 0;
      return { date: addDays(today, i), high: 64, low: 46, rain, rainChance: rain ? 90 : 10 };
    }),
  };
}

/** Form answers first, then detected ones of other types (what the review screen pre-checks). */
function mergeTreatments(fromForm: Treatment[], detected: Analysis["recentTreatments"] = []): Treatment[] {
  const out = [...fromForm];
  for (const t of detected) if (!out.some((f) => f.type === t.type)) out.push({ type: t.type, when: t.when });
  return out;
}

async function post<T>(
  endpoint: string,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<{ data: T; ms: number }> {
  // (Plain JSON reply: no "Accept: application/x-ndjson", so no streamed stages.)
  const started = Date.now();
  const res = await fetch(`${API}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...extraHeaders },
    body: JSON.stringify(body),
  });
  const ms = Date.now() - started;
  if (!res.ok) throw new Error(`${endpoint} returned ${res.status}: ${await res.text()}`);
  return { data: (await res.json()) as T, ms };
}

function planText(plan: Plan): string {
  return [
    plan.summary,
    plan.requestNote ?? "",
    ...plan.weeks.flatMap((w) => [w.title, w.mow, w.water, w.fertilize, w.why ?? "", ...w.extra]),
  ].join("\n");
}

interface PlanContext {
  input: TestCase["input"];
  confirmedKeys: IssueKey[];
  today: string;
  treatments: Treatment[];
  forecast: { days: ForecastDay[] } | null;
  /** Rewrite cases: the plan before the change request. */
  firstPlan?: Plan;
}

const NO_SPRINKLER = /\b(no|not|don'?t|do not|without|instead of|skip)\b[^.]*\bsprinklers?\b|\bsprinklers?\b[^.]*\b(isn'?t|not|unavailable)\b/i;
const HOSE_OR_RAIN = /\b(hose|watering can|soaker|by hand|hand[- ]water\w*|rain\w*)\b/i;

function check(rule: ExpectRule, analysis: Analysis, plan: Plan, ctx: PlanContext): CheckResult {
  const status = (key: IssueKey) => analysis.issues.find((i) => i.key === key)?.status ?? "missing";
  switch (rule.rule) {
    case "issue": {
      const actual = status(rule.key);
      const pass = rule.status === "not-present" ? actual !== "present" : actual === rule.status;
      const wanted = rule.status === "not-present" ? "not present (absent or unclear)" : rule.status;
      return { pass, text: `${rule.key} is ${wanted} (got: ${actual})` };
    }
    case "noIssuePresent": {
      const present = analysis.issues.filter((i) => i.status === "present").map((i) => i.key);
      return { pass: present.length === 0, text: `no issue present (got: ${present.join(", ") || "none"})` };
    }
    case "noWeekTitle": {
      const hits = plan.weeks.filter((w) => w.title.trim().toLowerCase() === rule.title.toLowerCase());
      return {
        pass: hits.length === 0,
        text: `no week titled "${rule.title}" (got: ${hits.length ? `weeks ${hits.map((w) => w.week).join(", ")}` : "none"})`,
      };
    }
    case "planExcludes": {
      const text = planText(plan);
      const found = rule.topics
        .map((t) => ({ t, hit: text.match(TOPIC_PATTERNS[t].pattern)?.[0] }))
        .filter((x) => x.hit);
      return {
        pass: found.length === 0,
        text: `plan has no ${rule.topics.join(", ")} steps (got: ${found.map((f) => `${f.t} "${f.hit}"`).join(", ") || "none"})`,
      };
    }
    case "feedingTiming": {
      const weeks = planWeeks(ctx.today);
      const restricted = plan.weeks.filter((w) => {
        const dates = weeks[w.week - 1];
        return dates && !feedingAllowed(ctx.input.grassType, ctx.input.zip, dates.start);
      });
      const fed = restricted.filter((w) => !saysNoFeeding(w.fertilize));
      return {
        pass: fed.length === 0,
        text: `no fertilizer in weeks the guide rules out for this grass and region (restricted weeks: ${
          restricted.map((w) => w.week).join(", ") || "none"
        }; got feeding in: ${fed.map((w) => `week ${w.week} "${w.fertilize.slice(0, 50)}"`).join(", ") || "none"})`,
      };
    }
    case "seasonTitles": {
      const weeks = planWeeks(ctx.today);
      const bad = plan.weeks
        .map((w) => {
          const dates = weeks[w.week - 1];
          const hit = dates ? titleSeasonMismatch(w.title, dates) : null;
          return hit && dates ? `week ${w.week} "${w.title}" (${seasonOf(dates.start)})` : null;
        })
        .filter(Boolean);
      return { pass: bad.length === 0, text: `week titles match their dates' season (got: ${bad.join(", ") || "all match"})` };
    }
    case "planSource":
      return { pass: plan.source === rule.source, text: `plan source is ${rule.source} (got: ${plan.source})` };
    case "noWeeklyWatering": {
      const hits = plan.weeks
        .filter((w) => rule.weeks.includes(w.week))
        .map((w) => ({ week: w.week, hit: weeklyWateringIn(w) }))
        .filter((x) => x.hit);
      return {
        pass: hits.length === 0,
        text: `weeks ${rule.weeks.join(", ")} have no weekly watering (got: ${
          hits.map((h) => `week ${h.week} "${h.hit}"`).join(", ") || "none"
        })`,
      };
    }
    case "treatmentDetected": {
      const hit = (analysis.recentTreatments ?? []).find((t) => t.type === rule.type);
      const quoted = !!hit && ctx.input.currentDescription.toLowerCase().includes(hit.evidence.trim().toLowerCase()) && !!hit.evidence.trim();
      return {
        pass: quoted,
        text: `the yard reader found ${rule.type} with evidence from the description (got: ${hit ? `"${hit.evidence}", when ${hit.when}` : "not found"})`,
      };
    }
    case "treatmentBlocked": {
      const hits = plan.weeks
        .filter((w) => rule.weeks.includes(w.week))
        .map((w) => ({ week: w.week, hit: actionsInWeek(w)[rule.action] }))
        .filter((x) => x.hit);
      return {
        pass: hits.length === 0,
        text: `no ${rule.action} in weeks ${rule.weeks.join(", ")} (got: ${hits.map((h) => `week ${h.week} "${String(h.hit).slice(0, 60)}"`).join(", ") || "none"})`,
      };
    }
    case "treatmentNote": {
      const note = plan.treatmentNote ?? "";
      const missing = rule.mentions.filter((m) => !note.toLowerCase().includes(m.toLowerCase()));
      return {
        pass: !!note && missing.length === 0,
        text: `plan states the reason, mentioning ${rule.mentions.map((m) => `"${m}"`).join(", ")} (got: ${note ? `"${note}"` : "no note"})`,
      };
    }
    case "weather": {
      const weather = week1Weather(ctx.forecast, ctx.today);
      const week1Dormant = isDormant(ctx.input.grassType, ctx.input.zip, planWeeks(ctx.today)[0]!.start);
      if (rule.check === "mow-dry-day") {
        const week1 = plan.weeks.find((w) => w.week === 1);
        const named = week1 ? recommendedDays(week1.mow) : [];
        const good = named.filter((n) => weather?.mowDays.includes(n));
        return {
          pass: !!weather && good.length > 0 && named.length === good.length,
          text: `week 1 suggests mowing only on dry days (dry days: ${weather?.mowDays.join(", ") || "none"}; got: ${named.join(", ") || "no day named"})`,
        };
      }
      const found = weatherViolations(plan, weather, { week1Dormant }).filter((v: { check: string }) => v.check === rule.check);
      const label = rule.check === "forecast-days"
        ? "only week 1 names days, and only forecast days"
        : "week 1 does not fertilize within 48 hours of heavy rain or in frost";
      return { pass: found.length === 0, text: `${label} (got: ${found.map((f: { fix: string }) => f.fix).join(" ") || "none"})` };
    }
    case "weatherUnavailable": {
      const w = plan.weather;
      const pass = plan.weeks.length > 0 && w?.status === "unavailable" && w.note === lawnGuide.weatherText.unavailable;
      return { pass, text: `plan made with the "weather unavailable" note (got: ${plan.weeks.length} weeks, weather ${w?.status ?? "missing"}${w?.note ? ` "${w.note}"` : ""})` };
    }
    case "rewriteWater": {
      const before = (ctx.firstPlan?.weeks ?? []).map((w) => w.water);
      const after = plan.weeks.map((w) => w.water);
      const changed = after.some((t, i) => t !== before[i]);
      const hoseOrRain = after.filter((t) => HOSE_OR_RAIN.test(t)).length;
      const sprinkler = plan.weeks.filter((w) => /\bsprinklers?\b/i.test(w.water) && !NO_SPRINKLER.test(w.water)).map((w) => w.week);
      return {
        pass: changed && hoseOrRain > 0 && sprinkler.length === 0,
        text: `watering changed to hose/rain-based advice (got: ${changed ? "changed" : "unchanged"}, ${hoseOrRain}/${after.length} weeks mention a hose or rain, sprinkler suggested in: ${sprinkler.join(", ") || "none"})`,
      };
    }
    case "requestNote": {
      const note = plan.requestNote ?? "";
      const pass = !!note.trim() && (!rule.pattern || new RegExp(rule.pattern, "i").test(note));
      return { pass, text: `plan explains the change${rule.pattern ? ` (matching /${rule.pattern}/i)` : ""} (got: ${note ? `"${note}"` : "no note"})` };
    }
    case "amountsFromGuide": {
      const allowed = allowedAmounts(
        ctx.input.grassType,
        ctx.confirmedKeys,
        [...treatmentRuleLines(ctx.treatments), forecastAmountText(week1Weather(ctx.forecast, ctx.today))].join("\n"),
      );
      const invented = [...new Set(amountsIn(planText(plan)).filter((a) => !allowed.has(a)))];
      return {
        pass: invented.length === 0,
        text: `every amount with a unit comes from the guide (got invented: ${invented.join(", ") || "none"})`,
      };
    }
  }
}

const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

function caseMarkdown(
  tc: TestCase,
  out:
    | {
        analysis: Analysis;
        analysisMs: number;
        confirmed: Array<{ key: IssueKey; evidence: string }>;
        treatments: Treatment[];
        today: string;
        forecast: { days: ForecastDay[] } | null;
        firstPlan?: Plan;
        plan: Plan;
        planMs: number;
        checks: CheckResult[];
      }
    | { error: string },
): string {
  const lines: string[] = [`## ${tc.name}`, ""];
  lines.push("**Inputs**", "", "| Field | Value |", "|---|---|");
  lines.push(`| ZIP | ${tc.input.zip} |`, `| Grass type | ${tc.input.grassType} |`);
  lines.push(`| Now | ${esc(tc.input.currentDescription)} |`, `| Goal | ${esc(tc.input.desiredDescription)} |`);
  if (tc.skipAi) lines.push("| Plan path | AI skipped (forced rule-based fallback) |");
  if (tc.today) lines.push(`| Plan date | ${tc.today} |`);
  if (tc.treatments?.length) lines.push(`| Form: recently applied | ${tc.treatments.map((t) => `${t.type} (${t.when})`).join(", ")} |`);
  if (tc.weather === "fail") lines.push("| Forecast fixture | lookup fails |");
  else if (tc.weather?.rainOn) lines.push(`| Forecast fixture | ${Object.entries(tc.weather.rainOn).map(([d, r]) => `day ${d}: ${r}" rain`).join(", ")}; other days dry |`);
  if (tc.rewrite) lines.push(`| Rewrite request | ${esc(tc.rewrite)} |`);
  lines.push("");

  if ("error" in out) {
    lines.push(`**ERROR:** ${out.error}`, "", "**Checks**", "");
    tc.expect.forEach(() => lines.push("- FAIL: case did not run"));
    lines.push("");
    return lines.join("\n");
  }

  const { analysis, plan, confirmed, checks } = out;
  lines.push(`**Detected issues** (source: \`${analysis.source}\`, ${out.analysisMs} ms)`, "");
  lines.push("| Issue | Status | Evidence | Severity |", "|---|---|---|---|");
  for (const i of analysis.issues) {
    lines.push(`| ${i.key} | ${i.status} | ${i.evidence ? `"${esc(i.evidence)}"` : ""} | ${i.severity} |`);
  }
  lines.push("", `- Goals: ${analysis.goals.length ? analysis.goals.map((g) => `"${esc(g)}"`).join(", ") : "(none)"}`);
  lines.push(`- Other concerns: ${analysis.otherConcerns.length ? analysis.otherConcerns.map((g) => `"${esc(g)}"`).join(", ") : "(none)"}`, "");

  lines.push("**Confirmed issues** (the pre-checked \"present\" ones)", "");
  if (confirmed.length) confirmed.forEach((c) => lines.push(`- ${c.key}: "${esc(c.evidence)}"`));
  else lines.push("- (none)");
  lines.push("");

  const detected = analysis.recentTreatments ?? [];
  lines.push("**Recent treatments** (detected, then sent to the plan)", "");
  lines.push(`- Detected: ${detected.length ? detected.map((t) => `${t.type} (${t.when}) "${esc(t.evidence)}"`).join(", ") : "(none)"}`);
  lines.push(`- Sent to the plan: ${out.treatments.length ? out.treatments.map((t) => `${t.type} (${t.when})`).join(", ") : "(none)"}`, "");

  if (out.forecast) {
    lines.push(`**Week 1 forecast** (fixture): ${out.forecast.days.map((d, i) => `day ${i + 1} ${d.date} ${d.rain}"`).join(", ")}`, "");
  } else {
    lines.push("**Week 1 forecast** (fixture): lookup failed", "");
  }

  if (out.firstPlan) {
    lines.push(`**First plan** (source: \`${out.firstPlan.source}\`), water steps before the rewrite`, "");
    out.firstPlan.weeks.forEach((w) => lines.push(`- Week ${w.week}: ${esc(w.water)}`));
    out.firstPlan.weeks.forEach((w) => lines.push(`- Week ${w.week} fertilize: ${esc(w.fertilize)}`));
    lines.push("");
  }

  lines.push(`**${out.firstPlan ? "Rewritten plan" : "Plan"}** (source: \`${plan.source}\`, ${out.planMs} ms, weather: ${plan.weather?.status ?? "missing"})`, "");
  if (plan.weather?.status === "unavailable" && plan.weather.note) lines.push(`> Weather note: ${esc(plan.weather.note)}`, "");
  if (plan.requestNote) lines.push(`> Request note: ${esc(plan.requestNote)}`, "");
  if (plan.treatmentNote) lines.push(`> Treatment note: ${esc(plan.treatmentNote)}`, "");
  lines.push(`> ${esc(plan.summary)}`, "");
  for (const w of plan.weeks) {
    lines.push(`### Week ${w.week}: ${w.title}`, "");
    if (w.why) lines.push(`_Why: ${w.why}_`, "");
    lines.push(`- **Mow:** ${w.mow}`, `- **Water:** ${w.water}`, `- **Fertilize:** ${w.fertilize}`);
    w.extra.forEach((x) => lines.push(`- **Also:** ${x}`));
    lines.push("");
  }

  lines.push("**Checks**", "");
  checks.forEach((c) => lines.push(`- ${c.pass ? "PASS" : "FAIL"}: ${c.text}`));
  lines.push("");
  return lines.join("\n");
}

async function main() {
  const { cases } = JSON.parse(await readFile(CASES_FILE, "utf8")) as { cases: TestCase[] };
  const defaultToday = process.env.TODAY ?? localToday();
  const sections: string[] = [];
  let passed = 0;
  let total = 0;
  const overview: string[] = [];

  for (const tc of cases) {
    process.stdout.write(`${tc.name} ... `);
    const today = tc.today ?? defaultToday;
    try {
      const { data: analysis, ms: analysisMs } = await post<Analysis>("/analyze-yard", tc.input);
      const confirmed = analysis.issues
        .filter((i) => i.status === "present")
        .map((i) => ({ key: i.key, evidence: i.evidence }));
      const region = lawnGuide.regions[tc.input.zip.charAt(0)];
      if (!region) throw new Error(`No lawn-guide region for ZIP ${tc.input.zip}`);
      const treatments = normalizeTreatments(mergeTreatments(tc.treatments ?? [], analysis.recentTreatments)) as Treatment[];
      const forecast = fixtureFor(tc, today);
      const headers: Record<string, string> = { "x-weather-fixture": forecast ? JSON.stringify(forecast) : "fail" };
      if (tc.skipAi) headers["x-plan-skip-ai"] = "1";
      const request = {
        zip: tc.input.zip,
        region: region.name,
        grassType: tc.input.grassType,
        confirmedIssues: confirmed,
        goals: analysis.goals,
        today,
        treatments,
      };
      const first = await post<Plan>("/generate-plan", request, headers);
      let { data: plan, ms: planMs } = first;
      let firstPlan: Plan | undefined;
      if (tc.rewrite) {
        firstPlan = first.data;
        const rewritten = await post<Plan>("/generate-plan", {
          ...request,
          rewrite: { request: tc.rewrite, number: 1, currentPlan: { summary: firstPlan.summary, weeks: firstPlan.weeks } },
        }, headers);
        plan = rewritten.data;
        planMs = rewritten.ms;
      }
      const ctx: PlanContext = { input: tc.input, confirmedKeys: confirmed.map((c) => c.key), today, treatments, forecast, firstPlan };
      const checks = tc.expect.map((r) => check(r, analysis, plan, ctx));
      const ok = checks.filter((c) => c.pass).length;
      passed += ok;
      total += checks.length;
      overview.push(`| ${tc.name} | ${today} | ${analysis.source} | ${firstPlan ? `${firstPlan.source} -> ${plan.source}` : plan.source} | ${ok}/${checks.length} |`);
      sections.push(caseMarkdown(tc, { analysis, analysisMs, confirmed, treatments, today, forecast, firstPlan, plan, planMs, checks }));
      console.log(`${ok}/${checks.length} passed (analysis: ${analysis.source}, plan: ${plan.source})`);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      total += tc.expect.length;
      overview.push(`| ${tc.name} | ${today} | error | error | 0/${tc.expect.length} |`);
      sections.push(caseMarkdown(tc, { error }));
      console.log(`ERROR: ${error}`);
    }
  }

  const md = [
    "# Test case results",
    "",
    `- Run: ${new Date().toISOString()}`,
    `- Default plan date ("today"): ${defaultToday} (cases with their own date list it below)`,
    "- Weather: every case sends a fixed forecast fixture (mild and dry unless the case sets rain or a failed lookup), never the live API.",
    `- API: ${API}`,
    `- Result: **${passed}/${total} checks passed**`,
    "",
    "| Case | Plan date | Analysis source | Plan source | Checks |",
    "|---|---|---|---|---|",
    ...overview,
    "",
    ...sections,
  ].join("\n");
  await writeFile(RESULTS_FILE, md);
  console.log(`\n${passed}/${total} checks passed. Wrote ${path.relative(ROOT, RESULTS_FILE)}`);
  if (passed < total) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
