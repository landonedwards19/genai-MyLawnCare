/*
 * treatments - things the homeowner already put on the lawn (fertilizer, weed
 * killer, seed) and which plan weeks they block.
 *
 * The waiting times and wording live in lawnGuide.js (treatmentRules,
 * treatmentWhen, treatmentText). Shared by the API server's AI plan checks,
 * the rule-based plan, and the test runner, so all three apply the same rules.
 *
 * A treatment is { type: "fertilizer" | "weedKiller" | "seed",
 *                  when: "thisWeek" | "1-2weeks" | "3-4weeks" | "unknown" }.
 * An unknown "when" is treated as "thisWeek" (the safer choice).
 */
import { lawnGuide } from "./lawnGuide.js";
import { RESEED_REMINDER, PLAN_WEEKS, weekList } from "./planRules.js";

const TYPES = Object.keys(lawnGuide.treatments);
const ALL_WEEKS = Array.from({ length: PLAN_WEEKS }, (_, i) => i + 1);

/** "thisWeek" for anything that isn't a known "when" (including "unknown"). */
export function normalizeWhen(when) {
  return Object.prototype.hasOwnProperty.call(lawnGuide.treatmentWhen, when) ? when : "thisWeek";
}

/** Known types only, one per type (the most recent "when" wins), in guide order. */
export function normalizeTreatments(list) {
  const best = new Map();
  for (const t of Array.isArray(list) ? list : []) {
    if (!t || !TYPES.includes(t.type)) continue;
    const when = normalizeWhen(t.when);
    const prev = best.get(t.type);
    if (!prev || lawnGuide.treatmentWhen[when].daysAgo < lawnGuide.treatmentWhen[prev.when].daysAgo) {
      best.set(t.type, { type: t.type, when });
    }
  }
  return TYPES.filter((type) => best.has(type)).map((type) => best.get(type));
}

/**
 * Plan weeks (1-based) that start before a wait of `ruleWeeks` weeks is over,
 * for a treatment applied `daysAgo` days before the plan's first day.
 */
function weeksInside(ruleWeeks, daysAgo) {
  return ALL_WEEKS.filter((k) => (k - 1) * 7 + daysAgo < ruleWeeks * 7);
}

/**
 * Which plan weeks each action is blocked in:
 * { fertilizer: [...], weedKiller: [...], seeding: [...],
 *   weedKillerFromSpray: [...] (only the wait after weed killer), seedApplied }
 */
export function blockedWeeks(treatments) {
  const rules = lawnGuide.treatmentRules;
  const fertilizer = new Set();
  const weedKiller = new Set();
  const weedKillerFromSpray = new Set();
  const seeding = new Set();
  let seedApplied = false;
  for (const t of normalizeTreatments(treatments)) {
    const daysAgo = lawnGuide.treatmentWhen[t.when].daysAgo;
    if (t.type === "fertilizer") {
      weeksInside(rules.fertilizer.noFertilizerWeeks, daysAgo).forEach((w) => fertilizer.add(w));
    } else if (t.type === "weedKiller") {
      weeksInside(rules.weedKiller.noWeedKillerWeeks, daysAgo).forEach((w) => { weedKiller.add(w); weedKillerFromSpray.add(w); });
      weeksInside(rules.weedKiller.noSeedingWeeks, daysAgo).forEach((w) => seeding.add(w));
    } else if (t.type === "seed") {
      seedApplied = true;
      if (rules.seed.noWeedKillerOnSeededSpots) ALL_WEEKS.forEach((w) => weedKiller.add(w));
    }
  }
  const sorted = (set) => [...set].sort((a, b) => a - b);
  return {
    fertilizer: sorted(fertilizer),
    weedKiller: sorted(weedKiller),
    weedKillerFromSpray: sorted(weedKillerFromSpray),
    seeding: sorted(seeding),
    seedApplied,
  };
}

const joinAnd = (items) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** "until week 5", or "during this plan" when every plan week is blocked. */
const untilText = (weeks) =>
  weeks.length >= PLAN_WEEKS ? "during this plan" : `until week ${Math.max(...weeks) + 1}`;

/**
 * The one plain sentence shown at the top of the plan, e.g. "Because you
 * fertilized and used weed killer this week, there's no feeding during this
 * plan and no weed killer or seeding until week 5 (check the product label,
 * some need longer)." Empty string when there are no treatments.
 */
export function treatmentNote(treatments) {
  const list = normalizeTreatments(treatments);
  if (!list.length) return "";
  const blocked = blockedWeeks(list);
  const text = lawnGuide.treatmentText;

  // Group by "when": "fertilized and used weed killer this week".
  const byWhen = new Map();
  for (const t of list) {
    if (!byWhen.has(t.when)) byWhen.set(t.when, []);
    byWhen.get(t.when).push(lawnGuide.treatments[t.type].past);
  }
  const did = [...byWhen].map(([when, pasts]) => `${joinAnd(pasts)} ${lawnGuide.treatmentWhen[when].phrase}`);

  const parts = [];
  if (blocked.fertilizer.length) parts.push(`there's no feeding ${untilText(blocked.fertilizer)}`);
  if (blocked.weedKillerFromSpray.length) {
    parts.push(`no weed killer or seeding ${untilText(blocked.weedKillerFromSpray)} (${text.labelWarning})`);
  }
  if (blocked.seedApplied) parts.push("no weed killer on the new seed, and no mowing those spots until the new grass reaches mowing height");
  if (!parts[0].startsWith("there's")) parts[0] = `there's ${parts[0]}`;
  return `Because you ${joinAnd(did)}, ${joinAnd(parts)}.`;
}

/**
 * Plain rules for the AI prompt, one per treatment, e.g. "Fertilized this week:
 * no fertilizer of any kind in Weeks 1-6 (wait 6 weeks after feeding)."
 */
export function treatmentRuleLines(treatments) {
  const rules = lawnGuide.treatmentRules;
  const text = lawnGuide.treatmentText;
  return normalizeTreatments(treatments).map((t) => {
    const when = lawnGuide.treatmentWhen[t.when];
    const did = `${lawnGuide.treatments[t.type].label} applied ${when.phrase}`;
    const daysAgo = when.daysAgo;
    if (t.type === "fertilizer") {
      const weeks = weeksInside(rules.fertilizer.noFertilizerWeeks, daysAgo);
      return `${did}: no fertilizer of any kind in ${weekList(weeks)} (wait ${rules.fertilizer.noFertilizerWeeks} weeks after feeding).`;
    }
    if (t.type === "weedKiller") {
      const kill = weeksInside(rules.weedKiller.noWeedKillerWeeks, daysAgo);
      const seed = weeksInside(rules.weedKiller.noSeedingWeeks, daysAgo);
      return `${did}: no weed killer in ${weekList(kill)} and no seeding in ${weekList(seed)} (wait ${rules.weedKiller.noWeedKillerWeeks} weeks; ${text.labelWarning}).`;
    }
    return `${did}: ${text.noWeedKillerOnSeed} ${text.seededMow} Do not give a new seeding step.`;
  });
}

// ---------------------------------------------------------------------------
// Finding blocked actions in a plan week (used by the AI checks and the tests).
// A sentence counts as recommending an action when it mentions the action and
// doesn't hold it back ("No weed killer until week 5", "since you already
// fertilized", "seed in spring").
// ---------------------------------------------------------------------------

const HOLD_BACK =
  /\b(no|not|don'?t|do not|never|skip|avoid|hold off|wait\w*|ends?|later|less|after week \d+|instead|without|already|recently|recent|since you|you (?:just )?(?:put|sprayed|used|applied|spread|seeded|fertili[sz]ed|fed)|next (?:spring|summer|fall|year)|in (?:the )?(?:spring|summer|fall))\b/i;

const FEEDING = /\b(fertiliz\w*|starter|nitrogen|lb N)\b|\bfeed(?:ing)? (?:the|your) (?:lawn|grass)\b/i;
const WEED_KILLER = /\b(weed[- ]?killers?|herbicides?|weed-and-feed|spot[- ]?treat\w*|pre-emergent|broadleaf)\b|\bspray\w*\b[^.]*\bweeds?\b/i;
const SEEDING = /\b(overseed\w*|reseed\w*|sow\w*)\b|\b(spread|plant|put down|scatter)\w*\b[^.]*?\bseed\b|\bseed (?:the|bare|thin|those|these|your|any)\b/i;

const sentences = (text) => String(text).split(/(?<=[.!?])\s+/).filter(Boolean);

function recommends(texts, pattern) {
  for (const text of texts) {
    for (const s of sentences(text.split(RESEED_REMINDER).join(" "))) {
      const hit = s.match(pattern);
      if (hit && !HOLD_BACK.test(s)) return s.trim();
    }
  }
  return null;
}

/**
 * The first sentence in a plan week that recommends each action, or null:
 * { fertilizer, weedKiller, seeding }. "fertilize" text that leads with "No
 * fertilizer" etc. is not a feeding (see saysNoFeeding).
 */
export function actionsInWeek(week) {
  const extra = Array.isArray(week.extra) ? week.extra : [];
  const feedsInField = !/^\s*(no|skip|hold off|don'?t|do not|avoid|none)\b/i.test(week.fertilize || "");
  return {
    fertilizer: feedsInField ? (week.fertilize || "").trim() : recommends([week.mow, week.water, ...extra], FEEDING),
    weedKiller: recommends([week.mow, week.fertilize, ...extra], WEED_KILLER),
    seeding: recommends([week.mow, week.water, week.fertilize, ...extra], SEEDING),
  };
}

const ACTION_NAMES = { fertilizer: "fertilizer", weedKiller: "weed killer", seeding: "seeding" };

/**
 * Weeks that recommend an action they shouldn't, as
 * [{ action: "fertilizer" | "weedKiller" | "seeding", weeks: [...], example }].
 * blocked: from blockedWeeks(). options.weedsConfirmed / options.seedingConfirmed:
 * when false, weed killer / seeding is not allowed in ANY week (a treatment only
 * lets the plan mention them, not schedule them).
 */
export function blockedActionWeeks(plan, blocked, options = {}) {
  const out = [];
  for (const action of ["fertilizer", "weedKiller", "seeding"]) {
    const notAllowedAnywhere =
      (action === "weedKiller" && options.weedsConfirmed === false) ||
      (action === "seeding" && options.seedingConfirmed === false);
    const weeks = [];
    let example = null;
    for (const w of plan.weeks) {
      const isBlocked = blocked[action].includes(w.week) || (notAllowedAnywhere && action !== "fertilizer");
      if (!isBlocked) continue;
      const hit = actionsInWeek(w)[action];
      if (hit) {
        weeks.push(w.week);
        example = example || hit;
      }
    }
    if (weeks.length) out.push({ action, weeks, example });
  }
  return out;
}

/**
 * Named failed checks (same shape as the server's Violation) for a plan that
 * recommends a blocked action, with a fix the model can act on.
 */
export function treatmentViolations(plan, treatments, options = {}) {
  const blocked = blockedWeeks(treatments);
  return blockedActionWeeks(plan, blocked, options).map(({ action, weeks, example }) => {
    const one = weeks.length === 1;
    const come = one ? "comes" : "come";
    const have = one ? "has" : "have";
    const quoted = `"${example.slice(0, 80)}"`;
    if (action === "fertilizer") {
      return {
        check: "treatment-fertilizer",
        fix: `${weekList(weeks)} ${come} too soon after the recent feeding (${quoted}): start ${one ? "its" : "their"} "fertilize" text with "No fertilizer this week." and suggest no feeding of any kind in those weeks.`,
      };
    }
    if (action === "weedKiller") {
      const reason = blocked.weedKiller.includes(weeks[0])
        ? `${come} too soon after the recent weed killer or new seed`
        : `${have} no confirmed weed problem`;
      return {
        check: "treatment-weed-killer",
        fix: `${weekList(weeks)} ${reason}, but ${one ? "recommends" : "recommend"} weed killer (${quoted}): remove it. For weeds, say "${lawnGuide.treatmentText.weedsHandPull}"`,
      };
    }
    const reason = blocked.seeding.includes(weeks[0])
      ? `${come} too soon after the recent weed killer`
      : `${have} no new seeding step allowed`;
    return {
      check: "treatment-seeding",
      fix: `${weekList(weeks)} ${reason}, but ${one ? "recommends" : "recommend"} seeding (${quoted}): remove the seeding step from those weeks.`,
    };
  });
}

/**
 * A confirmed issue's tip adjusted for blocked weeks: in a week when weed
 * killer is blocked, the weeds tip becomes hand-pulling only.
 */
export function issueTipForWeek(key, week, blocked) {
  const issue = lawnGuide.issues[key];
  if (key === "weeds" && blocked.weedKiller.includes(week)) {
    const text = lawnGuide.treatmentText;
    return blocked.weedKillerFromSpray.includes(week)
      ? `${text.weedsHandPull} Hold off on weed killer for now (${text.labelWarning}).`
      : `${text.weedsHandPull} ${text.noWeedKillerOnSeed}`;
  }
  return issue.tip;
}
