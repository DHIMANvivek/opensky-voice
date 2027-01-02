const { spawn } = require("node:child_process");
const { homedir, tmpdir } = require("node:os");
const { join, delimiter } = require("node:path");
const { existsSync } = require("node:fs");
const { tool } = require("./commands");
const { instructions } = require("./realtime");
const { Subscription } = require("./codex");
const { createInterface } = require("node:readline");

const signIn =
  "Sign in to Claude Code. Run “claude auth login” in a terminal, then retry.";
const server = "opensky";
const toolName = "mcp__" + server + "__" + tool.name;
// Use the Claude Code sign-in. Never fall back to API billing or hand another
// provider's key to the CLI.
const hidden = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
  "CLAUDECODE",
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
  "OPENROUTER_API_KEY",
  "GEMINI_API_KEY",
  "AI_GATEWAY_API_KEY",
  "OPENSKY_CUSTOM_API_KEY",
];

function command() {
  const win = process.platform === "win32";
  const home = homedir();
  const folders = [
    join(home, ".local", "bin"),
    ...(process.env.PATH || "").split(delimiter),
    join(home, ".claude", "local"),
    join(home, ".local", "share", "mise", "shims"),
    ...(win
      ? [join(process.env.APPDATA || home, "npm")]
      : ["/opt/homebrew/bin", "/usr/local/bin"]),
  ];
  for (const dir of folders.filter(Boolean)) {
    const file = join(dir, win ? "claude.exe" : "claude");
    if (existsSync(file)) return file;
    // On Windows npm puts only scripts in its folder, and those can't be started
    // without a shell. The program itself is inside the package.
    const installed = join(
      ...[dir, "node_modules", "@anthropic-ai", "claude-code", "bin"],
      "claude.exe",
    );
    if (win && existsSync(installed)) return installed;
  }
  throw Error("Install Claude Code, then reopen Settings.");
}

// The desktop function is the only tool. Built-in tools, other MCP servers,
// settings files, hooks and skills are all off, and nothing is saved to disk.
function options({ model, system } = {}) {
  return [
    "--print",
    "--verbose",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--include-partial-messages",
    "--no-session-persistence",
    "--disable-slash-commands",
    "--no-chrome",
    "--setting-sources",
    "",
    "--tools",
    "",
    "--strict-mcp-config",
    "--mcp-config",
    JSON.stringify({ mcpServers: { [server]: { type: "sdk", name: server } } }),
    "--allowedTools",
    toolName,
    "--permission-mode",
    "dontAsk",
    "--effort",
    "low",
    ...(model ? ["--model", model] : []),
    ...(system ? ["--system-prompt", system] : []),
  ];
}

function image(url) {
  const match = /^data:(image\/(?:jpeg|png));base64,(.+)$/s.exec(url || "");
  return match && { type: match[1], data: match[2] };
}

// Runs Claude Code and offers the same small interface as the Codex server, so
// both subscriptions share one implementation of turns, speech and stopping.
class Session {
  constructor(settings) {
    const env = { ...process.env };
    for (const name of hidden) delete env[name];
    this.child = spawn(command(), options(settings), {
      env,
      cwd: tmpdir(),
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    this.pending = new Map();
    this.messages = new Map();
    this.seq = 0;
    this.child.once("error", () =>
      this.close("Could not launch Claude Code. Check the installation."),
    );
    this.child.once("exit", () =>
      this.close("Claude Code stopped. Update it and retry."),
    );
    this.child.stdin.on("error", () =>
      this.close("Lost the connection to Claude Code."),
    );
    createInterface({ input: this.child.stdout }).on("line", (line) => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (!this.closed) this.receive(msg);
    });
    this.info = this.control("initialize", { sdkMcpServers: [server] });
    this.info.catch(() => {});
  }
  write(msg) {
    if (!this.closed) this.child.stdin.write(JSON.stringify(msg) + "\n");
  }
  control(subtype, params = {}) {
    if (this.closed) return Promise.reject(Error("Claude Code disconnected."));
    return new Promise((resolve, reject) => {
      const id = "opensky-" + ++this.seq;
      const finish = (error, value) => {
        clearTimeout(timer);
        this.pending.delete(id);
        if (error) reject(Error(error));
        else resolve(value);
      };
      const timer = setTimeout(
        () => finish("Claude Code timed out during " + subtype),
        30000,
      );
      this.pending.set(id, finish);
      this.write({
        type: "control_request",
        request_id: id,
        request: { subtype, ...params },
      });
    });
  }
  // Starting the CLI reports the account and models without using a model.
  async account() {
    const { account } = await this.info;
    return !!account && account.tokenSource !== "none";
  }
  async models() {
    return claudeModels((await this.info).models);
  }
  async request(method, params) {
    if (method === "turn/start") return this.startTurn(params.input);
    if (method === "turn/interrupt") return this.stopTurn(params.turnId);
    throw Error("Unsupported request");
  }
  async startTurn(input) {
    // A message sent early would join the turn that is still being cancelled.
    while (this.turn) await this.turn.ended;
    if (this.closed) throw Error("Claude Code disconnected.");
    const content = input.map((item) => {
      if (item.type === "text") return { type: "text", text: item.text };
      const picture = item.type === "image" && image(item.url);
      if (!picture) throw Error("No screen image for Claude.");
      return {
        type: "image",
        source: {
          type: "base64",
          media_type: picture.type,
          data: picture.data,
        },
      };
    });
    const turn = { id: "turn-" + ++this.seq };
    turn.ended = new Promise((resolve) => (turn.end = resolve));
    this.turn = turn;
    this.write({ type: "user", message: { role: "user", content } });
    return { turn: { id: turn.id } };
  }
  async stopTurn(id) {
    const turn = this.turn;
    if (turn?.id !== id || turn.timer) return;
    turn.timer = setTimeout(
      () => this.close("Claude Code did not stop in time. Ask again."),
      10000,
    );
    await this.control("interrupt");
  }
  emit(method, params, id) {
    this.onEvent?.({
      ...(id == null ? {} : { id }),
      method,
      params: {
        threadId: server,
        turnId: this.turn?.id,
        ...params,
      },
    });
  }
  receive(msg) {
    if (msg.type === "control_response") {
      const { request_id: id, subtype, error, response } = msg.response;
      this.pending.get(id)?.(
        subtype === "error" ? error || "Claude Code failed." : null,
        response || {},
      );
    }
    if (msg.type === "control_request") this.serve(msg);
    if (msg.type === "stream_event") {
      const { type, delta } = msg.event;
      // Show each reply on its own instead of appending it to the last one.
      if (type === "message_start") this.reply("");
      if (type === "content_block_delta" && delta.type === "text_delta")
        this.emit("item/agentMessage/delta", { delta: delta.text });
    }
    if (msg.type === "assistant") {
      for (const block of msg.message.content) {
        if (block.type === "tool_use")
          this.messages.set(block.id, msg.message.id);
        if (block.type === "text") this.reply(block.text);
      }
    }
    if (msg.type === "result") this.endTurn(msg);
  }
  reply(text) {
    this.emit("item/completed", { item: { type: "agentMessage", text } });
  }
  endTurn({ is_error: failed, result }) {
    const turn = this.turn;
    if (!turn) return;
    clearTimeout(turn.timer);
    this.messages.clear();
    this.acted = null;
    const message = /not logged in|\/login/i.test(result || "")
      ? signIn
      : result || "Claude Code could not finish this request.";
    this.emit("turn/completed", {
      turn: {
        id: turn.id,
        status: failed ? "failed" : "completed",
        error: failed ? { message } : null,
      },
    });
    this.turn = null;
    turn.end();
  }
  // Claude Code reaches the desktop tool through MCP messages on this pipe.
  serve({ request_id: id, request }) {
    if (request.subtype !== "mcp_message" || request.server_name !== server)
      return this.write({
        type: "control_response",
        response: {
          subtype: "error",
          request_id: id,
          error: "Unsupported request",
        },
      });
    const { id: call, method, params } = request.message;
    const answer = (body) =>
      this.write({
        type: "control_response",
        response: {
          subtype: "success",
          request_id: id,
          response: {
            mcp_response: { jsonrpc: "2.0", id: call ?? 0, ...body },
          },
        },
      });
    if (method === "initialize")
      return answer({
        result: {
          protocolVersion: params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: {
            name: server,
            version: require("../package.json").version,
          },
        },
      });
    if (method === "tools/list")
      return answer({
        result: {
          tools: [
            {
              name: tool.name,
              description: tool.description,
              inputSchema: tool.parameters,
            },
          ],
        },
      });
    if (method === "tools/call") {
      // One reply can hold several calls. The later ones were planned from a
      // screen that the first has already changed, so make Claude look again.
      const reply = this.messages.get(
        params._meta?.["claudecode/toolUseId"] ?? "",
      );
      if (reply && reply === this.acted)
        return answer({
          result: {
            isError: true,
            content: [
              {
                type: "text",
                text: "No actions ran. Send one desktop call per reply and inspect the new screen first.",
              },
            ],
          },
        });
      this.acted = reply;
      this.answer ??= new Map();
      this.answer.set(id, answer);
      return this.emit(
        "item/tool/call",
        { tool: params.name, arguments: params.arguments },
        id,
      );
    }
    if (call == null || method === "ping") return answer({ result: {} });
    answer({ error: { code: -32601, message: "Unsupported method" } });
  }
  // The result of a desktop call, in the shape the Codex server expects.
  send({ id, result }) {
    const answer = this.answer?.get(id);
    if (!answer) return;
    this.answer.delete(id);
    const content = result.contentItems.flatMap((item) => {
      if (item.type === "inputText") return [{ type: "text", text: item.text }];
      const picture = image(item.imageUrl);
      return picture
        ? [{ type: "image", data: picture.data, mimeType: picture.type }]
        : [];
    });
    if (!content.length)
      content.push({ type: "text", text: "No actions ran." });
    answer({ result: { content, isError: !result.success } });
  }
  close(message) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.turn?.timer);
    this.turn?.end();
    this.turn = null;
    for (const finish of [...this.pending.values()])
      finish(message || "Cancelled");
    this.child.stdin.end();
    this.child.kill();
    if (message) this.onError?.(message);
  }
}

// "default" repeats another entry and older models are marked as overflow.
function claudeModels(list = []) {
  return list
    .filter(
      (m) =>
        m.value !== "default" &&
        !m.overflow &&
        /^[a-zA-Z0-9._:/-]{1,160}$/.test(m.value),
    )
    .map((m) => ({ id: m.value, name: m.displayName || m.value }));
}

// Claude Code accepts text and images. Speech goes through local Whisper.
class Claude extends Subscription {
  constructor(key, callbacks, Transport = Session) {
    const settings = {
      model: callbacks.model,
      system:
        instructions +
        " Only use the desktop function. Call it once per reply, then inspect the new screenshot before calling it again." +
        (callbacks.preferences
          ? "\nUser preferences: " + callbacks.preferences
          : ""),
    };
    super(
      key,
      { ...callbacks, localVoice: true, service: "Claude" },
      class extends Transport {
        constructor() {
          super(settings);
        }
      },
    );
  }
  async start() {
    if (!(await this.server.account())) throw Error(signIn);
    const models = await this.server.models();
    if (!models.some((m) => m.id === this.model))
      throw Error("Select an available Claude model in Settings.");
    this.hasAudio = false;
    this.selected?.(this.model);
    this.threadId = server;
  }
}
module.exports = { Claude, Session, claudeModels };
