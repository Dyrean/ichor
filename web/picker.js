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
  power: line("M8 1.5v6M4.5 3.7a5.6 5.6 0 1 0 7 0"),
  scratch: line("M3 2.5h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H7l-4.5 2.5v-2.6a1 1 0 0 1-.5-.9v-7a1 1 0 0 1 1-1Z"),
  folder: line("M1.5 4.5v8h13v-7h-6l-1.5-2h-5.5z"),
  ask: line("M1 8s2.5-4.5 7-4.5S15 8 15 8s-2.5 4.5-7 4.5S1 8 1 8zM8 6a2 2 0 100 4 2 2 0 000-4z"),
  edit: line("M2.5 13.5l.8-3.3 7.4-7.4 2.5 2.5-7.4 7.4zM9 4.5L11.5 7"),
  full: line("M9 1.5L3.5 9H8l-1 5.5L12.5 7H8z"),
  solo: `<svg class="sign crew" viewBox="0 0 10 13" shape-rendering="crispEdges" aria-hidden="true"><path d="${SHAPE}"/></svg>`,
  team: `<svg class="sign crew" viewBox="0 0 24 13" shape-rendering="crispEdges" aria-hidden="true"><path d="${SHAPE}" transform="translate(7)"/><path opacity=".55" d="${SHAPE}" transform="translate(0 5) scale(.6)"/><path opacity=".55" d="${SHAPE}" transform="translate(18 5) scale(.6)"/></svg>`,
  plan: line("M3 4h10M3 8h7M3 12h5M11.5 10.5l1.5 1.5 2.5-3"),
  all: line("M2.5 2.5h4.2v4.2H2.5zM9.3 2.5h4.2v4.2H9.3zM2.5 9.3h4.2v4.2H2.5zM9.3 9.3h4.2v4.2H9.3z"),
  star: line("M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"),
  refresh: line("M2.5 8a5.5 5.5 0 009.9 3.3M13.5 8a5.5 5.5 0 00-9.9-3.3M3.4 1.9v3h3M12.6 14.1v-3h-3"),
  layers: line("M8 2l6 3-6 3-6-3zM2 8l6 3 6-3M2 11l6 3 6-3"),
  tick: line("M3.5 8.5l3 3 6-7"),
  plus: line("M8 3v10M3 8h10"),
  dots: line("M3.5 8h.01M8 8h.01M12.5 8h.01"),
  pin: line("M6 2h4l-.6 4.2L12 9H4l2.6-2.8zM8 9v5"),
  hash: line("M6.2 2.5l-1.4 11M11.2 2.5l-1.4 11M2.8 5.8h11M2.2 10.2h11"),
  rename: line("M2.5 13.5l.8-3.3 7.4-7.4 2.5 2.5-7.4 7.4z"),
  fork: line("M4.5 5.5v5M4.5 5.5a1.7 1.7 0 100-3.4 1.7 1.7 0 000 3.4zM4.5 13.9a1.7 1.7 0 100-3.4 1.7 1.7 0 000 3.4zM11.5 5.5a1.7 1.7 0 100-3.4 1.7 1.7 0 000 3.4zM11.5 5.5c0 3-3 3-5.3 4"),
  link: line("M6.5 9.5l3-3M7 4.8l1.4-1.4a2.9 2.9 0 014.2 4.2L11.2 9M9 11.2l-1.4 1.4a2.9 2.9 0 01-4.2-4.2L4.8 7"),
  crown: line("M2.5 12.5h11l1-7.5-3.6 2.6L8 3 5.1 7.6 1.5 5z"),
  pull: line("M4.5 5.5v5M4.5 5.5a1.7 1.7 0 100-3.4 1.7 1.7 0 000 3.4zM4.5 13.9a1.7 1.7 0 100-3.4 1.7 1.7 0 000 3.4zM11.5 13.9a1.7 1.7 0 100-3.4 1.7 1.7 0 000 3.4zM11.5 10.5V6.2a2 2 0 00-2-2H7.6M9.2 2.4L7.4 4.2l1.8 1.8"),
  goal: line("M8 2a6 6 0 100 12A6 6 0 008 2zM8 5a3 3 0 100 6 3 3 0 000-6zM8 8h.01"),
  trash: line("M3 4.5h10M6.5 4.5v-2h3v2M4.2 4.5l.6 9h6.4l.6-9"),
  next: line("M6.2 4L10 8l-3.8 4"),
  play: line("M5 3.2v9.6L12.6 8z"),
  clock: line("M8 2.2a5.8 5.8 0 100 11.6A5.8 5.8 0 008 2.2zM8 5v3.2l2 1.3"),
  archive: line("M2 3h12v3H2zM3 6v7h10V6M6.5 9h3"),
  restore: line("M3 6.5h6.5a3.2 3.2 0 010 6.5H6M5.5 4L3 6.5 5.5 9"),
  search: line("M7 2.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9zM10.3 10.3l3.2 3.2"),
};
const brand = (d) => `<svg class="brand" viewBox="0 0 24 24" fill-rule="evenodd" aria-hidden="true"><path d="${d}"/></svg>`;
/** The marks of the harnesses, by ID, and of Gemini. */
export const BRANDS = {
  pi: brand("M420 280H280V140H0V0H420zM560 560H420V280H560zM140 560H0V140H140V280H280V420H140z").replace("0 0 24 24", "-50 -50 660 660"),
  antigravity: brand("M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z"),
  claude: brand("m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z"),
  codex: brand("M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"),
  gemini: brand("M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81"),
  opencode: brand("M16 6H8v12h8V6zm4 16H4V2h16v20z"),
  // As in the registry of the Agent Client Protocol.
  grok: brand("M.584 14.925l.249-.262c1.172-1.233 2.335-2.455 1.625-4.182-.95-2.311-.397-5.019 1.363-6.78C5.65 1.87 8.343 1.41 10.593 2.337c.498.185.932.448 1.27.693L9.984 3.898C8.235 3.164 6.231 3.664 5.008 4.888 3.354 6.543 3.02 9.412 4.958 11.266L-.335 16c.269-.37.589-.724.919-1.075zM14.039 2.288L16.332 0l-.124.172c-1.742 2.402-2.593 3.577-1.91 6.516.466 1.996-.037 4.215-1.663 5.842-2.049 2.053-5.329 2.51-8.029.662l1.883-.873c1.724.678 3.609.38 4.965-.976 1.355-1.357 1.659-3.334.978-4.978-.129-.312-.518-.39-.789-.19L6.102 10.27z").replace("0 0 24 24", "0 0 16 16"),
  muse: brand("M9.12 5.39C9.87 5.39 10.39 5.85 10.39 6.72C10.39 7.59 10.23 8.77 10.02 10.34C9.88 11.54 9.65 13.08 9.54 13.76C9.77 13.32 10.3 12.31 10.39 12.11C11.5 9.87 12.67 7.87 13.01 7.33C13.45 6.6 13.9 6.32 14.47 6.32C15.21 6.32 15.62 6.91 15.62 7.87C15.62 8.62 15.51 9.95 15.36 11.34C15.29 11.95 15.18 13.21 15.1 14.05C15.82 12.77 17.15 10.41 17.69 9.59C18.15 8.87 18.62 8.41 19.29 8.41C19.88 8.41 20.46 8.78 20.43 9.8C20.36 11.31 20.15 14.53 20.05 16.01C20.85 14.83 21.55 13.7 21.9 13.12C22.23 12.57 22.55 12.11 23.15 12.11C23.66 12.11 24 12.45 24 13.02C24 13.59 23.59 14.29 23.23 14.92C22.87 15.55 22.16 16.59 21.73 17.13C21.32 17.65 21.03 17.97 20.75 18.18C20.41 18.46 20.06 18.61 19.54 18.61C19.08 18.61 18.7 18.46 18.44 18.18C18.16 17.89 18.03 17.46 18.01 16.94C18 16.41 18.06 15.44 18.15 14.58C18.23 13.57 18.33 12.61 18.4 11.96C17.68 13.28 16.17 16 15.49 17.07C14.83 18.12 14.52 18.48 13.82 18.48C13.11 18.48 12.82 17.99 12.8 17.23C12.79 16.41 13.39 11.58 13.61 9.88C13.24 10.64 12.43 12.34 11.93 13.36C11.42 14.41 10.55 16.17 9.94 17.2C9.5 17.94 8.98 18.48 8.24 18.48C7.5 18.48 7.16 17.9 7.16 17.08C7.16 16.26 7.3 15.05 7.57 13.39C7.66 12.79 8.17 9.58 8.4 8.16C8.08 8.66 7.6 9.42 7.27 9.87C6.9 10.37 6.6 10.57 6.18 10.57C5.93 10.57 5.72 10.45 5.57 10.31C5.39 10.14 5.28 9.9 5.28 9.64C5.28 9.27 5.38 8.95 5.87 8.29C6.37 7.58 6.95 6.82 7.45 6.3C8.02 5.71 8.51 5.39 9.12 5.39ZM0.98 6.3C1.54 6.3 1.85 6.63 2.31 7.32C2.76 8.01 4.16 10.1 4.62 10.82C5.04 11.49 5.22 11.81 5.22 12.29C5.22 12.76 4.97 13.23 4.51 14.03C4.05 14.74 2.76 16.77 2.31 17.46C1.85 18.15 1.53 18.48 0.97 18.48C0.35 18.48 0 18.01 0 17.54C0 17.08 0.27 16.76 0.59 16.28C1.22 15.35 2.71 13.06 3.18 12.39C2.69 11.66 1.08 9.29 0.61 8.58C0.29 8.1 0 7.72 0 7.24C0 6.76 0.35 6.3 0.98 6.3Z"),
  // For the owner's own agents: a plug.
  custom: brand("M8 2h2v5h4V2h2v5h3v5a7 7 0 0 1-6 6.9V22h-2v-3.1A7 7 0 0 1 5 12V7h3z"),
};
/** A little glass tube with `share` (0 to 1) of its blood left, as SVG text. */
export function vial(share) {
  const w = Math.round(Math.min(1, Math.max(0, share)) * 14);
  return `<svg class="vial" viewBox="0 0 20 8" shape-rendering="crispEdges" aria-hidden="true"><path class="glass" d="M0 0h2v8H0zM2 1h15v1H2zM2 6h15v1H2zM17 2h1v4h-1z"/>${w ? `<path d="M3 3h${w}v2H3z"/>` : ""}</svg>`;
}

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
  pop.style.top = `${above ? Math.max(8, at.top - h - 8) : Math.max(8, Math.min(at.bottom + 8, innerHeight - h - 8))}px`;
  pop.style.transformOrigin = `${at.left - pop.offsetLeft + 20}px ${above ? "100%" : "0"}`;
}
function fill() {
  const kids = build().filter(Boolean);
  // A menu that changes in place returns nodes it already shows. Those stay where they are, or focus and scroll are lost.
  for (const old of [...pop.childNodes]) if (!kids.includes(old)) old.remove();
  kids.forEach((k, i) => { if (pop.childNodes[i] !== k) pop.insertBefore(k, pop.childNodes[i] ?? null); });
  place();
}
/** Opens the menu over `button`. `make()` returns what goes in it, and runs again on `refresh()`. */
export function open(button, make, { wide = false, kind = "" } = {}) {
  if (closed.by === button && performance.now() - closed.at < 250) return; // the press that just closed it
  from = button;
  build = make;
  pop.classList.toggle("wide", Boolean(wide));
  pop.classList.toggle("usage", kind === "usage");
  pop.classList.toggle("actions", kind === "actions");
  pop.replaceChildren();
  pop.showPopover();
  fill();
  button.setAttribute("aria-expanded", "true");
  ((wide && matchMedia("(hover:hover)").matches && pop.querySelector("input")) || (pop.querySelector("[aria-checked=true]") ?? pop.querySelector("input,button")))?.focus({ preventScroll: true });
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
  const all = [...pop.querySelectorAll("[role^=menuitem]:not(:disabled)")];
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
/** Something to do in a menu: `{ sign, title, more, danger, pick }`. `more` marks one that opens another menu. */
export function action({ sign = "", title, more = false, danger = false, pick }) {
  const b = node("button", { type: "button", className: `act${danger ? " danger" : ""}`, onclick: pick, innerHTML: `${sign}<span></span>${more ? SIGNS.next : ""}` });
  b.children[sign ? 1 : 0].textContent = title;
  b.setAttribute("role", "menuitem");
  b.dataset.key = title;
  return b;
}
export const rule = () => node("hr");
/** Opens a menu at a point, for `owner`, such as where someone pressed the right button on it. */
export function openAt(owner, x, y, make) {
  const point = { left: x, right: x, top: y, bottom: y - 6 };
  open({ getBoundingClientRect: () => point, setAttribute() {}, focus: (how) => owner.focus?.(how) }, make, { kind: "actions" });
}
export const heading = (textContent) => node("h4", { textContent });

const LEVELS = { off: "Off", minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra", max: "Max", ultra: "Ultra", none: "None", default: "Default" };
export const levelName = (level) => LEVELS[level] ?? level;
/** Blood that fills a tube from top to bottom, up to `front()` (0 to 1), in big pixels like the drops. Slow
    currents move inside it and its front ripples, more so while it moves. With `pour` it starts out empty. */
function blood(front, { pour = false } = {}) {
  const PX = 2, canvas = node("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const own = Math.random() * 100; // no two tubes move alike
  const GRAIN = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);
  let at = pour && !still ? 0 : null, speed = 0, last = 0, picture, shades;
  function frame(now) {
    const w = Math.round(canvas.clientWidth / PX), h = Math.round(canvas.clientHeight / PX);
    if (!canvas.isConnected || !w) return; // closed; opening the menu makes a new one
    if (!still) requestAnimationFrame(frame);
    if (now - last < 33) return;
    last = now;
    if (canvas.width !== w || canvas.height !== h) {
      Object.assign(canvas, { width: w, height: h });
      ctx.fillStyle = getComputedStyle(canvas).color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      const mix = (to, by) => [r, g, b].map((c) => Math.round(c + (to - c) * by));
      shades = { deep: mix(0, 0.34), dark: mix(0, 0.17), plain: [r, g, b], light: mix(255, 0.16), shine: mix(255, 0.42) };
      picture = ctx.createImageData(w, h);
    }
    const goal = front() * w;
    at ??= goal;
    speed = (speed + (goal - at) * 0.07) * 0.74;
    at = still ? goal : at + speed;
    const t = still ? own : now / 1000 + own;
    const swell = goal < 1 ? 0 : 0.7 + Math.min(2.6, Math.abs(speed) * 0.9);
    // Full is full: its front lies past the end of the tube.
    const whole = goal >= w - 0.5 && at >= w - 0.5;
    picture.data.fill(0);
    for (let y = 0; y < h; y++) {
      const end = whole ? w : Math.min(w, Math.round(at + Math.sin(y / 1.5 + t * 2.6) * swell + Math.sin(y / 0.9 - t * 1.7) * swell * 0.4));
      for (let x = 0; x < end; x++) {
        const current = Math.sin(x / 12 - t * 0.9 + Math.sin(y / 2.4 + t * 0.7) * 1.1) + Math.sin(x / 5.1 + y / 1.9 - t * 1.5) * 0.45;
        const v = current * 0.42 + (y / (h - 1)) * 0.75 - 0.1; // darker towards the bottom
        const grain = GRAIN[(x & 3) + (y & 3) * 4];
        let c = v > 0.62 + grain * 0.5 ? shades.deep : v > 0.12 + grain * 0.5 ? shades.dark : v < -0.12 - grain * 0.4 ? shades.light : shades.plain;
        if (!whole && x >= end - 1) c = shades.shine;
        else if (y === 1 && Math.sin(x / 9 - t * 0.55) + Math.sin(x / 23 + t * 0.3) > 0.75) c = shades.shine; // light on the glass
        const i = (x + y * w) * 4;
        picture.data[i] = c[0]; picture.data[i + 1] = c[1]; picture.data[i + 2] = c[2]; picture.data[i + 3] = 255;
      }
    }
    ctx.putImageData(picture, 0, 0);
  }
  requestAnimationFrame(frame);
  return canvas;
}
/** Blood behind the whole page, in dots: it hangs from the top, gathers at the bottom and leaves the middle clear. It
    flows faster the more `stir()` says goes on, is gone below 0, and stands still for who wants no motion. */
export function pool(stir) {
  const canvas = node("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
  const still = matchMedia("(prefers-reduced-motion:reduce)");
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);
  let t = Math.random() * 100, last = 0, speed = 1, picture, color, colored = 0;
  function frame(now) {
    if (!canvas.isConnected) return;
    requestAnimationFrame(frame);
    if (now - last < 66) return;
    const how = stir();
    canvas.hidden = how < 0;
    if (canvas.hidden || !canvas.clientWidth || !canvas.clientHeight) return;
    // Never more than 400 dots across, so a large screen costs no more than a small one.
    const px = Math.max(4, Math.ceil(canvas.clientWidth / 400));
    const w = Math.ceil(canvas.clientWidth / px), h = Math.ceil(canvas.clientHeight / px);
    const sized = canvas.width !== w || canvas.height !== h;
    if (still.matches && !sized && now - colored < 2000) return;
    speed += (1 + Math.min(4, how) * 0.9 - speed) * 0.05;
    if (!still.matches) t += (Math.min(200, now - last) / 1000) * speed;
    last = now;
    if (sized) { Object.assign(canvas, { width: w, height: h }); picture = ctx.createImageData(w, h); }
    if (sized || now - colored > 2000) { // the theme may have changed
      colored = now;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = getComputedStyle(canvas).color;
      ctx.fillRect(0, 0, 1, 1);
      color = ctx.getImageData(0, 0, 1, 1).data;
    }
    const to = picture.data;
    for (let x = 0; x < w; x++) {
      // How far it hangs down here, and how high it stands.
      const hang = Math.max(0.04, 0.24 + 0.13 * Math.sin(x / 47 + t * 0.11) + 0.08 * Math.sin(x / 19 - t * 0.17) + 0.05 * Math.sin(x / 8 + t * 0.23));
      const stand = 0.13 + 0.05 * Math.sin(x / 39 - t * 0.2) + 0.025 * Math.sin(x / 13 + t * 0.35);
      for (let y = 0; y < h; y++) {
        const i = (x + y * w) * 4 + 3, at = y / h;
        const top = 1 - at / hang, low = 1 - (1 - at) / stand;
        const most = Math.max(top, low);
        if (most <= -0.05) { to[i] = 0; continue; }
        const flow = Math.sin(x / 15 + y / 11 - t * 0.5 + Math.sin(y / 17 + t * 0.3) * 1.4) * 0.16;
        const v = most * 0.72 + flow * Math.min(1, most * 3);
        const on = v > BAYER[(x & 3) + (y & 3) * 4];
        to[i - 3] = color[0]; to[i - 2] = color[1]; to[i - 1] = color[2];
        to[i] = on ? 30 + Math.min(1, Math.max(0, most)) * 105 : 0;
      }
    }
    ctx.putImageData(picture, 0, 0);
  }
  requestAnimationFrame(frame);
  return canvas;
}
/** A tube with blood in it up to `share` (0 to 1). `says` is for who can't see it. After `set(share, says)` it flows on
    from where it is. */
export function gauge(share, says) {
  const tube = node("div", { className: "gauge" }, blood(() => share, { pour: true }));
  tube.setAttribute("role", "img");
  tube.set = (to, now) => { share = to; tube.setAttribute("aria-label", now); };
  tube.set(share, says);
  return tube;
}
/** A bar that blood fills up to the level. No level is the harness's own default. */
export function slider(levels, level, pick) {
  const input = node("input", { type: "range", min: 0, max: levels.length - 1, step: 1 });
  input.setAttribute("aria-label", "Effort");
  let at = level;
  const bar = node("div", { className: "mp-slider" }, blood(() => { const i = levels.indexOf(at); return i < 0 ? 0 : (11 + (i / (levels.length - 1)) * (bar.clientWidth - 22)) / bar.clientWidth; }), ...levels.map((_, i) => { const t = node("i", { className: "stop" }); t.style.setProperty("--at", i / (levels.length - 1)); return t; }), node("i", { className: "knob" }), input);
  const show = (l) => {
    at = l;
    const i = levels.indexOf(l);
    bar.classList.toggle("unset", i < 0);
    bar.style.setProperty("--at", Math.max(0, i) / (levels.length - 1));
    input.value = Math.max(0, i);
    input.setAttribute("aria-valuetext", levelName(l || "default"));
  };
  const name = node("b");
  const set = (l) => { name.textContent = levelName(l || "default"); show(l); };
  set(level);
  let saved = level;
  const save = () => { const l = levels[input.value]; if (l !== saved) pick((saved = l)); };
  input.oninput = () => set(levels[input.value]);
  input.onchange = save;
  input.onclick = () => { if (!at) { set(levels[input.value]); save(); } }; // the first stop, when nothing was set: no change to hear of
  return {
    node: node("div", { className: "mp-effort" }, node("div", { className: "mp-fact" }, node("span", { textContent: "Effort" }), name), bar),
    set: (l) => { saved = l; set(l); },
  };
}
