// Lends this computer's models to a Bloodroam server where you are a guest or an owner. Your logins stay here: the
// server sends what the model should answer, and gets the answer back.
//
//   node engine/lend.mjs            asks for your link to that server
//   BLOODROAM_LINK=… node engine/lend.mjs
//
// It answers only while it runs. The server decides what is asked, so only lend to people you trust with your usage.
import { createInterface } from "node:readline/promises";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai/models";
import * as pi from "@earendil-works/pi-coding-agent";
import { pack } from "./wire.mjs";

const AT_ONCE = 6;
const QUIET_MS = 50_000; // the server says something every 20 seconds
const SEND_EVERY_MS = 40;

let link = process.env.BLOODROAM_LINK;
delete process.env.BLOODROAM_LINK;
if (!link) {
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  link = await ask.question("Paste your link to the server (…/#token=…): ");
  ask.close();
}
const [, origin, key] = /^(https?:\/\/[^/#?\s]+)\/?[#?]token=([\w-]+)\s*$/.exec(link.trim()) ?? [];
if (!key) { console.error("That isn't a link with a key in it."); process.exit(2); }
const { protocol, hostname } = new URL(origin);
if (protocol === "http:" && !/^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+)$/.test(hostname)) {
  console.error("That address isn't encrypted, so others could read your key and your conversations. Use https."); process.exit(2);
}

// Started by the app, it ends with the app, also when that is killed.
const parent = Number(process.env.BLOODROAM_PARENT);
if (parent) setInterval(() => { try { process.kill(parent, 0); } catch { process.exit(0); } }, 3000).unref();

const models = await pi.ModelRuntime.create({});
const mine = await models.getAvailable();
if (!mine.length) { console.error("Pi has no models here yet. Start `pi` and type /login."); process.exit(2); }
const nameOf = (m) => `${m.provider}/${m.id}`;
const offer = mine.map((m) => ({ id: nameOf(m), name: m.name, contextWindow: m.contextWindow, maxTokens: m.maxTokens, input: m.input, reasoning: m.reasoning, thinkingLevelMap: m.thinkingLevelMap, cost: m.cost, levels: getSupportedThinkingLevels(m) }));

class Refused extends Error {}
async function api(path, { body, signal } = {}) {
  const res = await fetch(`${origin}${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: body && JSON.stringify(body), signal });
  if (res.status === 401 || res.status === 403) throw new Refused((await res.json().catch(() => ({}))).message ?? "The server doesn't accept this key.");
  if (!res.ok) throw new Error(`The server answered ${res.status}.`);
  return res;
}

const running = new Map(); // call id -> AbortController
let spent = 0;
async function answer(id) {
  if (running.has(id)) return;
  const stop = new AbortController();
  running.set(id, stop);
  let waiting = [];
  let sending = Promise.resolve();
  let timer;
  // In order, and gathered for a moment: a request for every word would be slow over a long line.
  const send = (last = false) => {
    clearTimeout(timer);
    timer = undefined;
    if (!waiting.length && !last) return sending;
    const events = waiting;
    waiting = [];
    sending = sending.then(() => api(`/api/lend/calls/${id}`, { body: { events, last } })).catch(() => stop.abort());
    return sending;
  };
  try {
    if (running.size > AT_ONCE) throw new Error("Too many answers at once from this computer. Try again in a moment.");
    const { person, model: name, context, options } = await (await api(`/api/lend/calls/${id}`)).json();
    const model = mine.find((m) => nameOf(m) === name);
    if (!model) throw new Error(`This computer has no model called ${name}.`);
    // Its own earlier answers come back under this person's name; as its own again, it can use its earlier reasoning.
    const messages = context.messages.map((m) => {
      if (m.role !== "assistant" || m.provider !== `lent-${person}`) return m;
      const before = mine.find((x) => nameOf(x) === m.model);
      return before ? { ...m, provider: before.provider, api: before.api, model: before.id } : m;
    });
    for await (const event of models.streamSimple(model, { messages }, { ...options, signal: stop.signal })) {
      const small = pack(event);
      if (small) waiting.push(small);
      if (event.type === "done") { spent += event.message.usage?.cost?.total ?? 0; console.log(`${new Date().toLocaleTimeString()}  ${name}  ${event.message.usage?.totalTokens ?? 0} tokens  $${spent.toFixed(2)} so far`); }
      timer ??= setTimeout(() => send(), SEND_EVERY_MS);
    }
  } catch (err) {
    if (!stop.signal.aborted) waiting.push({ type: "error", reason: "error", message: { role: "assistant", content: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "error", errorMessage: err.message, timestamp: Date.now() } });
  }
  await send(true);
  running.delete(id);
}

const heard = {
  call: ({ id }) => { answer(id).catch((err) => console.error(err.message)); },
  cancel: ({ id }) => running.get(id)?.abort(),
  signed_out: () => { throw new Refused("You were signed out of that server."); },
};
async function listen() {
  const stop = new AbortController();
  let quiet;
  const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => stop.abort(), QUIET_MS); };
  alive();
  try {
    const res = await api("/api/lend", { signal: stop.signal });
    await api("/api/lend/models", { body: offer });
    console.log(`Lending ${offer.length} models to ${origin}. Stop with Ctrl+C.`);
    let rest = "";
    for await (const text of res.body.pipeThrough(new TextDecoderStream())) {
      alive();
      const parts = (rest + text).split(/\r?\n\r?\n/);
      rest = parts.pop();
      for (const part of parts) {
        const [, event] = /^event:\s*(\S+)/m.exec(part) ?? [];
        const [, data = "{}"] = /^data:\s*(.*)$/m.exec(part) ?? [];
        heard[event]?.(JSON.parse(data));
      }
    }
  } finally {
    clearTimeout(quiet);
    for (const one of running.values()) one.abort();
  }
}
for (;;) {
  try { await listen(); } catch (err) {
    if (err instanceof Refused) { console.error(err.message); process.exit(3); }
  }
  await new Promise((again) => setTimeout(again, 1500));
}
