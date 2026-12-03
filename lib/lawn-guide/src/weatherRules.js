/*
 * weatherRules - week-1 rules for the live 7-day forecast.
 *
 * The numbers live in lawnGuide.weatherRules (and the shared wording in
 * lawnGuide.weatherText). Shared by the API server's AI plan checks, the
 * rule-based plan, and the test runner.
 *
 * A forecast is { days: [{ date: "YYYY-MM-DD", high, low, rain, rainChance }] }
 * with °F and inches. Only days inside plan week 1 (today .. today + 6) are used.
 */
import { lawnGuide } from "./lawnGuide.js";
import { saysNoFeeding } from "./planRules.js";

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_PATTERN = new RegExp(`\\b(${DAY_NAMES.join("|")})s?\\b`, "gi");

function addDays(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** "Monday" for a YYYY-MM-DD date. */
export function dayName(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return DAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Week-1 weather facts, or null when there's no usable forecast:
 * { days: [{ date, name, high, low, rain, rainChance, dry, mowOk, feedOk, why }],
 *   totalRain, reduceWatering, mowDays: [names], feedDays: [names] }
 */
export function week1Weather(forecast, today) {
  if (!forecast || !Array.isArray(forecast.days)) return null;
  const all = [...forecast.days].sort((a, b) => a.date.localeCompare(b.date));
  const end = addDays(today, 6);
  const r = lawnGuide.weatherRules;
  const rainOn = (date) => all.find((d) => d.date === date)?.rain ?? 0;

  const days = all
    .filter((d) => d.date >= today && d.date <= end)
    .map((d) => {
      const dry = d.rain < r.dryDayMaxRain;
      const afterHeavy = rainOn(addDays(d.date, -1)) >= r.heavyRain;
      let nearHeavyRain = false;
      for (let k = -r.feedRainWindowDays; k <= r.feedRainWindowDays; k++) {
        if (rainOn(addDays(d.date, k)) > r.noFeedRain) nearHeavyRain = true;
      }
      // Also more than noFeedRain falling within the 48 hours from this day.
      if (rainOn(d.date) + rainOn(addDays(d.date, 1)) > r.noFeedRain) nearHeavyRain = true;
      const frost = d.low < r.noFeedBelowF;
      return {
        ...d,
        name: dayName(d.date),
        dry,
        mowOk: dry && !afterHeavy,
        feedOk: !nearHeavyRain && !frost,
        afterHeavy,
        nearHeavyRain,
        frost,
      };
    });
  if (!days.length) return null;
  const totalRain = round2(days.reduce((sum, d) => sum + d.rain, 0));
  return {
    days,
    totalRain,
    reduceWatering: totalRain >= r.reduceWateringRain,
    mowDays: days.filter((d) => d.mowOk).map((d) => d.name),
    feedDays: days.filter((d) => d.feedOk).map((d) => d.name),
  };
}

/** One line per forecast day for the AI prompt. */
export function forecastLines(weather) {
  if (!weather) return [];
  return weather.days.map((d) => {
    const notes = [];
    notes.push(d.mowOk ? "good mowing day" : d.dry ? "don't mow (day after heavy rain)" : "don't mow (rain)");
    notes.push(d.feedOk ? "OK to fertilize" : d.frost ? "no fertilizer (frost)" : "no fertilizer (heavy rain within 2 days)");
    const chance = d.rainChance == null ? "" : `, ${d.rainChance}% chance`;
    return `${d.name}: high ${Math.round(d.high)}°F, low ${Math.round(d.low)}°F, rain ${d.rain} inches${chance}; ${notes.join("; ")}`;
  });
}

/** The rain amounts in the forecast, so the plan may quote them ("1.2 inches"). */
export function forecastAmountText(weather) {
  if (!weather) return "";
  return [...weather.days.map((d) => `${d.rain} inches`), `${weather.totalRain} inches`].join("\n");
}

// ---------------------------------------------------------------------------
// Which days a text recommends. A clause that talks about rain or holds back
// ("skip Tuesday", "since Tuesday brings heavy rain") doesn't count.
// ---------------------------------------------------------------------------

const CLAUSE_SPLIT = /[.;!?,()]|\b(?:since|because|but|as|when|while|after|before|so|until)\b/i;
const HOLD_BACK = /\b(no|not|don'?t|do not|skip|avoid|hold off|wait|never|instead of)\b/i;
const RAINY = /\b(rain\w*|storms?|showers?|wet|soggy|frost\w*|freez\w*)\b/i;

/** Day names a text recommends (positive clauses only). */
export function recommendedDays(text) {
  const out = new Set();
  for (const clause of String(text).split(CLAUSE_SPLIT)) {
    if (!clause || HOLD_BACK.test(clause) || RAINY.test(clause)) continue;
    for (const m of clause.matchAll(DAY_PATTERN)) out.add(m[1][0].toUpperCase() + m[1].slice(1).toLowerCase());
  }
  return [...out];
}

/** Every day name in a text. */
export function namedDays(text) {
  return [...new Set([...String(text).matchAll(DAY_PATTERN)].map((m) => m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()))];
}

const REDUCE_WORDS = /\b(skip|less|reduce\w*|cut back|no need|hold off|don'?t|only (?:water )?if|lighter|lightly|pause)\b/i;

/**
 * Named failed checks for the weather rules: { check, fix } like the server's.
 * weather: from week1Weather() (null when the forecast was unavailable).
 * options.week1Dormant: week 1 is dormant (no mowing; the dormant watering rule
 * already depends on rain), so only the day-name and fertilizer checks apply.
 */
export function weatherViolations(plan, weather, options = {}) {
  const problems = [];
  const weekText = (w) => [w.title, w.mow, w.water, w.fertilize, w.why || "", ...(w.extra || [])].join("\n");

  // Only name days that are in the forecast: never in weeks 2+, and in week 1
  // only forecast days (no day names at all without a forecast).
  const forecastNames = new Set(weather ? weather.days.map((d) => d.name) : []);
  const badNames = [];
  for (const w of plan.weeks) {
    for (const name of namedDays(weekText(w))) {
      if (w.week !== 1 || !forecastNames.has(name)) badNames.push(`week ${w.week} "${name}"`);
    }
  }
  if (badNames.length) {
    problems.push({
      check: "forecast-days",
      fix: weather
        ? `Only week 1 may name days of the week, and only days in week1Forecast. Remove: ${badNames.join(", ")}.`
        : `There is no live forecast, so don't name days of the week anywhere. Remove: ${badNames.join(", ")}.`,
    });
  }
  if (!weather) return problems;

  const week1 = plan.weeks.find((w) => w.week === 1);
  if (!week1) return problems;
  const byName = new Map(weather.days.map((d) => [d.name, d]));

  // Mowing on dry days, not the day after heavy rain.
  if (!options.week1Dormant && !/\bno mowing\b/i.test(week1.mow)) {
    const mowNamed = recommendedDays(week1.mow);
    const wet = mowNamed.filter((n) => byName.has(n) && !byName.get(n).mowOk);
    if (wet.length) {
      problems.push({
        check: "weather-mow",
        fix: `Week 1 suggests mowing on ${wet.join(", ")}, which ${wet.length === 1 ? "is" : "are"} rainy or right after heavy rain. Mow only on days marked "good mowing day": ${weather.mowDays.join(", ") || "none this week"}.`,
      });
    } else if (weather.mowDays.length && !mowNamed.some((n) => weather.mowDays.includes(n))) {
      problems.push({
        check: "weather-mow",
        fix: `Week 1's "mow" text must name at least one good mowing day from the forecast: ${weather.mowDays.join(", ")}.`,
      });
    }
  }

  // Skip or reduce watering when the week is wet, and say so.
  if (!options.week1Dormant && weather.reduceWatering && !(/\brain/i.test(week1.water) && REDUCE_WORDS.test(week1.water))) {
    problems.push({
      check: "weather-water",
      fix: `About ${weather.totalRain} inches of rain is forecast for week 1: its "water" text must say to skip or cut back watering because of the rain.`,
    });
  }

  // No fertilizer near heavy rain or in frost; name the day.
  if (!saysNoFeeding(week1.fertilize)) {
    const named = recommendedDays(week1.fertilize);
    const bad = named.filter((n) => byName.has(n) && !byName.get(n).feedOk);
    if (!weather.feedDays.length) {
      problems.push({
        check: "weather-fertilizer",
        fix: `No day in week 1 is OK to fertilize (heavy rain or frost): start week 1's "fertilize" text with "No fertilizer this week."`,
      });
    } else if (bad.length || !named.some((n) => weather.feedDays.includes(n))) {
      problems.push({
        check: "weather-fertilizer",
        fix: `Week 1 feeds the lawn, so its "fertilize" text must name a day marked "OK to fertilize" (${weather.feedDays.join(", ")})${bad.length ? `, not ${bad.join(", ")}` : ""}.`,
      });
    }
  }
  return problems;
}
