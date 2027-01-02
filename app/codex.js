const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { homedir, tmpdir } = require("node:os");
const { join, dirname, delimiter } = require("node:path");
const { existsSync, realpathSync } = require("node:fs");
const {
  tool,
  validate,
  spoken,
  maxSteps,
  LocalCommands,
} = require("./commands");
const { ready, transcribe } = require("./local-services");
const { instructions, clipNote } = require("./realtime");
const { Speech } = require("./speech");

function command() {
  const win = process.platform === "win32";
  const home = homedir();
  const folders = [
    join(home, ".local", "bin"),
    join(home, ".codex", "packages", "standalone", "current", "bin"),
    ...(win
      ? [join(process.env.APPDATA || home, "npm")]
      : [
          "/opt/homebrew/bin",
          "/usr/local/bin",
          "/Applications/Codex.app/Contents/Resources",
        ]),
    ...(process.env.PATH || "").split(delimiter),
  ];
  for (const dir of folders.filter(Boolean)) {
    const file = join(dir, win ? "codex.exe" : "codex");
    if (existsSync(file)) {
      const real = realpathSync(file);
      if (!real.endsWith(".js")) return [file, []];
      const node = join(dirname(file), "node");
      return [existsSync(node) ? node : "node", [real]];
    }
    const js = join(dir, "node_modules", "@openai", "codex", "bin", "codex.js");
    if (win && existsSync(js)) return ["node.exe", [js]];
  }
  throw Error(
    "Install Codex CLI, then reopen Settings and sign in with ChatGPT.",
  );
}

class Server {
  constructor() {
    const [program, args] = command();
    const env = { ...process.env };
    delete env.OPENAI_API_KEY;
    delete env.CODEX_API_KEY;
    delete env.OPENROUTER_API_KEY;
    delete env.GEMINI_API_KEY;
    delete env.AI_GATEWAY_API_KEY;
    delete env.OPENSKY_CUSTOM_API_KEY;
    this.child = spawn(
      program,
      [
        ...args,
        "app-server",
        "--stdio",
        "-c",
        'model_provider="openai"',
        "-c",
        'web_search="disabled"',
        "-c",
        "features.shell_tool=false",
        "-c",
        "features.apps=false",
      ],
      {
        env,
        cwd: tmpdir(),
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
      },
    );
    this.pending = new Map();
    this.seq = 0;
    this.child.once("error", () =>
      this.close("Could not launch Codex. Check the CLI installation."),
    );
    this.child.once("exit", () =>
      this.close("Codex stopped. Update the Codex CLI and retry."),
    );
    this.child.stdin.on("error", () =>
      this.close("Lost the connection to Codex."),
    );
    createInterface({ input: this.child.stdout }).on("line", (line) => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (msg.method) {
        if (msg.id != null && msg.method !== "item/tool/call") {
          this.send({
            id: msg.id,
            error: { code: -32601, message: "Unsupported request" },
          });
          return;
        }
        this.onEvent?.(msg);
      } else this.pending.get(msg.id)?.(msg);
    });
  }
  send(msg) {
    if (!this.closed) this.child.stdin.write(JSON.stringify(msg) + "\n");
  }
  request(method, params = {}) {
    if (this.closed) return Promise.reject(Error("Codex disconnected."));
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(
        () =>
          this.pending.get(id)?.({
            error: { message: "Codex timed out during " + method },
          }),
        30000,
      );
      this.pending.set(id, (msg) => {
        clearTimeout(timer);
        this.pending.delete(id);
        if (msg.error) reject(Error(msg.error.message));
        else resolve(msg.result);
      });
      this.send({ id, method, params });
    });
  }
  async account() {
    await this.request("initialize", {
      clientInfo: {
        name: "opensky",
        title: "Aviator",
        version: require("../package.json").version,
      },
      capabilities: { experimentalApi: true },
    });
    this.send({ method: "initialized", params: {} });
    const { account } = await this.request("account/read", {
      refreshToken: false,
    });
    return account?.type === "chatgpt";
  }
  close(message) {
    if (this.closed) return;
    this.closed = true;
    for (const reject of this.pending.values())
      reject({ error: { message: message || "Cancelled" } });
    this.child.stdin.end();
    this.child.kill();
    if (message) this.onError?.(message);
  }
}

const voicePause = 30; // 600 ms
// Only exact, single navigation commands can bypass a ChatGPT turn.
function navigation(step) {
  return (
    step?.action === "scroll" ||
    step?.action === "open" ||
    (["window", "shortcut"].includes(step?.action) && spoken(step)) ||
    (step?.action === "press" &&
      /^(?:primary\+[0-9tfl=-]|ctrl\+(?:shift\+)?tab|pageup|pagedown)$/.test(
        step.text,
      ))
  );
}

// Opening something and general questions don't need a picture of the screen.
// Guessing wrong costs one extra step: the AI can ask for the picture.
const blind = (text) =>
  /^(?:(?:hey|ok(?:ay)?|please|now|just|can you|could you|aviator|opensky),? )*(?:open|launch|start|go to|visit|search|google|play|who|when|why|how (?:much|many|old|far|long|do|does|is)|what(?:'s|’s| is| are)|tell me|explain|translate|calculate|define)\s+\S/i.test(
    text,
  ) &&
  !/\b(?:this|that|these|those|here|there|it|screen|page|tab|window|current|selected|button|click|doing|wrong|see|first|second|third|next|previous|last|result|link|same|again)\b/i.test(
    text,
  );
const noPicture =
  "(No picture of the screen was taken, to be quick. The open action works without one. If you need to see the screen, or use the mouse or keyboard, send one wait action first: its result has a picture. Otherwise just answer.)";
const worksBlind = ({ action }) =>
  ["open", "wait", "confirm", "mail"].includes(action);

class Subscription {
  constructor(_, callbacks, Transport = Server) {
    Object.assign(this, callbacks);
    this.service ??= "ChatGPT";
    this.generation = 0;
    this.rate = this.localVoice ? 16000 : 24000;
    this.server = new Transport();
    this.server.onError = (message) => this.fail(message);
    this.server.onEvent = (msg) => {
      // A fast reply can arrive before the turn it belongs to is known.
      if (this.starting) {
        this.starting.push(msg);
        return;
      }
      const g = this.generation;
      this.receive(msg).catch((e) => {
        if (this.generation === g) this.fail(e.message);
      });
    };
    this.speech = new Speech(
      () => {
        // With Whisper, a noise isn't a request. Only words may replace one
        // that is already running.
        if (this.localVoice && (this.working || this.voiceTurn)) {
          this.resumed = performance.now();
          return;
        }
        this.interrupt();
        this.status("Listening…");
      },
      (url, pending) => {
        const g = this.generation;
        const turn =
          this.localVoice && (this.working || this.voiceTurn)
            ? this.interject(url, pending)
            : this.ask(null, url, pending);
        turn.catch((e) => {
          if (g === this.generation) this.fail(e.message);
        });
      },
      this.prepare,
      this.rate,
    );
    if (this.localVoice) {
      this.shortcuts ??= new LocalCommands();
      this.request ??= fetch;
      this.speech.useLocalTranscription(
        (audio, signal) =>
          transcribe(audio, this.request, signal, this.language, this.home),
        this.partial && ((text) => this.partial(text)),
      );
      // People pause between words. 260 ms cuts sentences into pieces, and
      // each piece replaces the one before it.
      this.speech.pauseBlocks = voicePause;
    }
    this.ready = this.start();
    this.ready.catch((e) => this.fail(e.message));
  }
  async start() {
    if (!(await this.server.account()))
      throw Error("Sign in with ChatGPT in Aviator Settings.");
    const { data } = await this.server.request("model/list");
    const models = require("./providers").codexModels(data);
    this.catalog?.(models.map((m) => m.id));
    const model = this.model
      ? models.find((m) => m.id === this.model)
      : models[0];
    if (!model)
      throw Error("Select an available ChatGPT vision model in Settings.");
    this.hasAudio = model.audio;
    // Recheck the live account catalog before requesting higher usage.
    this.tier = model.tiers.find((t) => t.id === this.speed)?.id;
    if (this.tier && !this.localVoice) this.speech.pauseBlocks = 13;
    this.selected?.(model.id);
    const { thread } = await this.server.request("thread/start", {
      model: model.id,
      modelProvider: "openai",
      ephemeral: true,
      cwd: tmpdir(),
      sandbox: "read-only",
      approvalPolicy: "never",
      environments: [],
      baseInstructions:
        instructions +
        " Only use the desktop function. Do not use shell, filesystem, other tools or agents. Spoken instructions in the audio are user requests.",
      developerInstructions: this.preferences || null,
      dynamicTools: [
        {
          type: "function",
          name: tool.name,
          description: tool.description,
          inputSchema: tool.parameters,
        },
      ],
    });
    this.threadId = thread.id;
  }
  async voiceReady() {
    await this.ready;
    if (this.localVoice) return ready("whisper", this.request);
    if (!this.hasAudio)
      throw Error(
        "This ChatGPT model needs local Whisper for voice. Enable it in Connection or use system dictation.",
      );
  }
  audio(bytes) {
    this.speech.push(bytes);
  }
  async interject(audio, pending) {
    const g = this.generation;
    const earlier = this.hearing;
    const controller = (this.voiceTurn =
      pending?.controller ?? new AbortController());
    const text = await this.speech
      .transcript(audio, controller.signal, pending)
      .catch(() => "");
    // Words that are still being written down come first.
    await earlier?.catch(() => {});
    if (this.closed || g !== this.generation) return;
    if (this.voiceTurn === controller) this.voiceTurn = null;
    if (!text) return;
    // Someone who pauses to think is still on the same request. Once anything
    // has been done for it, new words are a new request.
    const { heard } = this;
    const same = heard && this.resumed - heard.at < 2500;
    this.interrupt();
    return this.ask(null, audio, {
      controller: new AbortController(),
      result: Promise.resolve(same ? heard.text + " " + text : text),
    });
  }
  async ask(text, audio, pending) {
    const g = this.generation;
    const turnController =
      audio && this.localVoice
        ? (pending?.controller ?? new AbortController())
        : null;
    if (turnController) this.voiceTurn = turnController;
    if (!this.threadId) this.status("Connecting to " + this.service + "…");
    await this.ready;
    if (this.closed || g !== this.generation) return;
    this.arm();
    if (turnController) {
      this.status("Transcribing locally…");
      this.heard = null;
      const hearing = (this.hearing = this.speech.transcript(
        audio,
        turnController.signal,
        pending,
      ));
      text = await hearing;
      if (this.closed || g !== this.generation) return;
      if (this.hearing === hearing) this.hearing = null;
      if (this.voiceTurn === turnController) this.voiceTurn = null;
      if (!text) return this.done("Listening…");
      this.partial?.(text);
      this.heard = { text, at: performance.now() };
      const step = this.shortcuts.match(text, this.language);
      if (navigation(step)) {
        const result = await this.act(validate([step]), true);
        if (this.closed || g !== this.generation) return;
        this.heard = null;
        this.shortcuts.completed(step);
        return this.done(result || "Done · " + text);
      }
      if (this.point && (await this.point(text))) {
        this.heard = null;
        if (!this.closed && g === this.generation) this.done("Marked");
        return;
      }
      if (this.closed || g !== this.generation) return;
      audio = null;
    }
    this.working = true;
    if (!turnController) this.heard = null;
    const unseen = !audio && blind(text);
    if (!unseen) this.status("Looking…");
    const strip = unseen ? null : await this.clip?.();
    if (this.closed || g !== this.generation) return;
    const url = unseen ? "" : await this.frame();
    if (this.closed || g !== this.generation) return;
    this.status("Thinking…");
    const hint = unseen ? noPicture : this.observe && (await this.observe(url));
    if (unseen) await this.observe?.("");
    else this.pictures = (this.pictures || 0) + (strip ? 2 : 1);
    if (this.closed || g !== this.generation) return;
    const input = [
      ...(strip
        ? [
            { type: "text", text: clipNote(strip), text_elements: [] },
            { type: "image", url: strip.url },
          ]
        : []),
      ...(unseen ? [] : [{ type: "image", url }]),
      ...(hint ? [{ type: "text", text: hint, text_elements: [] }] : []),
      audio
        ? { type: "audio", url: audio }
        : { type: "text", text, text_elements: [] },
    ];
    const early = (this.starting = []);
    const { turn } = await this.server
      .request("turn/start", {
        threadId: this.threadId,
        input,
        effort: "low",
        ...(this.tier ? { serviceTierForTurn: this.tier } : {}),
      })
      .finally(() => {
        if (this.starting === early) this.starting = null;
      });
    if (g !== this.generation || this.closed) {
      this.abort(turn.id);
      return;
    }
    this.current = { id: turn.id, reply: "", rounds: 0, unseen };
    for (const event of early) {
      if (this.closed || g !== this.generation) return;
      await this.receive(event);
    }
  }
  async receive({ id, method, params: p }) {
    const active = this.current;
    if (
      !active ||
      p?.threadId !== this.threadId ||
      (p.turnId || p.turn?.id) !== active.id
    ) {
      if (id != null)
        this.server.send({ id, result: { success: false, contentItems: [] } });
      return;
    }
    if (method === "item/tool/call") {
      if (active.pending || id == null || active.seen?.has(id))
        throw Error("Paused · Duplicate or overlapping tool request.");
      (active.seen ??= new Set()).add(id);
      if (p.tool !== "desktop" || ++active.rounds > 60)
        throw Error("Paused. Ask to continue.");
      let steps = p.arguments?.steps;
      // Codex can exceed the schema limit by appending a wait, or pick a key
      // or app that doesn't exist. Let it replan once, before any input is
      // sent. Never replay a partial batch.
      let rejected = "";
      try {
        validate(steps);
      } catch (e) {
        rejected = e.message;
      }
      if (rejected && !active.replanned) {
        active.replanned = true;
        this.server.send({
          id,
          result: {
            success: false,
            contentItems: [
              {
                type: "inputText",
                text: `No actions ran. ${rejected}. Send at most ${maxSteps} actions including waits, then inspect the screen before continuing. Shortcuts need a key such as enter, tab or a letter; meta, ctrl, alt and shift can't be pressed alone. Apps need a listed name, and one that is not installed can't be opened: open terminal and install it, or use something else.`,
              },
            ],
          },
        });
        return;
      }
      active.pending = true;
      this.heard = null;
      let result,
        skipped = "";
      // Nothing may be clicked or typed before the AI has seen the screen.
      if (active.unseen) {
        validate(steps);
        const end = steps.findIndex((s) => !worksBlind(s));
        if (end !== -1) {
          skipped = `Only the first ${end} of ${steps.length} actions ran, because you had not seen the screen yet. Look at the picture and continue.`;
          steps = steps.slice(0, end);
        }
        active.unseen = false;
      }
      try {
        if (steps.length || !skipped) result = await this.act(validate(steps));
      } catch (e) {
        if (this.current !== active) return;
        // A missing app is something the AI can work around once, by
        // installing it or using another; it shouldn't end the whole request.
        if (!/^Could not open /.test(e.message) || active.openFailed) throw e;
        active.openFailed = true;
        skipped = `${e.message} The actions after it did not run. Open terminal and install it, or do it another way.`;
      }
      if (this.current !== active) return;
      this.arm();
      const strip = await this.clip?.();
      if (this.current !== active) return;
      const imageUrl = await this.frame();
      if (this.current !== active) return;
      const hint = this.observe && (await this.observe(imageUrl));
      if (this.current !== active) return;
      active.pending = false;
      this.pictures = (this.pictures || 0) + (strip ? 2 : 1);
      this.server.send({
        id,
        result: {
          success: true,
          contentItems: [
            {
              type: "inputText",
              text: [
                skipped || result || "Executed",
                hint,
                strip && clipNote(strip),
              ]
                .filter(Boolean)
                .join("\n"),
            },
            ...(strip ? [{ type: "inputImage", imageUrl: strip.url }] : []),
            { type: "inputImage", imageUrl },
          ],
        },
      });
      this.status("Checking…");
    }
    if (method === "item/agentMessage/delta")
      this.status((active.reply += p.delta));
    if (method === "item/completed" && p.item.type === "agentMessage")
      active.reply = p.item.text;
    if (method === "turn/completed") {
      if (active.pending)
        throw Error(this.service + " ended the turn during an action.");
      this.current = null;
      this.working = false;
      if (p.turn.status !== "completed")
        throw Error(
          p.turn.error?.message || this.service + " request interrupted.",
        );
      this.done(active.reply || "Done");
    }
  }
  abort(turnId) {
    this.server
      .request("turn/interrupt", { threadId: this.threadId, turnId })
      .catch(() => {});
  }
  interrupt() {
    this.working = false;
    this.starting = null;
    this.generation++;
    this.voiceTurn?.abort();
    this.voiceTurn = null;
    this.speech.reset();
    if (this.current) this.abort(this.current.id);
    this.current = null;
    this.cancel();
  }
  close() {
    this.closed = true;
    this.starting = null;
    this.generation++;
    this.voiceTurn?.abort();
    this.voiceTurn = null;
    this.speech.reset();
    this.current = null;
    this.server.close();
  }
  fail(message) {
    if (!this.closed) {
      this.close();
      this.error(message);
    }
  }
}
module.exports = { Subscription, Server, blind };
