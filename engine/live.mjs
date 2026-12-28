// Turns Pi Durable's committed live state into the small event records the browser streams.

/** Events that take a browser from the assistant message it has to the newer partial of the same message. */
export function partialEvents(before, after) {
  const events = [];
  const send = (e) => events.push({ type: "message_update", assistantMessageEvent: e });
  (after?.content ?? []).forEach((block, contentIndex) => {
    const old = before?.content?.[contentIndex];
    const fresh = !old || old.type !== block.type;
    if (block.type === "toolCall") {
      if (fresh) send({ type: "toolcall_start", contentIndex, id: block.id, toolName: block.name });
      return;
    }
    const field = block.type === "thinking" ? "thinking" : block.type === "text" ? "text" : undefined;
    if (!field) return;
    if (fresh) send({ type: `${field}_start`, contentIndex });
    const was = fresh ? "" : old[field];
    const now = block[field] ?? "";
    if (now === was) return;
    if (now.startsWith(was)) send({ type: `${field}_delta`, contentIndex, delta: now.slice(was.length) });
    else send({ type: `${field}_end`, contentIndex, content: now });
  });
  return events;
}

/** Events for everything in `pi.live` that changed between two committed states. */
export function liveEvents(before = {}, after = {}) {
  const events = [];
  if (after.run && !before.run) events.push({ type: "agent_start" });

  const message = after.generation?.message;
  const oldMessage = before.generation?.message;
  if (message) {
    // A retry starts a new message in the same place.
    const same = oldMessage && before.generation.attempt === after.generation.attempt && oldMessage.timestamp === message.timestamp;
    if (!same) events.push({ type: "message_start", message: { role: "assistant" } });
    events.push(...partialEvents(same ? oldMessage : undefined, message));
  }

  const oldTools = new Map((before.tools ?? []).map((t) => [t.callId, t]));
  for (const tool of after.tools ?? []) {
    const old = oldTools.get(tool.callId);
    if (tool.status !== "done" && tool.status !== "pending" && (!old || old.status === "pending")) {
      events.push({ type: "tool_execution_start", toolCallId: tool.callId, toolName: tool.name });
    }
    if (tool.output && tool.output !== old?.output) {
      events.push({ type: "tool_execution_update", toolCallId: tool.callId, partialResult: { content: [{ type: "text", text: tool.output }] } });
    }
  }

  const retry = after.generation?.retry;
  if (retry && retry.at !== before.generation?.retry?.at) events.push({ type: "auto_retry_start", attempt: after.generation.attempt, errorMessage: retry.error });
  if (!retry && before.generation?.retry) events.push({ type: "auto_retry_end" });
  if (after.compactions?.length && !before.compactions?.length) events.push({ type: "compaction_start" });
  if (!after.compactions?.length && before.compactions?.length) events.push({ type: "compaction_end", errorMessage: after.compactionFailure?.error });
  return events;
}

const WHY = {
  no_model: "No model is available. Sign in to a provider with `pi`, then pick a model.",
  interrupted: "The connection to the model was cut off too many times.",
  restart_limit: "Pi stopped this run because it kept crashing.",
  nothing_to_answer: "There was nothing to answer.",
  reset: "The conversation was reset.",
};

/** How the finished run went, for `agent_settled`. */
export function settledEvent(live) {
  const failure = live?.runFailure;
  const aborted = failure?.reason === "aborted";
  const error = failure && !aborted ? (failure.reason === "model_error" ? failure.detail : WHY[failure.reason]) || failure.detail || failure.reason : "";
  return { type: "agent_settled", aborted, error };
}
