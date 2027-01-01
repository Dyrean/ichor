// Only expand a short name when the ID identifies the same family and version.
export function modelLabel({ id = "", name }) {
  const label = name?.trim() || id;
  const slug = id.split("/").at(-1).toLowerCase();
  const claude = /^claude-(opus|sonnet|haiku|fable)-(\d{1,2})(?:[-.](\d{1,2}))?(?=$|-|\[)/.exec(slug);
  if (claude) {
    const [, family, major, minor] = claude;
    const version = minor ? major + "." + minor : major;
    const title = family[0].toUpperCase() + family.slice(1);
    if ((label === id && slug === claude[0]) || [family, "claude " + family].includes(label.toLowerCase()))
      return "Claude " + title + " " + version;
    if (label.toLowerCase() === family + " " + version) return "Claude " + label;
    return label;
  }
  if (/\d/.test(label)) return label;
  const words = label.split(/\s+/);
  const parts = slug.split("-");
  const i = parts.findIndex((part) => /^v?\d{1,2}(?:\.\d+)*$/.test(part));
  if (i < 1 || words.slice(0, i).join("-").toLowerCase() !== parts.slice(0, i).join("-")) return label;
  const version = parts[i];
  if (/^\d+$/.test(version) && !/^(gemini|grok|gpt|muse)-/.test(slug)) return label;
  const rest = words.slice(i).join("-").toLowerCase();
  if (rest && !parts.slice(i + 1).join("-").startsWith(rest)) return label;
  words.splice(i, 0, version);
  return words.join(" ").replace(/^GPT /i, "GPT-");
}

export const acceptsModelId = (agent) => agent === "claude" || agent === "codex";
export const validModelId = (id) => /^[a-z0-9][a-z0-9._:/+@\[\]-]{0,199}$/i.test(id);
export const catalogKey = (m) => `${m.harness}:${m.provider}/${m.id}`;

export function catalogModels(h, preferences, source = h.models ?? []) {
  const entries = new Map();
  const startup = h.models?.find((m) => m.is_default) ?? h.models?.find((m) => m.is_initial);
  const reported = source.find((m) => m.is_default) ?? startup;
  for (const item of source) {
    const m = { ...item, provider: item.provider || h.id, harness: h.id };
    m.agentDefault = reported?.id === m.id && (reported.provider || h.id) === m.provider;
    entries.set(catalogKey(m), m);
  }
  for (const edit of preferences.edits ?? []) {
    if (edit.harness !== h.id) continue;
    const key = catalogKey(edit);
    const found = entries.get(key);
    if (found) found.alias = edit.alias;
    else if (edit.manual && acceptsModelId(h.id) && edit.provider === h.id && validModelId(edit.id)) {
      entries.set(key, { ...edit, name: edit.id, custom: true, levels: [], description: "Unlisted ID. Access is unverified until you use it." });
    }
  }
  const selected = entries.get(preferences.defaults?.[h.id]) ?? [...entries.values()].find((m) => m.agentDefault);
  if (selected) selected.default = true;
  return [...entries.values()];
}

// Project settings can choose another agent. An explicit composer choice lasts for this draft.
export function resolveModel(harnesses, preferences, folder, preferred, last, draft) {
  const ready = harnesses.filter((h) => h.available);
  const fallback = ready.find((h) => h.id === preferred) ?? ready[0];
  if (!fallback) return { harness: preferred, model: null };
  last = preferences.last?.[fallback.id] ?? last;
  const project = folder && preferences.projects?.[folder];
  const candidates = [draft && catalogKey(draft), project, preferences.defaults?.[fallback.id], last?.harness === fallback.id && catalogKey(last)];
  for (const key of candidates) {
    if (!key || typeof key !== "string") continue;
    const h = ready.find((h) => key.startsWith(h.id + ":"));
    if (!h) continue;
    const m = catalogModels(h, preferences).find((item) => catalogKey(item) === key);
    if (!m) continue;
    const previous = draft && catalogKey(draft) === key ? draft : preferences.last?.[h.id] ?? last;
    const level = previous && catalogKey(previous) === key && m.levels?.includes(previous.level) ? previous.level : "";
    return { harness: h.id, model: { ...m, level } };
  }
  return { harness: fallback.id, model: null };
}
