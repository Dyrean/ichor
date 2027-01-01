import { esc } from "./markdown.js";

// Agents use different names for the same operations. Keep the original call intact.
const aliases = new Map(Object.entries({
  Read: "read", Edit: "edit", MultiEdit: "edit", Write: "write", Bash: "bash",
  Glob: "find", Grep: "grep", execute: "bash", search: "grep",
}));
export const activityName = (name) => aliases.get(name) ?? name;

const INLINE_LANG = {
  python: "python", python3: "python", py: "python",
  node: "js", bun: "js", deno: "ts",
  ruby: "ruby", php: "php", bash: "bash", sh: "bash", zsh: "bash",
};

// Detects multiline inline scripts (`python3 -c "..."`, heredocs) so they highlight in their real language.
export function parseInlineScript(command) {
  const text = String(command ?? "").trim();
  if (!text.includes("\n")) return null;
  const quoted = /^((?:[^\n]*?\b)(python3?|node|bun|deno|ruby|php|bash|sh|zsh)\s+(?:-[a-zA-Z]*[cepr]|--eval)\s+)(['"])([\s\S]+)\3\s*$/.exec(text);
  if (quoted) {
    const lang = INLINE_LANG[quoted[2]];
    if (lang) return { lang, header: quoted[1].trim(), code: quoted[4].replace(/^\n|\n$/g, "") };
  }
  const heredoc = /^([^\n]*?\b(python3?|node|bun|deno|ruby|php|bash|sh|zsh)\b[^\n]*?<<-?\s*(['"]?)([A-Za-z0-9_]+)\3[^\n]*)\n([\s\S]*?)\n\4\s*$/.exec(text);
  if (heredoc) {
    const lang = INLINE_LANG[heredoc[2]];
    if (lang) return { lang, header: heredoc[1].trim(), code: heredoc[5] };
  }
  return null;
}

export function extractToolPath(tool, args, detail) {
  const raw = args?.path ?? args?.file_path ?? (["read", "write", "edit"].includes(tool) ? detail : "");
  return String(raw ?? "").replace(/^File\s+/i, "").trim();
}

export function summarizeToolArg(tool, detail) {
  const raw = String(detail ?? "").trim();
  if (!raw) return "";
  if (["read", "write", "edit"].includes(tool)) {
    return raw.replace(/^File\s+/i, "").replace(/^(?:\.\.\/){2,}/, "…/");
  }
  if (tool === "grep") {
    return raw.split("\n").find((l) => l.trim())?.replace(/\\"/g, '"') ?? "";
  }
  if (tool === "bash") {
    const inline = parseInlineScript(raw);
    if (inline) {
      const first = inline.code.split("\n").find((l) => l.trim())?.trim() ?? "";
      return first ? `${inline.header} ${first}` : inline.header;
    }
    const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length > 1 && /["'`]$|<<-?\s*['"]?[A-Za-z0-9_]+['"]?\s*$/.test(lines[0])) {
      return `${lines[0]} ${lines[1]}`;
    }
    return lines[0] ?? "";
  }
  return raw.split("\n").find((l) => l.trim()) ?? "";
}

export function sameOutput(detail, out) {
  const a = String(detail ?? "").trim();
  const b = String(out ?? "").trim();
  return Boolean(a && b && a === b);
}

function describe(calls) {
  const files = new Set();
  let reads = 0, changes = 0, commands = 0, searches = 0, other = 0;
  for (const { tool, path } of calls) {
    if (tool === "read") reads++;
    else if (tool === "edit" || tool === "write") { changes++; if (path) files.add(path); }
    else if (tool === "bash" || tool === "codemode") commands++;
    else if (["grep", "find", "ls"].includes(tool)) searches++;
    else other++;
  }
  const label = (n, one, many = one + "s") => n && `${n} ${n === 1 ? one : many}`;
  const knownPaths = calls.every((c) => !["edit", "write"].includes(c.tool) || (c.path && !c.failed));
  return [
    label(reads, "read"), label(searches, "search", "searches"),
    label(commands, "command"), knownPaths ? label(files.size, "file changed", "files changed") : label(changes, "edit"),
    label(other, "tool call"),
  ].filter(Boolean).join(" · ") || "Thought";
}

// Only adjacent activity is folded. A reply, request, error, or widget always stays in place.
export function fold(list) {
  const out = [];
  for (let i = 0; i < list.length;) {
    const first = list[i++];
    if (!first.step || first.alone) { out.push(first); continue; }
    const steps = [first];
    while (list[i]?.step && !list[i].alone) steps.push(list[i++]);
    if (steps.length === 1) { out.push(first); continue; }

    const calls = steps.flatMap((p) => p.did ? [p.did] : []);
    const current = steps.findLast((p) => p.cls.includes(" run"));
    const failed = calls.filter((d) => d.failed).length;
    const add = calls.reduce((n, d) => n + d.add, 0);
    const del = calls.reduce((n, d) => n + d.del, 0);
    const stat = [
      current && `${steps.length} steps`,
      add + del > 0 && `<i>+${add}</i> <s>−${del}</s>`,
      failed && `<strong>${failed} failed</strong>`,
    ].filter(Boolean).join(" · ");
    const label = current ? current.summary.replace(/<span class="stat">.*$/, "")
      : `<span class="verb">${esc(describe(calls))}</span>`;
    out.push({
      key: "group." + first.key, step: true, children: steps,
      cls: "step fold" + (current ? " run" : ""),
      summary: `${label}<span class="stat">${stat}</span>`,
    });
  }
  return out;
}
