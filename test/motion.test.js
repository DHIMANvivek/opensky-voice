const test = require("node:test");
const assert = require("node:assert/strict");
const { Motion, highlights, settle } = require("../app/motion");

const width = 80,
  height = 80;
// Grass, a little different at every point, with brown moles on it.
function picture(moles = [], color = [140, 80, 50]) {
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let i = 0; i < width * height; i++) {
    const shade = (i * 7919) % 23,
      x = i % width,
      y = Math.floor(i / width);
    const mole = moles.some(
      ([mx, my]) => Math.abs(x - mx) <= 4 && Math.abs(y - my) <= 4,
    );
    const rgb = mole ? color : [100 + shade, 170 + shade, 60 + shade];
    rgb.forEach((value, c) => (pixels[i * 4 + c] = value));
  }
  return pixels;
}
function learned(...pictures) {
  const motion = new Motion(width, height);
  for (const p of pictures) motion.learn(p);
  motion.ready();
  return motion;
}
const near = (spot, x, y) =>
  Math.abs(spot.cx - x) < 1 && Math.abs(spot.cy - y) < 1;

test("finds what pops up, and ignores what was there from the beginning", () => {
  const motion = learned(picture(), picture(), picture());
  assert.deepEqual(motion.look(picture(), 1000).spots, []);
  const { spots, all } = motion.look(picture([[20, 60]]), 1040);
  assert.equal(spots.length, 1);
  assert(near(spots[0], 20, 60));
  assert.equal(all, false);
  // Two at once are two targets.
  assert.equal(
    motion.look(
      picture([
        [20, 60],
        [60, 20],
      ]),
      1080,
    ).spots.length,
    2,
  );
});

test("a target that shows while it learns doesn't become a part of the background", () => {
  const motion = learned(
    picture([[20, 20]]),
    picture([[20, 20]]),
    picture([[60, 20]]),
    picture(),
    picture([[60, 60]]),
  );
  assert.deepEqual(motion.look(picture(), 1000).spots, []);
  assert(near(motion.look(picture([[20, 20]]), 1040).spots[0], 20, 20));
});

test("one target gets one click, and the same place counts again once it was empty", () => {
  const motion = learned(picture(), picture(), picture());
  const mole = picture([[40, 40]]);
  motion.hold(motion.look(mole, 1000).spots[0], 1000);
  assert.deepEqual(motion.look(mole, 1040).spots, []);
  // It slides away.
  assert.deepEqual(motion.look(picture([[40, 43]]), 1080).spots, []);
  motion.look(picture(), 1120);
  motion.look(picture(), 1160);
  assert.equal(motion.look(mole, 1500).spots.length, 1);
});

test("a mark that a click leaves behind becomes a part of the background", () => {
  const motion = learned(picture(), picture(), picture());
  const ticked = picture([[40, 40]], [40, 90, 220]);
  motion.hold(motion.look(ticked, 1000).spots[0], 1000);
  for (let at = 1040; at < 1000 + settle + 200; at += 40)
    assert.deepEqual(motion.look(ticked, at).spots, []);
  assert.deepEqual(motion.look(ticked, 5000).spots, []);
});

test("a tick beside the target is the effect of the click, another target isn't", () => {
  const motion = learned(picture(), picture(), picture());
  motion.hold(motion.look(picture([[40, 40]]), 1000).spots[0], 1000);
  const ticked = [
    [40, 40],
    [27, 27],
  ];
  assert.deepEqual(motion.look(picture(ticked), 1100).spots, []);
  assert.deepEqual(motion.look(picture(ticked), 1900).spots, []);
  const { spots } = motion.look(picture([...ticked, [70, 10]]), 1940);
  assert.equal(spots.length, 1);
  assert(near(spots[0], 70, 10));
});

test("the pointer leaves no target behind when it moves away", () => {
  const motion = learned(picture([[10, 10]]), picture([[10, 10]]));
  motion.forget(10, 10, 8, 1100);
  assert.deepEqual(motion.look(picture(), 1040).spots, []);
  motion.look(picture(), 1120);
  assert.deepEqual(motion.look(picture(), 1160).spots, []);
});

test("another page is not a target, and noise is none either", () => {
  const motion = learned(picture(), picture(), picture());
  assert.equal(
    motion.look(new Uint8ClampedArray(width * height * 4).fill(255), 1000).all,
    true,
  );
  const dot = picture();
  dot[0] = dot[1] = dot[2] = 0;
  assert.deepEqual(motion.look(dot, 3000).spots, []);
  assert.equal(learned(picture(), picture()).moving, false);
  const game = new Motion(width, height);
  game.learn(picture());
  game.learn(picture([[30, 30]]));
  assert.equal(game.moving, true);
});

test("the strip of the last seconds leaves out pictures without a change", () => {
  const shot = (at, moles) => ({ at, small: picture(moles) });
  assert.deepEqual(highlights([]), []);
  assert.deepEqual(highlights([shot(0), shot(1), shot(2)]), []);
  const some = [shot(0), shot(1), shot(2, [[9, 9]]), shot(3, [[9, 9]])];
  assert.deepEqual(
    highlights(some).map((s) => s.at),
    [0, 2],
  );
  const many = Array.from({ length: 12 }, (_, i) => shot(i, [[5 + i * 6, 40]]));
  const kept = highlights(many).map((s) => s.at);
  assert.equal(kept.length, 6);
  assert.equal(kept[0], 0);
  assert.equal(kept.at(-1), 11);
});

test("catch and watch need an area and a time that make sense", () => {
  const { validate, tool } = require("../app/commands");
  const { enum: actions } =
    tool.parameters.properties.steps.items.properties.action;
  // Hyprland shows its screen in another way.
  if (!actions.includes("catch")) return;
  const area = { x: 100, y: 200, w: 300, h: 400 };
  validate([{ action: "catch", ...area, seconds: 10, times: 5 }]);
  validate([{ action: "watch", seconds: 20 }]);
  validate([{ action: "watch", ...area, seconds: 2.5 }]);
  for (const step of [
    { action: "catch", seconds: 5 },
    { action: "catch", ...area },
    { action: "catch", ...area, seconds: 21 },
    { action: "catch", ...area, w: 950, seconds: 5 },
    { action: "catch", ...area, seconds: 5, times: 0 },
    { action: "catch", ...area, seconds: 5, times: 1.5 },
    { action: "watch" },
    { action: "watch", x: 10, y: 10, seconds: 5 },
  ])
    assert.throws(() => validate([step]), JSON.stringify(step));
});
test("clicking whatever appears needs a yes if the person wants to be asked", () => {
  const { needsReview } = require("../app/controls/guard");
  assert.equal(needsReview({ action: "catch" }), true);
  assert.equal(needsReview({ action: "watch" }), false);
});
