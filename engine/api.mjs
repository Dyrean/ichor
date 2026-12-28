// Read once: `main.mjs` then takes the key out of the environment, which every command Pi runs would see.
const { BLOODROAM_URL: url, BLOODROAM_TOKEN: key } = process.env;

/** Asks the Bloodroam server that started this engine. */
export async function api(path, body, method = body ? "POST" : "GET") {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => undefined);
  if (!res.ok) throw Object.assign(new Error(data?.message?.replace(/^[a-z ]+: /, "") ?? `Bloodroam answered ${res.status}`), { status: res.status });
  return data;
}
