const test = require("node:test");
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const { Visibility, watchActiveWindow } = require("../app/visibility");

function fakeWindow() {
  let destroyed = false;
  let visible = true;
  let focused = false;
  const assertAlive = () => {
    if (destroyed) throw new TypeError("Object has been destroyed");
  };
  return {
    isDestroyed: () => destroyed,
    isVisible: () => {
      assertAlive();
      return visible;
    },
    isFocused: () => {
      assertAlive();
      return focused;
    },
    getBounds: () => {
      assertAlive();
      return { x: 0, y: 0, width: 480, height: 94 };
    },
    hide: () => {
      assertAlive();
      visible = false;
    },
    showInactive: () => {
      assertAlive();
      visible = true;
    },
    setFocused: (value) => {
      focused = value;
    },
    destroy: () => {
      destroyed = true;
    },
  };
}

test("Visibility.park ignores a destroyed window instead of throwing", () => {
  const win = fakeWindow();
  const visibility = new Visibility(win);
  assert.equal(visibility.park(), true);
  visibility.restore();
  win.destroy();
  assert.equal(visibility.park(), false);
  assert.doesNotThrow(() => visibility.restore());
});

test("watchActiveWindow polls unfocused live windows and stops safely on destroy or stop()", async () => {
  const win = fakeWindow();
  let reads = 0;
  const stop = watchActiveWindow(
    win,
    () => {
      reads++;
    },
    10,
  );
  await delay(35);
  assert.ok(reads >= 1);

  win.setFocused(true);
  const whileFocused = reads;
  await delay(30);
  assert.equal(reads, whileFocused);

  win.setFocused(false);
  win.destroy();
  await delay(30);
  assert.equal(reads, whileFocused);
  stop();
});

test("watchActiveWindow cleanup stops polling immediately", async () => {
  const win = fakeWindow();
  let reads = 0;
  const stop = watchActiveWindow(
    win,
    () => {
      reads++;
    },
    10,
  );
  stop();
  await delay(30);
  assert.equal(reads, 0);
});

test("focus that Hyprland gives a restored bar goes back, but a person keeps theirs", async () => {
  const { EventEmitter } = require("node:events");
  const { Visibility } = require("../app/visibility");
  const win = Object.assign(new EventEmitter(), {
    visible: true,
    isDestroyed: () => false,
    isFocused: () => false,
    isVisible: () => win.visible,
    hide: () => (win.visible = false),
    showInactive: () => (win.visible = true),
  });
  let released = 0;
  const bar = new Visibility(win, () => released++);
  bar.park();
  bar.restore();
  win.emit("focus");
  assert.equal(released, 1);
  win.emit("focus");
  assert.equal(released, 1);
  bar.park();
  bar.restore();
  bar.keep();
  win.emit("focus");
  assert.equal(released, 1);
  assert.equal(win.listenerCount("focus"), 0);
  // Other platforms never watch for it.
  const other = new Visibility(win);
  other.park();
  other.restore();
  assert.equal(win.listenerCount("focus"), 0);
});
