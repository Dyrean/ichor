import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { modelRate, priceLabel } from "../web/pricing.js";

const rates = JSON.parse(readFileSync(new URL("../data/models-dev.json", import.meta.url)));
test("the offline catalog covers each direct provider and keeps context tiers", () => {
  for (const [provider, id] of [["codex", "gpt-5.3-codex"], ["claude", "claude-sonnet-4-6"], ["antigravity", "gemini-3.1-pro-preview"], ["grok", "grok-4.3"], ["muse", "muse-spark-1.3"]]) {
    const rate = modelRate(rates, { provider, harness: provider, id });
    assert.match(priceLabel(rate), /per 1M tokens/);
    assert.equal(modelRate(rates, { provider: rate.provider, harness: "pi", id }), rate);
  }
  assert.match(priceLabel(modelRate(rates, { provider: "gemini", id: "gemini-3.1-pro-preview" })), /200,000/);
});

test("unversioned aliases and reseller rates are never silently guessed", () => {
  assert.equal(priceLabel(modelRate(rates, { provider: "claude", id: "opus" })), "API pricing unavailable");
  assert.equal(modelRate(rates, { provider: "unknown", id: "grok-4.3" }), undefined);
  assert.equal(modelRate(rates, { provider: "openai-codex", id: "gpt-5.3-codex" }).provider, "openai");
});
