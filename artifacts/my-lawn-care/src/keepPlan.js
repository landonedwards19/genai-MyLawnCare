/*
 * Ways to keep a plan: plain text (for "Copy plan"), an .ics calendar file
 * built in the browser, and the most recent plan saved in localStorage on this
 * device only (no photos). Storage access is always wrapped in try/catch.
 */
import { lawnGuide } from "@workspace/lawn-guide";

// ---------------------------------------------------------------------------
// Plain text
// ---------------------------------------------------------------------------

/** The plan as plain text, for the clipboard. */
export function planToText(plan, request) {
  const grass = lawnGuide.grassTypes[request.grassType];
  const lines = ["My Lawn Care plan", `${grass ? grass.label : request.grassType}, ZIP ${request.zip}`, ""];
  if (plan.treatmentNote) lines.push(plan.treatmentNote, "");
  if (plan.requestNote) lines.push(plan.requestNote, "");
  lines.push(plan.summary, "");
  if (plan.weather && plan.weather.status === "live") {
    lines.push(
      "Week 1 forecast: " +
        plan.weather.days.map((d) => `${d.name.slice(0, 3)} ${Math.round(d.high)}/${Math.round(d.low)}°F, ${d.rain}" rain`).join("; "),
      "",
    );
  }
  plan.weeks.forEach((w, i) => {
    lines.push(`Week ${w.week} (${weekDate(request.today, i)}): ${w.title}`);
    lines.push(`  Mow: ${w.mow}`, `  Water: ${w.water}`, `  Fertilize: ${w.fertilize}`);
    if (w.extra && w.extra.length) lines.push(`  Also: ${w.extra.join(" ")}`);
    lines.push("");
  });
  return lines.join("\n").trim() + "\n";
}

/** Copies text; falls back to a hidden textarea when the Clipboard API is blocked. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

// ---------------------------------------------------------------------------
// Calendar (.ics, RFC 5545)
// ---------------------------------------------------------------------------

function addDays(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n));
}
const ymdCompact = (date) => date.toISOString().slice(0, 10).replace(/-/g, "");
const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
/** "Sep 14" for week i (0-based) of a plan starting on today. */
export const weekDate = (today, i) => dateFormat.format(addDays(today, i * 7));

/** Escapes a TEXT value: backslash, semicolon, comma, and newlines. */
function escapeText(text) {
  return String(text)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * Folds a content line at 75 octets (UTF-8), never splitting a character.
 * Continuation lines start with one space.
 */
function fold(line) {
  const encoder = new TextEncoder();
  const parts = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    const limit = parts.length ? 74 : 75; // continuation lines lose one octet to the leading space
    if (bytes + size > limit) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/** The .ics text: one all-day event per week, 7 days apart from the plan's start. */
export function buildIcs(plan, request) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const uidBase = `${stamp}-${Math.random().toString(36).slice(2, 10)}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//My Lawn Care//Lawn plan//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:My lawn plan",
  ];
  plan.weeks.forEach((w, i) => {
    const description = [
      `Mow: ${w.mow}`,
      `Water: ${w.water}`,
      `Fertilize: ${w.fertilize}`,
      ...(w.extra && w.extra.length ? [`Also: ${w.extra.join(" ")}`] : []),
    ].join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${uidBase}-week${w.week}@my-lawn-care`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymdCompact(addDays(request.today, i * 7))}`,
      `DTEND;VALUE=DATE:${ymdCompact(addDays(request.today, i * 7 + 1))}`,
      `SUMMARY:${escapeText(`Lawn plan, Week ${w.week}: ${w.title}`)}`,
      `DESCRIPTION:${escapeText(description)}`,
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  });
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** Downloads the plan as my-lawn-plan.ics. */
export function downloadIcs(plan, request) {
  const blob = new Blob([buildIcs(plan, request)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "my-lawn-plan.ics";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------------------
// Saved plan (this device only)
// ---------------------------------------------------------------------------

const STORAGE_KEY = "myLawnCare.lastPlan";

/**
 * Saves the latest plan. saved: { request, values: { zip, grassType,
 * currentDescription, desiredDescription }, versions: [plan...], current }.
 * Photos are never stored. Returns false if storage isn't available.
 */
export function savePlan(saved) {
  try {
    const { zip, grassType, currentDescription, desiredDescription } = saved.values;
    const record = {
      savedAt: new Date().toISOString(),
      request: saved.request,
      values: { zip, grassType, currentDescription, desiredDescription },
      versions: saved.versions,
      current: saved.current,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

/** The saved plan, or null (none, unreadable, or storage blocked). */
export function loadSavedPlan() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || !saved.request || !Array.isArray(saved.versions) || !saved.versions.length) return null;
    saved.current = Math.min(Math.max(Number(saved.current) || 0, 0), saved.versions.length - 1);
    return saved;
  } catch {
    return null;
  }
}

export function clearSavedPlan() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
