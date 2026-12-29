import "@excalidraw/excalidraw/index.css";
import "./panel.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { CaptureUpdateAction, Excalidraw, exportToBlob, MainMenu, restoreElements } from "@excalidraw/excalidraw";
import { expand, merge, parseBoard, toText } from "./board.mjs";

window.EXCALIDRAW_ASSET_PATH = "https://localhost/"; // every font is in this page already
const { docs } = ichor;
const SAVE_AFTER = 600;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (elements) => elements.filter((e) => !e.isDeleted);
const complete = (stored) => restoreElements(expand(stored), null, { refreshDimensions: true, repairBindings: true });

async function pictureOf(elements, max = 1400) {
  if (!elements.length) return "";
  const blob = await exportToBlob({ elements, files: null, appState: { exportBackground: true, viewBackgroundColor: "#ffffff" }, mimeType: "image/png", maxWidthOrHeight: max, exportPadding: 20 });
  return new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result.split(",")[1]); r.readAsDataURL(blob); });
}

/** Keeps one open board and the stored document the same, in both directions. */
class Link {
  constructor(api, name, onTrouble) { Object.assign(this, { api, name, onTrouble, version: 0, base: [], text: "", work: Promise.resolve(), timer: 0, closed: false }); }
  /** One thing at a time, so a save never crosses a change that arrives. */
  queue(fn) {
    this.work = this.work.then(async () => { if (!this.closed) { await fn(); this.onTrouble(""); } }).catch((err) => this.onTrouble(err.message));
    return this.work;
  }
  scene() { return this.api.getSceneElements(); }
  busy() { const s = this.api.getAppState(); return s.cursorButton === "down" || s.newElement || s.editingTextElement || s.selectedElementsAreBeingDragged || s.resizingElement; }
  settle() { this.text = toText(this.scene()); this.base = parseBoard(this.text); }
  open() {
    return this.queue(async () => {
      const doc = await docs.read(this.name);
      this.version = doc.version;
      this.api.updateScene({ elements: complete(parseBoard(doc.text)), captureUpdate: CaptureUpdateAction.NEVER });
      this.settle();
      this.api.scrollToContent(this.scene(), { fitToViewport: true, viewportZoomFactor: 0.85, maxZoom: 1 });
    });
  }
  changed() { clearTimeout(this.timer); this.timer = setTimeout(() => this.queue(() => this.save()), SAVE_AFTER); }
  async save() {
    for (let tries = 0; tries < 5; tries++) {
      const elements = this.scene();
      const text = toText(elements);
      if (text === this.text) return;
      const picture = await pictureOf(elements).catch(() => "");
      const version = await docs.write(this.name, text, { version: this.version, picture }).catch((err) => { if (err.message.includes("changed meanwhile")) return 0; throw err; });
      if (version) { this.version = version; this.text = text; this.base = parseBoard(text); return; }
      await this.pull();
    }
  }
  /** Takes in what someone else changed, and keeps what was drawn here since. */
  async pull() {
    while (this.busy() && !this.closed) await pause(200);
    const doc = await docs.read(this.name);
    if (doc.version === this.version) return;
    const mineNow = this.scene();
    const theirs = parseBoard(toText(complete(parseBoard(doc.text))));
    const mine = parseBoard(toText(mineNow));
    const merged = merge(this.base, mine, theirs);
    const [here, known] = [new Map(mineNow.map((e) => [e.id, e])), new Map(mine.map((e) => [e.id, JSON.stringify(e)]))];
    const next = complete(merged).map((e, n) => (known.get(e.id) === JSON.stringify(merged[n]) ? here.get(e.id) : { ...e, version: (here.get(e.id)?.version ?? 0) + 1 }));
    this.version = doc.version;
    this.api.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    this.base = theirs;
    this.text = toText(complete(theirs));
    if (toText(this.scene()) !== this.text) this.changed();
  }
  arrived(version) { if (version > this.version) this.queue(() => (version > this.version ? this.pull() : undefined)); }
  close() { clearTimeout(this.timer); const last = this.queue(() => this.save()); last.finally(() => { this.closed = true; }); return last; }
}

function Boards() {
  const [agent, setAgent] = useState(ichor.agent);
  const [names, setNames] = useState(null);
  const [name, setName] = useState("");
  const [naming, setNaming] = useState(false);
  const [sure, setSure] = useState(false);
  const [trouble, setTrouble] = useState("");
  const [api, setApi] = useState(null);
  const link = useRef(null);
  const canWrite = ichor.canWrite;

  const refresh = useCallback(async (want) => {
    const found = (await docs.list()).map((d) => d.name);
    setNames(found);
    setName((now) => (want && found.includes(want) ? want : found.includes(now) ? now : found.at(-1) ?? ""));
  }, []);
  useEffect(() => ichor.onAgent(setAgent), []);
  useEffect(() => { refresh().catch((err) => setTrouble(err.message)); }, [refresh]);
  useEffect(() => docs.onChange(({ name: which, version }) => {
    if (link.current?.name === which && version) link.current.arrived(version);
    // A board the agent just made is what the person wants to see.
    else refresh(version === 1 ? which : undefined).catch((err) => setTrouble(err.message));
  }), [refresh]);
  useEffect(() => {
    if (!api || !name) return undefined;
    const mine = new Link(api, name, setTrouble);
    link.current = mine;
    mine.open();
    return () => { mine.close(); if (link.current === mine) link.current = null; };
  }, [api, name]);
  useEffect(() => { if (!sure) return undefined; const t = setTimeout(() => setSure(false), 3000); return () => clearTimeout(t); }, [sure]);

  const act = (fn) => async () => { try { await fn(); } catch (err) { setTrouble(err.message); } };
  const create = async (called) => {
    setNaming(false);
    const clean = called.trim();
    if (!clean) return;
    await docs.write(clean, toText([]), { version: 0 });
    await refresh(clean);
  };
  const fresh = () => { let n = 1; while (names.includes(`Board ${n}`)) n++; return `Board ${n}`; };
  if (!names) return trouble ? <p className="empty">{trouble}</p> : null;
  return (
    <>
      <div className="boards">
        {names.map((n) => <button key={n} aria-pressed={n === name} onClick={() => setName(n)}>{n}</button>)}
        {canWrite && (naming
          ? <input autoFocus defaultValue={fresh()} aria-label="Name of the new board" maxLength={60} onFocus={(e) => e.target.select()} onBlur={(e) => act(() => create(e.target.value))()} onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.target.value = ""; e.target.blur(); } }} />
          : <button onClick={() => setNaming(true)} aria-label="New board" title="New board">+</button>)}
        <i />
        {trouble && <span className="no" title={trouble}>{trouble.slice(0, 60)}</span>}
        {name && canWrite && <>
          <button title="Put a picture of this board in your next message" onClick={act(async () => { await link.current.queue(() => link.current.save()); const picture = await pictureOf(alive(link.current.scene())); if (!picture) throw new Error("The board is empty."); await ichor.attach(`data:image/png;base64,${picture}`, `Look at the board "${name}". `); })}>Ask {agent}</button>
          <button title="Save as a file in the project" onClick={act(() => ichor.saveToProject(`${name.replace(/[^\p{L}\p{N} _-]/gu, "")}.excalidraw`, JSON.stringify({ type: "excalidraw", version: 2, source: "ichor", elements: alive(link.current.scene()), appState: { viewBackgroundColor: "#ffffff" }, files: {} }, null, 2)))}>Save to project</button>
          <button onClick={act(async () => { if (!sure) return setSure(true); setSure(false); link.current.closed = true; await docs.remove(name); await refresh(); })}>{sure ? "Sure?" : "Delete"}</button>
        </>}
      </div>
      {name ? (
        <div className="canvas">
          <Excalidraw key={name} excalidrawAPI={setApi} theme={ichor.theme} viewModeEnabled={!canWrite} onChange={() => link.current?.version && canWrite && link.current.changed()}
            UIOptions={{ tools: { image: false }, canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false, toggleTheme: false } }}>
            <MainMenu><MainMenu.DefaultItems.ClearCanvas /><MainMenu.DefaultItems.ChangeCanvasBackground /><MainMenu.DefaultItems.Help /></MainMenu>
          </Excalidraw>
        </div>
      ) : <div className="empty">Sketch something here and {agent} can see it. Ask {agent} for a diagram and it draws it here.{canWrite && <><br /><button onClick={act(() => create(fresh()))}>New board</button></>}</div>}
    </>
  );
}
createRoot(document.getElementById("root")).render(<Boards />);
