import "./styles.css";
import { lawnGuide } from "@workspace/lawn-guide";
import { analyzeYard } from "./analyzeYard.js";
import { buildPlanRequest, requestPlan } from "./requestPlan.js";
import { planToText, copyText, downloadIcs, weekDate, savePlan, loadSavedPlan, clearSavedPlan } from "./keepPlan.js";
import {
  setupTreatmentForm,
  formTreatments,
  resetTreatmentForm,
  mergeTreatments,
  renderRecentTreatments,
  setupAddTreatment,
  checkedTreatments,
} from "./treatmentsUi.js";
import { startWait } from "./waitUi.js";

const $ = (id) => document.getElementById(id);
const screens = { start: $("screen-start"), form: $("screen-form"), review: $("screen-review"), results: $("screen-results") };
const form = $("lawn-form");

const photoUrls = { current: [], desired: [] };
// Form values and yard analysis from the last submit, kept for the plan step.
let reviewedValues = null;
let lastAnalysis = null;
// The plan on the results screen: { request, values, versions: [plan...], current }.
let planState = null;
const currentPlan = () => planState.versions[planState.current];

function show(name, focusEl) {
  Object.entries(screens).forEach(([key, el]) => { el.hidden = key !== name; });
  window.scrollTo({ top: 0 });
  if (focusEl) focusEl.focus();
}

// Grass select options
const select = $("grassType");
select.append(new Option("Choose your grass", ""));
const groups = { cool: "Cool-season", warm: "Warm-season", unknown: "Other" };
Object.entries(groups).forEach(([season, label]) => {
  const og = document.createElement("optgroup");
  og.label = label;
  Object.entries(lawnGuide.grassTypes)
    .filter(([, g]) => g.season === season)
    .forEach(([key, g]) => og.append(new Option(g.label, key)));
  select.append(og);
});

// Photo thumbnails
function setupPhotos(inputId, listId, key) {
  $(inputId).addEventListener("change", (e) => {
    photoUrls[key].forEach((u) => URL.revokeObjectURL(u));
    photoUrls[key] = Array.from(e.target.files).map((f) => URL.createObjectURL(f));
    renderThumbs($(listId), photoUrls[key], key);
  });
}
function renderThumbs(list, urls, key) {
  list.innerHTML = "";
  urls.forEach((url, i) => {
    const li = document.createElement("li");
    const img = document.createElement("img");
    img.src = url;
    img.alt = `${key === "current" ? "Current" : "Desired"} yard photo ${i + 1}`;
    li.append(img);
    list.append(li);
  });
}
setupPhotos("currentPhotos", "currentThumbs", "current");
setupPhotos("desiredPhotos", "desiredThumbs", "desired");
setupTreatmentForm($("treat-list"));
setupAddTreatment();

// Validation
const messages = {
  zipMissing: "Just need your 5-digit ZIP code so we can match your climate.",
  zipInvalid: "That doesn't look quite right. A US ZIP is 5 numbers, like 43215.",
  grassType: "Pick your grass type, or choose \"Not sure\" and we'll keep it general.",
  currentDescription: "Tell me a little about your yard today, even a sentence helps.",
  desiredDescription: "What would you love your yard to look like? A sentence is plenty.",
};

function setError(id, msg) {
  const field = $(id);
  $(`${id}-error`).textContent = msg || "";
  if (msg) field.setAttribute("aria-invalid", "true");
  else field.removeAttribute("aria-invalid");
}

function validate() {
  const v = {
    zip: $("zip").value.trim(),
    grassType: select.value,
    currentDescription: $("currentDescription").value.trim(),
    desiredDescription: $("desiredDescription").value.trim(),
    treatments: formTreatments(),
  };
  const errors = {};
  if (!v.zip) errors.zip = messages.zipMissing;
  else if (!/^\d{5}$/.test(v.zip)) errors.zip = messages.zipInvalid;
  if (!v.grassType) errors.grassType = messages.grassType;
  if (!v.currentDescription) errors.currentDescription = messages.currentDescription;
  if (!v.desiredDescription) errors.desiredDescription = messages.desiredDescription;
  ["zip", "grassType", "currentDescription", "desiredDescription"].forEach((k) => setError(k, errors[k]));
  return { values: v, errors };
}

// Clear an error once the user fixes the field
["zip", "grassType", "currentDescription", "desiredDescription"].forEach((id) => {
  $(id).addEventListener(id === "grassType" ? "change" : "input", () => {
    if ($(id).getAttribute("aria-invalid") === "true" && $(id).value.trim()) {
      if (id !== "zip" || /^\d{5}$/.test($(id).value.trim())) setError(id, "");
    }
  });
});

// Rendering
const shorten = (s, n = 110) => (s.length > n ? s.slice(0, n).trimEnd() + "..." : s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

function summaryItem(label, value) {
  const div = el("div");
  div.append(el("dt", null, label));
  const dd = el("dd");
  if (typeof value === "string") dd.textContent = value;
  else dd.append(value);
  div.append(dd);
  return div;
}

function photoValue(key) {
  const urls = photoUrls[key];
  if (!urls.length) return "No photos";
  const wrap = el("div");
  wrap.append(el("span", null, `${urls.length} photo${urls.length === 1 ? "" : "s"}`));
  const list = el("ul", "thumbs");
  renderThumbs(list, urls, key);
  wrap.append(list);
  return wrap;
}

function planNote(plan) {
  const live = plan.weather && plan.weather.status === "live";
  const who = plan.source === "ai"
    ? "Plan written by AI from the issues you confirmed and our lawn-care rules."
    : "Basic rule-based plan from our lawn-care rules.";
  const weather = live
    ? " Week 1 uses the live forecast; later weeks follow the usual timing for your dates and region."
    : " Weather wasn't available, so every week follows the usual timing for your dates and region.";
  return who + weather;
}

const timeFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

function renderForecast(weather) {
  const section = $("forecast");
  const list = $("forecast-days");
  list.innerHTML = "";
  section.hidden = false;
  if (!weather || weather.status !== "live" || !weather.days || !weather.days.length) {
    section.classList.add("is-unavailable");
    $("forecast-note").textContent = (weather && weather.note) || lawnGuide.weatherText.unavailable;
    return;
  }
  section.classList.remove("is-unavailable");
  weather.days.forEach((d) => {
    const li = el("li", d.rain >= lawnGuide.weatherRules.dryDayMaxRain ? "fday is-wet" : "fday");
    li.append(
      el("span", "fday-name", d.name.slice(0, 3)),
      el("span", "fday-temp", `${Math.round(d.high)}° / ${Math.round(d.low)}°`),
      el("span", "fday-rain", `${d.rain}" rain`),
      el("span", "fday-chance", d.rainChance == null ? "" : `${d.rainChance}% chance`),
    );
    li.setAttribute(
      "aria-label",
      `${d.name}: high ${Math.round(d.high)}, low ${Math.round(d.low)} degrees, ${d.rain} inches of rain${d.rainChance == null ? "" : `, ${d.rainChance} percent chance`}`,
    );
    list.append(li);
  });
  const updated = new Date(weather.updatedAt);
  $("forecast-note").textContent = `Forecast from Open-Meteo, updated ${Number.isNaN(updated.getTime()) ? "recently" : timeFormat.format(updated)}.`;
}

function renderPlan(values, plan, today) {
  const grass = lawnGuide.grassTypes[values.grassType];
  const region = lawnGuide.regions[values.zip.charAt(0)];
  const isAi = plan.source === "ai";
  $("plan-banner").hidden = isAi;
  $("plan-note").textContent = planNote(plan);
  renderForecast(plan.weather);
  $("plan-summary").textContent = plan.summary;
  $("request-note").textContent = plan.requestNote || "";
  $("request-note").hidden = !plan.requestNote;
  $("treatment-note").textContent = plan.treatmentNote || "";
  $("treatment-note").hidden = !plan.treatmentNote;
  const dl = $("input-summary");
  dl.innerHTML = "";
  dl.append(
    summaryItem("ZIP and region", `${values.zip} - ${region ? region.name : "Unknown region"}`),
    summaryItem("Grass type", grass ? grass.label : values.grassType),
    summaryItem("Your yard now", shorten(values.currentDescription)),
    summaryItem("The yard you want", shorten(values.desiredDescription)),
    summaryItem("Photos of now", photoValue("current")),
    summaryItem("Photos of the goal", photoValue("desired")),
  );

  const ol = $("weeks");
  ol.innerHTML = "";
  plan.weeks.forEach((w) => {
    const li = el("li", "week");
    const head = el("div", "week-head");
    head.append(el("span", "week-num", `Week ${w.week}`), el("h3", null, w.title));
    if (today) head.append(el("span", "week-date", weekDate(today, w.week - 1)));
    const tasks = el("dl", "tasks");
    const add = (cls, label, text) => {
      const d = el("div", `task ${cls}`);
      d.append(el("dt", null, label), el("dd", null, text));
      tasks.append(d);
    };
    add("task-mow", "Mow", w.mow);
    add("task-water", "Water", w.water);
    add("task-fert", "Fertilize", w.fertilize);
    if (w.extra && w.extra.length) add("task-extra", "Also this week", w.extra.join(" "));
    li.append(head);
    if (w.why) li.append(el("p", "week-why", w.why));
    li.append(tasks);
    ol.append(li);
  });
}

// Review screen
const SOURCE_LABELS = {
  ai: "Found by AI",
  fallback: "AI unavailable. Found by keyword matching, so please double-check.",
};

function issueRow(issue) {
  const li = el("li", "issue");
  const id = `issue-${issue.key}`;
  const box = el("input");
  box.type = "checkbox";
  box.id = id;
  box.name = "issue";
  box.value = issue.key;
  box.checked = issue.status === "present";
  const label = el("label");
  label.htmlFor = id;
  label.append(el("span", null, lawnGuide.issues[issue.key].label));
  if (issue.status === "present" && issue.evidence) {
    label.append(el("span", "issue-evidence", `You said: '${issue.evidence}'`));
  } else if (issue.status === "unclear") {
    label.append(el("span", "issue-note", "Not sure. Check this if it applies."));
  }
  li.append(box, label);
  return li;
}

function renderReview(values, analysis) {
  const tag = $("source-tag");
  const source = analysis.source === "ai" ? "ai" : "fallback";
  tag.textContent = SOURCE_LABELS[source];
  tag.className = `source-tag is-${source}`;

  const known = analysis.issues.filter((i) => lawnGuide.issues[i.key]);
  const main = known.filter((i) => i.status !== "absent");
  const absent = known.filter((i) => i.status === "absent");

  const list = $("issue-list");
  list.innerHTML = "";
  // Present issues first, then unclear ones.
  [...main.filter((i) => i.status === "present"), ...main.filter((i) => i.status === "unclear")]
    .forEach((i) => list.append(issueRow(i)));
  if (!main.length) list.append(el("li", "muted", "I didn't spot any of the usual problems. If something's bothering you, add it below."));

  const missedList = $("missed-list");
  missedList.innerHTML = "";
  absent.forEach((i) => missedList.append(issueRow(i)));
  $("missed").hidden = !absent.length;
  $("missed").open = false;

  renderRecentTreatments(mergeTreatments(values.treatments, analysis.recentTreatments));

  const goals = $("review-goals");
  goals.hidden = !analysis.goals.length;
  goals.textContent = analysis.goals.length ? `Your goals: ${analysis.goals.join(", ")}.` : "";

  const other = $("review-other");
  other.hidden = !analysis.otherConcerns.length;
  other.textContent = analysis.otherConcerns.length
    ? `I can't plan for these yet: ${analysis.otherConcerns.join(", ")}.`
    : "";
}

/** Renders the current version of planState and saves it on this device. */
function showPlan({ save = true } = {}) {
  renderPlan(planState.values, currentPlan(), planState.request.today);
  renderVersions();
  $("keep-status").textContent = "";
  const saved = save ? savePlan(planState) : true;
  $("saved-note").hidden = !saved;
}

// Versions and "Not quite right?"
const { maxRewrites, rewriteMaxChars } = lawnGuide.pageLimits;
const rewritesUsed = () => planState.versions.length - 1;

function renderVersions() {
  const total = planState.versions.length;
  $("versions").hidden = total < 2;
  $("version-label").textContent = `Version ${planState.current + 1} of ${total}`;
  $("prev-version-btn").hidden = planState.current === 0;
  $("next-version-btn").hidden = planState.current === total - 1;
  const left = maxRewrites - rewritesUsed();
  $("rewrite-left").textContent = left > 0
    ? `${left} rewrite${left === 1 ? "" : "s"} left for this plan.`
    : "That's the most rewrites for one plan. Start over for a fresh one.";
  ["rewrite-btn", "try-again-btn", "rewrite-text"].forEach((id) => { $(id).disabled = left <= 0; });
  $("rewrite-error").textContent = "";
}

$("rewrite-text").maxLength = rewriteMaxChars;
const updateCount = () => { $("rewrite-count").textContent = `${$("rewrite-text").value.length} / ${rewriteMaxChars} characters`; };
$("rewrite-text").addEventListener("input", () => { updateCount(); $("rewrite-error").textContent = ""; });
updateCount();

$("prev-version-btn").addEventListener("click", () => {
  planState.current -= 1;
  showPlan();
  $("version-label").focus();
});
$("next-version-btn").addEventListener("click", () => {
  planState.current += 1;
  showPlan();
  $("version-label").focus();
});

async function rewritePlan(text) {
  if (rewritesUsed() >= maxRewrites) return;
  const ids = ["rewrite-btn", "try-again-btn", "prev-version-btn", "next-version-btn"];
  setBusy(ids, true);
  const wait = startPlanWait(planState.request.zip);
  try {
    const plan = await requestPlan(planState.request, wait.onStage, {
      request: text,
      number: rewritesUsed() + 1,
      currentPlan: { summary: currentPlan().summary, weeks: currentPlan().weeks },
    });
    wait.stop();
    planState.versions.push(plan);
    planState.current = planState.versions.length - 1;
    $("rewrite-text").value = "";
    updateCount();
    showPlan();
    $("results-title").focus();
  } finally {
    wait.stop();
    setBusy(ids, false);
    renderVersions();
  }
}

$("rewrite-btn").addEventListener("click", () => {
  const text = $("rewrite-text").value.trim();
  if (!text) {
    $("rewrite-error").textContent = "Tell me what to change first, or use Try again for a fresh version.";
    $("rewrite-text").focus();
    return;
  }
  rewritePlan(text);
});
$("try-again-btn").addEventListener("click", () => rewritePlan(""));

// Saved plan link on the start screen
const savedDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
function refreshSavedLink() {
  const saved = loadSavedPlan();
  $("saved-plan").hidden = !saved;
  if (saved) $("view-saved-btn").textContent = `View your last plan (made ${savedDate.format(new Date(saved.savedAt))})`;
}
refreshSavedLink();

$("view-saved-btn").addEventListener("click", () => {
  const saved = loadSavedPlan();
  if (!saved) { refreshSavedLink(); return; }
  planState = { request: saved.request, values: saved.values, versions: saved.versions, current: saved.current };
  showPlan({ save: false });
  show("results", $("results-title"));
});
$("clear-saved-btn").addEventListener("click", () => {
  clearSavedPlan();
  refreshSavedLink();
  $("saved-status").textContent = "Saved plan cleared.";
  $("start-btn").focus();
});

// Keep the plan
$("print-btn").addEventListener("click", () => window.print());
$("ics-btn").addEventListener("click", () => {
  downloadIcs(currentPlan(), planState.request);
  $("keep-status").textContent = "Calendar file downloaded (my-lawn-plan.ics).";
});
$("copy-btn").addEventListener("click", async () => {
  const ok = await copyText(planToText(currentPlan(), planState.request));
  $("keep-status").textContent = ok ? "Copied" : "Couldn't copy. Try Print or save as PDF instead.";
});

function checkedIssueKeys() {
  return Array.from(document.querySelectorAll('#screen-review input[name="issue"]:checked')).map((b) => b.value);
}

function setBusy(ids, on) {
  ids.forEach((id) => { $(id).disabled = on; });
}

// Steps shown while waiting. The yard reader has no server stages, so its
// steps advance on a timer; the plan's steps follow the server's real stages.
const YARD_STEPS = [
  { key: "reading", text: "Reading your yard..." },
  { key: "spotting", text: "Spotting issues and anything you've put down recently..." },
  { key: "review", text: "Getting your review ready..." },
];
const planSteps = (zip) => [
  { key: "forecast", text: `Checking the forecast for ${zip}...` },
  { key: "matching", text: "Matching your grass and region..." },
  { key: "writing", text: "Writing your plan..." },
  { key: "checking", text: "Double-checking it against lawn-care rules..." },
];
const STAGE_TEXT = { rewriting: ["writing", "Fixing a few details the rules caught..."] };

/** Shows the results screen in its waiting state and returns the onStage handler and stop(). */
function startPlanWait(zip) {
  screens.results.classList.add("is-waiting");
  $("plan-banner").hidden = true;
  show("results", $("results-title"));
  const wait = startWait($("plan-wait"), planSteps(zip), "Writing your plan");
  wait.reach("forecast");
  return {
    onStage: (stage) => (STAGE_TEXT[stage] ? wait.reach(...STAGE_TEXT[stage]) : wait.reach(stage)),
    stop: () => {
      wait.stop();
      screens.results.classList.remove("is-waiting");
    },
  };
}

// Events
$("start-btn").addEventListener("click", () => show("form", $("zip")));
$("back-btn").addEventListener("click", () => show("start", $("start-btn")));

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if ($("submit-btn").disabled) return;
  const { values, errors } = validate();
  const firstBad = Object.keys(errors)[0];
  if (firstBad) { $(firstBad).focus(); return; }
  setBusy(["submit-btn", "back-btn"], true);
  const wait = startWait($("yard-wait"), YARD_STEPS, "Reading your yard");
  wait.reach("reading");
  const [toSpotting, toReview] = lawnGuide.pageLimits.analysisStepSeconds;
  wait.autoAdvance([{ key: "spotting", seconds: toSpotting }, { key: "review", seconds: toReview }]);
  try {
    const analysis = await analyzeYard(values);
    reviewedValues = values;
    lastAnalysis = analysis;
    renderReview(values, analysis);
    show("review", $("review-title"));
  } finally {
    wait.stop();
    setBusy(["submit-btn", "back-btn"], false);
  }
});

$("edit-btn").addEventListener("click", () => show("form", $("currentDescription")));

$("confirm-btn").addEventListener("click", async () => {
  const btn = $("confirm-btn");
  if (btn.disabled) return;
  setBusy(["confirm-btn", "edit-btn"], true);
  const values = reviewedValues;
  const wait = startPlanWait(values.zip);
  try {
    const request = buildPlanRequest(values, checkedIssueKeys(), lastAnalysis, checkedTreatments());
    const plan = await requestPlan(request, wait.onStage);
    wait.stop();
    planState = { request, values, versions: [plan], current: 0 };
    showPlan();
    $("results-title").focus();
  } finally {
    wait.stop();
    setBusy(["confirm-btn", "edit-btn"], false);
  }
});

$("restart-btn").addEventListener("click", () => {
  form.reset();
  resetTreatmentForm();
  ["zip", "grassType", "currentDescription", "desiredDescription"].forEach((k) => setError(k, ""));
  Object.keys(photoUrls).forEach((k) => { photoUrls[k].forEach((u) => URL.revokeObjectURL(u)); photoUrls[k] = []; });
  $("currentThumbs").innerHTML = "";
  $("desiredThumbs").innerHTML = "";
  $("weeks").innerHTML = "";
  $("input-summary").innerHTML = "";
  $("issue-list").innerHTML = "";
  $("missed-list").innerHTML = "";
  $("treatment-list").innerHTML = "";
  reviewedValues = null;
  lastAnalysis = null;
  planState = null;
  $("rewrite-text").value = "";
  updateCount();
  refreshSavedLink();
  show("start", $("start-btn"));
});
