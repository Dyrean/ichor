// Splits a shell command into the simple commands it runs, so each can be judged. It doesn't need to understand all of
// bash: whatever it can't follow throws, and the caller then asks a person.

const OPERATORS = ["&&", "||", ";;", "|&", "&>>", "&>", "<<<", "<<-", "<<", ">>", ">|", ">&", "<&", "<>", "|", "&", ";", "(", ")", "<", ">", "\n"];
const REDIRECTS = new Set(["<", ">", ">>", ">|", "&>", "&>>", ">&", "<&", "<>", "<<", "<<-", "<<<"]);
const LEADING = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{", "time"]);
const ALONE = new Set(["fi", "done", "}"]);

/** The text of `$(...)` starting at `from` (just after the bracket), and where it ends. */
function substitution(text, from) {
  let depth = 1;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "'") { i = text.indexOf("'", i + 1); if (i < 0) break; }
    else if (c === '"') { for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++; }
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return [text.slice(from, i), i];
  }
  throw new Error("unclosed $(");
}

function tokens(text) {
  const out = [];
  const inner = [];
  const heredocs = [];
  let word = null; // { text, dynamic, quoted }
  const add = (s) => { word ??= { text: "", dynamic: false, quoted: false }; word.text += s; };
  const end = () => { if (word) out.push(word); word = null; };
  const dollar = (i) => {
    add("");
    word.dynamic = true;
    if (text[i + 1] === "(") {
      if (text[i + 2] === "(") throw new Error("arithmetic");
      const [code, stop] = substitution(text, i + 2);
      inner.push(code);
      add("$()");
      return stop;
    }
    if (text[i + 1] === "{") {
      const stop = text.indexOf("}", i);
      const body = text.slice(i, stop + 1);
      if (stop < 0 || /[`(]/.test(body)) throw new Error("expansion");
      add(body);
      return stop;
    }
    add("$");
    return i;
  };
  const tick = (i) => {
    const stop = text.indexOf("`", i + 1);
    if (stop < 0) throw new Error("unclosed `");
    inner.push(text.slice(i + 1, stop));
    add("$()");
    word.dynamic = true;
    return stop;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") { if (text[i + 1] === "\n") i++; else { add(text[++i] ?? ""); word.quoted = true; } continue; }
    if (c === "'") {
      const stop = text.indexOf("'", i + 1);
      if (stop < 0) throw new Error("unclosed '");
      add(text.slice(i + 1, stop));
      word.quoted = true;
      i = stop;
      continue;
    }
    if (c === '"') {
      add("");
      word.quoted = true;
      for (i++; text[i] !== '"'; i++) {
        if (i >= text.length) throw new Error('unclosed "');
        if (text[i] === "\\") add(text[++i]);
        else if (text[i] === "$") i = dollar(i);
        else if (text[i] === "`") i = tick(i);
        else add(text[i]);
      }
      continue;
    }
    if (c === "$") {
      // $'..' and $".." read like the plain quotes, but $'\x72' spells letters that can't be seen here.
      if (text[i + 1] === "'" && /^\$'(?:[^'\\]|\\.)*?\\[xuUc0-7]/.test(text.slice(i))) throw new Error("hidden letters");
      if (text[i + 1] === "'" || text[i + 1] === '"') continue;
      i = dollar(i);
      continue;
    }
    if (c === "`") { i = tick(i); continue; }
    if (c === "#" && !word) { while (i + 1 < text.length && text[i + 1] !== "\n") i++; continue; }
    if (c === " " || c === "\t" || c === "\r") { end(); continue; }
    const op = OPERATORS.find((o) => text.startsWith(o, i));
    if (op) {
      if ((op === "<" || op === ">") && text[i + 1] === "(") throw new Error("process substitution");
      // A number right before a redirect is a file descriptor, not a word.
      if (REDIRECTS.has(op) && word && !word.quoted && /^\d+$/.test(word.text)) word = null;
      end();
      out.push({ op });
      if (op === "<<" || op === "<<-") heredocs.push({ at: out.length, strip: op === "<<-" });
      i += op.length - 1;
      if (op === "\n") {
        for (const doc of heredocs.splice(0)) {
          const mark = out[doc.at];
          if (!mark || mark.op) throw new Error("heredoc");
          const lines = text.slice(i + 1).split("\n");
          const stop = lines.findIndex((l) => (doc.strip ? l.replace(/^\t+/, "") : l) === mark.text);
          if (stop < 0) throw new Error("unclosed heredoc");
          const body = lines.slice(0, stop).join("\n");
          mark.body = body;
          if (!mark.quoted && /[`]|\$\(/.test(body)) throw new Error("heredoc runs commands");
          i += lines.slice(0, stop + 1).join("\n").length + (lines.length > stop + 1 ? 1 : 0);
        }
      }
      continue;
    }
    if ((c === "{" || c === "}") && word) { add(c); word.braces = true; continue; }
    if (c === "*" || c === "?" || c === "[") { add(c); word.glob = true; continue; }
    add(c);
  }
  end();
  if (heredocs.length) throw new Error("unclosed heredoc");
  return { out, inner };
}

/**
 * The simple commands in `text`, in order: `{ words, writes, stdin, dynamic }`. `writes` are files it redirects into,
 * `stdin` whether something is piped or fed to it, `input` what a heredoc feeds it, and `dynamic[n]` whether word n is only known when it runs.
 */
export function simpleCommands(text) {
  const { out, inner } = tokens(text);
  const found = [];
  const fresh = (stdin = false) => ({ words: [], dynamic: [], writes: [], stdin });
  let now = fresh();
  const finish = (piped) => {
    if (now.words.length || now.writes.length) found.push(now);
    now = fresh(piped);
  };
  for (let i = 0; i < out.length; i++) {
    const t = out[i];
    if (t.op) {
      if (t.op === "(" && out[i + 1]?.op === ")") throw new Error("function");
      if (REDIRECTS.has(t.op)) {
        const target = out[++i];
        if (!target || target.op) throw new Error("redirect");
        if (t.op.startsWith("<")) now.stdin = true;
        if (target.body !== undefined) now.input = target.body;
        else if (t.op === "<<<" && !target.dynamic) now.input = target.text;
        else if (!(t.op === ">&" && /^(\d+|-)$/.test(target.text))) now.writes.push({ path: target.text, dynamic: target.dynamic || Boolean(target.glob) });
        if (t.op === "<>") now.writes.push({ path: target.text, dynamic: target.dynamic });
      } else finish(t.op === "|" || t.op === "|&");
      continue;
    }
    if (!now.words.length && !t.quoted) {
      if (LEADING.has(t.text)) continue;
      if (ALONE.has(t.text)) continue;
      if (["case", "function", "select", "coproc", "[["].includes(t.text) || /^\w+\(\)$/.test(t.text)) throw new Error(t.text);
      if (t.text === "for") { // "for x in a b c": the words are data
        while (out[i + 1] && !out[i + 1].op) i++;
        continue;
      }
    }
    now.words.push(t.text);
    now.dynamic.push(t.dynamic);
  }
  finish();
  return [...found, ...inner.flatMap((code) => simpleCommands(code))];
}
