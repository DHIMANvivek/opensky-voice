// Hold to talk. The microphone is open only between press and release, and the
// recording becomes one typed-style request when the key comes up.
const { wave, level } = require("./speech");

// Whisper invents phrases such as "Thank you" for a recording without speech.
const spoken = (parts) => parts.filter((part) => level(part) > 150).length >= 5;

// A voice next to the microphone stands out from the sound around it.
function clear(parts) {
  const levels = parts.map(level).sort((a, b) => a - b);
  const quiet = levels[Math.floor(levels.length / 5)] || 0;
  return levels.filter((l) => l > Math.max(400, quiet * 3)).length >= 10;
}

class Talk {
  constructor({
    start,
    end,
    partial,
    submit,
    nothing,
    fail,
    recognize,
    rate = 16000,
    hold = 180,
    every = 450,
    longest = 120000,
  }) {
    Object.assign(this, {
      start,
      end,
      partial,
      submit,
      nothing,
      fail,
      recognize,
      rate,
      hold,
      every,
      longest,
    });
    this.now = null;
  }
  get active() {
    return !!this.now && !this.now.waiting;
  }
  // Alt is also part of other shortcuts. Only a real hold opens the microphone.
  down() {
    if (this.now) return;
    const now = (this.now = { parts: [], cover: [], waiting: true });
    now.timer = setTimeout(() => {
      now.waiting = false;
      now.timer = setTimeout(() => this.up(), this.longest);
      now.poll = setInterval(() => this.preview(now), this.every);
      this.start();
    }, this.hold);
  }
  up() {
    const { now } = this;
    if (!now || now.ending) return;
    clearTimeout(now.timer);
    clearInterval(now.poll);
    if (now.waiting) {
      this.now = null;
      return;
    }
    now.ending = true;
    this.end();
    // The bar answers once the last sound has arrived. Don't depend on it.
    now.timer = setTimeout(() => this.finished(), 1500);
  }
  audio(bytes) {
    if (!this.active) return;
    const { now } = this;
    // How much the built-in microphone had heard when the headset began.
    now.lead ??= now.cover.length / 50;
    now.parts.push(Buffer.from(bytes));
  }
  // A headset takes about a second to start, and people speak right away. The
  // built-in microphone listens too, in case the first words came before it.
  cover(bytes) {
    if (this.active) this.now.cover.push(Buffer.from(bytes));
  }
  async hear(now, signal) {
    const read = async (parts) =>
      parts.length >= 15 && spoken(parts)
        ? this.recognize(wave(Buffer.concat(parts), this.rate), signal)
        : { text: "", start: Infinity };
    const cover = await read(now.cover);
    if (cover.text && cover.start < (now.lead ?? Infinity) - 0.1)
      return cover.text;
    // The built-in microphone heard nobody, so this may be a headset's noise.
    if (now.cover.length && !cover.text && !clear(now.parts)) return "";
    return (await read(now.parts)).text || cover.text;
  }
  preview(now) {
    if (now.reading) return;
    const controller = (now.reading = new AbortController());
    this.hear(now, controller.signal)
      .then((text) => {
        if (this.now === now && !now.ending && text) this.partial(text);
      })
      .catch(() => {})
      .finally(() => (now.reading = null));
  }
  async finished() {
    const { now } = this;
    if (!now?.ending) return;
    this.cancel();
    const seconds = Math.max(now.parts.length, now.cover.length) / 50;
    const controller = (this.request = new AbortController());
    try {
      const text = await this.hear(now, controller.signal);
      if (controller.signal.aborted) return;
      if (text) await this.submit(text);
      else this.nothing(seconds);
    } catch (e) {
      if (!controller.signal.aborted) this.fail(e);
    }
  }
  cancel() {
    this.request?.abort();
    this.request = null;
    if (!this.now) return;
    clearTimeout(this.now.timer);
    clearInterval(this.now.poll);
    this.now.reading?.abort();
    this.now = null;
  }
}
module.exports = { Talk };
