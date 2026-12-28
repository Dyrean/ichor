// A pretend model for testing Bloodroam without an account: it plays scripts instead of thinking.
//
//   node tools/fake-model.mjs PORT [RULES.mjs]
//
// It speaks OpenAI's chat completions, and answers the last message a person sent. A message with
// `SCRIPT: [...]` brings its own script; else the first matching rule of RULES.mjs is used, which
// exports a list of `{ when: RegExp, steps }`. Each step is one answer: a text, one tool call as
// `{ tool, args }`, or a list of calls. A step, or all steps, may be a function of
// `{ text, messages, tools }`. With nothing to play it answers "ok".
import http from "node:http";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const [, , port, rulesFile] = process.argv;
const rules = rulesFile ? (await import(pathToFileURL(resolve(rulesFile)))).default : [];
const textOf = (content) => (typeof content === "string" ? content : (content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n"));

function answer({ messages, tools = [] }) {
  const at = messages.findLastIndex((m) => m.role === "user");
  const text = textOf(messages[at]?.content);
  const about = { text, messages, tools: tools.map((t) => t.function.name) };
  const own = /SCRIPT:\s*(\[[\s\S]*\])/.exec(text);
  let steps = own ? JSON.parse(own[1]) : rules.find((r) => r.when.test(text))?.steps ?? ["ok"];
  if (typeof steps === "function") steps = steps(about);
  const done = messages.slice(at + 1).filter((m) => m.role === "assistant").length;
  const step = steps[Math.min(done, steps.length - 1)];
  const now = typeof step === "function" ? step(about) : step;
  // A script that ends in a tool call has nothing more to say once that is done.
  return done >= steps.length && typeof now !== "string" ? "ok" : now;
}

let calls = 0;
http.createServer(async (req, res) => {
  let body = "";
  for await (const part of req) body += part;
  if (req.method !== "POST" || !req.url.endsWith("/chat/completions")) { res.writeHead(404).end(); return; }
  let now;
  try { now = answer(JSON.parse(body)); } catch (err) { console.error(err); res.writeHead(500, { "Content-Type": "application/json" }).end(JSON.stringify({ error: { message: String(err) } })); return; }
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const send = (delta, finish = null, more = {}) => res.write(`data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "scripted", choices: [{ index: 0, delta, finish_reason: finish }], ...more })}\n\n`);
  send({ role: "assistant" });
  if (typeof now === "string") {
    for (const word of now.match(/\s*\S+\s*$|\s*\S+/g) ?? []) { send({ content: word }); await new Promise((r) => setTimeout(r, 5)); }
  } else {
    [now].flat().forEach((c, index) => send({ tool_calls: [{ index, id: `call_${++calls}`, type: "function", function: { name: c.tool, arguments: JSON.stringify(c.args ?? {}) } }] }));
  }
  send({}, typeof now === "string" ? "stop" : "tool_calls", { usage: { prompt_tokens: Math.round(body.length / 4), completion_tokens: 20, total_tokens: Math.round(body.length / 4) + 20 } });
  res.end("data: [DONE]\n\n");
}).listen(Number(port), "127.0.0.1", () => console.log(`fake model on http://127.0.0.1:${port}/v1`));
