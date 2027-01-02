// The renderer sends 20 ms mono PCM16 blocks at the provider’s native rate.
function wave(data, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write("RIFF");
  h.writeUInt32LE(data.length + 36, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return "data:audio/wav;base64," + Buffer.concat([h, data]).toString("base64");
}
function level(data) {
  let power = 0;
  for (let i = 0; i < data.length; i += 2) power += data.readInt16LE(i) ** 2;
  return Math.sqrt(power / (data.length / 2));
}
const isLoud = (data) => level(data) > 380;
class Speech {
  constructor(start, submit, prepare, rate = 24000) {
    this.rate = rate;
    // Assume a quiet room at first, or speech right away would count as noise.
    this.levels = Array(50).fill(60);
    this.peak = 0;
    this.pauseBlocks = 18;
    this.longest = 1500;
    this.prepare = prepare;
    this.start = start;
    this.submit = submit;
    this.reset();
  }
  useLocalTranscription(recognize, onPartial) {
    this.pauseBlocks = 13;
    this.recognize = recognize;
    this.onPartial = onPartial;
  }
  discardPartial() {
    this.partialRequest?.controller.abort();
    this.partialRequest = null;
  }
  // Show the words so far, about three times a second while someone speaks.
  startPartial() {
    if (!this.onPartial || this.parts.length < 12 || this.parts.length > 400)
      return;
    const request = { controller: new AbortController() };
    this.partialRequest = request;
    this.recognize(
      wave(Buffer.concat(this.parts), this.rate),
      request.controller.signal,
    )
      .then((text) => {
        if (this.partialRequest === request && text?.trim())
          this.onPartial(text.trim());
      })
      .catch(() => {})
      .finally(() => {
        if (this.partialRequest === request) this.partialRequest = null;
      });
  }
  discardTranscript() {
    this.pending?.controller.abort();
    this.pending = null;
  }
  async transcript(audio, signal, pending) {
    if (pending) {
      const text = await pending.result;
      signal.throwIfAborted();
      if (text) return text;
    }
    return this.recognize(audio, signal);
  }
  // Headset microphones can be far quieter than 380, and a fan far louder. With
  // Whisper, compare with the room instead: noise is filtered out afterwards.
  hears(data) {
    if (!this.recognize) return isLoud(data);
    const now = level(data);
    // The quieter part of the last four seconds is the room. Headsets drop to
    // silence for a moment now and then, so the minimum would be far too low.
    this.levels.push(now);
    if (this.levels.length > 200) this.levels.shift();
    const sorted = [...this.levels].sort((a, b) => a - b);
    const room = Math.min(sorted[Math.floor(sorted.length / 5)], 2000);
    if (!this.active) return now > Math.max(170, room * 2.5);
    // Someone has stopped once the sound falls well below their own voice.
    this.peak = Math.max(now, this.peak * 0.995);
    return now > Math.max(110, room * 2, Math.min(this.peak * 0.2, 1000));
  }
  reset() {
    this.discardTranscript();
    this.discardPartial();
    this.partialBlocks = 0;
    this.attempts = 0;
    this.parts = [];
    this.loud = 0;
    this.quiet = 0;
    this.active = false;
    this.peak = 0;
  }
  push(bytes) {
    const data = Buffer.from(bytes);
    if (data.length !== this.rate / 25) return;
    const loud = this.hears(data);
    this.parts.push(data);
    if (!this.active) {
      if (this.parts.length > 14) this.parts.shift();
      this.loud = loud ? this.loud + 1 : 0;
      if (this.loud >= 4) {
        const prefix = this.parts;
        this.start();
        this.parts = prefix;
        this.active = true;
      }
    } else {
      if (loud && this.pending) this.discardTranscript();
      this.quiet = loud ? 0 : this.quiet + 1;
      if (loud && !this.partialRequest && ++this.partialBlocks >= 15) {
        this.partialBlocks = 0;
        this.startPartial();
      }
      // Hide the bar while waiting for the end of speech. The screenshot itself
      // is still acquired at submission so a resumed sentence gets a fresh view.
      if (this.quiet === this.pauseBlocks - 7) {
        // With Whisper, wait for actual words. Otherwise every noise would make
        // the bar disappear. Taking the screenshot hides it when needed.
        if (!this.recognize) this.prepare?.();
        // Only Whisper can start early. Keep every action, screenshot and
        // remote request behind the normal end-of-speech boundary.
        // Limit repeat work on the local server during longer dictation.
        if (this.recognize && this.parts.length <= 150 && this.attempts < 2) {
          this.attempts++;
          const controller = new AbortController();
          const clip = wave(Buffer.concat(this.parts), this.rate);
          const result = this.recognize(clip, controller.signal).catch(
            () => null,
          );
          this.pending = { controller, result };
        }
      }
      if (this.quiet >= this.pauseBlocks || this.parts.length >= this.longest) {
        // The submitted turn now owns cancellation of the local request.
        const pending = this.pending;
        this.pending = null;
        const audio = wave(Buffer.concat(this.parts), this.rate);
        this.reset();
        this.submit(audio, pending);
      }
    }
  }
}
module.exports = { Speech, wave, level, isLoud };
