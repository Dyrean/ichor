const $ = (id) => document.getElementById(id);
// The app puts `KEY` before this: only messages that carry it count.
const waiting = new Map();
let asked = 0;
const call = (name, args) => new Promise((ok, no) => {
  waiting.set(++asked, { ok, no });
  window.webkit.messageHandlers.ichor.postMessage(JSON.stringify({ key: KEY, id: asked, name, ...args }));
});
window.ichorAnswer = (id, ok, value) => { const w = waiting.get(id); waiting.delete(id); if (w) ok ? w.ok(value) : w.no(value); };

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
let late, editingFolder = false;
/** Shows that Ichor starts, or what one can do here. */
function starting(on) {
  document.body.classList.toggle("starting", on);
  clearTimeout(late);
  document.body.classList.add("ready");
  $("starting").textContent = "";
  if (!on) return;
  $("starting").textContent = "Starting Ichor…";
  late = setTimeout(() => { $("starting").textContent = "Still starting. This takes longer than usual."; }, 8000);
}
/** Asks for Ichor's folder, or only says which one it is. */
function askFolder(on) {
  $("where").hidden = !on;
  $("found").hidden = on;
  // A hidden field that must be filled in would keep the form from being sent without a word.
  $("folder").required = on;
}
async function refresh() {
  const s = await call("state");
  if (s.trouble) say(s.trouble);
  const others = s.servers.filter((address) => address !== s.here);
  $("known").hidden = !others.length;
  $("servers").replaceChildren(...others.map((address) => {
    const li = document.createElement("li");
    const go = Object.assign(document.createElement("button"), { className: "go" });
    go.append(Object.assign(document.createElement("span"), { textContent: address.replace(/^https:\/\//, "") }));
    go.onclick = () => attempt(go, () => call("open_server", { address }));
    const no = Object.assign(document.createElement("button"), { className: "no", textContent: "Remove", ariaLabel: `Remove ${address}` });
    no.onclick = () => attempt(no, async () => { await call("forget_server", { address }); await refresh(); });
    li.append(go, no);
    return li;
  }));
  const short = s.home && s.folder.startsWith(`${s.home}/`) ? `~${s.folder.slice(s.home.length)}` : s.folder;
  if (!editingFolder) $("folder").value = short;
  $("path").textContent = short;
  askFolder(editingFolder || !s.folder);
  $("keep").checked = s.keep_running;
  starting(s.starting);
}
window.refresh = refresh;
$("folder").oninput = () => { editingFolder = true; };
$("change").onclick = () => { editingFolder = true; askFolder(true); $("folder").select(); };
$("connect").onsubmit = (e) => { e.preventDefault(); attempt(e.submitter ?? e.target.querySelector("button"), () => call("open_server", { address: $("address").value })); };
$("here").onsubmit = async (e) => {
  e.preventDefault();
  say("");
  starting(true);
  // When it works, the page of Ichor takes the place of this one.
  try { await call("start_here", { folder: $("folder").value }); } catch (err) { starting(false); say(String(err)); }
};
$("keep").onchange = () => call("keep_running", { on: $("keep").checked }).catch((err) => say(String(err)));
refresh();
