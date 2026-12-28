// How a model's answer travels from the computer of the person who lends the model: the small events of
// Pi's stream without the whole message in each, and the finished message once at the end.

const NOTHING = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const PASSED = ["temperature", "samplingParams", "maxTokens", "reasoning", "cacheRetention", "sessionId", "thinkingBudgets", "maxRetryDelayMs"];

/** The options of a call that mean something on another computer. */
export const passOn = (options = {}) => Object.fromEntries(PASSED.filter((k) => options[k] !== undefined).map((k) => [k, options[k]]));

/** One event as it is sent, or undefined for one that isn't needed. */
export function pack(event) {
  const { type, contentIndex: at, delta } = event;
  if (type === "done" || type === "error") return { type, reason: event.reason, message: event.message ?? event.error };
  if (type === "start") return { type };
  if (type.endsWith("_start")) { const b = event.partial.content[at]; return { type, at, ...(b?.type === "toolCall" && { id: b.id, name: b.name }) }; }
  if (type === "toolcall_delta") return undefined; // half-written arguments are of no use to anyone
  if (type.endsWith("_delta")) return { type, at, delta };
  return { type, at, block: event.partial.content[at] };
}

/** Turns sent events back into Pi's own, each with the message so far. `model` is what the answer is credited to. */
export function unpacker(model) {
  const partial = { role: "assistant", stopReason: "pending", content: [], api: model.api, provider: model.provider, model: model.id, usage: structuredClone(NOTHING), timestamp: Date.now() };
  const own = (message) => ({ ...message, api: model.api, provider: model.provider, model: model.id });
  return (e) => {
    const { type, at: contentIndex } = e;
    if (type === "done") return { type, reason: e.reason, message: own(e.message) };
    if (type === "error") return { type, reason: e.reason, error: own(e.message) };
    if (type === "start") return { type, partial };
    const kind = type.split("_")[0];
    if (type.endsWith("_start")) partial.content[contentIndex] = kind === "toolcall" ? { type: "toolCall", id: e.id, name: e.name, arguments: {} } : { type: kind, [kind]: "" };
    else if (type.endsWith("_delta")) partial.content[contentIndex][kind] += e.delta;
    else partial.content[contentIndex] = e.block;
    const block = partial.content[contentIndex];
    return { type, contentIndex, ...(e.delta !== undefined && { delta: e.delta }), ...(type.endsWith("_end") && (kind === "toolcall" ? { toolCall: block } : { content: block[kind] })), partial };
  };
}

/** A failed answer without content, for when there is nobody to ask. */
export const failure = (model, errorMessage, reason = "error") => ({ type: "error", reason, error: { role: "assistant", content: [], api: model.api, provider: model.provider, model: model.id, usage: structuredClone(NOTHING), stopReason: reason, errorMessage, timestamp: Date.now() } });
