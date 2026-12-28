// Syntax highlighting with Shiki, bundled into web/vendor/highlighter.js by build.mjs.
import { createHighlighterCoreSync } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import dark from "@shikijs/themes/github-dark-default";
import light from "@shikijs/themes/github-light-default";
import astro from "@shikijs/langs/astro";
import c from "@shikijs/langs/c";
import cpp from "@shikijs/langs/cpp";
import csharp from "@shikijs/langs/csharp";
import css from "@shikijs/langs/css";
import dart from "@shikijs/langs/dart";
import diff from "@shikijs/langs/diff";
import docker from "@shikijs/langs/docker";
import elixir from "@shikijs/langs/elixir";
import gdscript from "@shikijs/langs/gdscript";
import gdshader from "@shikijs/langs/gdshader";
import go from "@shikijs/langs/go";
import graphql from "@shikijs/langs/graphql";
import html from "@shikijs/langs/html";
import ini from "@shikijs/langs/ini";
import java from "@shikijs/langs/java";
import javascript from "@shikijs/langs/javascript";
import json from "@shikijs/langs/json";
import jsonc from "@shikijs/langs/jsonc";
import jsx from "@shikijs/langs/jsx";
import kotlin from "@shikijs/langs/kotlin";
import lua from "@shikijs/langs/lua";
import make from "@shikijs/langs/make";
import markdown from "@shikijs/langs/markdown";
import nix from "@shikijs/langs/nix";
import php from "@shikijs/langs/php";
import prisma from "@shikijs/langs/prisma";
import python from "@shikijs/langs/python";
import ruby from "@shikijs/langs/ruby";
import rust from "@shikijs/langs/rust";
import scss from "@shikijs/langs/scss";
import shellscript from "@shikijs/langs/shellscript";
import sql from "@shikijs/langs/sql";
import svelte from "@shikijs/langs/svelte";
import swift from "@shikijs/langs/swift";
import toml from "@shikijs/langs/toml";
import tsx from "@shikijs/langs/tsx";
import typescript from "@shikijs/langs/typescript";
import vue from "@shikijs/langs/vue";
import xml from "@shikijs/langs/xml";
import yaml from "@shikijs/langs/yaml";
import zig from "@shikijs/langs/zig";

const shiki = createHighlighterCoreSync({
  engine: createJavaScriptRegexEngine({ forgiving: true }),
  themes: [light, dark],
  langs: [astro, c, cpp, csharp, css, dart, diff, docker, elixir, gdscript, gdshader, go, graphql, html, ini, java, javascript, json, jsonc, jsx, kotlin, lua, make, markdown, nix, php, prisma, python, ruby, rust, scss, shellscript, sql, svelte, swift, toml, tsx, typescript, vue, xml, yaml, zig],
  // Blood has no grammar of its own yet, and Rust's reads it well.
  langAlias: { blood: "rust" },
});
const known = new Set([...shiki.getLoadedLanguages(), "blood"]);

const BY_NAME = { dockerfile: "docker", containerfile: "docker", makefile: "make", ".bashrc": "bash", ".zshrc": "bash", ".gitconfig": "ini", ".editorconfig": "ini", "cargo.lock": "toml" };
const BY_ENDING = { h: "cpp", hpp: "cpp", cc: "cpp", mts: "typescript", cts: "typescript", mjs: "javascript", cjs: "javascript", htm: "html", svg: "xml", godot: "ini", tscn: "ini", tres: "ini", conf: "ini", env: "ini", desktop: "ini", service: "ini", lock: "json", webmanifest: "json", jsonl: "json", csproj: "xml", mk: "make", patch: "diff", ex: "elixir", exs: "elixir", pyi: "python" };

/** The language of a file, or undefined for plain text. */
export function languageOf(path) {
  const name = path.split("/").pop().toLowerCase();
  const ending = name.split(".").pop();
  return [BY_NAME[name], BY_ENDING[ending], ending].find((lang) => known.has(lang));
}

const BUILT_IN = { light: "github-light-default", dark: "github-dark-default" };
let inUse = BUILT_IN;
let made = 0;
/** Colours code with the rules of a VS Code theme, or with the built-in themes for null. */
export function useCodeTheme(theme) {
  inUse = BUILT_IN;
  // These colours end up in HTML, so nothing but colours gets through.
  const rules = (Array.isArray(theme?.code) ? theme.code : []).filter((r) => /^#[0-9a-f]{3,8}$/i.test(r?.settings?.foreground));
  if (!rules.length) return;
  const name = `imported-${++made}`;
  try {
    shiki.loadThemeSync({ name, type: theme.scheme, colors: { "editor.foreground": theme.colors.text, "editor.background": theme.colors.bg }, settings: rules });
    inUse = { light: name, dark: name };
  } catch {} // the built-in colours are fine for a theme Shiki can't use
}

const escape = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Each line of `code` as HTML with both themes' colours, or undefined when the language isn't known. */
export function highlightLines(code, lang) {
  const name = lang?.toLowerCase();
  if (!known.has(name)) return undefined;
  const { tokens } = shiki.codeToTokens(code, { lang: name, themes: inUse, defaultColor: false });
  return tokens.map((line) => line.map((t) => {
    const s = t.htmlStyle ?? {};
    const light = s["--shiki-light"];
    const dark = s["--shiki-dark"];
    if (!light || !t.content.trim()) return escape(t.content);
    return `<span style="--l:${light};--d:${dark}">${escape(t.content)}</span>`;
  }).join(""));
}
