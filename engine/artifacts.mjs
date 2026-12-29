// Live session artifacts: Pi can create interactive HTML/CSS/JS dashboards, SVGs, or Markdown docs
// that render right beside the chat in a sealed sandboxed iframe (or formatted view) and survive restarts.
import { defineExtension, defineTool, section } from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";

const KINDS = new Set(["html", "svg", "markdown"]);
const MAX_CONTENT = 250_000;

export function normalizeArtifact(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "").trim().replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 64);
  const title = String(raw.title || id || "Artifact").trim().slice(0, 120);
  const kind = KINDS.has(raw.kind) ? raw.kind : "html";
  const content = typeof raw.content === "string" ? raw.content.slice(0, MAX_CONTENT) : "";
  if (!id || !content) return null;
  return { id, title, kind, content, updatedAt: raw.updatedAt || new Date().toISOString() };
}

/**
 * Manages live artifacts for one session.
 * `keep(artifact)` writes a `ichor.artifact` entry to the durable session log.
 */
export function createArtifacts({ emit, keep }) {
  const map = new Map();

  const list = () => [...map.values()];

  const replay = (entry) => {
    if (entry.kind !== "ichor.artifact") return;
    if (entry.data?.deleted && entry.data.id) {
      map.delete(entry.data.id);
      return;
    }
    const art = normalizeArtifact(entry.data);
    if (art) map.set(art.id, art);
  };

  async function upsert(raw) {
    const art = normalizeArtifact({ ...raw, updatedAt: new Date().toISOString() });
    if (!art) throw new Error("Artifact needs an id, title, and non-empty content.");
    map.set(art.id, art);
    await keep(art);
    emit({ type: "artifact", artifact: art });
    return art;
  }

  async function remove(id) {
    const clean = String(id || "").trim();
    if (!clean || !map.has(clean)) return false;
    map.delete(clean);
    await keep({ id: clean, deleted: true });
    emit({ type: "artifact_removed", id: clean });
    return true;
  }

  const extension = defineExtension({
    name: "artifacts",
    sections: [
      section("artifacts", () => {
        const cur = list();
        const existing = cur.length ? `\n\nExisting artifacts in this session:\n${cur.map((a) => `- \`${a.id}\`: "${a.title}" (${a.kind})`).join("\n")}` : "";
        return `# Live Artifacts\n\nWhen the user asks for a dashboard, interactive visualization, chart, diagram, prototype, or structured report, use \`create_artifact\` or \`update_artifact\` so it renders live in the Artifacts panel beside the chat. HTML artifacts run in a sealed sandboxed iframe (no network) and inherit the theme's CSS variables: \`--bg\`, \`--panel\`, \`--raise\`, \`--fg\`, \`--muted\`, \`--line\`, \`--accent\`.${existing}`;
      }),
    ],
    tools: [
      defineTool({
        name: "create_artifact",
        description: "Create or replace a live visual artifact (interactive HTML/CSS/JS dashboard, SVG diagram, or Markdown report) shown in the Artifacts panel beside the chat.",
        parameters: obj({
          id: str({ description: "Short slug identifier, e.g. 'release-dashboard' or 'arch-map'" }),
          title: str({ description: "Human-readable title shown on the tab" }),
          kind: opt(str({ description: "'html' (default), 'svg', or 'markdown'" })),
          content: str({ description: "Full HTML fragment/document, SVG markup, or Markdown text" }),
        }),
        execute: async (args) => {
          const art = await upsert(args);
          return { output: [{ type: "text", text: `Artifact "${art.title}" (${art.id}) is now live in the Artifacts panel.` }] };
        },
      }),
      defineTool({
        name: "update_artifact",
        description: "Update an existing artifact's title or content in the Artifacts panel.",
        parameters: obj({
          id: str({ description: "ID of the artifact to update" }),
          title: opt(str({ description: "Optional new title" })),
          kind: opt(str({ description: "Optional kind: 'html', 'svg', or 'markdown'" })),
          content: str({ description: "Full updated content" }),
        }),
        execute: async (args) => {
          const prev = map.get(args.id);
          const art = await upsert({
            id: args.id,
            title: args.title || prev?.title || args.id,
            kind: args.kind || prev?.kind || "html",
            content: args.content,
          });
          return { output: [{ type: "text", text: `Updated artifact "${art.title}" (${art.id}).` }] };
        },
      }),
    ],
  });

  return { list, replay, upsert, remove, extension };
}
