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
    tail: [0, 0],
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
// Windows has no such sockets, and no Hyprland.
const skip = process.platform === "win32";
test(
  "Hyprland's talk key is read, even split across packets",
  { skip },
  async (t) => {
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
    // It reconnects by itself, so a failed check must stop it too.
    t.after(() => {
      stop();
      server.close();
    });
    await wait(100);
    assert.deepEqual(keys, [true, false, "tap"]);
  },
);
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

test("the first words count from the moment the key goes down", async () => {
  const heard = [];
  const { talk, events, speak } = setup({
    early: () => heard.push("early"),
    late: () => heard.push("late"),
    recognize: async (audio) => {
      heard.push(Math.round((audio.length * 3) / 4 / 640));
      return { text: "open my notes", start: 0 };
    },
  });
  talk.down();
  speak(10);
  await wait(40);
  speak(30);
  talk.up();
  await talk.finished();
  assert.deepEqual(heard, ["early", 40]);
  assert.equal(events.at(-1), "submit open my notes");
  // A tap closes the microphone again.
  talk.down();
  speak(10);
  talk.up();
  assert.deepEqual(heard, ["early", 40, "early", "late"]);
});
test("a word still being said when the key comes up is recorded to its end", async () => {
  const { talk, events, speak } = setup({ tail: [60, 600] });
  talk.down();
  await wait(40);
  speak(20, 0);
  speak(30);
  talk.up();
  await wait(120);
  assert.deepEqual(events, ["start"], "still speaking");
  speak(20);
  await wait(60);
  assert.deepEqual(events, ["start"]);
  speak(20, 0);
  await wait(80);
  assert.deepEqual(events, ["start", "end"]);
  // Noise that never stops can't hold it open forever.
  await talk.finished();
  events.length = 0;
  talk.down();
  await wait(40);
  speak(20, 0);
  speak(40);
  talk.up();
  await wait(760);
  assert.equal(events[1], "end");
  talk.cancel();
});

test("an unsure sentence is asked about, and noise is not carried out", async () => {
  for (const [text, sure, expected] of [
    ["open my chrome", -0.1, "submit open my chrome"],
    ["open my chrome", -0.45, "doubt open my chrome"],
    ["open whatsapp", -0.61, "nothing true"],
    ["stop", -0.45, "submit stop"],
  ]) {
    const { talk, events, speak } = setup({
      recognize: async () => ({ text, start: 0, sure }),
      nothing: (seconds, unclear) => events.push("nothing " + unclear),
      doubt: (maybe) => events.push("doubt " + maybe),
    });
    talk.down();
    await wait(40);
    speak(50);
    talk.up();
    await talk.finished();
    assert.deepEqual(events, ["start", "end", expected]);
  }
});
test("when the two microphones disagree, the surer one is believed", async () => {
  const read = [];
  const { talk, events } = setup({
    recognize: async (audio) => {
      read.push(audio.length);
      return read.length === 1
        ? { text: "open webcom", start: 0, sure: -0.25 }
        : { text: "open my chrome", start: 0, sure: -0.05 };
    },
  });
  const block = (i) => Buffer.alloc(640, 5 + ((i * 7) % 23));
  talk.down();
  for (let i = 0; i < 100; i++) {
    talk.cover(block(i));
    if (i >= 50) talk.audio(block(i));
  }
  await wait(40);
  talk.up();
  await talk.finished();
  assert.equal(read.length, 2);
  assert.deepEqual(events, ["start", "end", "submit open my chrome"]);
});

test("without the key, an unsure sentence is asked about after the pause", async () => {
  const { talk, events } = setup({
    every: 20,
    recognize: async () => ({
      text: "open my chrome",
      start: 0,
      end: 0.5,
      sure: -0.45,
    }),
    doubt: (maybe) => events.push("doubt " + maybe),
  });
  talk.answer();
  for (let i = 0; i < 100; i++) talk.audio(Buffer.alloc(640, i < 30 ? 20 : 0));
  await wait(80);
  await talk.finished();
  assert.deepEqual(events, ["start", "end", "doubt open my chrome"]);
});
test("a key press dropped as a shortcut leaves an earlier request running", async () => {
  let resolve;
  const { talk, events, speak } = setup({
    recognize: () => new Promise((done) => (resolve = done)),
  });
  talk.down();
  await wait(40);
  speak(50);
  talk.up();
  const first = talk.finished();
  await wait(5);
  // Option + arrow while the first request is being written down.
  talk.down();
  talk.drop();
  assert.equal(talk.now, null);
  resolve({ text: "open my notes", start: 0 });
  await first;
  assert.deepEqual(events, ["start", "end", "submit open my notes"]);
});
