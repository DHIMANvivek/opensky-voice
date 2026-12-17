const test = require("node:test");
const assert = require("node:assert/strict");
const { compact, BarBounds } = require("../app/bar-bounds");

const area = { x: -1440, y: 30, width: 1440, height: 850 };

test("the command bar is compact, settings expand around the same center", () => {
  const bar = new BarBounds();
  const initial = bar.place(area, null, 0);
  assert.deepEqual(initial, { x: -900, y: 42, width: 360, height: 62 });
  const settings = bar.place(area, initial, 622, true);
  assert.deepEqual(settings, { x: -960, y: 42, width: 480, height: 622 });
  assert.deepEqual(bar.place(area, settings, 61.5), initial);
});

test("a reply or settings near a display edge never loses the dragged position", () => {
  const bar = new BarBounds();
  const dragged = { x: -360, y: 818, ...compact };
  const answer = bar.place(area, dragged, 211);
  assert.equal(answer.y, 669);
  const settings = bar.place(area, answer, 622, true);
  assert.deepEqual(settings, { x: -480, y: 258, width: 480, height: 622 });
  assert.deepEqual(bar.place(area, settings, compact.height), dragged);
});

test("dragging Settings to another screen updates the anchor", () => {
  const bar = new BarBounds();
  const settings = bar.place(area, null, 590, true);
  const other = { x: 0, y: -900, width: 1600, height: 900 };
  const moved = { ...settings, x: 300, y: -777 };
  assert.deepEqual(bar.place(other, moved, 62), {
    x: 360,
    y: -777,
    ...compact,
  });
});

test("clamp to usable space on a small display", () => {
  const small = { x: 0, y: 22, width: 350, height: 514 };
  assert.deepEqual(new BarBounds().place(small, null, 800, true), small);
});

test("a position rounded by display scaling is not a drag", () => {
  const bar = new BarBounds();
  const dragged = { x: -360, y: 818, ...compact };
  const answer = bar.place(area, dragged, 211);
  const rounded = { ...answer, x: answer.x + 1, y: answer.y - 1 };
  assert.deepEqual(bar.place(area, rounded, compact.height), dragged);
});

test("at rest only the right end is left, and opening puts it back", () => {
  const bar = new BarBounds();
  const open = bar.place(area, null, 0);
  const rest = bar.place(area, open, 40, "small");
  assert.deepEqual(rest, { x: -640, y: 42, width: 100, height: 48 });
  assert.equal(rest.x + rest.width, open.x + open.width);
  assert.deepEqual(bar.place(area, rest, 62), open);
  const dragged = { ...rest, x: -1440, y: 500 };
  assert.equal(bar.place(area, dragged, 62).x, -1440);
  assert.deepEqual(
    bar.place(area, { ...dragged, ...compact }, 40, "small"),
    dragged,
  );
});
