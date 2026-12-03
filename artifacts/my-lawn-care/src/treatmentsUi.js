/*
 * Recent treatments on the page: the optional "Have you put anything on your
 * lawn in the last 4 weeks?" fieldset (Step 1) and the "Recently applied" list
 * on the review screen (Step 2). Types, labels, and "when" answers come from
 * lawnGuide.treatments / lawnGuide.treatmentWhen.
 */
import { lawnGuide } from "@workspace/lawn-guide";

const TYPES = Object.keys(lawnGuide.treatments);
const WHENS = Object.keys(lawnGuide.treatmentWhen);

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

function whenSelect(id) {
  const select = el("select");
  select.id = id;
  WHENS.forEach((w) => select.append(new Option(lawnGuide.treatmentWhen[w].label, w)));
  return select;
}

// ---------------------------------------------------------------------------
// Step 1: form fieldset
// ---------------------------------------------------------------------------

/** Builds the checkboxes (plus "Nothing") and their "About when?" selects. */
export function setupTreatmentForm(list) {
  list.innerHTML = "";
  const rows = TYPES.map((type) => {
    const li = el("li", "treat-item");
    const box = el("input");
    box.type = "checkbox";
    box.id = `treat-${type}`;
    box.name = "treatment";
    box.value = type;
    const label = el("label", null, lawnGuide.treatments[type].label);
    label.htmlFor = box.id;
    const when = el("div", "treat-when");
    when.hidden = true;
    const whenLabel = el("label", null, "About when?");
    whenLabel.htmlFor = `treat-${type}-when`;
    when.append(whenLabel, whenSelect(`treat-${type}-when`));
    li.append(box, label, when);
    list.append(li);
    return { box, when };
  });

  const nothingLi = el("li", "treat-item");
  const nothing = el("input");
  nothing.type = "checkbox";
  nothing.id = "treat-nothing";
  nothing.name = "treatment";
  nothing.value = "nothing";
  const nothingLabel = el("label", null, "Nothing");
  nothingLabel.htmlFor = nothing.id;
  nothingLi.append(nothing, nothingLabel);
  list.append(nothingLi);

  // "Nothing" unchecks the others and vice versa.
  rows.forEach(({ box, when }) => {
    box.addEventListener("change", () => {
      when.hidden = !box.checked;
      if (box.checked) nothing.checked = false;
    });
  });
  nothing.addEventListener("change", () => {
    if (!nothing.checked) return;
    rows.forEach(({ box, when }) => { box.checked = false; when.hidden = true; });
  });
}

/** The checked form answers: [{ type, when }]. */
export function formTreatments() {
  return TYPES.filter((type) => document.getElementById(`treat-${type}`)?.checked).map((type) => ({
    type,
    when: document.getElementById(`treat-${type}-when`).value,
  }));
}

/** Sets the form back to nothing checked. */
export function resetTreatmentForm() {
  TYPES.forEach((type) => {
    const box = document.getElementById(`treat-${type}`);
    if (!box) return;
    box.checked = false;
    document.getElementById(`treat-${type}-when`).value = WHENS[0];
    box.closest("li").querySelector(".treat-when").hidden = true;
  });
  const nothing = document.getElementById("treat-nothing");
  if (nothing) nothing.checked = false;
}

// ---------------------------------------------------------------------------
// Step 2: "Recently applied" on the review screen
// ---------------------------------------------------------------------------

const daysAgo = (when) => (lawnGuide.treatmentWhen[when] ? lawnGuide.treatmentWhen[when].daysAgo : 0);

/**
 * Form answers plus AI-detected treatments, one per type. If both name the same
 * type, the AI's quote is kept and the more recent known "when" wins; an AI
 * "unknown" never overrides a "when" the user picked on the form.
 */
export function mergeTreatments(fromForm, fromAi) {
  const byType = new Map();
  fromForm.forEach((t) => byType.set(t.type, { type: t.type, when: t.when, evidence: "" }));
  (fromAi || []).forEach((t) => {
    if (!lawnGuide.treatments[t.type]) return;
    const prev = byType.get(t.type);
    if (!prev) {
      byType.set(t.type, { type: t.type, when: t.when, evidence: t.evidence || "" });
      return;
    }
    prev.evidence = prev.evidence || t.evidence || "";
    if (t.when !== "unknown" && daysAgo(t.when) < daysAgo(prev.when)) prev.when = t.when;
  });
  return TYPES.filter((type) => byType.has(type)).map((type) => byType.get(type));
}

function treatmentRow(t) {
  const li = el("li", "issue");
  const box = el("input");
  box.type = "checkbox";
  box.id = `recent-${t.type}`;
  box.name = "recent-treatment";
  box.value = t.type;
  box.dataset.when = t.when;
  box.checked = true;
  const label = el("label");
  label.htmlFor = box.id;
  const known = lawnGuide.treatmentWhen[t.when];
  label.append(el("span", null, `${lawnGuide.treatments[t.type].label}, ${known ? known.label.toLowerCase() : "time not given"}`));
  if (t.evidence) label.append(el("span", "issue-evidence", `You said: '${t.evidence}'`));
  if (!known) label.append(el("span", "issue-note", "You didn't say when, so I'm treating it as this week to be safe."));
  li.append(box, label);
  return li;
}

/**
 * Renders the merged list (all checked) and the small "add one" control.
 * section: the wrapper (hidden when there's nothing and nothing can be added).
 */
export function renderRecentTreatments(treatments) {
  const list = document.getElementById("treatment-list");
  list.innerHTML = "";
  treatments.forEach((t) => list.append(treatmentRow(t)));
  document.getElementById("treatment-empty").hidden = treatments.length > 0;
  refreshAddControl();
}

function listedTypes() {
  return Array.from(document.querySelectorAll('#treatment-list input[name="recent-treatment"]')).map((b) => b.value);
}

function refreshAddControl() {
  const select = document.getElementById("add-treatment-type");
  const remaining = TYPES.filter((type) => !listedTypes().includes(type));
  select.innerHTML = "";
  remaining.forEach((type) => select.append(new Option(lawnGuide.treatments[type].label, type)));
  document.getElementById("add-treatment").hidden = remaining.length === 0;
}

/** Wires the "Add" button once. */
export function setupAddTreatment() {
  const whenWrap = document.getElementById("add-treatment-when-wrap");
  whenWrap.append(whenSelect("add-treatment-when"));
  document.getElementById("add-treatment-btn").addEventListener("click", () => {
    const type = document.getElementById("add-treatment-type").value;
    if (!type) return;
    const when = document.getElementById("add-treatment-when").value;
    const row = treatmentRow({ type, when, evidence: "" });
    document.getElementById("treatment-list").append(row);
    document.getElementById("treatment-empty").hidden = true;
    document.getElementById("treatment-status").textContent = `Added ${lawnGuide.treatments[type].label}, ${lawnGuide.treatmentWhen[when].label.toLowerCase()}.`;
    refreshAddControl();
    row.querySelector("input").focus();
  });
}

/** Only the checked treatments: [{ type, when }]. */
export function checkedTreatments() {
  return Array.from(document.querySelectorAll('#treatment-list input[name="recent-treatment"]:checked')).map((b) => ({
    type: b.value,
    when: b.dataset.when,
  }));
}
