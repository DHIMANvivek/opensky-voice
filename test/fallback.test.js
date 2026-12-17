const test = require("node:test");
const assert = require("node:assert/strict");
const { Fallback, choices, unavailable } = require("../app/fallback");
const defaults = { claude: "sonnet" };

test("the next AI takes over while one rests, then the first returns", () => {
  let now = 0;
  const backups = new Fallback(1000, () => now);
  const list = choices({
    provider: "chatgpt",
    models: { chatgpt: "a", claude: "sonnet" },
    catalog: ["a", "b"],
    defaults,
  });
  assert.deepEqual(
    list.map((c) => c.provider + " " + c.model),
    ["chatgpt a", "chatgpt b", "claude sonnet"],
  );
  for (const expected of list) {
    assert.deepEqual(backups.pick(list), expected);
    backups.failed(expected);
  }
  assert.equal(backups.pick(list), undefined);
  now = 1001;
  assert.deepEqual(backups.pick(list), list[0]);
});
test("paid connections are used only with a saved key", () => {
  const list = choices({
    provider: "claude",
    models: { chatgpt: "", claude: "opus", gemini: "g", api: "r" },
    saved: { gemini: { saved: true }, api: { saved: false, env: "X" } },
    defaults,
  });
  assert.deepEqual(
    list.map((c) => c.provider),
    ["claude", "chatgpt", "gemini"],
  );
});
test("only trouble with the AI switches, never a refusal or a takeover", () => {
  for (const message of [
    "exceeded retry limit, last status: 429 Too Many Requests",
    "You've hit your usage limit.",
    "Sign in with ChatGPT in Opensky Settings.",
    "Claude Code stopped. Update it and retry.",
    "ChatGPT did not answer.",
  ])
    assert(unavailable(message), message);
  for (const message of [
    "Stopped · You didn’t allow that.",
    "Paused · You took control",
    "Paused · That action had no visible effect.",
    "Cancelled",
    "Unsupported app",
  ])
    assert(!unavailable(message), message);
});
