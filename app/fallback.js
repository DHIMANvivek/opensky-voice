// When an AI is out of requests, offline or silent, hand the same request to the
// next one. The first choice gets another turn after a short rest.
const key = ({ provider, model }) => provider + "/" + model;

// Only trouble with the AI itself. Never retry past the person saying no, taking
// over, or an action that failed on the screen.
const unavailable = (message) =>
  !/^(?:Paused|Stopped|Cancelled)/.test(message) &&
  /\b(?:429|5\d\d)\b|too many requests|rate.?limit|usage limit|limit reached|hit your|quota|retry limit|overloaded|capacity|unavailable|disconnect|lost the connection|timed? ?out|did not stop in time|could not (?:launch|finish)|couldn.t (?:launch|start)|stopped\. Update|sign in|signed out|log ?in|available (?:chatgpt|claude)|network|fetch failed|stream|unexpected status|did not answer/i.test(
    message,
  );

class Fallback {
  constructor(rest = 10 * 60000, now = Date.now) {
    this.rest = rest;
    this.now = now;
    this.until = new Map();
  }
  failed(choice) {
    this.until.set(key(choice), this.now() + this.rest);
  }
  resting(choice) {
    return (this.until.get(key(choice)) ?? 0) > this.now();
  }
  chosen(choice) {
    this.until.delete(key(choice));
  }
  pick(choices) {
    return choices.find((choice) => !this.resting(choice));
  }
}
// In order: the chosen model, the other models of the same ChatGPT plan, Claude
// Code's sign-in, then connections the person has saved a key for.
function choices({ provider, models, catalog = [], saved = {}, defaults }) {
  const list = [{ provider, model: models[provider] }];
  const add = (next, model) => {
    if (!list.some((c) => c.provider === next && c.model === model))
      list.push({ provider: next, model });
  };
  if (provider === "chatgpt") for (const id of catalog) add("chatgpt", id);
  else add("chatgpt", models.chatgpt);
  add("claude", models.claude || defaults.claude);
  for (const id of ["openrouter", "gemini", "vercel", "api"])
    if (saved[id]?.saved) add(id, models[id]);
  return list;
}
module.exports = { Fallback, choices, key, unavailable };
