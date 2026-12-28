// Models that people lend from their own computers. To Pi each person is one more provider, `lent-<person>`; a call to
// it goes to the server, which passes it on to that person's `lend.mjs`.
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import { failure, passOn, unpacker } from "./wire.mjs";

const API = "bloodroam-lent";
const WAIT_MS = 30_000;
const TRY_EVERY_MS = 3_000;

/** Who lends this model, as their number; undefined for the server's own models. */
export const lenderOf = (ref) => { const m = /^lent-(\d+)$/.exec(ref?.provider ?? ""); return m ? Number(m[1]) : undefined; };

export function createLent({ models, emit, wait = WAIT_MS, every = TRY_EVERY_MS }) {
  const people = new Map(); // number -> { id, name, models }
  const calls = new Map(); // call id -> takes what comes back

  function stream(model, context, options = {}) {
    const out = createAssistantMessageEventStream();
    const person = lenderOf(model);
    const name = people.get(person)?.name ?? "Someone";
    const { signal } = options;
    const started = Date.now();
    const finish = (event) => { out.push(event); out.end(); };
    const ask = () => {
      const callId = crypto.randomUUID();
      const read = unpacker(model);
      let begun = false;
      const stop = () => { calls.delete(callId); signal?.removeEventListener("abort", cancel); };
      const cancel = () => { stop(); emit({ type: "model_cancel", callId, person }); finish(failure(model, "Stopped.", "aborted")); };
      if (signal?.aborted) return finish(failure(model, "Stopped.", "aborted"));
      signal?.addEventListener("abort", cancel);
      calls.set(callId, (events) => {
        for (const e of events) {
          if (e.type === "away") {
            stop();
            // Pi asks again by itself after this one; what was said so far starts over.
            if (begun) return finish(failure(model, `Connection lost: ${name}'s computer went away while their model was answering.`));
            if (Date.now() - started >= wait) return finish(failure(model, `${name}'s computer isn't connected, so their model can't answer. Pick another model, or try again when they are back.`));
            const again = setTimeout(() => { signal?.removeEventListener("abort", early); ask(); }, every);
            const early = () => { clearTimeout(again); finish(failure(model, "Stopped.", "aborted")); };
            signal?.addEventListener("abort", early, { once: true });
            return;
          }
          begun = true;
          if (e.type === "done" || e.type === "error") { stop(); return finish(read(e)); }
          out.push(read(e));
        }
      });
      emit({ type: "model_call", callId, person, model: model.id, context: { messages: context.messages }, options: passOn(options) });
    };
    ask();
    return out;
  }

  return {
    /** Takes in who lends what, also people who are away right now. */
    update(list) {
      for (const id of [...people.keys()]) if (!list.some((p) => p.id === id)) { people.delete(id); models.unregisterProvider(`lent-${id}`); }
      for (const p of list) {
        people.set(p.id, p);
        models.registerProvider(`lent-${p.id}`, {
          name: p.name, baseUrl: "https://localhost", apiKey: "lent", api: API, streamSimple: stream,
          models: p.models.map(({ id, name, contextWindow, maxTokens, input, reasoning, thinkingLevelMap, cost }) => ({ id, name, contextWindow, maxTokens, input, reasoning, thinkingLevelMap, cost })),
        });
      }
    },
    /** What people lend, as Pi's models. */
    models: () => [...people.values()].flatMap((p) => p.models.map((m) => models.getModel(`lent-${p.id}`, m.id)).filter(Boolean)),
    nameOf: (id) => people.get(id)?.name,
    receive: ({ callId, events }) => calls.get(callId)?.(events),
  };
}

/**
 * The model for a message from person `sender` (0 for Bloodroam itself, such as a lead's task for a helper). Nobody
 * spends another person's model, and `ownOnly` people only their own. Throws when that leaves nothing.
 */
export function chooseModel({ wanted, current, sender, ownOnly, own, fallback }) {
  if (!sender) return wanted ?? current;
  const may = (m) => { const by = lenderOf(m); return m && (by === undefined ? !ownOnly : by === sender); };
  const found = [wanted, current].find(may) ?? (ownOnly ? own[0] : fallback);
  if (!found) throw new Error("You can use Pi here with your own models, and none is connected yet. Open the model menu to see how.");
  return found;
}
