// Finds what pops up in an area that otherwise stays the same, such as a target
// in a game. An AI needs seconds for a picture. This needs milliseconds, and the
// pictures never leave the computer.
const different = 90; // Sum over red, green and blue, out of 765.
const settle = 1500; // What stays this long belongs to the background, in ms.
const echo = 400; // A click shows its own effect within this time, in ms.

class Motion {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.size = width * height;
    this.samples = [];
    this.since = new Float64Array(this.size);
    this.mark = new Int32Array(this.size);
    this.queue = new Int32Array(this.size);
    this.held = [];
    this.echoes = [];
    this.relearn = [];
    this.smallest = Math.max(6, Math.round(this.size * 0.0004));
  }
  // The background is what each point shows most of the time. So something that
  // comes and goes while this looks doesn't become a part of it.
  learn(pixels) {
    this.samples.push(pixels.slice());
  }
  // Whether anything has moved since the first picture.
  get moving() {
    const [first, ...rest] = this.samples;
    return rest.some((p) => this.count(first, p) >= this.smallest);
  }
  count(a, b) {
    let n = 0;
    for (let i = 0; i < a.length; i += 4) if (differs(a, b, i)) n++;
    return n;
  }
  ready() {
    const { samples } = this,
      middle = samples.length >> 1,
      values = new Uint8Array(samples.length);
    const base = (this.base = samples[0].slice());
    for (let i = 0; i < base.length; i++) {
      if (i % 4 === 3) continue;
      for (let n = 0; n < samples.length; n++) values[n] = samples[n][i];
      base[i] = values.sort()[middle];
    }
    this.samples = [];
  }
  // Learn this place again, because the mouse pointer was a part of it.
  forget(x, y, radius, at) {
    const place = box(x, y, radius);
    this.relearn.push({ ...place, at });
    this.held.push({ ...place, clear: 0, until: at });
  }
  // Something was clicked here. Don't click it again while it goes away. What
  // shows up right beside it is the effect of that click, such as a tick.
  hold(found, now) {
    const long = Math.max(found.w, found.h);
    this.held.push(wider(found, 2 + Math.round(long * 0.25)));
    this.echoes.push({
      ...wider(found, Math.round(long * 1.6)),
      until: now + echo,
    });
  }
  // Everything that differs from the background now, the largest first.
  look(pixels, now) {
    const { width, height, size, base, since, mark, queue } = this;
    this.relearn = this.relearn.filter((place) => {
      if (now < place.at) return true;
      this.each(place, (i) => this.accept(i, pixels));
      return false;
    });
    let changed = 0;
    for (let i = 0; i < size; i++) {
      mark[i] = 0;
      if (!differs(base, pixels, i * 4)) {
        since[i] = 0;
        continue;
      }
      if (!since[i]) since[i] = now;
      if (now - since[i] > settle) {
        this.accept(i, pixels);
        continue;
      }
      mark[i] = 1;
      changed++;
    }
    const spots = [];
    for (let start = 0; start < size; start++) {
      if (mark[start] !== 1) continue;
      let head = 0,
        tail = 0,
        left = width,
        right = 0,
        top = height,
        bottom = 0,
        sumX = 0,
        sumY = 0;
      queue[tail++] = start;
      mark[start] = 2;
      while (head < tail) {
        const i = queue[head++],
          x = i % width,
          y = (i - x) / width;
        sumX += x;
        sumY += y;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        // A gap of one point doesn't split a thing in two.
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx,
              ny = y + dy,
              next = ny * width + nx;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            if (mark[next] !== 1) continue;
            mark[next] = 2;
            queue[tail++] = next;
          }
      }
      if (tail < this.smallest) continue;
      spots.push({
        x: left,
        y: top,
        w: right - left + 1,
        h: bottom - top + 1,
        size: tail,
        // The middle of its points, which is on it even if it is crooked.
        cx: sumX / tail,
        cy: sumY / tail,
      });
    }
    this.echoes = this.echoes.filter(({ until }) => now < until);
    const free = spots.filter((spot) => {
      if (this.held.some((place) => touches(place, spot))) return false;
      if (!this.echoes.some((place) => touches(place, spot))) return true;
      this.held.push(wider(spot, 2));
      return false;
    });
    this.held = this.held.filter((place) => {
      place.clear = spots.some((spot) => touches(place, spot))
        ? 0
        : place.clear + 1;
      return place.clear < 2 || now < place.until;
    });
    return {
      spots: free.sort((a, b) => b.size - a.size),
      // Another page or level, not something that popped up.
      all: changed > size * 0.45,
    };
  }
  accept(i, pixels) {
    this.since[i] = 0;
    for (let c = i * 4; c < i * 4 + 3; c++) this.base[c] = pixels[c];
  }
  each({ x, y, w, h }, use) {
    const { width, height } = this;
    for (let py = Math.max(0, y); py < Math.min(height, y + h); py++)
      for (let px = Math.max(0, x); px < Math.min(width, x + w); px++)
        use(py * width + px);
  }
}
const differs = (a, b, i) =>
  Math.abs(a[i] - b[i]) +
    Math.abs(a[i + 1] - b[i + 1]) +
    Math.abs(a[i + 2] - b[i + 2]) >
  different;
const box = (x, y, r) => ({
  x: Math.round(x - r),
  y: Math.round(y - r),
  w: Math.round(2 * r) + 1,
  h: Math.round(2 * r) + 1,
});
const wider = ({ x, y, w, h }, more) => ({
  x: x - more,
  y: y - more,
  w: w + 2 * more,
  h: h + 2 * more,
  clear: 0,
});
const touches = (a, b) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// Pictures of the last seconds that differ from each other, evenly spread. None
// if nothing moved, so a screen that stands still costs nothing extra.
function highlights(shots, most = 6) {
  const kept = shots.filter(
    (shot, i) => !i || changedEnough(shots[i - 1].small, shot.small),
  );
  if (kept.length < 2) return [];
  if (kept.length <= most) return kept;
  return Array.from(
    { length: most },
    (_, i) => kept[Math.round((i * (kept.length - 1)) / (most - 1))],
  );
}
// A clock or a blinking caret isn't worth a picture.
function changedEnough(a, b) {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (differs(a, b, i)) n++;
  return n > a.length / 4 / 400;
}
if (typeof module !== "undefined")
  module.exports = { Motion, highlights, settle };
