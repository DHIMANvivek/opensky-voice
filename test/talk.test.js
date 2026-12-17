const test = require("node:test");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { Talk } = require("../app/talk");
const { watchKeys } = require("../app/linux");
function setup(options = {}) {
  const events = [];
  const talk = new Talk({
    start: () => events.push("start"),
    end: () => events.push("end"),
    partial: (text) => events.push("partial " + text),
    submit: (text) => events.push("submit " + text),
    nothing: () => events.push("nothing"),
    fail: (e) => events.push("fail " + e.message),
    recognize: async () => ({ text: "open my notes", start: 0 }),
    hold: 20,
    every: 1000,
    ...options,
  });
  const speak = (n, size = 20) => {
    for (let i = 0; i < n; i++) talk.audio(Buffer.alloc(640, size));
  };
  return { talk, events, speak };
}
test("holding the key records, and letting go sends the words once", async () => {
  const { talk, events, speak } = setup();
  speak(50);
  talk.down();
  talk.down();
  await wait(40);
  speak(50);
  talk.up();
  talk.up();
  speak(5);
  await talk.finished();
  await talk.finished();
  assert.deepEqual(events, ["start", "end", "submit open my notes"]);
});
test("a tap never opens the microphone", async () => {
  const { talk, events } = setup();
  talk.down();
  talk.up();
  await wait(40);
  assert.deepEqual(events, []);
});
test("silence sends nothing", async () => {
  const { talk, events, speak } = setup();
  talk.down();
  await wait(40);
  speak(80, 0);
  talk.up();
  await talk.finished();
  assert.deepEqual(events, ["start", "end", "nothing"]);
});
test("stopping while the words are written down sends nothing", async () => {
  let finish;
  const { talk, events, speak } = setup({
    recognize: () => new Promise((resolve) => (finish = resolve)),
  });
  talk.down();
  await wait(40);
  speak(50);
  talk.up();
  const done = talk.finished();
  await wait(5);
  talk.cancel();
  finish({ text: "delete everything", start: 0 });
  await done;
  assert.deepEqual(events, ["start", "end"]);
});
test("Hyprland's talk key is read, even split across packets", async (t) => {
  const { createServer } = require("node:net");
  const path = require("node:path").join(
    require("node:os").tmpdir(),
    "osk-" + process.pid + ".sock",
  );
  const server = createServer(async (socket) => {
    socket.on("error", () => {});
    socket.write("activewindow>>x\ncustom>>opensky-ta");
    await wait(20);
    socket.write(
      "lk-down\ncustom>>opensky-talk-up\ncustom>>opensky-talk-tap\ncustom>>other\n",
    );
  }).listen(path);
  const keys = [];
  const stop = watchKeys(
    path,
    (down) => keys.push(down),
    () => keys.push("tap"),
  );
  await wait(100);
  assert.deepEqual(keys, [true, false, "tap"]);
  stop();
  server.close();
});
test("live words appear only after someone has spoken", async () => {
  const { talk, events, speak } = setup({ every: 10 });
  talk.down();
  await wait(40);
  speak(80, 0);
  await wait(40);
  assert.deepEqual(events, ["start"]);
  speak(20);
  await wait(40);
  talk.cancel();
  assert.ok(events.includes("partial open my notes"));
});
test("words spoken before the headset was ready come from the built-in microphone", async () => {
  // The headset's recording is the shorter one.
  const hear = (start) => async (audio) =>
    audio.length > 60000
      ? { text: "open my chrome", start }
      : { text: "I don't know", start: 0 };
  for (const [start, text] of [
    [0.3, "open my chrome"],
    [1.4, "I don't know"],
  ]) {
    const { talk, events, speak } = setup({ recognize: hear(start) });
    talk.down();
    await wait(40);
    for (let i = 0; i < 50; i++) talk.cover(Buffer.alloc(640, 20));
    speak(30);
    for (let i = 0; i < 30; i++) talk.cover(Buffer.alloc(640, 20));
    talk.up();
    await talk.finished();
    assert.deepEqual(events, ["start", "end", "submit " + text]);
  }
});
test("the built-in microphone is enough when the headset never starts", async () => {
  const { talk, events } = setup();
  talk.down();
  await wait(40);
  for (let i = 0; i < 50; i++) talk.cover(Buffer.alloc(640, 20));
  talk.up();
  await talk.finished();
  assert.deepEqual(events, ["start", "end", "submit open my notes"]);
});
test("headset noise is not a request when the built-in microphone heard nobody", async () => {
  for (const [size, expected] of [
    [1, "nothing"],
    [8, "submit open my notes"],
  ]) {
    const { talk, events, speak } = setup();
    talk.down();
    await wait(40);
    for (let i = 0; i < 60; i++) talk.cover(Buffer.alloc(640));
    speak(20, 0);
    speak(30, size);
    talk.up();
    await talk.finished();
    assert.deepEqual(events, ["start", "end", expected]);
  }
});

test("an answer is heard without the key and sent after a pause", async () => {
  let reply = { text: "", start: Infinity };
  const { talk, events, speak } = setup({
    every: 10,
    recognize: async () => reply,
  });
  talk.answer();
  talk.answer();
  speak(50);
  reply = { text: "cute cats", start: 0.1, end: 0.9 };
  await wait(40);
  // Still within a second of the last word.
  assert.ok(!events.includes("end"));
  speak(50, 0);
  await wait(40);
  assert.equal(events.filter((e) => e === "end").length, 1);
  await talk.finished();
  assert.equal(events.at(-1), "submit cute cats");
  assert.equal(events.filter((e) => e === "start").length, 1);
});
test("the microphone closes quietly when nobody answers", async () => {
  let quiet = 0;
  const { talk, events, speak } = setup({
    patience: 40,
    quiet: () => quiet++,
  });
  talk.answer();
  speak(80, 0);
  await wait(80);
  assert.equal(quiet, 1);
  assert.equal(talk.active, false);
  assert.deepEqual(events, ["start"]);
});
test("holding the key during an answer sends it on release", async () => {
  const { talk, events, speak } = setup({
    every: 10,
    patience: 30,
    quiet: () => events.push("quiet"),
    recognize: async () => ({ text: "cats", start: 0, end: 0.1 }),
  });
  talk.answer();
  talk.down();
  speak(100);
  await wait(60);
  assert.ok(!events.includes("end") && !events.includes("quiet"));
  talk.up();
  await talk.finished();
  assert.equal(events.at(-1), "submit cats");
});
