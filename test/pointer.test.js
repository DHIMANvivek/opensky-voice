const test = require("node:test");
const assert = require("node:assert/strict");
const { strokes, draw } = require("../app/pointer");
const { usesMail } = require("../app/mail");

function fake() {
  const events = [];
  return {
    events,
    move: (x, y) => events.push([+x.toFixed(3), +y.toFixed(3)]),
    button: (down) => events.push(down ? "down" : "up"),
    sync: async () => events.push("sync"),
  };
}
const now = async () => {};

test("a drawing is read as lines of points", () => {
  assert.deepEqual(strokes("0,0 1000,500;\n 10.5,20 ;"), [
    [
      [0, 0],
      [1000, 500],
    ],
    [[10.5, 20]],
  ]);
  for (const bad of [
    "",
    ";",
    "1",
    "1,2,3",
    "-1,5",
    "5,1001",
    "a,b",
    "1e3,5",
    null,
    Array(601).fill("1,1").join(" "),
  ])
    assert.throws(() => strokes(bad), /Invalid drawing/);
});
test("the button is held along a line and lifted between lines", async () => {
  const pointer = fake();
  await draw(pointer, strokes("100,100 150,100; 900,900"), now, now);
  assert.deepEqual(pointer.events, [
    [0.1, 0.1],
    "down",
    [0.125, 0.1],
    [0.15, 0.1],
    "up",
    [0.9, 0.9],
    "down",
    [0.9, 0.9],
    "up",
    "sync",
  ]);
});
test("stopping a drawing releases the button", async () => {
  const pointer = fake();
  let points = 0;
  await assert.rejects(
    draw(
      pointer,
      strokes("100,100 200,100 300,100; 500,500 600,600"),
      async () => {
        if (++points === 3) throw Error("Cancelled");
      },
      now,
    ),
    /Cancelled/,
  );
  assert.equal(pointer.events.at(-1), "up");
  assert.equal(pointer.events.filter((e) => e === "down").length, 1);
});
test("drawing over a mail window needs permission", () => {
  const monitors = [{ id: 0, name: "A", activeWorkspace: { id: 1 } }];
  const win = (title, x) => ({
    title,
    monitor: 0,
    at: [x, 0],
    size: [500, 1000],
    workspace: { id: 1 },
    focusHistoryID: 0,
  });
  const clients = [
    win("Inbox - Gmail - Google Chrome", 0),
    win("skribbl", 500),
  ];
  const at = (x) =>
    usesMail({ action: "draw" }, { clients, monitors }, { x, y: 5 }, 1);
  assert.equal(at(100), true);
  assert.equal(at(700), false);
});
