// Keep aliases for providers, never guess a version from a moving model alias.
const providers = new Map([
  ["codex", "openai"], ["openai-codex", "openai"], ["claude", "anthropic"],
  ["gemini", "google"], ["grok", "xai"], ["muse", "meta"],
]);

export function modelRate(rates, { provider, harness, id }) {
  if (!id) return;
  const key = providers.get(provider) || provider;
  const model = id.replace(/\[.*$/, "").split("-tiered")[0].replace(/-thinking$/, "");
  return rates.find((r) => (r.provider === key && r.id === id) || id === r.provider + "/" + r.id)
    ?? rates.find((r) => (r.provider === key || harness === "antigravity") && r.id === model);
}

export function priceLabel(rate) {
  if (!rate) return "API pricing unavailable";
  const { usual, above, long } = rate.price;
  const pair = (p) => "$" + p.input + " in · $" + p.output + " out";
  return pair(usual) + " per 1M tokens" + (above ? " · Above " + above.toLocaleString("en-US") + " input tokens, " + pair(long) : "");
}
