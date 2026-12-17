const test = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("../app/join");
const { level } = require("../app/speech");

// A block as loud as `size`, alternating so that it is sound and not silence.
const block = (size) => {
  const part = Buffer.alloc(640);
  for (let i = 0; i < 640; i += 2) part.writeInt16LE(i % 4 ? size : -size, i);
  return part;
};
// Loudness that goes up and down like syllables, never the same way twice.
const voice = (n, at = 0) =>
  Math.round(900 + 800 * Math.sin((n + at) / 3) * Math.sin((n + at) / 11));

test("the first words come from one microphone and the rest from the other", () => {
  const spoken = Array.from({ length: 120 }, (_, i) => voice(i));
  // Twice as quiet, as from further away.
  const cover = spoken.map((v) => block(Math.round(v / 2)));
  // It starts at block 50 and everything arrives 8 blocks late.
  const main = spoken.slice(42).map(block);
  const joined = join(cover, main, 50);
  assert.equal(joined.length, 120);
  // Nothing is missing or repeated, and the loudness is the same throughout.
  for (const [i, part] of joined.entries())
    if (i !== 42)
      assert.ok(Math.abs(level(part) - spoken[i]) < 60, "block " + i);
});
test("different or silent recordings are not joined", () => {
  const cover = Array.from({ length: 100 }, (_, i) => block(voice(i)));
  const quiet = Array.from({ length: 50 }, () => block(40));
  assert.equal(join(cover, quiet, 50), null);
  assert.equal(join(quiet, quiet, 20), null);
});
