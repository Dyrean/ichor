// A pixel blood drop for every session. The same ID always gives the same face; only its mood changes.

const BODY = [
  "................",
  ".......oo.......",
  "......obbo......",
  "......obbo......",
  ".....obbbbo.....",
  "....obhbbbbo....",
  "...obhbbbbbbo...",
  "...obhbbbbbbo...",
  "..obhbbbbbbbbo..",
  "..obbbbbbbbbbo..",
  "..obbbbbbbbbbo..",
  "..obbbbbbbbbso..",
  "..obbbbbbbbsso..",
  "...obbbbbbsso...",
  "....obbsssso....",
  ".....oooooo.....",
];

// body, highlight, shade, outline, and backgrounds it stands out on
const BLOODS = [
  { name: "cherry", b: "#cf3340", h: "#f0838a", s: "#9c1f2c", o: "#2a0a0e", on: ["#eadfca", "#4d6b5a", "#3f526e", "#d9a441"] },
  { name: "oxblood", b: "#8e2430", h: "#bd5560", s: "#641621", o: "#21070b", on: ["#eadfca", "#c9b6a0", "#a9bcae", "#d9a441"] },
  { name: "royal blue", b: "#3f63bd", h: "#8ba6ea", s: "#294489", o: "#0c1530", on: ["#eadfca", "#d9a441", "#7a2631", "#c7cfdf"] },
  { name: "golden ichor", b: "#dca638", h: "#f7dc90", s: "#a87719", o: "#2e2006", on: ["#7a2631", "#3f526e", "#4d6b5a", "#4a3a52"] },
  { name: "alien green", b: "#58a35f", h: "#a3dba4", s: "#3a7543", o: "#0d2411", on: ["#4a3a52", "#eadfca", "#7a2631", "#33415a"] },
];

// Rows of pixels laid over the drop: [x, y, rows]. Letters are colours, a dot leaves what is below.
const INK = { k: "#1b0d10", w: "#f7f1e6", r: "#b3202c", g: "#e3b13f", m: "#aab4bf", f: "#f08a2e", p: "#5b2a63" };
const EXTRAS = {
  plain: [],
  fangs: [[6, 12, ["kkkk", "w..w"]]],
  bandage: [[4, 5, [".wwwwww.", "wwwrrwww"]], [3, 6, ["wwwwrrwwww"]]],
  eyepatch: [[3, 7, ["...kkkkkkk", "kkkkk....."]], [4, 9, ["kkkk", ".kk."]]],
  stitches: [[5, 5, ["..k.k.", "kkkkkk", ".k.k.."]]],
  horns: [[2, 2, ["w..........w", "ww........ww", ".rr......rr."]]],
  halo: [[4, 1, [".gg..gg.", "g......g", ".gggggg."]]],
  crown: [[4, 2, ["g..gg..g", "gggggggg", "grggggrg"]]],
  plague: [[3, 8, ["kkkkkkkkkk"]], [6, 11, ["wwww", "wwww", ".www", "..ww"]]],
  monocle: [[8, 8, ["gggg", "g..g", "g..g", "gggg", "...g", "...g"]]],
  candle: [[6, 0, [".ff.", ".gg."]]],
  surgeon: [[3, 6, ["mmmmmmmmmm"]], [6, 4, [".ww.", "wmmw", ".ww."]]],
  bat: [[1, 3, ["k..........k", "kk........kk", "kpk......kpk", ".kk......kk."].map((r) => `.${r}.`)]],
  "third eye": [[6, 5, ["wwww", "wkkw"]]],
  mask: [[3, 11, ["wwwwwwwwww", ".wmmmmmmw.", "..wwwwww.."]]],
};
const NAMES = Object.keys(EXTRAS);
const COVERS_MOUTH = new Set(["fangs", "plague", "mask"]);

const EYES = {
  asleep: ["....", "kk..kk", "....."],
  awake: ["ww..ww", "wk..wk"],
  working: ["ww..ww", "wk..wk"],
  asking: ["ww..ww", "kw..kw", "ww..ww"],
  failed: ["k.k..k.k", ".k....k.", "k.k..k.k"],
};
const MOUTH = { asleep: [7, 12, ["kk"]], awake: [6, 12, ["k..k", ".kk."]], working: [7, 12, ["kk"]], asking: [7, 12, ["kk", "kk"]], failed: [6, 12, [".kk.", "k..k"]] };

function hash(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}
export function traits(id) {
  const h = hash(id);
  const blood = BLOODS[[0, 0, 0, 1, 1, 2, 3, 4][h % 8]]; // most blood is red
  return { blood, extra: NAMES[(h >>> 4) % NAMES.length], back: blood.on[(h >>> 12) % blood.on.length] };
}

/** Pixels as one path per colour, with each run of equal pixels as one box. */
function paths(layers, colours) {
  const boxes = new Map();
  for (const [x0, y0, rows] of layers) {
    rows.forEach((row, y) => {
      for (const m of row.matchAll(/([^.])\1*/g)) {
        const d = `M${x0 + m.index} ${y0 + y}h${m[0].length}v1h-${m[0].length}z`;
        boxes.set(m[1], (boxes.get(m[1]) ?? "") + d);
      }
    });
  }
  return [...boxes].map(([key, d]) => `<path fill="${colours[key]}" d="${d}"/>`).join("");
}

const drawn = new Map();
/** SVG markup for a session's face. `mood`: asleep, awake, working, asking or failed. */
export function face(id, mood = "awake") {
  const key = `${mood}|${id}`;
  if (drawn.has(key)) return drawn.get(key);
  const { blood, extra, back } = traits(id);
  const eyes = EYES[mood];
  const at = mood === "failed" ? [4, 8] : [5, 9];
  // Each part is its own set of layers, because later pixels must cover earlier ones.
  const parts = [paths([[0, 0, BODY]], blood)];
  if (!COVERS_MOUTH.has(extra)) parts.push(paths([MOUTH[mood]], INK));
  parts.push(`<g class="eyes">${paths([[...at, eyes]], INK)}</g>`);
  for (const layer of EXTRAS[extra]) parts.push(paths([layer], INK));
  if (mood === "working") parts.push(`<rect class="drip" x="7" y="14" width="2" height="2" fill="${blood.b}"/>`);
  const svg = `<svg class="face is-${mood}" viewBox="0 0 16 16" shape-rendering="crispEdges" style="background:${back}" aria-hidden="true">${parts.join("")}</svg>`;
  drawn.set(key, svg);
  return svg;
}
