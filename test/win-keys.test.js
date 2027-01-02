const test = require("node:test");
const assert = require("node:assert/strict");
const { watchTalk, talkKeyFor } = require("../app/win-keys");

const leftMouse = 0x01,
  control = 0x11,
  c = 0x43,
  gamepad = 0xc3,
  leftShift = 0xa0,
  leftControl = 0xa2,
  rightControl = 0xa3,
  rightAlt = 0xa5;

// A pretend keyboard that answers like GetAsyncKeyState.
function keyboard(key) {
  const held = new Set(),
    since = new Set();
  const api = {
    state: (code) => {
      const value = (held.has(code) ? -0x8000 : 0) | (since.has(code) ? 1 : 0);
      since.delete(code);
      return value;
    },
  };
  let tick = null;
  const timers = {
    setInterval: (fn) => ((tick = fn), {}),
    clearInterval: () => (tick = null),
  };
  const calls = [];
  const stop = watchTalk(
    {
      onKey: (down) => calls.push(down ? "down" : "up"),
      onTap: () => calls.push("tap"),
      onCancel: () => calls.push("cancel"),
    },
    { key, api, timers },
  );
  return {
    calls,
    stop,
    step: () => tick?.(),
    running: () => !!tick,
    press(...codes) {
      for (const code of codes) {
        held.add(code);
        since.add(code);
      }
      tick?.();
    },
    lift(...codes) {
      for (const code of codes) held.delete(code);
      tick?.();
    },
    // Pressed and released between two readings.
    flick: (code) => since.add(code),
  };
}

test("right Ctrl goes down and up, then counts as a tap", () => {
  const k = keyboard("right-control");
  k.press(control, rightControl);
  k.step();
  k.step();
  k.lift(control, rightControl);
  k.step();
  assert.deepEqual(k.calls, ["down", "up", "tap"]);
});

test("left Ctrl is left alone", () => {
  const k = keyboard("right-control");
  k.press(control, leftControl);
  k.press(c);
  k.lift(control, leftControl, c);
  assert.deepEqual(k.calls, []);
});

test("right Alt can be chosen, also where it is AltGr", () => {
  const alt = keyboard("right-alt");
  alt.press(0x12, rightAlt);
  alt.lift(0x12, rightAlt);
  assert.deepEqual(alt.calls, ["down", "up", "tap"]);
  const altGr = keyboard("right-alt");
  altGr.press(control, leftControl, 0x12, rightAlt);
  altGr.step();
  altGr.lift(control, leftControl, 0x12, rightAlt);
  assert.deepEqual(altGr.calls, ["down", "up", "tap"]);
  assert.equal(talkKeyFor("right-alt").name, "right Alt");
  assert.equal(talkKeyFor("right-option").name, "right Ctrl");
  assert.equal(talkKeyFor("constructor").name, "right Ctrl");
  assert.equal(talkKeyFor(undefined).name, "right Ctrl");
});

test("Ctrl + C and Ctrl + click are shortcuts, not speech", () => {
  for (const code of [c, leftMouse, leftShift]) {
    const k = keyboard("right-control");
    k.press(control, rightControl);
    k.step();
    k.press(code);
    k.lift(code);
    k.step();
    k.lift(control, rightControl);
    assert.deepEqual(k.calls, ["down", "cancel"], "code " + code);
  }
});

test("a key too quick for the timer still makes it a shortcut", () => {
  const k = keyboard("right-control");
  k.press(rightControl);
  k.flick(c);
  k.step();
  k.lift(rightControl);
  assert.deepEqual(k.calls, ["down", "cancel"]);
  // Also when the talk key came up in the same moment.
  const both = keyboard("right-control");
  both.press(rightControl);
  both.flick(c);
  both.lift(rightControl);
  assert.deepEqual(both.calls, ["down", "cancel"]);
});

test("starting with another modifier is ignored until the key comes up", () => {
  const k = keyboard("right-control");
  k.press(leftShift);
  k.press(rightControl);
  k.lift(leftShift);
  k.step();
  k.lift(rightControl);
  assert.deepEqual(k.calls, []);
  k.press(rightControl);
  k.lift(rightControl);
  assert.deepEqual(k.calls, ["down", "up", "tap"]);
});

test("a key typed or still held before the press doesn't matter", () => {
  const k = keyboard("right-control");
  k.flick(c);
  k.press(c);
  k.press(rightControl);
  k.step();
  k.lift(c);
  k.step();
  k.lift(rightControl);
  assert.deepEqual(k.calls, ["down", "up", "tap"]);
  // Pressing it again during the hold does.
  const again = keyboard("right-control");
  again.press(c);
  again.press(rightControl);
  again.lift(c);
  again.press(c);
  again.lift(c, rightControl);
  assert.deepEqual(again.calls, ["down", "cancel"]);
});

test("a gamepad button is not a key press", () => {
  const k = keyboard("right-control");
  k.press(rightControl);
  k.press(gamepad);
  k.lift(rightControl);
  assert.deepEqual(k.calls, ["down", "up", "tap"]);
});

test("stopping lets go of a held key and stops reading", () => {
  const k = keyboard("right-control");
  k.press(rightControl);
  k.stop();
  assert.deepEqual(k.calls, ["down", "up"]);
  assert.equal(k.running(), false);
});

test("a keyboard that can't be read stops the watcher once", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const calls = [];
  let tick = null;
  const stop = watchTalk(
    { onKey: (down) => calls.push(down) },
    {
      api: {
        state: () => {
          throw Error("not allowed");
        },
      },
      timers: {
        setInterval: (fn) => ((tick = fn), {}),
        clearInterval: () => (tick = null),
      },
    },
  );
  tick();
  assert.equal(tick, null);
  assert.equal(warn.mock.callCount(), 1);
  assert.deepEqual(calls, []);
  stop();
});
