const test = require("node:test");
const assert = require("node:assert/strict");
const { blind } = require("../app/codex");
const { Subscription } = require("../app/codex");
test("only requests that don't depend on the screen go without a picture", () => {
  for (const text of [
    "Open YouTube and search for cricket",
    "hey aviator, open WhatsApp",
    "what is the capital of France",
    "Search Google for cricket score",
  ])
    assert(blind(text), text);
  for (const text of [
    "open the second video",
    "what is this",
    "close the window",
    "type hello",
    "what is on my screen",
    "draw a cat",
    "play it again",
  ])
    assert(!blind(text), text);
});
test("without a picture nothing is clicked or typed until the AI has seen one", async () => {
  const sent = [],
    acted = [];
  let frames = 0;
  class Mock {
    account() {
      return true;
    }
    async request(method, p) {
      sent.push({ method, p });
      if (method === "model/list")
        return { data: [{ model: "mock", inputModalities: ["image"] }] };
      if (method === "thread/start") return { thread: { id: "test" } };
      if (method === "turn/start") return { turn: { id: "turn" } };
    }
    send(msg) {
      sent.push(msg);
    }
    close() {}
  }
  const bot = new Subscription(
    null,
    {
      arm() {},
      cancel() {},
      status() {},
      done() {},
      error: (e) => assert.fail(e),
      preferences: "",
      frame: async () => "picture " + ++frames,
      act: async (steps) => void acted.push(...steps.map((s) => s.action)),
    },
    Mock,
  );
  await bot.ask("open youtube");
  const turn = sent.find((m) => m.method === "turn/start");
  assert(!turn.p.input.some((i) => i.type === "image"));
  assert.equal(frames, 0);
  const call = (id, steps) =>
    bot.receive({
      id,
      method: "item/tool/call",
      params: {
        threadId: "test",
        turnId: "turn",
        tool: "desktop",
        arguments: { steps },
      },
    });
  await call(1, [
    { action: "open", text: "https://youtube.com" },
    { action: "click", x: 5, y: 5 },
  ]);
  assert.deepEqual(acted, ["open"]);
  const [note, picture] = sent.at(-1).result.contentItems;
  assert.match(note.text, /first 1 of 2/);
  assert.equal(picture.imageUrl, "picture 1");
  await call(2, [{ action: "click", x: 5, y: 5 }]);
  assert.deepEqual(acted, ["open", "click"]);
});
