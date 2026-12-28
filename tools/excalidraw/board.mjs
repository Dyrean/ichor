// How boards are stored: JSON with one element per line and without defaults, short enough for a
// model to read and to edit line by line. No Excalidraw or browser in here, so Node can test it.

const DEFAULTS = {
  angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid",
  roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, boundElements: [], link: null, locked: false,
  isDeleted: false, version: 1, versionNonce: 0, updated: 1,
};
const LINE = { startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: null, lastCommittedPoint: null };
const BY_TYPE = {
  text: { fontSize: 20, fontFamily: 5, textAlign: "left", verticalAlign: "top", containerId: null, autoResize: true, lineHeight: 1.25 },
  arrow: { ...LINE, endArrowhead: "arrow", elbowed: false },
  line: { ...LINE, polygon: false },
  freedraw: { pressures: [], simulatePressure: true, lastCommittedPoint: null },
};
/** Excalidraw's bookkeeping, which it makes again by itself. */
const DROPPED = ["version", "versionNonce", "updated", "seed", "index", "isDeleted"];

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const round = (v) => (typeof v === "number" ? Math.round(v * 10) / 10 : v);
const exact = new Set(["angle", "startBinding", "endBinding", "lineHeight"]);
function tidy(key, value) {
  if (exact.has(key)) return value;
  if (key === "points") return value.map((p) => p.map(round));
  return round(value);
}

export function toText(elements) {
  const lines = elements.filter((e) => !e.isDeleted).map((e) => {
    const base = { ...DEFAULTS, ...BY_TYPE[e.type] };
    const out = {};
    for (const [k, v] of Object.entries(e)) {
      if (DROPPED.includes(k) || v === undefined) continue;
      if (k in base && (same(v, base[k]) || (k === "boundElements" && !v?.length))) continue;
      if (k === "originalText" && v === e.text) continue;
      out[k] = tidy(k, v);
    }
    // Always in the same order, so equal elements are equal text.
    const first = ["id", "type", "x", "y", "width", "height", "text"].filter((k) => k in out);
    return JSON.stringify(Object.fromEntries([...first, ...Object.keys(out).filter((k) => !first.includes(k)).sort()].map((k) => [k, out[k]])));
  });
  return `{"elements":[\n${lines.join(",\n")}\n]}`;
}

/** The elements in a board's text, as stored. Throws in plain words when it can't be read. */
export function parseBoard(text) {
  let board;
  try { board = JSON.parse(text); } catch (err) { throw new Error(`This board isn't valid JSON: ${err.message}`); }
  if (!Array.isArray(board?.elements)) throw new Error('This board has no list of "elements".');
  const seen = new Set();
  return board.elements.filter((e) => e && typeof e === "object" && typeof e.type === "string").map((e, n) => {
    let id = String(e.id ?? `e${n}`);
    while (seen.has(id)) id += "x";
    seen.add(id);
    return { ...e, id };
  });
}

/** A steady number for each id, so a hand-drawn line doesn't wobble whenever the board is opened. */
const seedOf = (id) => { let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 2147483647; return h || 1; };
const middle = (e) => [e.x + e.width / 2, e.y + e.height / 2];
/** Where a line from the middle of `e` towards `to` leaves it, plus a small gap. */
function edge(e, to, gap = 6) {
  const [cx, cy] = middle(e);
  const [dx, dy] = [to[0] - cx, to[1] - cy];
  const far = Math.hypot(dx, dy) || 1;
  const [w, h] = [e.width / 2 || 1, e.height / 2 || 1];
  const t = e.type === "ellipse" ? 1 / Math.hypot(dx / w, dy / h) : e.type === "diamond" ? 1 / (Math.abs(dx) / w + Math.abs(dy) / h) : Math.min(w / Math.abs(dx || 1e-9), h / Math.abs(dy || 1e-9));
  const share = Math.min(t + gap / far, 1);
  return [cx + dx * share, cy + dy * share];
}

/** Stored elements with every field Excalidraw needs, and with `label`, `start` and `end` worked out. */
export function expand(stored) {
  const out = stored.map((e) => ({ ...structuredClone(DEFAULTS), ...structuredClone(BY_TYPE[e.type] ?? {}), x: 0, y: 0, width: e.type === "text" ? 0 : 100, height: e.type === "text" ? 0 : 60, seed: seedOf(e.id), ...structuredClone(e) }));
  const byId = new Map(out.map((e) => [e.id, e]));
  const tie = (e, what) => { e.boundElements = [...(e.boundElements ?? []).filter((b) => b.id !== what.id), what]; };
  const all = [];
  for (const e of out) {
    const { start, end, label } = e;
    delete e.start; delete e.end; delete e.label;
    all.push(e);
    if (e.type === "text") {
      e.text = String(e.text ?? "");
      const lines = e.text.split("\n");
      e.originalText ??= e.text;
      e.width ||= Math.max(...lines.map((l) => l.length)) * e.fontSize * 0.55;
      e.height ||= lines.length * e.fontSize * e.lineHeight;
    }
    if (e.type === "arrow" || e.type === "line") {
      const idOf = (v) => (v && typeof v === "object" ? v.id : v);
      const [a, b] = [byId.get(idOf(start)), byId.get(idOf(end))];
      if (a || b) {
        const given = e.points?.length > 1 ? e.points : [[0, 0], [100, 0]];
        const last = given[given.length - 1];
        const from = a ? edge(a, b ? middle(b) : [e.x + last[0], e.y + last[1]]) : [e.x, e.y];
        const to = b ? edge(b, a ? middle(a) : [e.x, e.y]) : [e.x + last[0], e.y + last[1]];
        [e.x, e.y] = from;
        e.points = [[0, 0], [to[0] - from[0], to[1] - from[1]]];
        if (a) { e.startBinding = { elementId: a.id, focus: 0, gap: 6 }; tie(a, { id: e.id, type: "arrow" }); }
        if (b) { e.endBinding = { elementId: b.id, focus: 0, gap: 6 }; tie(b, { id: e.id, type: "arrow" }); }
      }
      if (!Array.isArray(e.points) || e.points.length < 2) e.points = [[0, 0], [e.width, 0]];
    }
    if (e.type === "arrow" || e.type === "line" || e.type === "freedraw") {
      e.points ??= [[0, 0], [1, 1]];
      const [xs, ys] = [0, 1].map((n) => e.points.map((p) => p[n]));
      e.width = Math.max(...xs) - Math.min(...xs);
      e.height = Math.max(...ys) - Math.min(...ys);
    }
    const words = typeof label === "object" ? label?.text : label;
    if (words && e.type !== "text" && !byId.has(`${e.id}-label`)) {
      const text = String(words);
      const fontSize = label.fontSize ?? 20;
      const lines = text.split("\n");
      const [width, height] = [Math.max(...lines.map((l) => l.length)) * fontSize * 0.55, lines.length * fontSize * 1.25];
      const [cx, cy] = e.points ? [e.x + (e.points[0][0] + e.points.at(-1)[0]) / 2, e.y + (e.points[0][1] + e.points.at(-1)[1]) / 2] : middle(e);
      tie(e, { id: `${e.id}-label`, type: "text" });
      all.push({ ...structuredClone(DEFAULTS), ...BY_TYPE.text, id: `${e.id}-label`, type: "text", text, originalText: text, fontSize, x: cx - width / 2, y: cy - height / 2, width, height, textAlign: "center", verticalAlign: "middle", containerId: e.id, seed: seedOf(`${e.id}-label`), strokeColor: e.type === "arrow" ? DEFAULTS.strokeColor : e.strokeColor });
    }
  }
  return all;
}

/**
 * Both people's and Pi's changes since `base`. Whoever changed an element keeps it; when both did, `mine` wins. All
 * three are stored elements.
 */
export function merge(base, mine, theirs) {
  const [b, m, t] = [base, mine, theirs].map((list) => new Map(list.map((e) => [e.id, e])));
  const out = [];
  const place = (id) => {
    const changed = !same(m.get(id), b.get(id));
    const e = changed ? m.get(id) : t.get(id);
    if (e) out.push(e);
  };
  for (const id of t.keys()) place(id);
  for (const id of m.keys()) if (!t.has(id)) place(id);
  return out;
}
