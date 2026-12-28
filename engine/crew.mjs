// The Captain's tools. A helper is a Bloodroam session of its own, so it survives crashes by itself; the server wakes
// the Captain with a message when one finishes, so nothing here waits.
import { join } from "node:path";
import { bool, obj, opt, str } from "@earendil-works/pi-schema";
import { defineExtension, defineTool, section } from "@earendil-works/pi-durable";
import { bringIn, copyDiff, createCopy, repoOf, tidy } from "./copies.mjs";

const MAX_REVIEW = 60_000;

async function api(path, body) {
  const res = await fetch(`${process.env.BLOODROAM_URL}${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${process.env.BLOODROAM_TOKEN}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => undefined);
  if (!res.ok) throw new Error(data?.message ?? `Bloodroam answered ${res.status}`);
  return data;
}

/** `choice()` gives the Captain's model and thinking level, which its helpers start with. */
export function createCrew({ session, cwd, root, choice, roles }) {
  const list = () => api(`/api/sessions/${session}/helpers`);
  async function find(who) {
    const helpers = await list();
    const found = helpers.find((h) => h.id === who) ?? helpers.findLast((h) => h.name.toLowerCase() === who.trim().toLowerCase());
    if (!found) throw new Error(`No helper called ${who}. You have: ${helpers.map((h) => h.name).join(", ") || "none"}.`);
    return found;
  }
  const copyOf = (helper) => {
    if (!helper.copy) throw new Error(`${helper.name} works in this folder directly, so there is nothing to bring in.`);
    return { cwd, dir: helper.copy, id: helper.id };
  };
  const bring = async (who) => {
    const helper = await find(who);
    return { helper, ...(await bringIn(copyOf(helper))) };
  };
  const say = (text, details) => ({ output: [{ type: "text", text }], details });
  const helper = str({ description: "The helper's name or id" });

  const tools = [
    defineTool({
      name: "start_helper",
      description: "Start a helper on one self-contained part of the work. It runs beside you in its own copy of the project and you get its report as a message when it finishes.",
      parameters: obj({
        name: str({ description: "One short word for its job, such as Fixer or Tester" }),
        task: str({ description: "Everything it needs: the goal, the files involved, what done means and how to check it. It sees nothing of this conversation." }),
        role: opt(str({ description: "A role from the list of roles" })),
        looks_only: opt(bool({ description: "True for research or review that changes no files: it then reads this folder directly" })),
      }),
      replay: "safe",
      execute: async (args, toolApi) => {
        const id = `${session}_h${toolApi.taskId}`;
        const role = args.role ? roles.get(args.role.toLowerCase()) : undefined;
        if (args.role && !role) throw new Error(`No role called ${args.role}. There are: ${[...roles.keys()].join(", ")}.`);
        const looksOnly = args.looks_only ?? role?.looksOnly ?? false;
        const own = choice();
        const repo = await repoOf(cwd);
        if (!repo && !looksOnly) throw new Error("This folder is not a git repository, so helpers can't get a copy to edit. Start helpers with looks_only, or do the edits yourself.");
        await tidy({ cwd, root, session });
        const dir = looksOnly ? "" : join(root, id);
        const folder = looksOnly ? cwd : await createCopy({ cwd, dir, id });
        await api(`/api/sessions/${session}/helpers`, { id, name: args.name, task: role ? `${role.prompt}\n\nYour task:\n${args.task}` : args.task, cwd: folder, copy: dir, model: role?.model ?? own.model, thinking: role?.thinking ?? own.thinking });
        return say(`${args.name} is working. Its report will arrive as a message. Start any other helpers now, then end your turn.`, { helper: id, name: args.name });
      },
    }),
    defineTool({
      name: "list_helpers",
      description: "See your helpers, whether they are working, and their last report. Reports arrive on their own; don't use this to wait.",
      parameters: obj({}),
      replay: "safe",
      execute: async () => {
        const helpers = await list();
        return say(helpers.map((h) => `${h.name} (${h.id}): ${h.status}${h.report && h.status !== "working" ? `\n${h.report}` : ""}`).join("\n\n") || "No helpers yet.");
      },
    }),
    defineTool({
      name: "message_helper",
      description: "Send a helper more instructions. A working helper takes them into account; a finished one starts again with everything it already knows.",
      parameters: obj({ helper, message: str() }),
      execute: async (args) => {
        const found = await find(args.helper);
        await api(`/api/helpers/${found.id}/messages`, { body: args.message });
        return say(`Sent to ${found.name}. Its report will arrive as a message.`);
      },
    }),
    defineTool({
      name: "review_helper",
      description: "Read what a helper changed that is not in the project yet, as a diff.",
      parameters: obj({ helper, path: opt(str({ description: "Only this file, relative to the repository" })) }),
      replay: "safe",
      execute: async (args) => {
        const { files, diff } = await copyDiff({ ...copyOf(await find(args.helper)), path: args.path });
        if (!files.length) return say("No changes that aren't already in the project.");
        return say(`Changed files:\n${files.join("\n")}\n\n${diff.slice(0, MAX_REVIEW)}${diff.length > MAX_REVIEW ? "\n\nThe rest is cut. Ask for one path at a time." : ""}`);
      },
    }),
    defineTool({
      name: "bring_in_helper",
      description: "Put a helper's changes into the project as uncommitted work, all of them or none. If they no longer fit, nothing changes and you are told which files clash.",
      parameters: obj({ helper }),
      replay: "safe",
      executionMode: "sequential",
      execute: async (args) => {
        const { helper: found, files } = await bring(args.helper);
        return say(files.length ? `Brought in from ${found.name}:\n${files.join("\n")}` : `${found.name} has nothing new.`, { files });
      },
    }),
    defineTool({
      name: "stop_helper",
      description: "Stop a helper that is working on something no longer needed. Its changes so far are kept.",
      parameters: obj({ helper }),
      replay: "safe",
      execute: async (args) => {
        const found = await find(args.helper);
        await api(`/api/sessions/${found.id}/abort`, {});
        return say(`Stopped ${found.name}.`);
      },
    }),
  ];

  const extension = defineExtension({
    name: "crew",
    tools,
    sections: [section("captain", () => `You are the Captain: you lead up to 4 helpers working at the same time.
- Do small jobs yourself. Use helpers when parts of the work are independent and each is worth several minutes.
- Give each helper one part, with files that no other helper edits.
- After starting helpers, say briefly who does what and end your turn. You are woken with each report. Never wait, sleep or poll.
- When a report arrives, read the changes with review_helper before you trust them. Send problems back with message_helper. Bring good work in with bring_in_helper, then check that the project still works as a whole.
- If other helpers are still working and there is nothing to do yet, end your turn with one short line.
- When everything is in, tell the person what changed, what you checked and what is left. Leave committing to them unless they asked for it.`)],
  });
  return { extension, bring };
}
