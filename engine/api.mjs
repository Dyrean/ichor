/** Asks the Bloodroam server that started this engine. */
export async function api(path, body, method = body ? "POST" : "GET") {
  const res = await fetch(`${process.env.BLOODROAM_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.BLOODROAM_TOKEN}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => undefined);
  if (!res.ok) throw Object.assign(new Error(data?.message?.replace(/^[a-z ]+: /, "") ?? `Bloodroam answered ${res.status}`), { status: res.status });
  return data;
}
