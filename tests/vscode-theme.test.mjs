import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { test } from "node:test";
import { codeColors, contrast, convertTheme, parseJsonc, themeId, themeInFile, themesInVsix } from "../web/vscode-theme.js";

/** A zip with the given files. */
function zip(files) {
  const parts = [];
  const index = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(text.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), data);
    index.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  const all = Buffer.concat([...parts, ...index, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}

test("reads JSON with comments and spare commas, leaving strings alone", () => {
  assert.deepEqual(parseJsonc('{ // hi\n "a": "http://x/*y*/,}", /* no */ "b": [1, 2,], }'), { a: "http://x/*y*/,}", b: [1, 2] });
});

test("an extension's themes come with what they include", async () => {
  const themes = await themesInVsix(zip({
    "extension/package.json": JSON.stringify({ name: "x", contributes: { themes: [{ label: "%dark%", uiTheme: "vs-dark", path: "./themes/a.json" }, { label: "Old", uiTheme: "vs", path: "./old.tmTheme" }] } }),
    "extension/package.nls.json": '{"dark":"Night"}',
    "extension/themes/a.json": '{"include":"../base.json","colors":{"button.background":"#ff0000"}}',
    "extension/base.json": '{"colors":{"editor.background":"#101010","button.background":"#00ff00"},"tokenColors":[{"scope":"comment","settings":{"foreground":"#888888"}}]}',
  }));
  assert.equal(themes.length, 1);
  assert.equal(themes[0].name, "Night");
  assert.equal(themes[0].colors.bg, "#101010");
  assert.equal(themes[0].code.length, 1);
});

test("whatever a theme says, text can be read", () => {
  for (const [bg, fg] of [["#101010", "#121212"], ["#ffffff", "#ffffee"], ["#808080", "#7f7f7f"], ["#fff", "#0001"]]) {
    const { colors: c } = convertTheme({ colors: { "editor.background": bg, "editor.foreground": fg, "button.background": fg, "button.foreground": bg, descriptionForeground: fg, "diffEditor.insertedTextBackground": "#00ff0080" } }, "t");
    for (const [a, b] of [["text", "bg"], ["text", "panel"], ["muted", "panel"], ["onAccent", "accent"], ["addedText", "added"], ["removedText", "removed"]]) assert.ok(contrast(c[a], c[b]) >= 4.4, `${bg} ${a} on ${b}: ${contrast(c[a], c[b])}`);
  }
});

test("borders stay visible but quiet", () => {
  for (const line of ["#bd93f9", "#282a36", "#ffffff"]) {
    const { colors: c } = convertTheme({ colors: { "editor.background": "#282a36", "panel.border": line } }, "t");
    const seen = contrast(c.line, c.bg);
    assert.ok(seen > 1.1 && seen < 2.05, `${line}: ${seen}`);
  }
});

test("only colours come through", () => {
  const t = convertTheme({ colors: { "editor.background": "red;} body{display:none" }, tokenColors: [{ scope: "a", settings: { foreground: '#fff" onload="x' } }, "junk", null] }, "t", "vs");
  assert.ok(Object.values(t.colors).every((c) => /^#[0-9a-f]{6}$/.test(c)));
  assert.equal(t.code, undefined);
  assert.equal(t.scheme, "light");
});

test("explains files that aren't themes", async () => {
  assert.throws(() => themeInFile("not json", "x.json"), /isn't a VS Code theme/);
  assert.throws(() => themeInFile("{}", "x.json"), /isn't a VS Code theme/);
  await assert.rejects(themesInVsix(new ArrayBuffer(100)), /isn't a VS Code extension/);
  assert.equal(themeId("Dracula Theme (Soft)"), "vscode-dracula-theme-soft");
});

test("a theme's rules become the colours of kinds of code", () => {
  const code = [{ scope: "string, comment", settings: { foreground: "#111111" } }, { scope: ["comment.line", "keyword.control.flow"], settings: { foreground: "#222222" } }, { scope: "storage", settings: { foreground: "#333333" } }, { scope: "constant", settings: { foreground: "red;} x" } }];
  assert.deepEqual(codeColors({ code }), { kw: "#333333", str: "#111111", com: "#222222" });
  assert.deepEqual(codeColors(null), {});
});
