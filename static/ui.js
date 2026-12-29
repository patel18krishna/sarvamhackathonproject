// Small building blocks shared by every screen: elements, the sheet, the toast, motion.
import * as art from "./art.js";

export const $ = (selector) => document.querySelector(selector);
export const view = $("#view");
export const sheet = $("#sheet");
export const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

const system = matchMedia("(prefers-reduced-motion: reduce)");
let asked = false; // the user's own setting
export const calm = () => asked || system.matches;
export function setCalm(on) {
  asked = on;
  document.documentElement.classList.toggle("calm", on);
}

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== "list") el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
export const button = (label, onclick, className = "") => h("button", { type: "button", className, onclick }, label);
export const wait = (ms) => new Promise((done) => { setTimeout(done, calm() ? 0 : ms); });

/** Run fn(0..1) over ms. Finishes even if the tab is in the background. */
export function tween(ms, fn) {
  if (calm()) { fn(1); return Promise.resolve(); }
  return new Promise((done) => {
    const start = performance.now();
    let over = false;
    const finish = () => { if (!over) { over = true; fn(1); done(); } };
    const step = (now) => {
      if (over) return;
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      if (t >= 1) { finish(); return; }
      fn(t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    setTimeout(finish, ms + 200);
  });
}

let toastTimer;
export const clearToast = () => { clearTimeout(toastTimer); $("#toast").replaceChildren(); };
/** A short message. `undo` adds a button and keeps it up for longer. */
export function toast(text, undo) {
  $("#toast").replaceChildren(text, ...(undo ? [button("Undo", () => { clearToast(); undo(); })] : []));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(clearToast, undo ? 10000 : 5000);
}

export const notice = (text) => h("p", { className: "notice", role: "alert", lang: "en" }, text);
export const busy = (text) => h("div", { className: "busy", role: "status" }, art.icon("flake"), h("p", {}, text));

/* ---------- sheet ---------- */

let opener; // id of the button that opened the sheet
let shownAt = 0; // when the sheet last changed, to ignore the second half of a double-click
let turn = 0; // changes when the sheet closes, so late replies are ignored
const hooks = { leave: () => {}, closed: () => {} };
/** leave: before the sheet changes or closes. closed: after it closed. */
export const onSheet = (more) => Object.assign(hooks, more);
export const flow = () => turn;
export const newFlow = () => { turn += 1; };
export const justShown = () => { shownAt = performance.now(); };

export function show(title, ...content) {
  hooks.leave();
  sheet.lang = "en"; // screens in another language say so themselves
  const heading = h("h2", { id: "sheet-title", tabIndex: -1 }, title);
  sheet.replaceChildren(
    h("div", { className: "sheet-top" }, heading,
      h("button", { type: "button", className: "round", ariaLabel: "Close", onclick: closeSheet }, art.icon("close"))),
    ...content.flat(Infinity).filter(Boolean),
  );
  if (!sheet.open) {
    opener = document.activeElement?.id;
    sheet.showModal();
  }
  justShown();
  sheet.scrollTop = 0;
  heading.focus({ preventScroll: true });
}
export function closeSheet() {
  hooks.leave();
  if (sheet.open) sheet.close();
  if (!sheet.firstChild) return; // already tidied: the close event arrives later
  newFlow();
  sheet.replaceChildren();
  hooks.closed();
  (document.getElementById(opener) || view).focus({ preventScroll: true });
}
sheet.addEventListener("click", (event) => {
  if (performance.now() - shownAt < 400) { event.preventDefault(); event.stopPropagation(); }
}, true);
sheet.addEventListener("close", () => { if (!sheet.open) closeSheet(); }); // Escape key

/** A form that shows its own errors and cannot be sent twice at once. */
export function form(fields, label, work, className = "") {
  const problem = h("div", { role: "alert" });
  const send = h("button", { type: "submit", className: "primary" }, label);
  return h("form", {
    className,
    onsubmit: async (event) => {
      event.preventDefault();
      if (send.disabled) return;
      send.disabled = true;
      send.textContent = "One moment…";
      problem.replaceChildren();
      try {
        await work();
      } catch (error) {
        problem.replaceChildren(h("p", { className: "notice" }, error.message));
      }
      send.disabled = false;
      send.textContent = label;
    },
  }, fields, problem, send);
}
export const field = (id, label, props) => {
  const input = h("input", { id, type: "text", required: true, ...props });
  return [h("label", { htmlFor: id }, label), input];
};
