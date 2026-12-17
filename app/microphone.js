// Which microphone to use: a connected Bluetooth headset, or else the one built
// into this computer. Chromium's labels don't say which is which. PulseAudio does.
function rank(sources) {
  const order = (s) =>
    s.properties?.["device.bus"] === "bluetooth"
      ? 0
      : s.ports?.some((p) => /internal-mic/.test(p.name))
        ? 1
        : 2;
  return sources
    .filter(
      (s) =>
        !s.name.endsWith(".monitor") &&
        s.properties?.["device.class"] !== "monitor" &&
        order(s) < 2,
    )
    .sort((a, b) => order(a) - order(b))
    .map((s) => s.description);
}
async function microphones(exec) {
  try {
    return rank(
      JSON.parse(
        (await exec("pactl", ["-f", "json", "list", "sources"])).stdout,
      ),
    );
  } catch {
    // Without PulseAudio tools, the system's default microphone is used.
    return [];
  }
}
module.exports = { microphones, rank };
