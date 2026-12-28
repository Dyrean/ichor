import assert from "node:assert/strict";
import { test } from "node:test";
import { expand, merge, parseBoard, toText } from "../tools/excalidraw/board.mjs";

const plan = '{"elements":[{"id":"a","type":"rectangle","x":0,"y":0,"width":100,"height":50,"label":"A"},{"id":"b","type":"ellipse","x":0,"y":200,"width":100,"height":50},{"id":"go","type":"arrow","start":"a","end":"b"}]}';

test("labels and ties are worked out", () => {
  const all = expand(parseBoard(plan));
  const [a, label, b, go] = all;
  assert.equal(label.containerId, "a");
  assert.deepEqual(a.boundElements.map((x) => x.id).sort(), ["a-label", "go"]);
  assert.equal(go.endBinding.elementId, "b");
  // It runs straight down from under A to above B, touching neither.
  assert.equal(Math.round(go.x), 50);
  assert.ok(go.y > a.y + a.height && go.y + go.points[1][1] < b.y);
});

test("a board survives being saved and opened, and stays short", () => {
  const all = expand(parseBoard(plan));
  const text = toText(all);
  assert.equal(toText(expand(parseBoard(text))), text);
  assert.ok(!/seed|version|roughness/.test(text));
  assert.equal(text.split("\n").length, all.length + 2); // one line each
});

test("changes of two writers both survive", () => {
  const base = [{ id: "a", x: 1 }, { id: "b", x: 1 }, { id: "c", x: 1 }];
  const mine = [{ id: "a", x: 2 }, { id: "b", x: 1 }, { id: "c", x: 1 }, { id: "m" }];
  const theirs = [{ id: "a", x: 1 }, { id: "b", x: 3 }, { id: "t" }];
  assert.deepEqual(merge(base, mine, theirs), [{ id: "a", x: 2 }, { id: "b", x: 3 }, { id: "t" }, { id: "m" }]);
  // Removed by me, untouched by them.
  assert.deepEqual(merge(base, [base[0]], base), [base[0]]);
});

test("says what is wrong with a broken board", () => {
  assert.throws(() => parseBoard("{"), /isn't valid JSON/);
  assert.throws(() => parseBoard("{}"), /no list/);
  assert.equal(parseBoard('{"elements":[{"type":"text","id":"a"},{"type":"text","id":"a"},null]}').length, 2);
});
