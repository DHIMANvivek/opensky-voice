const test = require("node:test");
const assert = require("node:assert/strict");
const { Subscription } = require("../app/codex");
const { Speech } = require("../app/speech");
const { endpoint } = require("../app/local-services");
const { setImmediate: tick } = require("node:timers/promises");
class Mock {
  messages = [];
  account() {
    return true;
  }
  async request(method, p) {
    this.messages.push({ method, p });
    if (method === "model/list")
      return { data: [{ model: "mock", inputModalities: ["audio", "image"] }] };
    if (method === "thread/start") return { thread: { id: "test" } };
    if (method === "turn/start") return { turn: { id: "turn" } };
  }
  send(msg) {
    this.messages.push(msg);
  }
  close() {}
}
function client(Transport = Mock, overrides = {}) {
  const events = [];
  const bot = new Subscription(
    null,
    {
      arm() {},
      cancel() {},
      status() {},
      preferences: "",
      frame: async () => {
        events.push("frame");
        return "sample";
      },
      act: async (steps) => {
        events.push(steps);
      },
      done: (s) => events.push(s),
      error: (e) => events.push(e),
      ...overrides,
    },
    Transport,
  );
  return { bot, events };
}
const tool = {
  id: 1,
  method: "item/tool/call",
  params: {
    threadId: "test",
    turnId: "turn",
    tool: "desktop",
    arguments: { steps: [{ action: "label", x: 123, y: 456, text: "Hi" }] },
  },
};
test("no account means no screen capture or API fallback", async () => {
  const { bot, events } = client(
    class extends Mock {
      account() {
        return false;
      }
    },
  );
  await assert.rejects(bot.ask("hello"), /Sign in/);
  assert(!events.includes("frame"));
  assert(bot.closed);
});
test("one ephemeral ChatGPT thread handles screen, tools, feedback and audio", async () => {
  const { bot, events } = client();
  await bot.ask("hello");
  const msgs = bot.server.messages;
  assert.equal(msgs[1].p.ephemeral, true);
  assert.equal(msgs[1].p.approvalPolicy, "never");
  assert.deepEqual(msgs[2].p.input[0], { type: "image", url: "sample" });
  await bot.receive(tool);
  assert.deepEqual(events, ["frame", tool.params.arguments.steps, "frame"]);
  assert.equal(msgs.at(-1).result.contentItems[1].imageUrl, "sample");
  await bot.receive({
    method: "turn/completed",
    params: { threadId: "test", turn: { id: "turn", status: "completed" } },
  });
  await bot.ask(null, "audio");
  assert.equal(msgs.at(-1).p.input[1].type, "audio");
  assert.equal(msgs.filter((m) => m.method === "thread/start").length, 1);
});
test("ChatGPT pairs each hint with its own image and preserves the tool result", async () => {
  const frames = ["before", "after"];
  const { bot } = client(Mock, {
    frame: async () => frames.shift(),
    observe: async (frame) => "controls for " + frame,
    act: async () => "Marked",
  });
  await bot.ask("show me");
  assert.deepEqual(bot.server.messages.at(-1).p.input, [
    { type: "image", url: "before" },
    { type: "text", text: "controls for before", text_elements: [] },
    { type: "text", text: "show me", text_elements: [] },
  ]);
  await bot.receive(tool);
  assert.deepEqual(bot.server.messages.at(-1).result.contentItems, [
    { type: "inputText", text: "Marked\ncontrols for after" },
    { type: "inputImage", imageUrl: "after" },
  ]);
  await assert.rejects(bot.receive(tool), /Duplicate/);
});

test("a strip of the last seconds goes before the picture of the screen", async () => {
  const strips = [{ url: "moved", seconds: 2 }, null];
  const { bot } = client(Mock, {
    clip: async () => strips.shift(),
    frame: async () => "now",
    act: async () => "Marked",
  });
  await bot.ask("show me");
  const { input } = bot.server.messages.at(-1).p;
  assert.match(
    input[0].text,
    /last 2 seconds.*second picture is the screen now/,
  );
  assert.deepEqual(
    input.slice(1).map(({ url, text }) => url ?? text),
    ["moved", "now", "show me"],
  );
  // Nothing moved, so there is only the usual picture.
  await bot.receive(tool);
  assert.deepEqual(bot.server.messages.at(-1).result.contentItems, [
    { type: "inputText", text: "Marked" },
    { type: "inputImage", imageUrl: "now" },
  ]);
});

test("ChatGPT drops interrupted control lookups and blocks overlapping tool calls", async () => {
  for (const postAction of [false, true]) {
    const late = Promise.withResolvers();
    let observations = 0;
    const { bot, events } = client(Mock, {
      observe: () =>
        ++observations === (postAction ? 2 : 1) ? late.promise : "",
    });
    if (postAction) await bot.ask("show me");
    const work = postAction ? bot.receive(tool) : bot.ask("show me");
    await tick();
    assert.equal(observations, postAction ? 2 : 1);
    if (postAction) {
      await assert.rejects(bot.receive({ ...tool, id: 2 }), /overlapping/);
      assert.deepEqual(events.filter(Array.isArray), [
        tool.params.arguments.steps,
      ]);
    }
    bot.interrupt();
    const sent = bot.server.messages.length;
    late.resolve("late hint");
    await work;
    assert.equal(bot.server.messages.length, sent);
  }
});

test("no desktop action after interruption", async () => {
  const { bot, events } = client();
  await bot.ask("hello");
  bot.interrupt();
  await bot.receive(tool);
  assert.equal(bot.server.messages.at(-1).result.success, false);
  assert.deepEqual(events, ["frame"]);
});
class VisionOnly extends Mock {
  async request(method, p) {
    const result = await super.request(method, p);
    if (method === "model/list") result.data[0].inputModalities = ["image"];
    return result;
  }
}
function withWhisper(recognize, Transport = VisionOnly) {
  const signals = [];
  const { bot, events } = client(Transport, {
    localVoice: true,
    language: "en",
    request: async (url, params) => {
      assert.equal(params.redirect, "error");
      if (url === endpoint("whisper") + "/health")
        return Response.json({ status: "ok" });
      assert.equal(url, endpoint("whisper") + "/inference");
      signals.push(params.signal);
      assert.equal(params.body.get("language"), "en");
      return Response.json({ text: await recognize(signals.length) });
    },
  });
  const push = (n, loud = false) => {
    for (let i = 0; i < n; i++) bot.audio(Buffer.alloc(640, loud ? 20 : 0));
  };
  return { bot, events, signals, push };
}
test("ChatGPT can mark a locally transcribed target without a frame or model turn", async () => {
  const { bot, events } = withWhisper(() => "Point to the Play button.");
  bot.point = async (text) => text === "Point to the Play button";
  await bot.ask(null, "data:audio/wav;base64,AA==");
  assert.deepEqual(events, ["Marked"]);
  assert(!bot.server.messages.some((m) => m.method === "turn/start"));
});

test("a vision-only ChatGPT connection can navigate by voice without a screenshot or model turn", async () => {
  const { bot, events, signals, push } = withWhisper(
    (n) => ["Scroll down.", "A little more.", "New tab."][n - 1],
  );
  await bot.voiceReady();
  assert.equal(bot.hasAudio, false);
  assert.equal(bot.rate, 16000);
  for (let i = 1; i <= 3; i++) {
    push(10, true);
    push(29);
    await tick();
    assert.equal(signals.length, i);
    assert.equal(events.length, 2 * (i - 1));
    push(1);
    await tick();
  }
  assert.deepEqual(events.filter(Array.isArray), [
    [{ action: "scroll", dy: 600 }],
    [{ action: "scroll", dy: 200 }],
    [{ action: "press", text: "primary+t" }],
  ]);
  assert(!events.includes("frame"));
  assert(!bot.server.messages.some((m) => m.method === "turn/start"));
});
test("other Whisper commands go to ChatGPT as text with a fresh frame, even on audio-capable models", async () => {
  for (const text of [
    "Click",
    "Type hello",
    "Press enter",
    "Scroll down and stop at the map",
  ]) {
    const { bot, events, push } = withWhisper(() => text, Mock);
    await bot.voiceReady();
    push(8, true);
    push(29);
    await tick();
    assert.deepEqual(events, []);
    push(1);
    await tick();
    assert.deepEqual(events, ["frame"]);
    assert.deepEqual(bot.server.messages.at(-1).p.input, [
      { type: "image", url: "sample" },
      { type: "text", text, text_elements: [] },
    ]);
  }
});
test("ChatGPT drops paused, corrected and stopped Whisper requests", async () => {
  for (const action of ["close", "interrupt"]) {
    for (const quiet of [23, 30]) {
      const late = Promise.withResolvers();
      const { bot, events, push, signals } = withWhisper((n) =>
        n === 1 ? "Open Chrome." : late.promise,
      );
      await bot.voiceReady();
      push(9, true);
      push(24);
      await tick();
      push(6, true);
      push(quiet);
      await tick();
      bot[action]();
      late.resolve("New tab.");
      await tick();
      assert.equal(signals.length, 2);
      assert(signals.every((s) => s.aborted));
      assert.deepEqual(events, []);
      assert(!bot.server.messages.some((m) => m.method === "turn/start"));
    }
  }
});
test("an unavailable local server cannot switch ChatGPT back to uploading microphone audio", async () => {
  const { bot, events } = client(Mock, {
    localVoice: true,
    request: async () => Response.json({}, { status: 503 }),
  });
  await assert.rejects(bot.voiceReady(), /whisper-server/);
  await assert.rejects(
    bot.ask(null, "data:audio/wav;base64,AQ=="),
    /speech recognition failed/,
  );
  assert.deepEqual(events, []);
  assert(!bot.server.messages.some((m) => m.method === "turn/start"));
  await bot.ask("What is on my screen?");
  assert.deepEqual(events, ["frame"]);
});
test("ChatGPT can correct an oversized batch once before any actions run", async () => {
  const { bot, events } = client();
  await bot.ask("play");
  const moves = Array.from({ length: 8 }, () => ({
    action: "press",
    text: "down",
  }));
  const oversized = {
    ...tool,
    params: {
      ...tool.params,
      arguments: { steps: [...moves, { action: "wait", seconds: 0.3 }] },
    },
  };
  await bot.receive(oversized);
  assert.deepEqual(events, ["frame"]);
  const { id, result } = bot.server.messages.at(-1);
  assert.equal(id, oversized.id);
  assert.equal(result.success, false);
  assert.match(
    result.contentItems[0].text,
    /at most 8 actions including waits/,
  );
  await bot.receive({
    ...tool,
    id: 2,
    params: { ...tool.params, arguments: { steps: moves } },
  });
  assert.deepEqual(events, ["frame", moves, "frame"]);
  await assert.rejects(bot.receive({ ...oversized, id: 3 }), /Expected 1–8/);
  assert.deepEqual(events, ["frame", moves, "frame"]);
});
test("ChatGPT can correct an unknown key or app once, then the turn stops", async () => {
  for (const step of [
    { action: "press", text: "meta" },
    { action: "open", text: "/bin/sh" },
  ]) {
    const { bot, events } = client();
    await bot.ask("open my app");
    const call = (id, steps) => ({
      ...tool,
      id,
      params: { ...tool.params, arguments: { steps } },
    });
    await bot.receive(call(1, [{ action: "click", x: 1, y: 1 }, step]));
    const reply = bot.server.messages.at(-1);
    assert.equal(reply.id, 1);
    assert.equal(reply.result.success, false);
    assert.match(reply.result.contentItems[0].text, /No actions ran\. Unsupp/);
    assert(!events.some(Array.isArray), "nothing ran");
    await assert.rejects(bot.receive(call(2, [step])), /Unsupported/);
    assert(!events.some(Array.isArray), "still nothing ran");
  }
});
test("local speech segmentation rejects short noises and sends a WAV after pause", () => {
  const clips = [];
  let starts = 0;
  const speech = new Speech(
    () => starts++,
    (url) => clips.push(Buffer.from(url.split(",")[1], "base64")),
  );
  const quiet = Buffer.alloc(960);
  const loud = Buffer.alloc(960, 20);
  speech.push(loud);
  for (let i = 0; i < 30; i++) speech.push(quiet);
  assert.equal(starts, 0);
  for (let i = 0; i < 10; i++) speech.push(loud);
  for (let i = 0; i < 18; i++) speech.push(quiet);
  assert.equal(starts, 1);
  assert.equal(clips.length, 1);
  assert.equal(clips[0].toString("ascii", 0, 4), "RIFF");
  assert.equal(clips[0].readUInt32LE(24), 24000);
  assert.equal(clips[0].readUInt32LE(40), clips[0].length - 44);
});
test("Fast requires an advertised tier and explicit selection", async () => {
  class Fast extends Mock {
    async request(method, p) {
      const result = await super.request(method, p);
      if (method === "model/list")
        result.data[0].serviceTiers = [{ id: "priority", name: "Fast" }];
      return result;
    }
  }
  for (const [transport, speed, expected] of [
    [Fast, "priority", "priority"],
    [Mock, "priority", undefined],
    [Fast, "", undefined],
  ]) {
    const { bot } = client(transport, { speed });
    await bot.ask("test");
    assert.equal(bot.server.messages.at(-1).p.serviceTierForTurn, expected);
    assert.equal(bot.speech.pauseBlocks, expected ? 13 : 18);
  }
});

test("noise never hides the bar while local Whisper is listening", async () => {
  const run = async (local) => {
    let hidden = 0;
    const speech = new Speech(
      () => {},
      () => {},
      () => hidden++,
      16000,
    );
    if (local) speech.useLocalTranscription(async () => "");
    for (let i = 0; i < 6; i++) speech.push(Buffer.alloc(640, 20));
    for (let i = 0; i < 20; i++) speech.push(Buffer.alloc(640));
    await tick();
    return hidden;
  };
  assert.equal(await run(true), 0);
  assert.equal(await run(false), 1);
});

test("a pause between words doesn't split a spoken request", async () => {
  const { bot, events, push } = withWhisper(() => "Find my notes from today");
  await bot.voiceReady();
  for (let i = 0; i < 4; i++) {
    push(9, true);
    push(22);
  }
  push(8);
  await tick();
  assert.deepEqual(events, ["frame"], "one request, sent once");
});

test("noise never cancels a request in progress, but new words replace it", async () => {
  let heard = "Find the invoice from May";
  const { bot, push } = withWhisper(() => heard);
  const turns = () =>
    bot.server.messages.filter((m) => m.method === "turn/start");
  const stopped = () =>
    bot.server.messages.filter((m) => m.method === "turn/interrupt");
  const say = async (text) => {
    heard = text;
    push(9, true);
    push(30);
    for (let i = 0; i < 4; i++) await tick();
  };
  await bot.voiceReady();
  await say("Find the invoice from May");
  assert.equal(turns().length, 1);
  for (const noise of ["", "[BLANK_AUDIO]", "(door closes)"]) await say(noise);
  assert.equal(turns().length, 1);
  assert.equal(stopped().length, 0);
  assert(bot.current, "still working on the first request");
  bot.heard.at -= 3000;
  await say("Stop, find the one from June");
  assert.equal(stopped().length, 1);
  assert.equal(turns().length, 2);
  assert.equal(turns()[1].p.input.at(-1).text, "Stop, find the one from June");
});

test("the words heard are shown while speaking and when the request starts", async () => {
  const shown = [];
  const { bot, push } = withWhisper(() => "Find the invoice");
  bot.partial = (text) => shown.push(text);
  bot.speech.onPartial = bot.partial;
  await bot.voiceReady();
  push(40, true);
  await tick();
  assert.deepEqual(shown, ["Find the invoice"], "before the sentence ends");
  push(30);
  await tick();
  assert.equal(shown.at(-1), "Find the invoice");
});

test("an unsure language guess falls back to the computer's language", async () => {
  const { transcribe } = require("../app/local-services");
  const run = async (odds, home, segments) => {
    const asked = [];
    const text = await transcribe(
      "data:audio/wav;base64,AA==",
      async (_, { body }) => {
        asked.push(body.get("language"));
        return Response.json({
          text: asked.at(-1) === "auto" ? "guess" : "open notes",
          language_probabilities: asked.at(-1) === "auto" ? odds : undefined,
          segments,
        });
      },
      new AbortController().signal,
      "auto",
      home,
    );
    return [text, ...asked];
  };
  assert.deepEqual(await run({ ko: 0.41, en: 0.3 }, "en"), [
    "open notes",
    "auto",
    "en",
  ]);
  assert.deepEqual(await run({ hi: 0.97, en: 0.01 }, "en"), ["guess", "auto"]);
  assert.deepEqual(await run({ en: 0.4, ko: 0.3 }, "en"), ["guess", "auto"]);
  assert.deepEqual(await run({ ko: 0.4 }, undefined), ["guess", "auto"]);
  const noise = [{ no_speech_prob: 0.9, avg_logprob: -1.4 }];
  assert.deepEqual(await run({ en: 0.99 }, "en", noise), ["", "auto"]);
});

test("words after a short pause join the request until something has been done", async () => {
  let heard;
  const { bot, push } = withWhisper(() => heard);
  const last = () =>
    bot.server.messages.filter((m) => m.method === "turn/start").at(-1).p.input;
  const say = async (text) => {
    heard = text;
    push(9, true);
    push(30);
    for (let i = 0; i < 4; i++) await tick();
  };
  await bot.voiceReady();
  await say("Find the invoice");
  await say("from May");
  assert.equal(last().at(-1).text, "Find the invoice from May");
  await say("and open it");
  assert.equal(last().at(-1).text, "Find the invoice from May and open it");
  await bot.receive(tool);
  await say("Now send it to Sam");
  assert.equal(last().at(-1).text, "Now send it to Sam");
});

test("Whisper listening adapts to quiet microphones and noisy rooms", () => {
  const tone = (size) => {
    const block = Buffer.alloc(640);
    for (let i = 0; i < 640; i += 2)
      block.writeInt16LE(i % 4 ? size : -size, i);
    return block;
  };
  const run = (room, voice, local = true) => {
    const sent = [];
    const speech = new Speech(
      () => {},
      () => sent.push(1),
      undefined,
      16000,
    );
    if (local) speech.useLocalTranscription(async () => "words");
    const push = (n, size) => {
      for (let i = 0; i < n; i++) speech.push(tone(size));
    };
    push(1500, room);
    const before = sent.length;
    push(20, voice);
    push(60, room);
    return [before, sent.length - before];
  };
  assert.deepEqual(run(20, 220), [0, 1], "a quiet headset");
  assert.deepEqual(run(600, 3000), [run(600, 3000)[0], 1], "next to a fan");
  assert.deepEqual(run(20, 60), [0, 0], "breathing");
  assert.deepEqual(run(20, 220, false), [0, 0], "other connections as before");
});

test("a request ends soon after the voice does, despite headset noise", () => {
  // Levels measured on a Bluetooth headset: mostly 80-220, with brief silence.
  let turn = 0;
  const noise = () => (turn++ % 20 ? 80 + ((turn * 37) % 140) : 5);
  const block = (size) => {
    const data = Buffer.alloc(640);
    for (let i = 0; i < 640; i += 2) data.writeInt16LE(i % 4 ? size : -size, i);
    return data;
  };
  let at = 0;
  const sent = [];
  const speech = new Speech(
    () => {},
    () => sent.push(at),
    undefined,
    16000,
  );
  speech.useLocalTranscription(async () => "words");
  for (; at < 150; at++) speech.push(block(noise()));
  for (; at < 250; at++) speech.push(block(700 + ((at * 53) % 500)));
  for (; at < 1600; at++) speech.push(block(noise()));
  assert.equal(sent.length, 1);
  assert(sent[0] < 290, "sent at block " + sent[0]);
});

test("noise while Whisper is still writing doesn't throw the request away", async () => {
  let finish;
  const { bot, push } = withWhisper((n) =>
    n === 1 ? new Promise((resolve) => (finish = resolve)) : "",
  );
  await bot.voiceReady();
  push(9, true);
  push(30);
  await tick();
  push(9, true);
  push(30);
  finish("Find the invoice");
  for (let i = 0; i < 8; i++) await tick();
  const turns = bot.server.messages.filter((m) => m.method === "turn/start");
  assert.equal(turns.length, 1);
  assert.equal(turns[0].p.input.at(-1).text, "Find the invoice");
});
