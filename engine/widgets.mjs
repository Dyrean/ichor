// Inline generative UI widgets rendered directly inside the chat stream (like ChatGPT/Claude rich UI blocks):
// - metrics: KPI stat grid ({ items: [{ label, value, sub?, tone?: "good"|"bad"|"neutral" }] })
// - chart: inline SVG bar or line chart ({ type?: "bar"|"line", unit?, items: [{ label, value }] })
// - table: structured comparison table ({ columns: [str], rows: [[str]] })
// - choices: clickable decision/follow-up cards ({ prompt?, options: [{ label, description?, reply }] })
// - html / svg: sealed sandboxed mini-canvas right in the chat ({ html: str, height?: number })
import { defineExtension, defineTool, section } from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";

const KINDS = new Set(["metrics", "chart", "table", "choices", "html", "svg"]);
const MAX_PAYLOAD = 120_000;

export function normalizeWidget({ kind, title, data }) {
  const k = KINDS.has(kind) ? kind : "metrics";
  const t = String(title || "").trim().slice(0, 120);
  let parsed = data;
  if (typeof data === "string") {
    if (k === "html" || k === "svg") {
      try { parsed = JSON.parse(data); } catch { parsed = { html: data }; }
    } else {
      parsed = JSON.parse(data);
    }
  }
  if (!parsed || typeof parsed !== "object") throw new Error("Widget data must be a JSON object.");

  if (k === "metrics") {
    const items = (Array.isArray(parsed.items) ? parsed.items : [])
      .filter((x) => x && x.label !== undefined && x.value !== undefined)
      .slice(0, 12)
      .map((x) => ({
        label: String(x.label).slice(0, 60),
        value: String(x.value).slice(0, 48),
        sub: x.sub ? String(x.sub).slice(0, 80) : "",
        tone: ["good", "bad", "neutral"].includes(x.tone) ? x.tone : "neutral",
      }));
    if (!items.length) throw new Error("metrics widget needs at least one item.");
    return { kind: k, title: t || "Summary", data: { items } };
  }

  if (k === "chart") {
    const type = parsed.type === "line" ? "line" : "bar";
    const unit = parsed.unit ? String(parsed.unit).slice(0, 16) : "";
    const items = (Array.isArray(parsed.items) ? parsed.items : [])
      .filter((x) => x && x.label !== undefined && Number.isFinite(Number(x.value)))
      .slice(0, 24)
      .map((x) => ({ label: String(x.label).slice(0, 32), value: Number(x.value) }));
    if (!items.length) throw new Error("chart widget needs numeric items.");
    return { kind: k, title: t || "Chart", data: { type, unit, items } };
  }

  if (k === "table") {
    const columns = (Array.isArray(parsed.columns) ? parsed.columns : []).slice(0, 10).map((c) => String(c).slice(0, 48));
    const rows = (Array.isArray(parsed.rows) ? parsed.rows : [])
      .slice(0, 50)
      .map((r) => (Array.isArray(r) ? r : []).slice(0, columns.length || 10).map((c) => String(c ?? "").slice(0, 160)));
    if (!columns.length || !rows.length) throw new Error("table widget needs columns and rows.");
    return { kind: k, title: t || "Table", data: { columns, rows } };
  }

  if (k === "choices") {
    const prompt = parsed.prompt ? String(parsed.prompt).slice(0, 200) : "";
    const options = (Array.isArray(parsed.options) ? parsed.options : [])
      .filter((o) => o && o.label)
      .slice(0, 8)
      .map((o) => ({
        label: String(o.label).slice(0, 80),
        description: o.description ? String(o.description).slice(0, 160) : "",
        reply: String(o.reply || o.label).slice(0, 400),
      }));
    if (!options.length) throw new Error("choices widget needs at least one option.");
    return { kind: k, title: t || "Choose an option", data: { prompt, options } };
  }

  const html = String(parsed.html ?? parsed.content ?? "").slice(0, MAX_PAYLOAD);
  const height = Math.max(120, Math.min(520, Number(parsed.height) || 260));
  if (!html.trim()) throw new Error(`${k} widget needs non-empty html/content.`);
  return { kind: k, title: t || "Visual", data: { html, height } };
}

export function createWidgets() {
  return defineExtension({
    name: "widgets",
    sections: [
      section("inline_widgets", () => [
        "# Inline Chat Widgets (`render_widget`)",
        "When presenting quantitative comparisons, benchmark numbers, trends, structured tables, decision options, or compact interactive visuals directly in your answer, call `render_widget` so it renders as a crisp native UI card right inside the chat:",
        "- `metrics`: KPI cards — `{\"items\":[{\"label\":\"Tests\",\"value\":\"35/35\",\"sub\":\"all green\",\"tone\":\"good\"}]}`",
        "- `chart`: bar or line chart — `{\"type\":\"bar\",\"unit\":\"ms\",\"items\":[{\"label\":\"v0.16\",\"value\":42},{\"label\":\"v0.18\",\"value\":28}]}`",
        "- `table`: structured comparison — `{\"columns\":[\"Option\",\"Pros\",\"Tradeoff\"],\"rows\":[[\"A\",\"Fast\",\"Less flexible\"]]}`",
        "- `choices`: interactive next-step buttons — `{\"prompt\":\"How should we proceed?\",\"options\":[{\"label\":\"Refactor first\",\"description\":\"Cleanest long-term\",\"reply\":\"Let's refactor first.\"}]}`",
        "- `html` / `svg`: compact custom visual in a sealed iframe (inherits `--bg`, `--panel`, `--raise`, `--fg`, `--muted`, `--line`, `--accent`) — `{\"html\":\"...\",\"height\":260}`",
        "Use `render_widget` for compact inline UI in the conversation, and `create_artifact` for larger full-panel dashboards or multi-tab prototypes.",
      ].join("\n")),
    ],
    tools: [
      defineTool({
        name: "render_widget",
        description: "Render a rich interactive UI card inline in the chat message: 'metrics' (KPI grid), 'chart' (bar/line SVG chart), 'table' (structured comparison), 'choices' (clickable options that reply in chat), or 'html'/'svg' (sealed inline canvas).",
        parameters: obj({
          kind: str({ description: "One of: metrics, chart, table, choices, html, svg" }),
          title: opt(str({ description: "Short card title" })),
          data: str({ description: "JSON string matching the chosen widget kind (or raw HTML/SVG for html/svg)" }),
        }),
        execute: async (args) => {
          const widget = normalizeWidget(args);
          return {
            output: [{ type: "text", text: `Rendered inline ${widget.kind} widget: "${widget.title}".` }],
            details: { widget },
          };
        },
      }),
    ],
  });
}
