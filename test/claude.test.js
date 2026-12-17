const test = require("node:test");
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { setImmediate: tick } = require("node:timers/promises");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { saveConfig, modelSettings } = require("../app/providers");
const { endpoint } = require("../app/local-services");

// A placeholder CLI keeps these tests offline. spawn is replaced, so it never runs.
const home = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-claude-"));
fs.writeFileSync(
  path.join(home, process.platform === "win32" ? "claude.exe" : "claude"),
  "",
);
const spawn = childProcess.spawn;
const savedPath = process.env.PATH;
let cli;
let signedOut = false;
childProcess.spawn = (program, args, options) => {
  cli = new EventEmitter();
  Object.assign(cli, { program, args, options, sent: [] });
  cli.stdin = new PassThrough();
  cli.stdout = new PassThrough();
  cli.kill = () => (cli.killed = true);
  const child = cli;
  child.stdin.on("data", (data) => {
    for (const line of String(data).trim().split("\n")) {
      const msg = JSON.parse(line);
      child.sent.push(msg);
      if (msg.request?.subtype === "initialize")
        child.say({
          type: "control_response",
          response: {
            subtype: "success",
            request_id: msg.request_id,
            response: signedOut
              ? { ...info, account: { tokenSource: "none" } }
              : info,
          },
        });
    }
  });
  child.say = (msg) => child.stdout.write(JSON.stringify(msg) + "\n");
  return child;
};
process.env.PATH = home;
const { Claude, Session, claudeModels } = require("../app/claude");
test.after(() => {
  childProcess.spawn = spawn;
  process.env.PATH = savedPath;
  fs.rmSync(home, { recursive: true, force: true });
});

const info = {
  account: { subscriptionType: "Claude Pro" },
  models: [
    { value: "default", displayName: "Default (recommended)" },
    { value: "sonnet", displayName: "Sonnet 5.5" },
    { value: "claude-sonnet-5", displayName: "Sonnet 5", overflow: true },
  ],
};
const frame = "data:image/jpeg;base64,AAAA";
const settle = async () => {
  for (let i = 0; i < 12; i++) await tick();
};
function client(overrides = {}) {
  const events = [];
  const bot = new Claude(null, {
    model: "sonnet",
    preferences: "Be brief.",
    arm() {},
    cancel() {},
    status() {},
    frame: async () => {
      events.push("frame");
      return frame;
    },
    act: async (steps) => {
      events.push(steps);
    },
    done: (s) => events.push(s),
    error: (e) => events.push(e),
    ...overrides,
  });
  return { bot, events, child: cli };
}
const steps = [{ action: "label", x: 123, y: 456, text: "Hi" }];
const toolUse = (child, id, message) =>
  child.say({
    type: "assistant",
    message: { id: message, content: [{ type: "tool_use", id }] },
  });
const mcp = (child, id, method, params) =>
  child.say({
    type: "control_request",
    request_id: "req-" + id,
    request: {
      subtype: "mcp_message",
      server_name: "opensky",
      message: { jsonrpc: "2.0", id, method, params },
    },
  });
const call = (child, id, message) => {
  toolUse(child, "use-" + id, message);
  mcp(child, id, "tools/call", {
    name: "desktop",
    arguments: { steps },
    _meta: { "claudecode/toolUseId": "use-" + id },
  });
};
const answerTo = (child, id) =>
  child.sent.find((m) => m.response?.request_id === "req-" + id)?.response
    .response.mcp_response;
const users = (child) => child.sent.filter((m) => m.type === "user");

test("Claude Code gets one tool, no settings and no API keys", () => {
  const keys = [
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "OPENAI_API_KEY",
    "GEMINI_API_KEY",
    "OPENSKY_CUSTOM_API_KEY",
  ];
  const saved = { ...process.env };
  for (const key of keys) process.env[key] = "sample-" + key;
  new Session({ model: "sonnet", system: "Hi" }).close();
  for (const key of keys) {
    assert.equal(cli.options.env[key], undefined, key);
    if (key in saved) process.env[key] = saved[key];
    else delete process.env[key];
  }
  const value = (flag) => cli.args[cli.args.indexOf(flag) + 1];
  assert.equal(value("--tools"), "");
  assert.equal(value("--setting-sources"), "");
  assert.equal(value("--allowedTools"), "mcp__opensky__desktop");
  assert.equal(value("--permission-mode"), "dontAsk");
  assert.equal(value("--model"), "sonnet");
  for (const flag of ["--strict-mcp-config", "--no-session-persistence"])
    assert(cli.args.includes(flag), flag);
  assert(!cli.args.some((a) => /dangerously|bypass/i.test(a)));
  assert(cli.killed);
});

test("the model list drops duplicates, older models and unusable IDs", () => {
  assert.deepEqual(claudeModels(info.models), [
    { id: "sonnet", name: "Sonnet 5.5" },
  ]);
  assert.deepEqual(claudeModels([{ value: "opus[1m]" }]), []);
  assert.deepEqual(claudeModels(), []);
});

test("a signed-out CLI never captures the screen", async () => {
  signedOut = true;
  const { bot, events, child } = client();
  signedOut = false;
  await assert.rejects(bot.ask("hello"), /Sign in to Claude Code/);
  assert(!events.includes("frame"));
  assert.equal(users(child).length, 0);
  assert(bot.closed);
});

test("a turn sends the screen, runs the tool and returns a new screen", async () => {
  const { bot, events, child } = client({ act: async () => "Marked" });
  await bot.ask("show me");
  await settle();
  assert.deepEqual(users(child)[0].message.content, [
    {
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: "AAAA" },
    },
    { type: "text", text: "show me" },
  ]);
  mcp(child, 1, "tools/list");
  call(child, 2, "reply-1");
  await settle();
  assert.deepEqual(
    answerTo(child, 1).result.tools.map((t) => t.name),
    ["desktop"],
  );
  assert.deepEqual(answerTo(child, 2).result, {
    isError: false,
    content: [
      { type: "text", text: "Marked" },
      { type: "image", data: "AAAA", mimeType: "image/jpeg" },
    ],
  });
  child.say({ type: "result", is_error: false, result: "Done here" });
  await settle();
  assert.equal(events.at(-1), "Done");
  bot.close();
});

test("a second call planned from the same screen does not run", async () => {
  const { bot, events, child } = client();
  await bot.ask("go");
  call(child, 1, "reply-1");
  await settle();
  call(child, 2, "reply-1");
  await settle();
  assert.equal(events.filter(Array.isArray).length, 1);
  assert.equal(answerTo(child, 2).result.isError, true);
  assert.match(answerTo(child, 2).result.content[0].text, /No actions ran/);
  call(child, 3, "reply-2");
  await settle();
  assert.equal(events.filter(Array.isArray).length, 2);
  bot.close();
});

test("only the last reply is shown", async () => {
  const shown = [];
  const { bot, events, child } = client({ status: (s) => shown.push(s) });
  await bot.ask("go");
  const say = (text) => {
    child.say({ type: "stream_event", event: { type: "message_start" } });
    child.say({
      type: "stream_event",
      event: {
        type: "content_block_delta",
        delta: { type: "text_delta", text },
      },
    });
  };
  say("First");
  say("Second");
  child.say({ type: "result", is_error: false, result: "Second" });
  await settle();
  assert.deepEqual(shown.slice(-2), ["First", "Second"]);
  assert.equal(events.at(-1), "Second");
  bot.close();
});

test("stopping blocks late actions and the next request waits its turn", async () => {
  const { bot, events, child } = client();
  await bot.ask("first");
  bot.interrupt();
  call(child, 1, "reply-1");
  await settle();
  assert(child.sent.some((m) => m.request?.subtype === "interrupt"));
  assert.equal(events.filter(Array.isArray).length, 0);
  assert.equal(answerTo(child, 1).result.isError, true);
  const next = bot.ask("second");
  await settle();
  assert.equal(users(child).length, 1);
  child.say({ type: "result", is_error: true, subtype: "error" });
  await next;
  await settle();
  assert.equal(users(child).length, 2);
  assert(!bot.closed);
  child.say({ type: "result", is_error: false, result: "" });
  await settle();
  assert.equal(events.at(-1), "Done");
  bot.close();
});

test("plan limits and expired sign-ins are reported without a retry", async () => {
  for (const [result, expected] of [
    ["You've hit your limit", /hit your limit/],
    ["Not logged in · Please run /login", /Sign in to Claude Code/],
  ]) {
    const { bot, events, child } = client();
    await bot.ask("go");
    child.say({ type: "result", is_error: true, result });
    await settle();
    assert.match(events.at(-1), expected);
    assert(bot.closed);
    assert.equal(users(child).length, 1);
  }
});

test("Claude speech always stays with local Whisper", async () => {
  const urls = [];
  const { bot, child } = client({
    language: "en",
    localVoice: false,
    request: async (url) => {
      urls.push(url);
      return url.endsWith("/health")
        ? Response.json({ status: "ok" })
        : Response.json({ text: "Open the second result" });
    },
  });
  await bot.voiceReady();
  await bot.ask(null, "data:audio/wav;base64,AA==");
  await settle();
  assert(urls.every((url) => url.startsWith(endpoint("whisper"))));
  assert.deepEqual(users(child)[0].message.content[1], {
    type: "text",
    text: "Open the second result",
  });
  bot.close();
});

test("Claude can be saved without a key and keeps the ChatGPT choice", () => {
  const before = { provider: "chatgpt", models: { chatgpt: "mock" } };
  const next = saveConfig(
    before,
    { provider: "claude", model: "sonnet", preferences: "" },
    {},
    {},
  );
  assert.equal(next.provider, "claude");
  assert.deepEqual(next.models, { chatgpt: "mock", claude: "sonnet" });
  assert.equal(modelSettings({}, {}).claude, "sonnet");
});
