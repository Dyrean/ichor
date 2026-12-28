// Plan mode: Pi proposes an editable step-by-step plan before changing files, waits for approval,
// and ticks off each step as it executes.
import { defineExtension, defineTool, section } from "@earendil-works/pi-durable";
import { arr, obj, str } from "@earendil-works/pi-schema";

const STEP_STATUSES = new Set(["pending", "in_progress", "done"]);

export function normalizePlan(raw) {
  if (!raw || typeof raw !== "object") return null;
  const steps = Array.isArray(raw.steps)
    ? raw.steps
      .filter((s) => s && typeof s.title === "string" && s.title.trim())
      .slice(0, 20)
      .map((s, idx) => ({
        id: String(s.id || `s${idx + 1}`),
        title: s.title.trim().slice(0, 200),
        status: STEP_STATUSES.has(s.status) ? s.status : "pending",
      }))
    : [];
  if (!steps.length) return null;
  const status = ["draft", "approved", "done"].includes(raw.status) ? raw.status : "draft";
  return {
    title: String(raw.title || "Plan").trim().slice(0, 140),
    status,
    steps,
  };
}

/**
 * Manages plan mode and the active plan for one session.
 * `keep(data)` persists `{ mode, plan }` to the durable session log.
 */
export function createPlanner({ emit, keep }) {
  let mode = false;
  let plan = null;

  const state = () => ({ mode, plan });
  const broadcast = () => emit({ type: "plan_changed", mode, plan });

  const replay = (entry) => {
    if (entry.kind !== "bloodroam.plan") return;
    if (typeof entry.data?.mode === "boolean") mode = entry.data.mode;
    if ("plan" in (entry.data ?? {})) plan = normalizePlan(entry.data.plan);
  };

  async function setMode(on) {
    mode = Boolean(on);
    await keep({ mode, plan });
    broadcast();
    return state();
  }

  async function setPlan(next) {
    plan = normalizePlan(next);
    await keep({ mode, plan });
    broadcast();
    return state();
  }

  async function approve(edited) {
    const base = normalizePlan(edited ?? plan);
    if (!base) throw new Error("There is no plan to approve.");
    plan = {
      ...base,
      status: "approved",
      steps: base.steps.map((s) => ({ ...s, status: s.status === "done" ? "done" : "pending" })),
    };
    await keep({ mode, plan });
    broadcast();
    return state();
  }

  const extension = defineExtension({
    name: "planner",
    sections: [
      section("plan_mode", () => {
        if (plan && plan.status === "approved") {
          const list = plan.steps.map((s, i) => `${i + 1}. [${s.status}] (${s.id}) ${s.title}`).join("\n");
          return `# Approved plan: ${plan.title}\n\nFollow these steps in order. Call \`update_plan_step\` to mark each step \`in_progress\` as you start it and \`done\` when finished.\n\n${list}`;
        }
        if (mode) {
          return "# Plan mode is ON\n\nBefore editing files or running destructive commands, inspect the codebase enough to understand the task, then call `propose_plan` with a concise title and 2–10 clear, actionable steps. Calling `propose_plan` pauses your turn so the user can review, edit, and approve the plan.";
        }
        return "";
      }),
    ],
    tools: [
      defineTool({
        name: "propose_plan",
        description: "Present a step-by-step plan for the user to review and approve before making edits. Ends the current turn so the user can approve or edit the steps.",
        parameters: obj({
          title: str({ description: "Short title for the plan" }),
          steps: arr(str({ description: "One concrete step (2–10 steps total)" })),
        }),
        execute: async (args) => {
          const next = normalizePlan({
            title: args.title,
            status: "draft",
            steps: args.steps.map((t, i) => ({ id: `s${i + 1}`, title: t, status: "pending" })),
          });
          if (!next) return { output: [{ type: "text", text: "Plan needs at least one step." }], isError: true };
          plan = next;
          await keep({ mode, plan });
          broadcast();
          return {
            output: [{ type: "text", text: `Proposed plan "${plan.title}" with ${plan.steps.length} steps. Waiting for user approval.` }],
            control: { terminate: true },
          };
        },
      }),
      defineTool({
        name: "update_plan_step",
        description: "Update the status of a step in the approved plan ('pending', 'in_progress', or 'done').",
        parameters: obj({
          id: str({ description: "Step ID, e.g. 's1'" }),
          status: str({ description: "New status: pending, in_progress, or done" }),
        }),
        execute: async (args) => {
          if (!plan) return { output: [{ type: "text", text: "No active plan." }], isError: true };
          if (!STEP_STATUSES.has(args.status)) return { output: [{ type: "text", text: `Invalid status: ${args.status}` }], isError: true };
          const step = plan.steps.find((s) => s.id === args.id);
          if (!step) return { output: [{ type: "text", text: `Unknown step id: ${args.id}` }], isError: true };
          step.status = args.status;
          if (plan.steps.every((s) => s.status === "done")) plan.status = "done";
          await keep({ mode, plan });
          broadcast();
          return { output: [{ type: "text", text: `Step ${step.id} is now ${step.status}.` }] };
        },
      }),
    ],
  });

  return { state, replay, setMode, setPlan, approve, extension };
}
