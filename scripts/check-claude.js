// Sends a synthetic screen through your signed-in Claude Code and uses some of
// your plan allowance. It simulates the desktop and never captures the screen.
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const { Claude } = require("../app/claude");

function screen(label) {
  const jpeg = execFileSync("magick", [
    ...["-size", "1440x810", "xc:#e8eaed", "-fill", "#1a73e8"],
    ...["-draw", "rectangle 1000,600 1200,660", "-fill", "white"],
    ...["-pointsize", "28", "-draw", "text 1050,640 '" + label + "'", "jpg:-"],
  ]);
  return "data:image/jpeg;base64," + jpeg.toString("base64");
}
const model = process.argv[2] || "sonnet";
let label = "Play";
let finish;
let started;
const actions = [];
const since = () => Math.round(performance.now() - started) + " ms";
const bot = new Claude(null, {
  model,
  preferences: "",
  arm() {},
  cancel() {},
  status() {},
  frame: async () => screen(label),
  act: async (steps) => {
    console.log(since(), JSON.stringify(steps));
    actions.push(...steps);
    if (steps.some((s) => s.action === "click")) label = "Pause";
  },
  done: (text) => finish.resolve(text),
  error: (message) => finish.reject(Error(message)),
});
async function ask(text) {
  finish = Promise.withResolvers();
  started = performance.now();
  bot.ask(text).catch(() => {});
  const reply = await finish.promise;
  console.log(since(), "reply:", reply);
  return reply;
}
(async () => {
  await ask("Click the Play button.");
  const click = actions.find((s) => s.action === "click");
  assert(click, "Claude did not click");
  assert(click.x > 694 && click.x < 834 && click.y > 740 && click.y < 815);
  bot.ask("Keep clicking the button until I stop you.");
  await new Promise((resolve) => setTimeout(resolve, 900));
  bot.interrupt();
  const before = actions.length;
  assert.match(
    await ask("Do not act. What does the button say now? One word."),
    /pause/i,
  );
  assert.equal(actions.length, before, "An action ran after Stop");
  console.log("Passed with", model);
})()
  .catch((e) => {
    console.error("FAILED", e.message);
    process.exitCode = 1;
  })
  .finally(() => bot.close());
