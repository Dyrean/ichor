import assert from "node:assert/strict";
import { test } from "node:test";
import { conversationTimeline, conversationTurns, excerpt } from "../web/timeline.js";

test("turns pair prompts with the latest answer and skip private or operational details", () => {
  const parts = [
    { reply: "Welcome" }, { key: "a", prompt: "Fix startup" }, { reply: "Looking into it" },
    { step: true, body: "tool output" }, { step: true, body: "thinking" }, { reply: "Fixed startup" },
    { key: "b", prompt: "Review" }, { key: "c", prompt: "Attached image" },
  ];
  assert.deepEqual(conversationTurns(parts), [
    { key: "a", prompt: "Fix startup", reply: "Fixed startup" },
    { key: "b", prompt: "Review", reply: "" },
    { key: "c", prompt: "Attached image", reply: "" },
  ]);
  assert.equal(excerpt("## Title\n\n- **See** [details](https://example.com)"), "Title See details");
});

test("timeline tracks scrolling, updates previews in place and resets on thread change", (t) => {
  const frames = [];
  let reduced = false, destination;
  const events = {};
  const buttons = [];
  const rail = {
    children: buttons, clientHeight: 100, scrollTop: 0,
    append: (b) => buttons.push(b), replaceChildren: () => buttons.splice(0),
    addEventListener() {}, contains: (b) => buttons.includes(b),
    querySelector: () => buttons.find((b) => b.tabIndex === 0),
  };
  const scroll = {
    scrollTo(options) { this.scrollTop = options.top; this.behavior = options.behavior; },
    scrollTop: 0, scrollHeight: 10000, clientHeight: 500,
    addEventListener: (name, fn) => { events[name] = fn; },
    getBoundingClientRect: () => ({ top: 50 }),
  };
  const preview = { id: "preview", style: {}, offsetHeight: 80, firstElementChild: {}, lastElementChild: {} };
  const doc = { createElement: () => ({
    dataset: {}, offsetTop: buttons.length * 10, offsetHeight: 10,
    setAttribute(name, value) { this[name] = value; }, removeAttribute(name) { delete this[name]; },
    focus() { doc.activeElement = this; this.onfocus(); },
    getBoundingClientRect() { return { top: 240 + this.offsetTop - rail.scrollTop, height: 10 }; },
  }) };
  for (const [key, value] of Object.entries({
    matchMedia: () => ({ matches: reduced }),
    document: doc, ResizeObserver: class { observe() {} }, requestAnimationFrame: (fn) => frames.push(fn),
  })) {
    const old = globalThis[key];
    globalThis[key] = value;
    t.after(() => { if (old === undefined) delete globalThis[key]; else globalThis[key] = old; });
  }
  const draw = conversationTimeline(scroll, scroll, rail, preview, (top) => { destination = top; });
  const parts = Array.from({ length: 20 }, (_, i) => ({ key: String(i), prompt: "Question " + i }));
  const nodes = new Map(parts.map(({ key }, i) => [key, { node: {
    getBoundingClientRect: () => ({ top: 50 + i * 500 - scroll.scrollTop }),
  } }]));
  draw("a", parts, nodes);
  frames.shift()();
  assert.equal(buttons[0]["aria-current"], "location");
  const last = buttons.at(-1);
  rail.onkeydown({ target: buttons[0], key: "End", preventDefault() {}, stopPropagation() {} });
  assert.equal(doc.activeElement, last);
  assert.equal(preview.firstElementChild.textContent, "Question 19");
  draw("a", [...parts, { reply: "Streaming" }], nodes);
  assert.equal(buttons.at(-1), last);
  assert.equal(preview.lastElementChild.textContent, "Streaming");
  last.onclick();
  assert.equal(scroll.scrollTop, 9468);
  assert.equal(destination, 9468);
  assert.equal(scroll.behavior, "smooth");
  events.scroll();
  frames.shift()();
  assert.equal(last["aria-current"], "location");
  reduced = true;
  buttons[0].onclick();
  assert.equal(scroll.scrollTop, 0);
  assert.equal(scroll.behavior, "instant");
  draw("b", parts.slice(0, 1), nodes);
  assert(rail.hidden && preview.hidden);
  assert.equal(buttons.length, 0);
});
