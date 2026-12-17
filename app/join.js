// One recording from two microphones. A Bluetooth headset is the better one but
// starts about a second late. The built-in microphone hears the first words.
// Take those from it and everything after from the headset.
const { level } = require("./speech");

// Parts are 20 ms blocks of 16-bit sound.
const loudness = (parts) => parts.map((part) => Math.log(level(part) + 20));
function likeness(a, b) {
  const n = a.length;
  const mean = (list) => list.reduce((sum, v) => sum + v, 0) / n;
  const ma = mean(a),
    mb = mean(b);
  let ab = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  // Without changes in loudness there is nothing to compare.
  if (aa / n < 0.02 || bb / n < 0.02) return 0;
  return ab / Math.sqrt(aa * bb);
}
// Bluetooth sound also arrives late. Find by how many blocks, from the way both
// recordings get louder and quieter together.
function delay(cover, main, lead, most = 30) {
  const a = loudness(cover),
    b = loudness(main);
  let best = { late: 0, sure: 0 };
  for (let late = 0; late <= most; late++) {
    const from = lead - late;
    const skip = Math.max(0, -from);
    const n = Math.min(a.length - from - skip, b.length - skip);
    if (n < 20) continue;
    const sure = likeness(
      a.slice(from + skip, from + skip + n),
      b.slice(skip, skip + n),
    );
    if (sure > best.sure) best = { late, sure };
  }
  return best;
}
// The joined blocks, or null when the two don't clearly hold the same speech.
function join(cover, main, lead) {
  const { late, sure } = delay(cover, main, lead);
  const cut = lead - late;
  if (sure < 0.5) return null;
  if (cut <= 0) return main;
  const power = (parts) =>
    Math.sqrt(parts.reduce((sum, p) => sum + level(p) ** 2, 0) / parts.length);
  const both = Math.min(cover.length - cut, main.length);
  const gain = Math.min(
    4,
    Math.max(
      0.25,
      power(main.slice(0, both)) / (power(cover.slice(cut, cut + both)) + 1),
    ),
  );
  const scaled = (part, next) => {
    const out = Buffer.alloc(part.length);
    for (let i = 0; i < part.length; i += 2) {
      // The last block fades into the headset's first, so there is no click.
      const fade = next ? i / part.length : 0;
      const value =
        part.readInt16LE(i) * gain * (1 - fade) +
        (next ? next.readInt16LE(i) * fade : 0);
      out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(value))), i);
    }
    return out;
  };
  return [
    ...cover.slice(0, cut).map((part) => scaled(part)),
    scaled(cover[cut], main[0]),
    ...main.slice(1),
  ];
}
module.exports = { join };
