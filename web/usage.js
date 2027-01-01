// The Usage page: what every agent on this computer used, and what is left of its plan. The server counts; this draws.
import * as picker from "/picker.js";

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const svg = (tag, attrs = {}, ...kids) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };
/** In the order they are stacked. Each has a colour of its own, in style.css, whichever others are shown. */
const AGENTS = [["claude", "Claude Code"], ["antigravity", "Antigravity"], ["pi", "Pi"], ["codex", "Codex"], ["opencode", "OpenCode"]];
const RANGES = [["1", "24 hours"], ["7", "7 days"], ["30", "30 days"], ["90", "90 days"]];
const HOUR = 3600000;

export const count = (n) => (n < 1000 ? `${Math.round(n)}` : n < 1e6 ? short(n / 1e3, "K") : n < 1e9 ? short(n / 1e6, "M") : short(n / 1e9, "B"));
const short = (n, unit) => `${n.toFixed(n < 9.995 ? 2 : n < 99.95 ? 1 : 0).replace(/\.0+$/, "")}${unit}`;
export const dollars = (micros) => (micros > 0 && micros < 10000 ? "<$0.01" : (micros / 1e6).toLocaleString("en-US", { style: "currency", currency: "USD" }));
const percent = (part, all) => { const p = all ? (part / all) * 100 : 0; return p > 0 && p < 0.1 ? "<0.1%" : `${p.toFixed(1)}%`; };
const costOf = (r) => r.cost_input + r.cost_cached + r.cost_written + r.cost_output;
const tokensOf = (r) => r.input + r.cached + r.written + r.output;
const sum = (list, of) => list.reduce((n, r) => n + of(r), 0);

/** A row of buttons of which one is on. */
function choices(label, list, now, pick) {
  const box = el("div", { className: "u-seg" });
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", label);
  box.append(...list.map(([value, text]) => { const b = el("button", { type: "button", textContent: text, onclick: () => pick(value) }); b.setAttribute("aria-pressed", value === now); return b; }));
  return box;
}

/** The days or hours of a range, each with what every agent used in it. */
function slots(rows, days, of) {
  const hourly = days === 1, now = new Date(), out = [];
  const start = new Date(now);
  if (hourly) { start.setMinutes(0, 0, 0); start.setTime(start.getTime() - 23 * HOUR); } else { start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - days + 1); }
  for (let at = new Date(start); at <= now;) {
    const next = new Date(at);
    // By the calendar, as some days have 23 or 25 hours.
    if (hourly) next.setTime(at.getTime() + HOUR); else next.setDate(at.getDate() + 1);
    out.push({ at: new Date(at), end: next.getTime(), by: {}, rows: [] });
    at = next;
  }
  let i = 0;
  for (const r of rows) { // these come sorted by time
    const t = r.hour * HOUR;
    if (t < start.getTime()) continue;
    while (i < out.length - 1 && t >= out[i].end) i++;
    out[i].by[r.agent] = (out[i].by[r.agent] ?? 0) + of(r);
    out[i].rows.push(r);
  }
  return out;
}
const dayName = (d, long) => d.toLocaleDateString(undefined, long ? { weekday: "short", month: "short", day: "numeric" } : { month: "short", day: "numeric" });
const slotName = (s, hourly, long) => (hourly ? `${long ? `${dayName(s.at)}, ` : ""}${s.at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}` : dayName(s.at, long));

/** Steps of 1, 2 or 5 up to `most`. */
function ticks(most) {
  const rough = most / 3, power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough);
  return Array.from({ length: Math.ceil(most / step - 1e-9) + 1 }, (_, n) => n * step);
}

/** Columns, stacked by agent. The tip lists every agent of the column under the pointer, or the one the arrow keys chose. */
function columns(all, { agents, hourly, show, axis, label }) {
  const W = 640, H = 236, LEFT = 52, BOTTOM = 24, TOP = 8;
  const totals = all.map((s) => sum(agents, ([id]) => s.by[id] ?? 0));
  const steps = ticks(Math.max(...totals, 1)), most = steps.at(-1);
  const y = (v) => H - BOTTOM - (v / most) * (H - BOTTOM - TOP);
  const band = (W - LEFT) / all.length, wide = Math.min(24, Math.max(2, band - 2));
  const chart = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", tabindex: 0, "aria-label": `${label}. Use the arrow keys to go through it; the table below has the same numbers.` });
  for (const v of steps) {
    chart.append(svg("line", { x1: LEFT, x2: W, y1: y(v), y2: y(v), class: v ? "grid" : "base" }));
    const t = svg("text", { x: LEFT - 8, y: y(v) + 4, "text-anchor": "end" }); t.textContent = axis(v); chart.append(t);
  }
  const marks = all.map((s, n) => {
    const x = LEFT + n * band + (band - wide) / 2, g = svg("g", { class: "col" });
    let at = 0;
    const shown = agents.filter(([id]) => s.by[id] > 0);
    shown.forEach(([id], k) => {
      const low = y(at), high = y((at += s.by[id])), last = k === shown.length - 1;
      const tall = Math.max(low - high - (last || low - high < 4 ? 0 : 2), 0.5), r = last ? Math.min(4, wide / 2, tall) : 0, top = low - tall;
      g.append(svg("path", { class: `ag-${id}`, d: `M${x} ${low}V${top + r}q0 ${-r} ${r} ${-r}h${wide - 2 * r}q${r} 0 ${r} ${r}V${low}z` }));
    });
    chart.append(g);
    return g;
  });
  const named = all.length > 2 ? [0, Math.floor((all.length - 1) / 2), all.length - 1] : [0];
  for (const n of named) {
    const t = svg("text", { x: n === 0 ? LEFT : n === all.length - 1 ? W : LEFT + (n + 0.5) * band, y: H - 5, "text-anchor": n === 0 ? "start" : n === all.length - 1 ? "end" : "middle" });
    t.textContent = slotName(all[n], hourly); chart.append(t);
  }
  const tip = el("div", { className: "u-tip", hidden: true });
  tip.setAttribute("role", "status");
  const box = el("div", { className: "u-chart" }, chart, tip);
  let on = -1;
  const look = (n) => {
    if (n === on) return;
    marks[on]?.classList.remove("on");
    on = n;
    chart.classList.toggle("looking", n >= 0);
    tip.hidden = n < 0;
    if (n < 0) return;
    marks[n].classList.add("on");
    const s = all[n], used = agents.filter(([id]) => s.by[id] > 0).reverse();
    tip.replaceChildren(el("small", { textContent: slotName(s, hourly, true) }), el("b", { textContent: used.length ? show(totals[n]) : "Nothing" }),
      ...(used.length > 1 ? used.map(([id, name]) => el("span", {}, el("i", { className: `ag-${id}` }), el("b", { textContent: show(s.by[id]) }), name)) : used.map(([id, name]) => el("span", {}, el("i", { className: `ag-${id}` }), name))));
    const share = (LEFT + (n + 0.5) * band) / W;
    tip.style.left = `${share * 100}%`;
    tip.style.transform = `translateX(${share > 0.6 ? "calc(-100% - 14px)" : "14px"})`;
  };
  const under = (e) => { const at = chart.getBoundingClientRect(); const n = Math.floor((((e.clientX - at.left) / at.width) * W - LEFT) / band); look(n >= 0 && n < all.length ? n : -1); };
  chart.onpointermove = chart.onpointerdown = under;
  chart.onpointerleave = () => look(-1);
  chart.onblur = () => look(-1);
  chart.onkeydown = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); look(on < 0 ? all.length - 1 : Math.max(0, Math.min(all.length - 1, on + step))); } else if (e.key === "Escape") look(-1);
  };
  return box;
}

const PARTS = [["input", "New input"], ["cached", "From cache"], ["written", "Into cache"], ["output", "Output"]];
/** One bar split into what the tokens were, or what each kind cost. */
function kinds(rows, cost, show) {
  const parts = PARTS.map(([id, name]) => [id, name, sum(rows, (r) => (cost ? r[`cost_${id}`] : r[id]))]).filter(([, , n]) => n > 0);
  const all = sum(parts, (p) => p[2]);
  const bar = el("div", { className: "u-kinds" }, ...parts.map(([id, name, n]) => { const i = el("i", { className: `k-${id}`, title: `${name}: ${show(n)}, ${percent(n, all)}` }); i.style.flexGrow = n / all; return i; }));
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", parts.map(([, name, n]) => `${name} ${percent(n, all)}`).join(", "));
  return el("section", {}, el("h3", { textContent: cost ? "What the money went to" : "What the tokens were" }), bar,
    el("div", { className: "u-legend" }, ...parts.map(([id, name, n]) => el("span", {}, el("i", { className: `k-${id}` }), name, el("b", { textContent: show(n) })))));
}

/** Usage by model or by day, most first or newest first. It is also the chart's numbers as a table. */
function breakdown(rows, all, hourly, cost, by, pick, icon) {
  const lines = by === "model"
    ? [...Map.groupBy(rows, (r) => `${r.agent} ${r.model}`).values()].map((list) => ({ name: list[0].model, agent: list[0].agent, list })).sort((a, b) => sum(b.list, cost ? costOf : tokensOf) - sum(a.list, cost ? costOf : tokensOf))
    : all.filter((s) => s.rows.length).map((s) => ({ name: slotName(s, hourly, true), list: s.rows })).reverse();
  const whole = sum(rows, cost ? costOf : tokensOf);
  const body = lines.map(({ name, agent, list }) => {
    const share = sum(list, cost ? costOf : tokensOf), spent = sum(list, costOf), used = sum(list, tokensOf);
    const what = el("span", { className: "u-name" });
    if (agent) what.innerHTML = icon(agent);
    what.append(el("span", { textContent: name }));
    const bar = el("i", { className: agent ? `ag-${agent}` : "u-any" });
    bar.style.width = `${whole ? Math.max(0.5, (share / whole) * 100) : 0}%`;
    const unpriced = sum(list, (r) => r.unpriced) === used;
    return el("tr", {}, el("td", {}, what, el("div", {}, bar)), el("td", { textContent: unpriced ? "no price" : dollars(spent) }), el("td", { textContent: percent(share, whole) }), el("td", { textContent: count(used) }));
  });
  const table = el("table", {}, el("thead", {}, el("tr", {}, ...[by === "model" ? "Model" : hourly ? "Hour" : "Day", "Cost", "Share", "Tokens"].map((textContent) => el("th", { textContent, scope: "col" })))), el("tbody", {}, ...body));
  return el("section", {}, el("div", { className: "u-head" }, el("h3", { textContent: "Breakdown" }), choices("Break down by", [["model", "Model"], ["day", hourly ? "Hour" : "Day"]], by, pick)), table);
}

const WINDOWS = { "5 hours": 5, Day: 24, Week: 168, Month: 720 };
const wait = (ms) => { const m = Math.ceil(ms / 60000), h = Math.floor(m / 60); return m < 60 ? `${m}m` : h < 48 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`; };
/** A plan's limits: a tube of what is left, and a line where it would be when used evenly until it fills again. */
function planLimits(p, left, icon) {
  const head = el("h3", { className: "u-plan", innerHTML: icon(p.id) });
  head.append(p.name);
  return el("section", {}, head, ...p.limits.map((l) => {
    const n = left(l), rest = Date.parse(l.resets) - Date.now(), span = WINDOWS[l.name] * HOUR;
    const even = rest > 0 && span ? Math.min(1, rest / span) * 100 : null;
    const pace = n >= 100 || even === null ? "" : n <= 0 ? "Used up" : n >= even - 2 ? "Lasts at this pace" : "Runs out early at this pace";
    const tube = picker.gauge(n / 100, `${l.name}: ${n}% left${pace ? `. ${pace}` : ""}`);
    if (even !== null && n < 100) { const line = el("i", { className: "u-even", title: "Where it would be if used evenly" }); line.style.left = `${even}%`; tube.append(line); }
    return el("div", { className: `u-limit${n <= 10 ? " low" : ""}` },
      el("div", {}, el("span", { textContent: l.group ? `${l.group} · ${l.name}` : l.name }), el("b", { textContent: `${n}%` }), el("small", { textContent: "left" })),
      el("div", {}, tube, el("div", { className: "u-under" }, el("span", { className: pace.startsWith("Runs") || pace === "Used up" ? "bad" : "", textContent: pace }), el("span", { textContent: rest > 0 && n < 100 ? `full again in ${wait(rest)}` : "" }))));
  }));
}

/** Makes the page. `io` is what it needs of the app: `api`, `guard`, `plans()`, `left(limit)`, `freshLimits()`,
    `icon(agent)`, `owner()`. */
export function usagePage(host, io) {
  let data = null, asked = 0, barIs = "", waiting = null;
  let show = "cost", days = localStorage.getItem("ichor_usage_days") ?? "30", by = "model", only = "";
  const tubes = new Map(); // plan id -> what it was drawn from, and its section
  const top = el("div", { className: "u-top" }), body = el("div");
  const again = el("button", { type: "button", className: "u-again", title: "Read again", innerHTML: picker.SIGNS.refresh });
  again.setAttribute("aria-label", "Read again");
  host.append(top, body);
  const set = (change) => () => { change(); draw(); };
  const what = () => (io.owner() ? show : "limits");

  /** Turns the arrows while `on` ("numbers" or "limits") is asked for. They end where they began and not halfway. */
  function turn(on) {
    clearTimeout(waiting?.timer);
    waiting = on && { on, timer: setTimeout(turn, on === "limits" ? 15000 : 120000, null) };
    const arrows = again.firstElementChild;
    if (on) again.classList.add("turning");
    else if (!arrows.getAnimations().length) again.classList.remove("turning");
    else arrows.addEventListener("animationiteration", () => { if (!waiting) again.classList.remove("turning"); }, { once: true });
    again.disabled = Boolean(on);
  }
  async function ask(on, request) {
    asked = Date.now();
    turn(on);
    draw();
    try { await request(); } catch (err) { turn(null); throw err; }
  }
  const readLogs = () => ask("numbers", () => io.api("/api/history/read", { method: "POST" }));
  again.onclick = io.guard(() => (what() === "limits" ? ask("limits", io.freshLimits) : readLogs()));

  function draw() {
    // What stays the same is left alone, or its blood would pour in again and the arrows would jump.
    const is = `${what()} ${days} ${io.owner()}`;
    if (is !== barIs) {
      barIs = is;
      top.replaceChildren(
        ...(io.owner() ? [choices("Show", [["cost", "API estimate"], ["tokens", "Tokens"], ["limits", "Limits"]], show, (v) => set(() => { show = v; })())] : []),
        ...(what() === "limits" ? [] : [choices("Time", RANGES, days, (v) => set(() => { days = v; localStorage.setItem("ichor_usage_days", v); })())]),
        el("span", { className: "grow" }), again);
    }
    const now = what() === "limits" ? limits() : numbers(show === "cost");
    if (now.length !== body.childNodes.length || now.some((n, i) => n !== body.childNodes[i])) body.replaceChildren(...now);
  }
  function limits() {
    const known = io.plans().filter((p) => p.limits.length);
    if (!known.length) return [el("p", { className: "u-none", textContent: waiting ? "Asking your agents…" : "None of your agents has told what is left of its plan yet." })];
    return known.map((p) => {
      const is = JSON.stringify(p.limits);
      if (tubes.get(p.id)?.is !== is) tubes.set(p.id, { is, node: planLimits(p, io.left, io.icon) });
      return tubes.get(p.id).node;
    });
  }
  function numbers(cost) {
    const threads = data?.threads;
    const totals = cost && threads?.total ? [el("section", {},
      el("h3", { textContent: "Ichor threads · all time" }),
      el("div", { className: "u-tiles" }, tile("Agent reported", threads.cost_micros >= 0 ? dollars(threads.cost_micros) : "—"),
        tile("Estimated API cost", threads.estimated_micros >= 0 ? dollars(threads.estimated_micros) : "—"),
        tile("Unpriced tokens", count(threads.unpriced_tokens))),
      el("p", { className: "u-note", textContent: "Only usage without a reported cost is estimated here. Thread totals can overlap with agent logs." }))] : [];
    if (!data?.rows.length) return [...totals, el("p", { className: "u-none", textContent: waiting || !data ? "Reading your agents' logs…" : "No usage found in supported agent logs in the last 90 days." })];
    const n = Number(days), hourly = n === 1, of = cost ? costOf : tokensOf, say = cost ? dollars : count;
    const since = slots([], n, of)[0].at.getTime() / HOUR;
    const inRange = data.rows.filter((r) => r.hour >= Math.floor(since));
    const spans = data.sessions.filter((s) => s.last >= since);
    const there = AGENTS.filter(([id]) => inRange.some((r) => r.agent === id));
    if (only && !there.some(([id]) => id === only)) only = "";
    const agents = only ? there.filter(([id]) => id === only) : there;
    const rows = only ? inRange.filter((r) => r.agent === only) : inRange;
    const all = slots(rows, n, of), total = sum(rows, of), whole = sum(inRange, of);
    const sessions = (id) => spans.filter((s) => !id || s.agent === id).length;
    const many = (k) => `${k} ${k === 1 ? "session" : "sessions"}`;
    const priced = (list) => list.some((r) => r.unpriced < tokensOf(r));
    const list = there.map(([id, name]) => {
      const mine = inRange.filter((r) => r.agent === id), part = sum(mine, of);
      const b = el("button", { type: "button", className: "u-agent", title: only === id ? "Show all agents" : `Show only ${name}`, onclick: set(() => { only = only === id ? "" : id; }) }, el("i", { className: `ag-${id}` }));
      b.insertAdjacentHTML("beforeend", io.icon(id));
      b.append(el("span", { textContent: name }), el("b", { textContent: cost && !priced(mine) ? "No price" : say(part) }), el("small", { textContent: `${percent(part, whole)} · ${many(sessions(id))}` }), el("small", { textContent: cost ? count(sum(mine, tokensOf)) : priced(mine) ? dollars(sum(mine, costOf)) : "No price" }));
      b.setAttribute("aria-pressed", only === id);
      b.classList.toggle("off", Boolean(only) && only !== id);
      return b;
    });
    function tile(name, value) { return el("div", {}, el("span", { textContent: name }), el("b", { textContent: value })); }
    const unpriced = [...new Set(rows.filter((r) => r.unpriced > 0).map((r) => r.model))];
    return [el("div", {},
      el("div", { className: "u-lead" },
        el("div", {}, el("strong", { className: "u-hero", textContent: cost && !priced(rows) ? "Unavailable" : say(total) }), el("p", { textContent: `${many(sessions(only))}${cost ? " · estimated API cost" : ""}` }), el("div", { className: "u-agents" }, ...list)),
        el("div", {}, el("h3", { textContent: `${cost ? "Cost" : "Tokens"} by ${hourly ? "hour" : "day"}` }), columns(all, { agents, hourly, show: say, axis: cost ? (v) => `$${count(v / 1e6)}`.replace(/^\$0$/, "0") : count, label: `${cost ? "Cost" : "Tokens"} by ${hourly ? "hour" : "day"}` }))),
      el("section", { className: "u-tiles" }, tile("Tokens", count(sum(rows, tokensOf))), tile("From cache", count(sum(rows, (r) => r.cached))), tile("New input", count(sum(rows, (r) => r.input + r.written))), tile("Output", count(sum(rows, (r) => r.output))), tile("Saved by the cache", priced(rows) ? dollars(sum(rows, (r) => r.saved)) : "—")),
      ...(total > 0 ? [kinds(rows, cost, say)] : []),
      breakdown(rows, all, hourly, cost, by, (v) => set(() => { by = v; })(), io.icon),
      el("p", { className: "u-note", textContent: `Counted from the logs your agents keep on this computer, also of work outside Ichor. API estimates use models.dev and local fallback rates. Subscription charges may differ.${unpriced.length ? ` No price is known for ${unpriced.join(", ")}.` : ""}` })), ...totals];
  }
  const load = async () => { data = await io.api("/api/history"); };
  return {
    async open() {
      only = "";
      tubes.clear();
      draw();
      if (!io.owner()) return;
      await load();
      draw();
      if (!waiting && !(Date.now() - Date.parse(data.read_at) < 60000)) await readLogs();
    },
    /** The server is done with the logs. */
    async changed() { if (waiting?.on === "numbers") turn(null); await load(); draw(); },
    /** An agent said what is left of its plan. */
    limitsChanged() {
      if (waiting?.on === "limits" && io.plans().every((p) => !p.limits.length || Date.parse(p.updated_at) >= asked - 1000)) turn(null);
      if (what() === "limits") draw();
    },
  };
}
