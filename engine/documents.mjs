// Pi's side of the documents that plugin panels keep with a session, such as boards.
import { arr, obj, opt, str } from "@earendil-works/pi-schema";
import { defineExtension, defineTool, section } from "@earendil-works/pi-durable";
import { api } from "./api.mjs";

const MAX_READ = 100_000;
const TRIES = 4;
const say = (text) => ({ output: [{ type: "text", text }] });

/** `text` with each replacement made; every `oldText` must be there exactly once. */
export function applyEdits(text, edits) {
  for (const { oldText, newText } of edits) {
    const at = text.indexOf(oldText);
    if (!oldText || at < 0) throw new Error(`Not found, so nothing was changed: ${oldText.slice(0, 200)}`);
    if (text.indexOf(oldText, at + 1) >= 0) throw new Error(`Found more than once, so nothing was changed. Include more around it: ${oldText.slice(0, 200)}`);
    text = text.slice(0, at) + newText + text.slice(at + oldText.length);
  }
  return text;
}

export function createDocuments({ session, helper, panels, guides }) {
  // Helpers also see what their Captain has; their ids start with the Captain's.
  const captain = helper ? session.replace(/_h[^_]+$/, "") : undefined;
  const places = captain && captain !== session ? [session, captain] : [session];
  const at = (id, plugin, name) => `/api/sessions/${id}/document?${new URLSearchParams({ plugin, name })}`;
  async function read(plugin, name) {
    for (const id of places) {
      try { return await api(at(id, plugin, name)); } catch (err) { if (err.status !== 404) throw err; }
    }
    throw new Error(`There is no "${name}". See list_documents.`);
  }
  const plugin = str({ description: `The plugin it belongs to: ${panels.join(", ")}` });
  const name = str({ description: "The document's name, which people see" });
  const known = (id) => { if (!panels.includes(id)) throw new Error(`No plugin called ${id}. There are: ${panels.join(", ")}.`); };

  return defineExtension({
    name: "documents",
    sections: guides.length ? [section("plugins", () => `# Plugins\n\n${guides.join("\n\n")}`)] : [],
    tools: panels.length ? [
      defineTool({
        name: "list_documents",
        description: "List the documents of this session's panels, such as boards people drew.",
        parameters: obj({}),
        replay: "safe",
        execute: async () => {
          const lists = await Promise.all(places.map((id) => api(`/api/sessions/${id}/documents`)));
          return say(lists.flat().map((d) => `${d.plugin}: "${d.name}", last changed by ${d.updated_by} at ${d.updated_at}`).join("\n") || "None yet.");
        },
      }),
      defineTool({
        name: "read_document",
        description: "Read a document of a panel. You also see a picture of it when there is one.",
        parameters: obj({ plugin, name }),
        replay: "safe",
        execute: async (args) => {
          const doc = await read(args.plugin, args.name);
          const cut = doc.text.length > MAX_READ ? "\n\n[The rest is cut.]" : "";
          return { output: [{ type: "text", text: doc.text.slice(0, MAX_READ) + cut }, ...(doc.picture ? [{ type: "image", data: doc.picture, mimeType: "image/png" }] : [])] };
        },
      }),
      defineTool({
        name: "write_document",
        description: "Create a document of a panel, or replace all of it. People with the panel open see it at once. To change a part, use edit_document.",
        parameters: obj({ plugin, name, text: str({ description: "All of it, in the format the plugin's guide describes" }) }),
        execute: async (args) => {
          known(args.plugin);
          const old = await api(at(session, args.plugin, args.name)).catch((err) => { if (err.status === 404) return { version: 0 }; throw err; });
          await api(`/api/sessions/${session}/document`, { plugin: args.plugin, name: args.name, text: args.text, version: old.version });
          return say(`Saved "${args.name}".`);
        },
      }),
      defineTool({
        name: "edit_document",
        description: "Change parts of a document of a panel by replacing exact text. Someone may be changing it too; only your parts are touched.",
        parameters: obj({ plugin, name, edits: arr(obj({ oldText: str({ description: "Exact text that occurs once" }), newText: str() })) }),
        execute: async (args) => {
          for (let n = 1; ; n++) {
            const doc = await api(at(session, args.plugin, args.name));
            const text = applyEdits(doc.text, args.edits);
            try { await api(`/api/sessions/${session}/document`, { plugin: args.plugin, name: args.name, text, version: doc.version }); break; } catch (err) { if (err.status !== 409 || n === TRIES) throw err; }
          }
          return say(`Changed "${args.name}".`);
        },
      }),
    ] : [],
  });
}
