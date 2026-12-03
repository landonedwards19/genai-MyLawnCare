/*
 * requestPlan(...) - asks the server to write the lawn plan.
 *
 * Calls POST /api/generate-plan (the AI runs on the server, never in the browser).
 * The server already falls back to the rule-based plan when the AI fails. If the
 * server itself can't be reached or refuses (for example the hourly limit), the
 * same rule-based generatePlan runs here instead.
 *
 * The request asks for a streamed reply (application/x-ndjson): the server sends
 * one {"stage": ...} line as each real stage starts ("forecast", "matching",
 * "writing", "rewriting", "checking"), then {"result": plan}. onStage gets each
 * stage so the wait panel shows real progress. Either way the result is:
 *   { source: "ai" | "fallback", summary, treatmentNote?, weeks: [{ week, title, mow, water, fertilize, extra, why? }] }
 */
import { lawnGuide, generatePlan } from "@workspace/lawn-guide";

const ENDPOINT = `${import.meta.env.BASE_URL}api/generate-plan`;

/** The user's local date as YYYY-MM-DD. */
function localToday() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Reads the streamed reply line by line; falls back to plain JSON. */
async function readPlan(res, onStage) {
  const type = res.headers.get("content-type") || "";
  if (!type.includes("ndjson") || !res.body) return res.json();
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result = null;
  const handle = (line) => {
    if (!line.trim()) return;
    const msg = JSON.parse(line);
    if (msg.stage) onStage(msg.stage);
    else if (msg.result) result = msg.result;
    else if (msg.error) throw new Error(msg.error);
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: !done });
    let nl;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      handle(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
    }
    if (done) break;
  }
  handle(buffer);
  if (!result) throw new Error("generate-plan sent no plan");
  return result;
}

/**
 * The generate-plan request for the reviewed answers (kept with the plan, so a
 * saved plan can be rewritten later).
 * values: the form values { zip, grassType, ... }
 * issueKeys: the issues left checked on the review screen
 * analysis: the yard analysis (for each issue's evidence and the goals)
 * treatments: the recent treatments left checked on the review screen [{ type, when }]
 */
export function buildPlanRequest(values, issueKeys, analysis, treatments = []) {
  const region = lawnGuide.regions[values.zip.charAt(0)];
  const evidenceFor = (key) => analysis.issues.find((i) => i.key === key && i.status === "present")?.evidence || "";
  return {
    zip: values.zip,
    region: region.name,
    grassType: values.grassType,
    confirmedIssues: issueKeys.map((key) => ({ key, evidence: evidenceFor(key) })),
    goals: analysis.goals,
    today: localToday(),
    treatments,
  };
}

const REWRITE_FALLBACK_NOTE = "I couldn't reach the plan writer, so this is the basic rule-based plan and your change wasn't applied.";

/**
 * request: from buildPlanRequest()
 * onStage: called with each server stage name
 * rewrite: optional { request, number, currentPlan } for "Not quite right?"
 */
export async function requestPlan(request, onStage = () => {}, rewrite = null) {
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
      body: JSON.stringify(rewrite ? { ...request, rewrite } : request),
    });
    if (!res.ok) throw new Error(`generate-plan returned ${res.status}`);
    return await readPlan(res, onStage);
  } catch (err) {
    console.warn("AI plan unavailable, using the rule-based plan.", err);
    const plan = generatePlan({
      zip: request.zip,
      grassType: request.grassType,
      today: request.today,
      issueKeys: request.confirmedIssues.map((i) => i.key),
      treatments: request.treatments,
    });
    return {
      source: "fallback",
      summary: plan.summary,
      treatmentNote: plan.treatmentNote,
      weather: { status: "unavailable", note: lawnGuide.weatherText.unavailable },
      ...(rewrite && rewrite.request && { requestNote: REWRITE_FALLBACK_NOTE }),
      weeks: plan.weeks,
    };
  }
}
