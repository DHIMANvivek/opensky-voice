// Starts the local speech server when someone wants to speak and none is
// running, and stops it again with Aviator. It looks in the folders that the
// guides use: whisper.cpp (docs/mac.md) and whisper (docs/windows.md).
const fs = require("node:fs");
const path = require("node:path");
const { homedir, tmpdir } = require("node:os");
const { spawn } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const { endpoint, ready } = require("./local-services");

const guides = "https://github.com/DHIMANvivek/opensky-voice/blob/main/docs/";
const guide = {
  darwin: guides + "mac.md#3-set-up-local-whisper",
  win32: guides + "windows.md#3-set-up-local-whisper",
  linux: guides + "local.md#add-voice-with-whisper",
};
// Best first. The English-only ones come last, for those who have no other.
const models = [
  /^ggml-large-v3-q5_0\.bin$/,
  /^ggml-large-v3(?!.*\.en)/,
  /^ggml-large/,
  /^ggml-medium(?!.*\.en)/,
  /^ggml-small(?!.*\.en)/,
  /^ggml-base(?!.*\.en)/,
  /^ggml-tiny(?!.*\.en)/,
  /^ggml-(?:medium|small|base|tiny)\.en/,
];

function find(home = homedir(), platform = process.platform, files = fs) {
  const exe = platform === "win32" ? "whisper-server.exe" : "whisper-server";
  const cpp = path.join(home, "whisper.cpp");
  const own = path.join(home, "whisper");
  const server = [
    path.join(cpp, "build", "bin", exe),
    path.join(cpp, "build", "bin", "Release", exe),
    path.join(own, "Release", exe),
    path.join(own, exe),
  ].find((file) => files.existsSync(file));
  if (!server) return null;
  const list = [path.join(cpp, "models"), own].flatMap((folder) => {
    try {
      return files
        .readdirSync(folder)
        .filter((name) => /^ggml-.*\.bin$/.test(name))
        .map((name) => ({ name, file: path.join(folder, name) }));
    } catch {
      return [];
    }
  });
  const pick = (pattern) => list.find(({ name }) => pattern.test(name))?.file;
  return {
    server,
    model: models.map(pick).find(Boolean),
    // Without it, Whisper invents sentences for background noise.
    vad: pick(/^ggml-silero/),
  };
}

// Only what a program needs to run. Aviator's own may hold API keys.
const passed = [
  "HOME",
  "PATH",
  "TMPDIR",
  "TEMP",
  "TMP",
  "USERPROFILE",
  "LOCALAPPDATA",
  "SystemRoot",
  "LD_LIBRARY_PATH",
];

class Whisper {
  constructor({
    look = find,
    run = spawn,
    check = () => ready("whisper"),
    platform = process.platform,
    patience = 90000,
    every = 250,
  } = {}) {
    Object.assign(this, { look, run, check, patience, every });
    this.guide = guide[platform] || guide.linux;
  }
  installed() {
    return !!this.look()?.model;
  }
  // Resolves once speech can be written down. `starting` is called when that
  // takes a moment, because the server has to start first.
  async ensure(starting) {
    if (
      await this.check().then(
        () => true,
        () => false,
      )
    )
      return;
    starting?.();
    this.opening ??= this.start().finally(() => (this.opening = null));
    return this.opening;
  }
  async start() {
    const found = this.look();
    if (!found?.model)
      throw Error(
        `Speaking needs Whisper, a free program that turns speech into text on this computer. ${found ? "Its speech model is missing" : "It isn’t set up yet"}. [Set it up](${this.guide}), or type instead.`,
      );
    const { port } = new URL(endpoint("whisper"));
    this.stop();
    const child = this.run(
      found.server,
      [
        "--host",
        "127.0.0.1",
        "--port",
        port,
        "-m",
        found.model,
        ...(found.vad ? ["--vad", "--vad-model", found.vad] : []),
      ],
      {
        cwd: tmpdir(),
        env: Object.fromEntries(
          passed
            .filter((name) => process.env[name] != null)
            .map((name) => [name, process.env[name]]),
        ),
        stdio: "ignore",
        windowsHide: true,
      },
    );
    this.child = child;
    let ended = false;
    const end = () => {
      ended = true;
      if (this.child === child) this.child = null;
    };
    child.once("error", end);
    child.once("exit", end);
    const began = performance.now();
    while (!ended && performance.now() - began < this.patience) {
      await wait(this.every);
      if (
        await this.check().then(
          () => true,
          () => false,
        )
      )
        return;
    }
    child.kill();
    throw Error(
      `Whisper, the program that turns speech into text, didn’t start. [See the guide](${this.guide}), or type instead.`,
    );
  }
  stop() {
    this.child?.kill();
    this.child = null;
  }
}
module.exports = { Whisper, find };
