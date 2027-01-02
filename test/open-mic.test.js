const test = require("node:test");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { OpenMic, understand } = require("../app/open-mic");

test("in a quiet room every sentence is a request", () => {
  assert.deepEqual(understand("open my notes"), {
    act: "ask",
    text: "open my notes",
  });
  assert.deepEqual(understand("Hey Aviator, open my notes."), {
    act: "ask",
    text: "open my notes",
    named: true,
  });
  assert.equal(understand("Search for aviator sunglasses").named, undefined);
});
test("a video can't give orders, only someone who says the name", () => {
  const playing = { playing: true };
  for (const text of [
    "subscribe to my channel and open the link below",
    "stop",
    "these aviator sunglasses are on sale",
  ])
    assert.deepEqual(understand(text, playing), { act: "ignore" });
  for (const text of [
    "Aviator, pause the video",
    "Aviator. Pause the video.",
    "And that was it for today. Hey Aviator, pause the video",
    "aviater pause the video",
  ])
    assert.equal(
      understand(text, playing).text.toLowerCase(),
      "pause the video",
    );
  assert.equal(
    understand("एविएटर, वीडियो बंद करो", playing).text,
    "वीडियो बंद करो",
  );
  assert.equal(
    understand("open my notes", { ...playing, called: true }).act,
    "ask",
  );
});
test("only stopping, adding to the request or the name interrupts the work", () => {
  const busy = { busy: true };
  assert.equal(understand("I'll be there in a minute", busy).act, "ignore");
  for (const text of ["Stop.", "stop stop stop", "please stop now", "रुको"])
    assert.equal(understand(text, busy).act, "stop", text);
  assert.equal(understand("stop", { busy: true, playing: true }).act, "stop");
  assert.deepEqual(
    understand("and play a video", { busy: true, joins: true }),
    {
      act: "join",
      text: "and play a video",
    },
  );
  assert.equal(understand("Aviator, the second one", busy).act, "ask");
  assert.equal(understand("stop the music").act, "ask");
});
test("the microphone goes off when asked to, and only then", () => {
  for (const text of [
    "Stop listening",
    "stop listening please",
    "Aviator, turn off the mic.",
    "Turn the microphone off",
    "mic off",
    "माइक बंद करो",
  ])
    for (const state of [{}, { busy: true }, { playing: true }])
      assert.equal(understand(text, state).act, "off", text);
  assert.equal(understand("turn off the lights").act, "ask");
  assert.equal(understand("Aviator").act, "called");
});

const block = (size) => {
  const data = Buffer.alloc(640);
  for (let i = 0; i < 640; i += 2) data.writeInt16LE(i % 4 ? size : -size, i);
  return data;
};
function setup(options = {}) {
  const heard = [];
  const errors = [];
  const mic = new OpenMic({
    recognize: async () => ({ text: "open my notes", sure: -0.1 }),
    partial() {},
    heard: (text, { maybe }) => heard.push(maybe ? "maybe " + maybe : text),
    fail: (e) => errors.push(e.message),
    pause: 10,
    ...options,
  });
  const play = (size, blocks, cover) => {
    for (let i = 0; i < blocks; i++)
      cover ? mic.cover(block(size)) : mic.audio(block(size));
  };
  const say = () => {
    play(2000, 30);
    play(20, 20);
  };
  return { mic, heard, errors, play, say };
}
test("it hears one sentence after the other without closing", async () => {
  const { mic, heard, say } = setup();
  say();
  await wait(10);
  assert.deepEqual(heard, []);
  mic.open();
  for (let i = 1; i <= 3; i++) {
    say();
    await wait(10);
    assert.equal(heard.length, i);
  }
  assert.equal(mic.on, true);
  mic.close();
  say();
  await wait(10);
  assert.equal(heard.length, 3);
});
test("silence, however long, neither closes it nor reaches Whisper", async () => {
  let asked = 0;
  const { mic, heard, play } = setup({
    recognize: async () => (asked++, { text: "Thank you" }),
  });
  mic.open();
  // Ten minutes.
  play(20, 30000);
  await wait(10);
  assert.deepEqual([asked, heard.length, mic.on], [0, 0, true]);
});
test("a failing Whisper is reported and the microphone stays on", async () => {
  let works = false;
  const { mic, heard, errors, say } = setup({
    recognize: async () => {
      if (!works) throw Error("Whisper is gone");
      return { text: "hello", sure: 0 };
    },
  });
  mic.open();
  say();
  await wait(10);
  assert.deepEqual(errors, ["Whisper is gone"]);
  works = true;
  say();
  await wait(10);
  assert.deepEqual(heard, ["hello"]);
});
test("words that hardly fit the sound are never carried out", async () => {
  let sure = -0.4;
  const { mic, heard, say } = setup({
    recognize: async () => ({ text: "delete my notes", sure }),
  });
  mic.open();
  say();
  await wait(10);
  sure = -0.9;
  say();
  await wait(10);
  assert.deepEqual(heard, ["maybe delete my notes", ""]);
});
test("turning it off forgets what was being written down", async () => {
  let finish;
  const { mic, heard, errors, say } = setup({
    recognize: () => new Promise((resolve) => (finish = resolve)),
  });
  mic.open();
  say();
  await wait(5);
  mic.close();
  finish({ text: "delete everything" });
  await wait(10);
  assert.deepEqual([heard, errors], [[], []]);
});
test("the built-in microphone helps only until the headset is there", async () => {
  const { mic, heard, play } = setup();
  mic.open();
  play(2000, 30, true);
  play(20, 20, true);
  await wait(10);
  assert.equal(heard.length, 1);
  play(20, 1);
  play(2000, 30, true);
  play(20, 20, true);
  await wait(10);
  assert.equal(heard.length, 1);
});
