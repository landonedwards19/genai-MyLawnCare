/*
 * The wait panel: a short step list, an indeterminate progress bar, and a
 * "Still working" notice after lawnGuide.pageLimits.waitSlowNoticeSeconds.
 * Each step change is announced through an aria-live region. The last step is
 * never marked done; the panel is simply removed when the response arrives.
 * With prefers-reduced-motion the bar doesn't animate (CSS), so only the text
 * changes.
 */
import { lawnGuide } from "@workspace/lawn-guide";

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

/**
 * root: an empty container (shown while waiting).
 * steps: [{ key, text }] in order.
 * Returns { reach(key, text?), stop() }.
 */
export function startWait(root, steps, label) {
  root.innerHTML = "";
  root.hidden = false;
  const bar = el("div", "wait-bar");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-label", label);
  bar.append(el("span", "wait-bar-fill"));
  const list = el("ol", "wait-steps");
  const items = new Map();
  steps.forEach((s) => {
    const li = el("li", "wait-step", s.text);
    li.dataset.state = "pending";
    items.set(s.key, li);
    list.append(li);
  });
  const slow = el("p", "wait-slow");
  const live = el("p", "visually-hidden");
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");
  root.append(bar, list, slow, live);

  let current = -1;
  const keys = steps.map((s) => s.key);
  function reach(key, text) {
    const index = keys.indexOf(key);
    if (index === -1) return;
    // Never go backwards except to re-run a step (e.g. a second try).
    if (index < current && !text) return;
    keys.forEach((k, i) => {
      const li = items.get(k);
      li.dataset.state = i < index ? "done" : i === index ? "active" : "pending";
      if (i === index) {
        li.setAttribute("aria-current", "step");
        if (text) li.textContent = text;
      } else {
        li.removeAttribute("aria-current");
      }
    });
    current = index;
    live.textContent = items.get(key).textContent;
  }

  const slowTimer = setTimeout(() => {
    slow.textContent = `Still working. This can take up to ${lawnGuide.pageLimits.waitMaxSeconds} seconds.`;
    live.textContent = slow.textContent;
  }, lawnGuide.pageLimits.waitSlowNoticeSeconds * 1000);
  const timers = [slowTimer];

  return {
    reach,
    /** Advance to later steps on a timer (for waits with no server stages). */
    autoAdvance(schedule) {
      schedule.forEach(({ key, seconds }) => timers.push(setTimeout(() => reach(key), seconds * 1000)));
    },
    stop() {
      timers.forEach(clearTimeout);
      root.hidden = true;
      root.innerHTML = "";
    },
  };
}
