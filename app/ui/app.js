const $ = (id) => document.getElementById(id);
// The app puts `KEY` before this: only messages that carry it count.
const waiting = new Map();
let asked = 0;
const call = (name, args) => new Promise((ok, no) => {
  waiting.set(++asked, { ok, no });
  window.webkit.messageHandlers.bloodroam.postMessage(JSON.stringify({ key: KEY, id: asked, name, ...args }));
});
window.bloodroamAnswer = (id, ok, value) => { const w = waiting.get(id); waiting.delete(id); if (w) ok ? w.ok(value) : w.no(value); };

function say(text) {
  $("trouble").textContent = text;
  $("trouble").hidden = !text;
}
/** Runs something that may take a moment, and says what went wrong. */
async function attempt(button, fn) {
  say("");
  for (const b of document.querySelectorAll("button")) b.disabled = true;
  const label = button.textContent;
  if (button.className !== "no") button.textContent = `${label}…`;
  try { await fn(); } catch (err) { say(String(err)); }
  button.textContent = label;
  for (const b of document.querySelectorAll("button")) b.disabled = false;
}
async function refresh() {
  const s = await call("state");
  if (s.trouble) say(s.trouble);
  $("known").hidden = !s.servers.length;
  $("servers").replaceChildren(...s.servers.map((address) => {
    const li = document.createElement("li");
    const isLocal = address === s.here;
    const go = Object.assign(document.createElement("button"), { className: "go" });
    const dot = Object.assign(document.createElement("i"), { className: isLocal ? "dot local" : "dot" });
    const label = Object.assign(document.createElement("span"), { textContent: isLocal ? "This computer" : address.replace(/^https:\/\//, "") });
    go.append(dot, label);
    const local = isLocal && s.folder;
    go.onclick = () => attempt(go, () => (local ? call("start_here", { folder: s.folder }) : call("open_server", { address })));
    const no = Object.assign(document.createElement("button"), { className: "no", textContent: "Remove", ariaLabel: `Remove ${address}` });
    no.onclick = () => attempt(no, async () => { await call("forget_server", { address }); await refresh(); });
    const mine = document.createElement("label");
    mine.title = "Your messages there run on this computer's Pi login. It never leaves this computer.";
    const on = Object.assign(document.createElement("input"), { type: "checkbox", checked: s.lending.includes(address) });
    on.onchange = () => call("set_lending", { address, on: on.checked }).catch((err) => say(String(err)));
    mine.append(on, "My models");
    li.append(go, ...(isLocal ? [] : [mine]), no);
    return li;
  }));
  $("folder").value ||= s.folder;
  $("keep").checked = s.keep_running;
}
window.refresh = refresh;
$("connect").onsubmit = (e) => { e.preventDefault(); attempt(e.submitter ?? e.target.querySelector("button"), () => call("open_server", { address: $("address").value })); };
$("here").onsubmit = (e) => { e.preventDefault(); attempt(e.submitter ?? e.target.querySelector("button"), () => call("start_here", { folder: $("folder").value })); };
$("keep").onchange = () => call("keep_running", { on: $("keep").checked }).catch((err) => say(String(err)));
refresh();
