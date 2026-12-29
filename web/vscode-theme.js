// Turns VS Code colour themes into Ichor themes. Only colours are read: nothing in an extension
// ever runs.

/** JSON as VS Code writes it, with comments and commas at the end. */
export function parseJsonc(text) {
  const bare = text.replace(/^\uFEFF/, "").replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string) => string ?? "");
  return JSON.parse(bare.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, string) => string ?? ""));
}

const MAX_FILE = 5_000_000;

/** Reads files out of a .vsix, which is a zip. Returns `path => text`, undefined for a missing one. */
export function openVsix(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const utf8 = new TextDecoder();
  // The end record is last, after at most 64 KB of comment.
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end = end > buffer.byteLength - 65600 ? end - 1 : -1;
  if (end < 0) throw new Error("That isn't a VS Code extension file.");
  const files = new Map();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const [nameLength, extra, comment] = [28, 30, 32].map((o) => view.getUint16(at + o, true));
    const name = utf8.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    files.set(name, { method: view.getUint16(at + 10, true), packed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true), start: view.getUint32(at + 42, true) });
    at += 46 + nameLength + extra + comment;
  }
  return async (path) => {
    const f = files.get(path);
    if (!f) return undefined;
    if (f.size > MAX_FILE) throw new Error("That theme's file is too large.");
    const start = f.start + 30 + view.getUint16(f.start + 26, true) + view.getUint16(f.start + 28, true);
    const data = bytes.subarray(start, start + f.packed);
    if (f.method === 0) return utf8.decode(data);
    return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  };
}

const join = (from, to) => {
  const parts = from.split("/").slice(0, -1);
  for (const p of to.split("/")) if (p === "..") parts.pop(); else if (p && p !== ".") parts.push(p);
  return parts.join("/");
};

/** A theme file together with the ones it includes. */
async function whole(read, path, depth = 0) {
  const text = await read(path);
  if (text === undefined) throw new Error(`The extension has no ${path}.`);
  const own = parseJsonc(text);
  if (!own.include || depth > 5) return own;
  const base = await whole(read, join(path, own.include), depth + 1);
  return { ...base, ...own, colors: { ...base.colors, ...own.colors }, tokenColors: [...list(base.tokenColors), ...list(own.tokenColors)] };
}
const list = (v) => (Array.isArray(v) ? v : []);

/** Every colour theme in an extension, converted. */
export async function themesInVsix(buffer) {
  const read = openVsix(buffer);
  const text = await read("extension/package.json");
  if (!text) throw new Error("That isn't a VS Code extension file.");
  const manifest = parseJsonc(text);
  // Labels such as %theme.dark% are kept in another file.
  const words = parseJsonc((await read("extension/package.nls.json")) ?? "{}");
  const themes = [];
  for (const t of list(manifest.contributes?.themes)) {
    if (!/\.jsonc?$/i.test(t.path ?? "")) continue; // very old themes are XML
    const label = String(t.label ?? t.id ?? manifest.displayName ?? manifest.name).replace(/^%(.+)%$/, (all, key) => words[key]?.message ?? words[key] ?? all);
    const raw = await whole(read, join("extension/package.json", t.path)).catch(() => null);
    if (raw) themes.push(convertTheme(raw, label, t.uiTheme));
  }
  if (!themes.length) throw new Error("There is no colour theme in that extension.");
  return themes;
}

/** The theme in a single theme file. */
export function themeInFile(text, fileName) {
  let raw;
  try { raw = parseJsonc(text); } catch { throw new Error("That file isn't a VS Code theme."); }
  if (!raw || typeof raw.colors !== "object" || !raw.colors) throw new Error("That file isn't a VS Code theme.");
  if (raw.include) throw new Error("That theme is spread over several files. Import its extension (.vsix) instead.");
  return convertTheme(raw, raw.name ?? fileName.replace(/(-color-theme)?\.jsonc?$/i, ""));
}

// ---- Colours ----

/** [r, g, b, a] with a from 0 to 1, or undefined. */
function parse(hex) {
  const m = /^#([0-9a-f]{3,8})$/i.exec(hex ?? "");
  if (!m || ![3, 4, 6, 8].includes(m[1].length)) return undefined;
  const full = m[1].length < 5 ? [...m[1]].map((c) => c + c).join("") : m[1];
  const [r, g, b, a = 255] = full.match(/../g).map((x) => parseInt(x, 16));
  return [r, g, b, a / 255];
}
const toHex = (c) => `#${c.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")}`;
const mix = (a, b, share) => [0, 1, 2].map((n) => a[n] * (1 - share) + b[n] * share);
const light = (c) => {
  const [r, g, b] = c.map((x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function contrast(a, b) {
  const [hi, lo] = [light(parse(a) ?? a), light(parse(b) ?? b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** `color`, moved towards black or white until it can be read on every one of `grounds`. */
function readable(color, grounds, least = 4.5) {
  const worst = (c) => Math.min(...grounds.map((g) => contrast(toHex(c), toHex(g))));
  const ends = [[0, 0, 0], [255, 255, 255]];
  const end = worst(ends[0]) > worst(ends[1]) ? ends[0] : ends[1];
  let c = color;
  for (let step = 1; step <= 20 && worst(c) < least; step++) c = mix(color, end, step / 20);
  return c;
}

export function convertTheme(raw, label, uiTheme) {
  const colors = raw.colors ?? {};
  const has = (...names) => names.map((n) => parse(colors[n])).find((c) => c && c[3] > 0);
  const guess = has("editor.background");
  const isLight = uiTheme ? /^(vs|hc-light)$/.test(uiTheme) : raw.type ? raw.type === "light" : guess ? light(guess) > 0.4 : false;
  const bg = (guess ?? (isLight ? [255, 255, 255] : [30, 30, 30])).slice(0, 3);
  const ink = isLight ? [0, 0, 0] : [255, 255, 255];
  /** The first of `names` that is set, as it looks on `ground`. */
  const on = (ground, ...names) => { const c = has(...names); return c && mix(ground, c, c[3]); };
  const panel = on(bg, "sideBar.background", "activityBar.background", "panel.background") ?? mix(bg, ink, 0.04);
  const raised = on(bg, "input.background", "editorWidget.background", "dropdown.background") ?? mix(bg, ink, 0.02);
  const text = readable(on(bg, "editor.foreground", "foreground") ?? mix(bg, ink, 0.88), [bg, panel, raised], 7);
// The theme's first real colour: some themes have grey buttons and keep their colour for elsewhere.
  const accents = ["button.background", "activityBarBadge.background", "focusBorder", "textLink.foreground", "progressBar.background", "badge.background"].map((n) => on(bg, n)).filter(Boolean);
  const accent = accents.find((c) => Math.max(...c) - Math.min(...c) > 60) ?? accents[0] ?? mix(bg, ink, 0.6);
  // Used for links and marks as well as buttons, so it has to stand out from the page.
  const strong = readable(accent, [bg, panel], 3);
  const added = on(bg, "diffEditor.insertedLineBackground", "diffEditor.insertedTextBackground") ?? mix(bg, [46, 160, 67], 0.18);
  const removed = on(bg, "diffEditor.removedLineBackground", "diffEditor.removedTextBackground") ?? mix(bg, [248, 81, 73], 0.18);
  const out = {
    bg, panel, raised, text,
    muted: readable(on(bg, "descriptionForeground", "tab.inactiveForeground", "editorLineNumber.activeForeground") ?? mix(bg, text, 0.62), [bg, panel, raised]),
    line: on(bg, "panel.border", "sideBar.border", "editorGroup.border", "input.border", "widget.border") ?? mix(bg, ink, 0.14),
    accent: strong,
    onAccent: readable(on(strong, "button.foreground") ?? bg, [strong]),
    added,
    addedText: readable(on(bg, "gitDecoration.addedResourceForeground", "gitDecoration.untrackedResourceForeground", "terminal.ansiGreen") ?? [63, 185, 80], [added, bg]),
    removed,
    removedText: readable(on(bg, "gitDecoration.deletedResourceForeground", "terminal.ansiRed", "errorForeground") ?? [248, 81, 73], [removed, bg]),
  };
  // Borders that match the page are how some themes hide them; here they hold the page together.
  if (contrast(toHex(out.line), toHex(bg)) < 1.12) out.line = mix(bg, ink, 0.14);
  // Others make them loud; here lines are everywhere, so they stay quiet.
  for (let n = 0; n < 12 && contrast(toHex(out.line), toHex(bg)) > 2; n++) out.line = mix(out.line, bg, 0.2);
  const code = list(raw.tokenColors).map((t) => ({ scope: t?.scope, settings: { foreground: t?.settings?.foreground, fontStyle: t?.settings?.fontStyle } })).filter((t) => parse(t.settings.foreground));
  return {
    name: String(label).slice(0, 80),
    scheme: isLight ? "light" : "dark",
    colors: Object.fromEntries(Object.entries(out).map(([k, c]) => [k, toHex(c)])),
    ...(code.length && { code }),
  };
}

/** The file name of an imported theme. */
export const themeId = (name) => `vscode-${name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "theme"}`;

// Which names VS Code themes use for each kind of code in `src/highlight.blood`, best first.
const SCOPES = {
  kw: ["keyword.control", "keyword", "storage.type", "storage"], str: ["string.quoted", "string"], com: ["comment.line", "comment"],
  num: ["constant.numeric", "constant"], type: ["entity.name.type", "support.type", "entity.name.class", "support.class"], fn: ["entity.name.function", "support.function"],
  key: ["support.type.property-name", "variable.other.property", "entity.other.attribute-name"], sign: ["punctuation", "keyword.operator"],
};
export const KINDS_OF_CODE = Object.keys(SCOPES);
/** The colour of each kind of code in a theme, for those it has. Nothing but colours gets through, as they end up in the page. */
export function codeColors(theme) {
  const rules = (Array.isArray(theme?.code) ? theme.code : []).filter((r) => /^#[0-9a-f]{3,8}$/i.test(r?.settings?.foreground));
  const found = {};
  // A rule for "string" also holds for "string.quoted"; the longest one wins, and of equals the last.
  const colour = (scope) => rules.flatMap((r) => (Array.isArray(r.scope) ? r.scope : String(r.scope ?? "").split(",")).map((s) => [String(s).trim(), r.settings.foreground]))
    .filter(([s]) => s && (scope === s || scope.startsWith(`${s}.`))).reduce((best, one) => (one[0].length >= (best?.[0].length ?? 0) ? one : best), undefined)?.[1];
  for (const [kind, scopes] of Object.entries(SCOPES)) for (const scope of scopes) { const c = colour(scope); if (c) { found[kind] = c; break; } }
  return found;
}
