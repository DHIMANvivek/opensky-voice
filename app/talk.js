// Hold to talk. The microphone is open only between press and release, and the
// recording becomes one typed-style request when the key comes up.
const { wave, level } = require("./speech");

// Whisper invents phrases such as "Thank you" for a recording without speech.
const spoken = (parts) => parts.filter((part) => level(part) > 150).length >= 5;

class Talk {
  constructor({
    start,
    end,
    partial,
    submit,
    nothing,
    fail,
    transcribe,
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
      transcribe,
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
    const now = (this.now = { parts: [], waiting: true });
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
    if (this.active) this.now.parts.push(Buffer.from(bytes));
  }
  preview(now) {
    if (now.reading || now.parts.length < 20 || !spoken(now.parts)) return;
    const controller = (now.reading = new AbortController());
    this.transcribe(
      wave(Buffer.concat(now.parts), this.rate),
      controller.signal,
    )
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
    const seconds = now.parts.length / 50;
    if (seconds < 0.3 || !spoken(now.parts)) return this.nothing(seconds);
    const controller = (this.request = new AbortController());
    try {
      const text = await this.transcribe(
        wave(Buffer.concat(now.parts), this.rate),
        controller.signal,
      );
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
