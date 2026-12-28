// The small menus above the message box: one panel that opens over a button.

const node = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const SHAPE = "M4 0h2v2h1v2h1v1h1v2h1v3h-1v1h-1v1h-2v1h-2v-1h-2v-1h-1v-1h-1v-3h1v-2h1v-1h1v-2h1z";

/** A drop of blood filled to `share` (0 to 1), as SVG text. */
export function drop(share) {
  const rows = Math.round(Math.min(1, Math.max(0, share)) * 13);
  return `<svg class="drop" viewBox="0 0 10 13" shape-rendering="crispEdges" aria-hidden="true"><path class="empty" d="${SHAPE}"/>${rows ? `<svg y="${13 - rows}" width="10" height="${rows}" viewBox="0 ${13 - rows} 10 ${rows}"><path d="${SHAPE}"/></svg>` : ""}</svg>`;
}
const line = (d) => `<svg class="sign" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
export const SIGNS = {
  folder: line("M1.5 4.5v8h13v-7h-6l-1.5-2h-5.5z"),
  ask: line("M1 8s2.5-4.5 7-4.5S15 8 15 8s-2.5 4.5-7 4.5S1 8 1 8zM8 6a2 2 0 100 4 2 2 0 000-4z"),
  edit: line("M2.5 13.5l.8-3.3 7.4-7.4 2.5 2.5-7.4 7.4zM9 4.5L11.5 7"),
  full: line("M9 1.5L3.5 9H8l-1 5.5L12.5 7H8z"),
  solo: `<svg class="sign crew" viewBox="0 0 10 13" shape-rendering="crispEdges" aria-hidden="true"><path d="${SHAPE}"/></svg>`,
  team: `<svg class="sign crew" viewBox="0 0 24 13" shape-rendering="crispEdges" aria-hidden="true"><path d="${SHAPE}" transform="translate(7)"/><path opacity=".55" d="${SHAPE}" transform="translate(0 5) scale(.6)"/><path opacity=".55" d="${SHAPE}" transform="translate(18 5) scale(.6)"/></svg>`,
  plan: line("M3 4h10M3 8h7M3 12h5M11.5 10.5l1.5 1.5 2.5-3"),
};
/** A ring filled to `percent`. */
export const ring = (percent) => `<svg class="ring" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" pathLength="100"/><circle cx="10" cy="10" r="7.5" pathLength="100" stroke-dasharray="${Math.max(2, Math.min(100, percent))} 100" transform="rotate(-90 10 10)"/></svg>`;

const pop = node("div", { id: "pop", popover: "auto" });
let from = null; // the button it belongs to
let build = null;
let closed = { by: null, at: 0 };
document.body.append(pop);

function place() {
  const at = from.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = pop;
  const above = at.top - 8 >= h || at.top > innerHeight - at.bottom;
  pop.style.left = `${Math.max(8, Math.min(at.left - 6, innerWidth - w - 8))}px`;
  pop.style.top = `${above ? Math.max(8, at.top - h - 8) : at.bottom + 8}px`;
}
function fill() {
  pop.replaceChildren(...build().filter(Boolean));
  place();
}
/** Opens the menu over `button`. `make()` returns what goes in it, and runs again on `refresh()`. */
export function open(button, make) {
  if (closed.by === button && performance.now() - closed.at < 250) return; // the press that just closed it
  from = button;
  build = make;
  pop.showPopover();
  fill();
  button.setAttribute("aria-expanded", "true");
  (pop.querySelector("[aria-checked=true]") ?? pop.querySelector("input,button"))?.focus({ preventScroll: true });
}
export const refresh = () => { if (pop.matches(":popover-open")) { const at = document.activeElement?.dataset?.key; fill(); if (at) pop.querySelector(`[data-key="${CSS.escape(at)}"]`)?.focus({ preventScroll: true }); } };
export const close = () => { if (pop.matches(":popover-open")) pop.hidePopover(); };
pop.addEventListener("toggle", (e) => {
  if (e.newState !== "closed") return;
  from.setAttribute("aria-expanded", "false");
  closed = { by: from, at: performance.now() };
  if (!document.activeElement || document.activeElement === document.body || pop.contains(document.activeElement)) from.focus({ preventScroll: true });
});
pop.addEventListener("keydown", (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!step || (e.target.tagName === "INPUT" && !["ArrowDown", "ArrowUp"].includes(e.key))) return;
  const all = [...pop.querySelectorAll("[role=menuitemradio]:not(:disabled)")];
  if (!all.length) return;
  e.preventDefault();
  all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus();
});
addEventListener("resize", () => { if (pop.matches(":popover-open")) place(); });

/** One choice in a menu: `{ value, sign, title, text, on, pick }`. */
export function choice({ value, sign = "", title, text, on, pick }) {
  const b = node("button", { type: "button", className: "pick", onclick: pick });
  b.setAttribute("role", "menuitemradio");
  b.setAttribute("aria-checked", Boolean(on));
  b.dataset.value = b.dataset.key = value;
  b.innerHTML = sign ? `<span class="for">${sign}</span>` : "";
  b.append(node("span", { className: "what" }, node("b", { textContent: title }), ...(text ? [node("small", { textContent: text })] : [])));
  return b;
}
export const heading = (textContent) => node("h4", { textContent });

const LEVELS = { off: "Off", minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra", max: "Max" };
export const levelName = (level) => LEVELS[level] ?? level;
/** How full the drop is for a level, out of the ones a model has. */
export const levelShare = (levels, level) => (levels.length < 2 ? 1 : 0.12 + (0.88 * Math.max(0, levels.indexOf(level))) / (levels.length - 1));
/** The row of drops that sets how hard Pi thinks. */
export function effort(levels, level, pick) {
  const row = node("div", { className: "effort" });
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "Effort");
  for (const l of levels) {
    const b = node("button", { type: "button", onclick: () => pick(l), innerHTML: drop(levelShare(levels, l)) });
    b.setAttribute("role", "menuitemradio");
    b.setAttribute("aria-checked", l === level);
    b.dataset.value = b.dataset.key = l;
    b.append(node("span", { textContent: levelName(l) }));
    row.append(b);
  }
  return row;
}
