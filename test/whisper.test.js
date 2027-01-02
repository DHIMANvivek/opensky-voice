const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { Whisper, find } = require("../app/whisper");

// A home folder with only these files.
function home(...names) {
  const all = names.map((name) => path.join("/home", ...name.split("/")));
  return {
    existsSync: (file) => all.includes(file),
    readdirSync(folder) {
      const found = all.filter((file) => path.dirname(file) === folder);
      if (!found.length) throw Error("ENOENT");
      return found.map((file) => path.basename(file));
    },
  };
}
const at = (name) => path.join("/home", ...name.split("/"));
const built = "whisper.cpp/build/bin/whisper-server";

test("it finds what the guides install, and takes the best model", () => {
  const files = home(
    built,
    "whisper.cpp/models/for-tests-ggml-large.bin",
    "whisper.cpp/models/ggml-base.en.bin",
    "whisper.cpp/models/ggml-base.bin",
    "whisper.cpp/models/ggml-large-v3-q5_0.bin",
    "whisper.cpp/models/ggml-silero-v5.1.2.bin",
  );
  assert.deepEqual(find("/home", "darwin", files), {
    server: at(built),
    model: at("whisper.cpp/models/ggml-large-v3-q5_0.bin"),
    vad: at("whisper.cpp/models/ggml-silero-v5.1.2.bin"),
  });
  const windows = home(
    "whisper/Release/whisper-server.exe",
    "whisper/ggml-small.bin",
    "whisper/ggml-silero-v5.1.2.bin",
  );
  assert.deepEqual(find("/home", "win32", windows), {
    server: at("whisper/Release/whisper-server.exe"),
    model: at("whisper/ggml-small.bin"),
    vad: at("whisper/ggml-silero-v5.1.2.bin"),
  });
  const english = home(
    built,
    "whisper.cpp/models/ggml-medium.en.bin",
    "whisper.cpp/models/ggml-tiny.bin",
  );
  assert.equal(
    find("/home", "darwin", english).model,
    at("whisper.cpp/models/ggml-tiny.bin"),
  );
  assert.equal(find("/home", "darwin", home()), null);
  assert.equal(find("/home", "darwin", home(built)).model, undefined);
});

function setup({ after = 2, found, ...options } = {}) {
  const started = [];
  let checks = 0,
    up = false;
  const whisper = new Whisper({
    platform: "darwin",
    every: 1,
    look: () =>
      found === undefined ? { server: "/s", model: "/m", vad: "/v" } : found,
    check: async () => {
      if (!up && started.length && ++checks >= after) up = true;
      if (!up) throw Error("offline");
    },
    run(server, args, settings) {
      const child = new EventEmitter();
      child.kill = () => {
        child.killed = true;
        up = false;
      };
      started.push({ server, args, settings, child });
      return child;
    },
    ...options,
  });
  return { whisper, started };
}
test("it starts once, for this computer only, and stops with Aviator", async () => {
  const { whisper, started } = setup();
  let told = 0;
  await Promise.all([
    whisper.ensure(() => told++),
    whisper.ensure(() => told++),
  ]);
  await whisper.ensure(() => told++);
  assert.equal(started.length, 1);
  assert.equal(told, 2);
  const { args, child } = started[0];
  assert.equal(args[args.indexOf("--host") + 1], "127.0.0.1");
  assert.deepEqual(args.slice(-5), ["-m", "/m", "--vad", "--vad-model", "/v"]);
  whisper.stop();
  assert.equal(child.killed, true);
});
test("a server that runs already is left alone", async () => {
  const { whisper, started } = setup({ check: async () => {} });
  await whisper.ensure(() => assert.fail("Nothing had to start"));
  whisper.stop();
  assert.equal(started.length, 0);
});
test("API keys are not passed on", async () => {
  process.env.OPENAI_API_KEY = "secret";
  const { whisper, started } = setup();
  await whisper.ensure();
  delete process.env.OPENAI_API_KEY;
  assert.equal("OPENAI_API_KEY" in started[0].settings.env, false);
});
test("missing parts are explained with a link to the guide", async () => {
  await assert.rejects(
    setup({ found: null }).whisper.ensure(),
    /isn’t set up yet.*\[Set it up\]\(https:\/\/github\.com\S+mac\.md#3/,
  );
  await assert.rejects(
    setup({ found: { server: "/s" } }).whisper.ensure(),
    /speech model is missing/,
  );
});
test("a server that quits at once is reported, and the next try starts again", async () => {
  const { whisper, started } = setup({ after: 1000 });
  const first = whisper.ensure();
  while (!started.length) await new Promise(setImmediate);
  started[0].child.emit("exit", 1);
  await assert.rejects(first, /didn’t start/);
  const second = whisper.ensure();
  while (started.length < 2) await new Promise(setImmediate);
  started[1].child.emit("error", Error("ENOENT"));
  await assert.rejects(second, /didn’t start/);
});
