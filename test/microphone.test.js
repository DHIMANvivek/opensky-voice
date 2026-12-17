const test = require("node:test");
const assert = require("node:assert/strict");
const { microphones, rank } = require("../app/microphone");
const source = (name, description, bus, port, kind) => ({
  name,
  description,
  properties: { "device.bus": bus, "device.class": kind },
  ports: port ? [{ name: port }] : [],
});
const builtIn = source(
  "alsa_input.pci",
  "Built-in",
  "pci",
  "analog-input-internal-mic",
);
const buds = source("bluez_input.1", "Buds", "bluetooth", "headset-input");
const speaker = source(
  "bluez_output.1.monitor",
  "Monitor of Buds",
  "bluetooth",
  "",
  "monitor",
);

test("a connected Bluetooth microphone comes before the built-in one", () => {
  assert.deepEqual(rank([builtIn, speaker, buds]), ["Buds", "Built-in"]);
});
test("the built-in microphone is used without Bluetooth", () => {
  assert.deepEqual(rank([builtIn]), ["Built-in"]);
});
test("without PulseAudio tools the default microphone is used", async () => {
  const missing = async () => {
    throw Error("ENOENT");
  };
  assert.deepEqual(await microphones(missing), { names: [], headset: null });
  const found = async () => ({ stdout: JSON.stringify([builtIn, buds]) });
  assert.deepEqual(await microphones(found), {
    names: ["Buds", "Built-in"],
    headset: "Buds",
  });
});
