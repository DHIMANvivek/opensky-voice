const test = require("node:test");
const assert = require("node:assert/strict");
const { watchSound } = require("../app/mac-sound");

function computer({ running = 1, players = [], old = false } = {}) {
  return {
    read(object, name) {
      if (name === "dOut") return [110];
      if (name === "gone") return [running];
      if (name === "prs#") {
        if (old) throw Error("macOS has no prs#");
        return players.map((_, i) => 200 + i);
      }
      const player = players[object - 200];
      if (player.gone) throw Error("It has quit");
      return name === "piro" ? [player.plays ? 1 : 0] : [player.pid];
    },
    program: (pid) => players.find((p) => p.pid === pid).name,
  };
}
const plays = (state, own = [1]) => watchSound(() => own, computer(state))();

test("a browser that plays a video is heard, a silent one is not", () => {
  const chrome = { pid: 7, name: "Google Chrome Helper" };
  assert.equal(plays({ players: [{ ...chrome, plays: true }] }), true);
  assert.equal(plays({ players: [chrome] }), false);
  assert.equal(
    plays({ running: 0, players: [{ ...chrome, plays: true }] }),
    false,
  );
});
test("Aviator itself, Siri's listener and programs that quit don't count", () => {
  const players = [
    { pid: 1, name: "Aviator", plays: true },
    { pid: 8, name: "corespeechd", plays: true },
    { gone: true },
  ];
  assert.equal(plays({ players }), false);
});
test("an older macOS only says whether the speakers are in use", () => {
  assert.equal(plays({ old: true }), true);
  assert.equal(plays({ old: true, running: 0 }), false);
});
test(
  "this Mac answers the question",
  { skip: process.platform !== "darwin" },
  () => assert.equal(typeof watchSound()(), "boolean"),
);
