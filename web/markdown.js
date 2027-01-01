// Markdown to HTML for agent replies. Text is escaped before any tag is added, so nothing in a
// reply can become markup of its own.
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function inline(src) {
  const held = [];
  const hold = (html) => `\u0000${held.push(html) - 1}\u0000`;
  let s = src.replace(/\u0000/g, "").replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _t, code) => hold(`<code>${esc(code.trim())}</code>`));
  s = s.replace(/!\[([^\]]*)\]\((?![a-z]+:|\/\/)([^)\n]+\.(?:png|jpe?g|gif|webp))\)/gi, (_, alt, path) =>
    hold(`<img data-project-image="${esc(path)}" alt="${esc(alt || path)}">`));
  s = s.replace(/!?\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (_, text, url) =>
    hold(`<a href="${esc(url)}" target="_blank" rel="noreferrer">`) + text + hold("</a>"));
  s = s.replace(/https?:\/\/[^\s<>\u0000]*[^\s<>\u0000.,;:!?)\]'"]/g, (url) =>
    hold(`<a href="${esc(url)}" target="_blank" rel="noreferrer">${esc(url)}</a>`));
  s = esc(s)
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*]*[^\s*])\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "<del>$1</del>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => held[i]);
}

const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
// Set by the page: turns (code, language) into highlighted HTML, or undefined to show it plain.
let highlight = () => undefined;
export const useHighlighter = (fn) => { highlight = fn; };
const cells = (row) => row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));

function list(lines) {
  const [, indent, mark] = ITEM.exec(lines[0]);
  const items = [];
  for (const line of lines) {
    const m = ITEM.exec(line);
    if (m && m[1].length <= indent.length + 1) items.push([m[3]]);
    else items.at(-1).push(line);
  }
  const html = items.map(([first, ...rest]) => {
    const pad = Math.min(...rest.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)[0].length), 99);
    const task = /^\[([ xX])\]\s+(.*)$/.exec(first);
    const head = task ? `<input type="checkbox" disabled${task[1] === " " ? "" : " checked"}> ${inline(task[2])}` : inline(first);
    return `<li>${head}${rest.length ? blocks(rest.map((l) => l.slice(pad))) : ""}</li>`;
  }).join("");
  const n = parseInt(mark, 10);
  return Number.isNaN(n) ? `<ul>${html}</ul>` : `<ol${n === 1 ? "" : ` start="${n}"`}>${html}</ol>`;
}

function blocks(lines) {
  let out = "";
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const fence = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)/.exec(line);
    if (fence) {
      const body = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) body.push(lines[i]);
      // A block still being written is highlighted once it is complete.
      const coloured = i < lines.length && fence[2] ? highlight(body.join("\n"), fence[2]) : undefined;
      i++;
      out += `<div class="code"><pre><code>${coloured ?? esc(body.join("\n"))}</code></pre><button type="button" data-copy>Copy</button></div>`;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (heading) {
      const n = Math.min(heading[1].length, 4);
      out += `<h${n}>${inline(heading[2])}</h${n}>`;
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out += "<hr>"; i++; continue; }
    if (line.includes("|") && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? "") && lines[i + 1].includes("-")) {
      out += `<table><tr>${cells(line).map((c) => `<th>${inline(c)}</th>`).join("")}</tr>`;
      for (i += 2; i < lines.length && lines[i].includes("|"); i++) out += `<tr>${cells(lines[i]).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`;
      out += "</table>";
      continue;
    }
    if (/^\s*>/.test(line)) {
      const body = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) body.push(lines[i].replace(/^\s*> ?/, ""));
      out += `<blockquote>${blocks(body)}</blockquote>`;
      continue;
    }
    if (ITEM.test(line)) {
      const body = [];
      for (; i < lines.length; i++) {
        const l = lines[i];
        if (ITEM.test(l) || /^\s{2,}\S/.test(l)) body.push(l);
        else if (!l.trim() && (ITEM.test(lines[i + 1] ?? "") || /^\s{2,}\S/.test(lines[i + 1] ?? ""))) body.push(l);
        else break;
      }
      out += list(body);
      continue;
    }
    const para = [line];
    for (i++; i < lines.length && lines[i].trim() && !/^\s*(`{3,}|~{3,}|>|#{1,6}\s)/.test(lines[i]) && !ITEM.test(lines[i]); i++) para.push(lines[i]);
    out += `<p>${inline(para.join("\n")).replace(/\n/g, "<br>")}</p>`;
  }
  return out;
}

export const markdown = (src) => blocks(String(src).replace(/\r/g, "").replace(/\t/g, "  ").split("\n"));
