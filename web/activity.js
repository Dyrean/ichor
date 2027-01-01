import { esc } from "./markdown.js";

// Agents use different names for the same operations. Keep the original call intact.
const aliases = new Map(Object.entries({
  Read: "read", Edit: "edit", MultiEdit: "edit", Write: "write", Bash: "bash",
  Glob: "find", Grep: "grep", execute: "bash", search: "grep",
}));
export const activityName = (name) => aliases.get(name) ?? name;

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
