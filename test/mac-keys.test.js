const test = require("node:test");
const assert = require("node:assert/strict");
const { watchTalk, talkKeyFor } = require("../app/mac-keys");

const option = 0x80000,
  command = 0x100000,
  shift = 0x20000,
  leftOption = 0x20,
  rightOption = 0x40,
  rightCommand = 0x10;
const keyDown = 10;

// A pretend keyboard that the watcher reads, and a clock moved by hand.
function keyboard(key, { keyState = true } = {}) {
  const state = { flags: 0, keys: new Set(), events: {}, time: 1000 };
  const api = {
    flags: () => state.flags,
    key: (code) => keyState && state.keys.has(code),
    since: (type) =>
      type in state.events ? (state.time - state.events[type]) / 1000 : 1e6,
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
    { key, api, now: () => state.time, timers },
  );
  const step = (flags = state.flags, ms = 25) => {
    state.flags = flags;
    state.time += ms;
    tick?.();
  };
  const press = (type) => (state.events[type] = state.time);
  return { state, calls, step, press, stop, running: () => !!tick };
}

test("right Option goes down and up, then counts as a tap", () => {
  const k = keyboard("right-option");
  k.step(option | rightOption);
  k.step(option | rightOption, 400);
  k.step(0);
  assert.deepEqual(k.calls, ["down", "up", "tap"]);
});

test("left Option is left alone when right Option is the talk key", () => {
  const k = keyboard("right-option");
  k.step(option | leftOption);
  k.step(0);
  assert.deepEqual(k.calls, []);
});

test("left Option and right Command can be chosen instead", () => {
  const left = keyboard("left-option");
  left.step(option | leftOption);
  left.step(0);
  assert.deepEqual(left.calls, ["down", "up", "tap"]);
  const cmd = keyboard("right-command");
  cmd.step(command | rightCommand);
  cmd.step(0);
  assert.deepEqual(cmd.calls, ["down", "up", "tap"]);
  assert.equal(talkKeyFor("nonsense").name, "right Option");
  assert.equal(talkKeyFor(undefined).name, "right Option");
});

test("Option + arrow is a shortcut, not speech", () => {
  const k = keyboard("right-option");
  k.step(option | rightOption);
  k.step(option | rightOption, 10);
  k.press(keyDown);
  k.step(option | rightOption, 30);
  k.step(option | rightOption, 300);
  k.step(0);
  assert.deepEqual(k.calls, ["down", "cancel"]);
});

test("a click with Option held is a shortcut too", () => {
  const k = keyboard("right-option");
  k.step(option | rightOption);
  k.step(option | rightOption, 10);
  k.press(1);
  k.step(option | rightOption, 30);
  k.step(0);
  assert.deepEqual(k.calls, ["down", "cancel"]);
});

test("adding another modifier cancels, and starting with one is ignored", () => {
  const added = keyboard("right-option");
  added.step(option | rightOption);
  added.step(option | rightOption | shift);
  added.step(0);
  assert.deepEqual(added.calls, ["down", "cancel"]);
  const first = keyboard("right-option");
  first.step(command | option | rightOption);
  first.step(command);
  first.step(0);
  assert.deepEqual(first.calls, []);
});

test("both Option keys together are not the talk key alone", () => {
  const k = keyboard("right-option");
  k.step(option | rightOption);
  k.step(option | rightOption | leftOption);
  k.step(0);
  assert.deepEqual(k.calls, ["down", "cancel"]);
  const both = keyboard("right-option");
  both.step(option | leftOption);
  both.step(option | leftOption | rightOption);
  both.step(0);
  assert.deepEqual(both.calls, []);
});

test("a key typed before the press doesn't make it a shortcut", () => {
  const k = keyboard("right-option");
  k.press(keyDown);
  k.step(0, 200);
  k.step(option | rightOption);
  k.step(option | rightOption, 500);
  k.step(0);
  assert.deepEqual(k.calls, ["down", "up", "tap"]);
});

test("without the side bits, the key's own state tells left from right", () => {
  const k = keyboard("right-option");
  k.state.keys.add(58);
  k.step(option);
  k.step(0);
  assert.deepEqual(k.calls, []);
  k.state.keys = new Set([61]);
  k.step(option);
  k.step(0);
  k.state.keys.clear();
  assert.deepEqual(k.calls, ["down", "up", "tap"]);
});

test("if macOS won't tell the keys apart, either Option works", () => {
  const k = keyboard("right-option", { keyState: false });
  k.step(option);
  k.step(0);
  assert.deepEqual(k.calls, ["down", "up", "tap"]);
});

test("stopping lets go of a held key and stops reading", () => {
  const k = keyboard("right-option");
  k.step(option | rightOption);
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
        flags: () => {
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
