import assert from "node:assert/strict";
import { test } from "node:test";
import { modelLabel, catalogModels, resolveModel, catalogKey, validModelId } from "../web/models.js";

test("short vendor names expand using each model's own ID", () => {
  for (const [id, name, expected] of [
    ["claude-opus-5-6", "Opus", "Claude Opus 5.6"],
    ["anthropic/claude-fable-5-2", "Fable", "Claude Fable 5.2"],
    ["claude-sonnet-5-6[1m]", "Sonnet", "Claude Sonnet 5.6"],
    ["claude-haiku-5-5", "Claude Haiku", "Claude Haiku 5.5"],
    ["gemini-4-neon", "Gemini Neon", "Gemini 4 Neon"],
    ["gemini-3.1-pro-preview", "Gemini Pro", "Gemini 3.1 Pro"],
    ["gpt-6.3-astra", "GPT Astra", "GPT-6.3 Astra"],
    ["grok-4.3", "Grok", "Grok 4.3"],
    ["muse-spark-1.3", "Muse Spark", "Muse Spark 1.3"],
    ["custom/acme-v2.3", "Acme", "Acme v2.3"],
  ]) assert.equal(modelLabel({ id, name }), expected);
});

test("aliases, unrelated names and existing variants stay intact", () => {
  for (const [id, name] of [
    ["opus", "Opus"], ["gemini-helium", "Gemini Helium"],
    ["claude-opus-5-6", "Claude Opus 5.6 (1M)"], ["gpt-6.3-astra", "GPT-6.3-Astra"],
    ["claude-opus-5-6", "My deployment"], ["local-2026-01-02", "Local"], ["local-70b", "Local"],
  ]) assert.equal(modelLabel({ id, name }), name);
});

const codex = { id: "codex", available: true, models: [
  { id: "base", is_default: true }, { id: "other", levels: ["high"] },
] };
const pi = { id: "pi", available: true, models: [
  { provider: "a", id: "same" }, { provider: "b", id: "same", is_initial: true },
] };
const custom = { harness: "codex", provider: "codex", id: "org/custom.v2", alias: "My model", manual: true };

test("custom IDs merge with discovery while preserving the original provider and price key", () => {
  const prefs = { edits: [custom, custom] };
  const added = catalogModels(codex, prefs);
  assert.equal(added.length, 3);
  assert.equal(added[2].custom, true);
  assert.equal(added[2].alias, "My model");
  const discovered = catalogModels(codex, prefs, [{ id: custom.id, levels: ["high"] }]);
  assert.equal(discovered.length, 1);
  assert.equal(discovered[0].custom, undefined);
  assert.equal(discovered[0].alias, custom.alias);
  assert.deepEqual(discovered[0].levels, ["high"]);
  assert.equal(catalogKey(discovered[0]), "codex:codex/org/custom.v2");
  for (const agent of ["pi", "antigravity", "muse", "grok", "opencode"]) {
    assert.deepEqual(catalogModels({ id: agent }, { edits: [{ ...custom, harness: agent, provider: agent }] }), []);
  }
  assert.equal(validModelId("claude-opus-5-6[1m]"), true);
  for (const id of ["", "bad id", "bad\nid", "--flag", "x".repeat(201)]) assert.equal(validModelId(id), false);
});

test("explicit agent defaults beat startup hints, and aliases stay with their provider", () => {
  const prefs = { edits: [{ harness: "pi", provider: "b", id: "same", alias: "Second" }] };
  const models = catalogModels(pi, prefs);
  assert.equal(models[0].alias, undefined);
  assert.equal(models[1].alias, "Second");
  assert.equal(models[1].default, true);
  const live = catalogModels(pi, prefs, [{ ...pi.models[0], is_default: true }, pi.models[1]]);
  assert.equal(live[0].default, true);
  assert.equal(live[1].default, undefined);
  assert.equal(resolveModel([pi], prefs, "", "pi").model, null);
});

test("draft, project, agent and last choices resolve in order and skip unavailable options", () => {
  const prefs = { edits: [custom], projects: { "/work": "pi:b/same" }, defaults: { codex: catalogKey(custom) },
    last: { codex: { harness: "codex", provider: "codex", id: "other", level: "high" } } };
  const choose = (folder, draft) => resolveModel([codex, pi], prefs, folder, "codex", null, draft);
  assert.equal(choose("/work", prefs.last.codex).model.id, "other");
  assert.equal(choose("/work").model.provider, "b");
  assert.equal(choose("").model.id, custom.id);
  assert.equal(resolveModel([codex, { ...pi, available: false }], prefs, "/work", "codex").model.id, custom.id);
  prefs.edits = [];
  assert.equal(choose("").model.level, "high");
  prefs.last.codex.level = "retired";
  assert.equal(choose("").model.level, "");
  prefs.last.codex.id = "retired";
  assert.equal(choose("").model, null);
  assert.equal(catalogModels(codex, prefs)[0].default, true);
});
