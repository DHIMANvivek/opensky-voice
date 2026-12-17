const test = require("node:test");
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const { BarHome, barPlace, placeOf, spot } = require("../app/bar-home");

const wide = { id: 0, name: "WIDE", x: 1000, y: 0, width: 1536, height: 864 };
const small = { id: 1, name: "SMALL", x: 0, y: 0, width: 1000, height: 600 };
small.area = { x: 0, y: 0, width: 970, height: 600 };

// A desktop with two displays, where the bar is larger on the small one.
function desktop(options = {}) {
  const state = {
    pointer: { x: 0, y: 0 },
    win: {
      address: "0x1",
      x: 1480,
      y: 40,
      width: 576,
      height: 99,
      monitor: 0,
    },
    moves: [],
    rules: [],
    saved: [],
  };
  const driver = {
    cursor: async () => ({ ...state.pointer }),
    monitors: async () => [small, wide],
    window: async () => state.win && { ...state.win },
    moveWindow: async (_, at) => {
      await delay(1);
      state.moves.push(at);
      Object.assign(state.win, at);
    },
    sendWindow: async (_, name) => {
      state.moves.push(name);
      const monitor = name === "SMALL" ? small : wide;
      const width = name === "SMALL" ? 720 : 576;
      Object.assign(state.win, { monitor: monitor.id, width, height: 124 });
    },
    placeWindow: async (_, place) => state.rules.push(place),
  };
  const home = new BarHome({
    driver,
    title: "Opensky",
    save: (place) => state.saved.push(place),
    delay: async () => {},
    ...options,
  });
  return { state, home };
}
async function drag({ state, home }, from, ...path) {
  state.pointer = from;
  await home.start();
  for (const point of path) {
    state.pointer = point;
    home.move();
    await home.drag?.running;
  }
  await home.end();
}

test("the bar follows the pointer and its place is saved once", async () => {
  const it = desktop();
  await drag(it, { x: 1500, y: 90 }, { x: 1450, y: 200 }, { x: 1400, y: 390 });
  assert.deepEqual([it.state.win.x, it.state.win.y], [1380, 340]);
  assert.deepEqual(it.state.saved, [{ x: 0.4349, y: 0.3935 }]);
  assert.deepEqual(it.state.rules, it.state.saved);
  assert.equal(it.home.drag, null);
});

test("sliding a panel that fills the display sideways keeps the bar's height", async () => {
  const it = desktop({ place: { x: 0.5, y: 0.25 } });
  Object.assign(it.state.win, { x: 1384, y: 0, width: 768, height: 864 });
  await drag(it, { x: 1400, y: 20 }, { x: 1300, y: 90 });
  assert.deepEqual(it.state.saved, [{ x: 0.4349, y: 0.25 }]);
});

test("a click, or a press that slips, leaves the bar alone", async () => {
  const it = desktop();
  await drag(it, { x: 1500, y: 90 }, { x: 1502, y: 91 });
  assert.deepEqual([it.state.moves, it.state.saved], [[], []]);
});

test("the bar can't be dragged off the display or under a panel", async () => {
  const it = desktop();
  await drag(it, { x: 1500, y: 90 }, { x: 2530, y: 860 });
  assert.deepEqual([it.state.win.x, it.state.win.y], [1960, 765]);
  await drag(it, { x: 2000, y: 800 }, { x: 990, y: 5 });
  assert.deepEqual(it.state.moves.slice(-2), ["SMALL", { x: 250, y: 0 }]);
  assert.equal(it.state.win.x + it.state.win.width, 970);
});

test("fast movement skips to the latest position instead of queueing", async () => {
  const it = desktop();
  it.state.pointer = { x: 1500, y: 90 };
  await it.home.start();
  for (let i = 1; i <= 100; i++) {
    it.state.pointer = { x: 1500 + i, y: 90 + i };
    it.home.move();
  }
  await it.home.end();
  assert.deepEqual([it.state.win.x, it.state.win.y], [1580, 140]);
  assert(it.state.moves.length <= 2, String(it.state.moves.length));
});

test("the same place fits a display with another size", () => {
  const win = { width: 576, height: 99 };
  const place = placeOf({ ...win, x: 1960, y: 765 }, wide);
  assert.deepEqual(spot(place, wide, win), { x: 1960, y: 765 });
  const big = { width: 720, height: 124 };
  assert.deepEqual(spot(place, small, big), { x: 280, y: 476 });
  const settings = { width: 1200, height: 900 };
  assert.deepEqual(spot(place, small, settings), { x: 0, y: 0 });
});

test("moving the bar with Hyprland's own shortcut is remembered too", async () => {
  const it = desktop();
  Object.assign(it.state.win, { x: 1000, y: 300 });
  it.home.moved();
  await delay(420);
  assert.deepEqual(it.state.saved, [{ x: 0.1875, y: 0.3472 }]);
});

test("opening and resizing the bar is not a move", async () => {
  const it = desktop();
  it.home.quiet();
  Object.assign(it.state.win, { x: 1200, y: 0 });
  it.home.moved();
  it.home.quietUntil = 0;
  it.home.moved();
  it.home.quiet();
  await delay(420);
  assert.deepEqual(it.state.saved, []);
});

test("after opening, the bar returns to its place if Hyprland dropped the rule", async () => {
  const place = { x: 0.25, y: 0.5 };
  const it = desktop({ place });
  await it.home.settle();
  assert.deepEqual(it.state.rules, [place]);
  assert.deepEqual(it.state.moves, [{ x: 1096, y: 432 }]);
  await it.home.settle();
  assert.equal(it.state.moves.length, 1, "already in place");
  const hidden = desktop({ place });
  await hidden.home.settle(() => false);
  assert.deepEqual(hidden.state.moves, []);
  const untouched = desktop();
  await untouched.home.settle();
  assert.deepEqual(
    [untouched.state.rules, untouched.state.moves],
    [[null], []],
    "without a saved place, the person's own rule decides",
  );
});

test("a broken saved place is ignored", () => {
  for (const bad of [
    null,
    undefined,
    "left",
    {},
    { x: 1 },
    { x: 2, y: 0 },
    { x: NaN, y: 0 },
    { x: "0.5", y: 0 },
  ])
    assert.equal(barPlace(bad), null);
  assert.deepEqual(barPlace({ x: 0.5, y: 0, z: 1 }), { x: 0.5, y: 0 });
});
test("resting and open bars share their right edge, also on a scaled display", () => {
  const monitor = { x: 3456, y: 0, width: 1536, height: 864 };
  const open = { x: 3824, y: 711, width: 640, height: 122 };
  const place = placeOf(open, monitor, 1.6);
  const rest = { ...open, width: 160, height: 96 };
  const at = spot(place, monitor, rest, 1.6);
  assert(Math.abs(at.x + 160 - (open.x + 640)) <= 1);
  const back = spot(
    placeOf({ ...rest, ...at }, monitor, 1.6),
    monitor,
    open,
    1.6,
  );
  assert(Math.abs(back.x - open.x) <= 1);
});
