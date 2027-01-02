const { whisperLanguage } = require("./languages");
// The only configurable part of a local endpoint is its TCP port. Never follow
// redirects, send API credentials or route local requests through a hosted fallback.
const ports = { studio: 8080, whisper: 8178, minicpm: 9060, ollama: 11434 };
function endpoint(name, env = process.env) {
  if (!Object.hasOwn(ports, name)) throw Error("Unknown local service.");
  const port =
    env["OPENSKY_" + name.toUpperCase() + "_PORT"] || String(ports[name]);
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535)
    throw Error("Invalid local port for " + name + ".");
  return "http://127.0.0.1:" + port;
}
async function get(service, path, request = fetch, signal, data) {
  const url = endpoint(service) + path;
  const res = await request(url, {
    ...(data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {}),
    redirect: "error",
    signal: AbortSignal.any([
      AbortSignal.timeout(3000),
      ...(signal ? [signal] : []),
    ]),
  });
  if (!res.ok) throw Error(service + " returned " + res.status);
  return res.json();
}
function localModel(model) {
  return (
    typeof model === "string" &&
    /^[\w][\w.:/-]{0,159}$/.test(model) &&
    !/(?:^|[-:/.])cloud(?:$|[:/.-])/i.test(model)
  );
}
function studioId(id) {
  return (
    typeof id === "string" &&
    /^[\p{L}\p{N}][\p{L}\p{N} ._+:()/-]{0,159}$/u.test(id)
  );
}
async function studioModel(request = fetch, signal) {
  const fail =
    "Load a vision model in MonstarX Studio and check its local API on " +
    endpoint("studio") +
    ".";
  const data = await get("studio", "/v1/models", request, signal).catch(() => {
    throw Error(fail);
  });
  const entry = data.data?.[0];
  if (entry?.owned_by !== "monstarx-studio" || !studioId(entry.id))
    throw Error(fail);
  if (entry.capabilities?.vision === false)
    throw Error(
      "This Studio model can’t see the screen. For Qwen4, choose 10 GB Memory Saver or turn it off.",
    );
  return entry.id;
}
async function verifyOllama(model, request = fetch, signal) {
  if (!localModel(model))
    throw Error("Choose a locally installed Ollama model.");
  const info = await get("ollama", "/api/show", request, signal, {
    model,
  }).catch(() => {
    throw Error(
      "Start Ollama and install " + model + " before sending a screenshot.",
    );
  });
  if (info.remote_host || info.remote_model)
    throw Error("Ollama cloud models are disabled in local mode.");
  if (!info.capabilities?.includes("vision"))
    throw Error("Choose an installed Ollama model with vision support.");
}
async function ready(name, request = fetch, signal) {
  const health = await get(name, "/health", request, signal).catch(() => null);
  if (
    health?.status !== "ok" ||
    (name === "minicpm" &&
      (health.engine !== "comni" || health.opensky_local !== true))
  ) {
    throw Error(
      "Start " +
        (name === "minicpm"
          ? "Studio’s loopback-only MiniCPM server"
          : "whisper-server") +
        " on " +
        endpoint(name) +
        " first. See the local setup guide.",
    );
  }
}
// Only probe metadata when someone asks for a local recommendation. Listing
// tags alone cannot tell us whether a model is installed and vision-capable.
async function localSetup(request = fetch) {
  const [ollama, studio, speech] = await Promise.all([
    discover("ollama", request, false),
    discover("studio", request, false),
    whisperReady(request),
  ]);
  const preferred = ["qwen3-vl:2b-instruct", "qwen3-vl:4b-instruct"];
  const tags = [
    ...new Set([
      ...preferred.filter((id) => ollama.models.includes(id)),
      ...ollama.models,
    ]),
  ].slice(0, 4);
  const checked = await Promise.allSettled(
    tags.map((id) => verifyOllama(id, request)),
  );
  return {
    speech,
    ollama: tags.find((_, i) => checked[i].status === "fulfilled") || "",
    studio: studio.models[0] || "",
  };
}
function whisperReady(request) {
  return ready("whisper", request).then(
    () => true,
    () => false,
  );
}
async function discover(provider, request = fetch, checkSpeech = true) {
  if (!["ollama", "studio", "minicpm"].includes(provider))
    throw Error("Unknown local provider.");
  const speech = provider !== "minicpm" && checkSpeech && whisperReady(request);
  const result = { models: [], error: "" };
  try {
    if (provider === "studio") result.models = [await studioModel(request)];
    else if (provider === "ollama") {
      const list = await get("ollama", "/api/tags", request);
      result.models = (list.models || [])
        .filter((m) => localModel(m.name) && !m.remote_host && !m.remote_model)
        .map((m) => m.name);
      if (!result.models.length)
        result.error = "Install a local vision model in Ollama.";
    } else await ready("minicpm", request);
  } catch (e) {
    result.error =
      provider === "ollama"
        ? "Start Ollama to list installed models."
        : e.message;
  }
  return {
    ...result,
    speech: provider === "minicpm" ? !result.error : await speech,
  };
}
// Short utterances in these scripts are prone to homophones and romanization.
// Use nouns only. An echoed hint must never be an executable command.
const vocabulary = {
  en:
    "Open my Chrome. Open YouTube. Search Google for flights. Close this window." +
    (process.platform === "linux" ? " Install it on Omarchy Linux." : ""),
  ar: "الحاسوب، الآلة الحاسبة، المتصفح، البريد، الإعدادات، التقويم.",
  hi: "डेस्कटॉप, कैलकुलेटर, ब्राउज़र, ईमेल, सेटिंग्स, कैलेंडर।",
  ja: "デスクトップ、電卓、ブラウザ、メール、設定、カレンダー。",
  ko: "데스크톱, 계산기, 브라우저, 메일, 설정, 달력.",
};
// A second of speech is too little to tell languages apart. Unless Whisper is
// sure, prefer the language this computer is set to.
function misheard({ language_probabilities: odds }, home) {
  if (!odds || !whisperLanguage(home) || whisperLanguage(home) === "auto")
    return false;
  const [best, sure] =
    Object.entries(odds).sort((a, b) => b[1] - a[1])[0] || [];
  return !!best && best !== whisperLanguage(home) && sure < 0.85;
}
// Whisper invents words for noise. This is its own test for that.
const silent = (segments) =>
  Array.isArray(segments) &&
  segments.length > 0 &&
  segments.every((s) => s.no_speech_prob > 0.6 && s.avg_logprob < -1);
async function transcribe(...args) {
  return (await recognize(...args)).text;
}
// How well the words fit the sound: 0 is certain, below -0.3 is mostly a guess.
const certainty = (segments) =>
  segments?.length
    ? segments.reduce((sum, s) => sum + (s.avg_logprob ?? 0), 0) /
      segments.length
    : 0;
// The words, and at how many seconds into the recording they begin and end.
// `context` is what the words are probably about. It only goes to the local server.
// `quick` halves the time for a short sentence: Whisper always reads 30 seconds,
// and the rest would be silence.
async function recognize(
  wav,
  request,
  signal,
  language,
  home,
  context,
  quick = false,
) {
  const token = whisperLanguage(language);
  if (!token)
    throw Error(
      "Whisper has no speech model for this language. Type a command or choose another connection.",
    );
  const form = new FormData();
  form.append(
    "file",
    new Blob([Buffer.from(wav.split(",")[1], "base64")], { type: "audio/wav" }),
    "command.wav",
  );
  form.append("response_format", home ? "verbose_json" : "json");
  form.append("temperature", "0");
  form.append("language", token);
  form.append("translate", "false");
  // 50 steps a second. Base64 of 16 kHz PCM16 is 42.7 kB a second.
  if (quick && wav.length < 13 * 42667) form.append("audio_ctx", "768");
  // Whisper's own settings for what counts as speech drop a voice that is not
  // much louder than the room, and cut words at their edges. Whisper then
  // guesses the missing half.
  form.append("vad_threshold", "0.3");
  form.append("vad_speech_pad_ms", "250");
  form.append("vad_min_speech_duration_ms", "120");
  const hint =
    [vocabulary[token], token === "en" && context].filter(Boolean).join(" ") ||
    undefined;
  if (hint) form.append("prompt", hint);
  const res = await request(endpoint("whisper") + "/inference", {
    method: "POST",
    body: form,
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
  }).catch((error) => {
    if (error.message !== "fetch failed") throw error;
    throw Object.assign(
      Error(
        "Local Whisper disconnected. Restart whisper-server and try again.",
      ),
      { offline: true },
    );
  });
  if (!res.ok)
    throw Error("Local speech recognition failed. Check whisper-server.");
  const reply = await res.json();
  const { text } = reply;
  if (typeof text !== "string") throw Error("Missing local transcript.");
  if (token === "auto" && misheard(reply, home))
    return recognize(wav, request, signal, home, undefined, context, quick);
  const nothing = { text: "", start: Infinity };
  if (silent(reply.segments)) return nothing;
  const trimmed = text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?。]+$/u, "")
    .trim();
  if (hint && hint.replace(/[.。]+$/u, "") === trimmed) return nothing;
  // Two or more of the example sentences in a row are the hint, not speech.
  if (/[.?!] /.test(trimmed) && hint?.includes(trimmed)) return nothing;
  return /^(?:\[.*\]|\(.*\)|♪.*|you|thank you|thanks for watching)$/i.test(
    trimmed,
  )
    ? nothing
    : {
        text: trimmed,
        start: reply.segments?.[0]?.start ?? 0,
        end: reply.segments?.at(-1)?.end ?? Infinity,
        // Only measured for English.
        sure: token === "en" ? certainty(reply.segments) : 0,
      };
}
module.exports = {
  studioId,
  endpoint,
  localModel,
  ready,
  discover,
  localSetup,
  studioModel,
  verifyOllama,
  transcribe,
  recognize,
};
