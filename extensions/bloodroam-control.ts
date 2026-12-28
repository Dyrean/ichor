/**
 * Bloodroam Control Extension for Pi
 *
 * Loaded automatically by `bloodroam` via `pi --extension extensions/bloodroam-control.ts`.
 * Gives the underlying Pi coding agent live self-extension tools over Bloodroam's
 * Chord object store, plugin registry, and multiplayer invite system.
 */

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";
import { StringEnum } from "@mariozechner/pi-ai";

const BASE_URL = process.env.BLOODROAM_URL ?? "http://127.0.0.1:7777";
const TOKEN = process.env.BLOODROAM_TOKEN ?? "";

async function roamApi(path: string, init: RequestInit = {}): Promise<unknown> {
	const headers: Record<string, string> = {
		Authorization: `Bearer ${TOKEN}`,
		"Content-Type": "application/json",
		...(init.headers as Record<string, string> | undefined),
	};
	const res = await fetch(`${BASE_URL}${path}`, { ...init, headers });
	const text = await res.text();
	let data: unknown = text;
	try {
		data = text ? JSON.parse(text) : null;
	} catch {}
	if (!res.ok) {
		throw new Error(`Bloodroam API ${res.status}: ${typeof data === "string" ? data : JSON.stringify(data)}`);
	}
	return data;
}

export default function (pi: ExtensionAPI) {
	if (!TOKEN) return;

	pi.registerTool({
		name: "bloodroam_plugin_list",
		label: "List Bloodroam Plugins",
		description: "List all installed live plugins in the current Bloodroam workspace.",
		parameters: Type.Object({}),
		async execute() {
			const data = await roamApi("/api/plugins");
			return {
				content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
				details: {},
			};
		},
	});

	pi.registerTool({
		name: "bloodroam_plugin_install",
		label: "Install Bloodroam Plugin",
		description: [
			"Create or update a live workspace plugin in Bloodroam (appears immediately for all connected users).",
			"The html_view runs in a sandboxed iframe without network. It keeps shared data through the async globals bloodroam.list(kind), bloodroam.save({id?, kind, title, data}), bloodroam.remove(id) and bloodroam.onChange(fn).",
		].join("\n"),
		parameters: Type.Object({
			id: Type.String({ description: "Short slug ID, e.g. 'plants' or 'sprint-board'" }),
			title: Type.String({ description: "Display title in the sidebar" }),
			description: Type.Optional(Type.String({ description: "Short description of the plugin" })),
			html_view: Type.String({ description: "HTML/CSS/JS snippet rendered in the plugin stage" }),
		}),
		async execute(_id, params) {
			const data = await roamApi("/api/plugins", {
				method: "POST",
				body: JSON.stringify({
					id: params.id,
					title: params.title,
					description: params.description ?? "",
					html_view: params.html_view,
				}),
			});
			return {
				content: [{ type: "text" as const, text: `Installed live plugin '${params.id}': ${JSON.stringify(data)}` }],
				details: { pluginId: params.id },
			};
		},
	});

	pi.registerTool({
		name: "bloodroam_object_list",
		label: "List Chord Objects",
		description: "List shared Chord objects in the current Bloodroam workspace, optionally filtered by kind.",
		parameters: Type.Object({
			kind: Type.Optional(Type.String({ description: "Optional kind filter, e.g. 'kanban', 'note', 'plant'" })),
		}),
		async execute(_id, params) {
			const q = params.kind ? `?kind=${encodeURIComponent(params.kind)}` : "";
			const data = await roamApi(`/api/objects${q}`);
			return {
				content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
				details: {},
			};
		},
	});

	pi.registerTool({
		name: "bloodroam_object_upsert",
		label: "Upsert Chord Object",
		description: "Create or update a shared Chord JSON object in the Bloodroam workspace.",
		parameters: Type.Object({
			id: Type.Optional(Type.String({ description: "Existing object ID to update, or omit to create a new one" })),
			kind: Type.String({ description: "Object kind, e.g. 'kanban', 'note', 'plant'" }),
			title: Type.String({ description: "Short human-readable title" }),
			data_json: Type.Optional(Type.String({ description: "JSON string payload, default '{}'" })),
		}),
		async execute(_id, params) {
			const data = await roamApi("/api/objects", {
				method: "POST",
				body: JSON.stringify({
					id: params.id ?? "",
					kind: params.kind,
					title: params.title,
					data_json: params.data_json ?? "{}",
				}),
			});
			return {
				content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
				details: {},
			};
		},
	});

	pi.registerTool({
		name: "bloodroam_object_delete",
		label: "Delete Chord Object",
		description: "Delete a shared Chord object by ID.",
		parameters: Type.Object({
			id: Type.String({ description: "Chord object ID to delete" }),
		}),
		async execute(_id, params) {
			await roamApi(`/api/objects/${encodeURIComponent(params.id)}`, { method: "DELETE" });
			return {
				content: [{ type: "text" as const, text: `Deleted Chord object ${params.id}` }],
				details: { id: params.id },
			};
		},
	});

	pi.registerTool({
		name: "bloodroam_invite_create",
		label: "Create Bloodroam Invite",
		description: "Create a multiplayer invite token for a new participant (requires owner role).",
		parameters: Type.Object({
			name: Type.String({ description: "Participant display name" }),
			role: StringEnum(["owner", "editor", "viewer"] as const, {
				description: "Role-based access level",
			}),
		}),
		async execute(_id, params) {
			const data = await roamApi("/api/invites", {
				method: "POST",
				body: JSON.stringify({ name: params.name, role: params.role }),
			});
			return {
				content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
				details: {},
			};
		},
	});
}
