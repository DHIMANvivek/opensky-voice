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
    transcribe: async () => "open my notes",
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
    transcribe: () => new Promise((resolve) => (finish = resolve)),
  });
  talk.down();
  await wait(40);
  speak(50);
  talk.up();
  const done = talk.finished();
  talk.cancel();
  finish("delete everything");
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
