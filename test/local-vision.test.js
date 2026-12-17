const test = require("node:test");
const assert = require("node:assert/strict");
const LocalVision = require("../app/local-vision");

const ok = (data) => ({ ok: true, json: async () => data });
const studioInfo = () =>
  ok({
    data: [
      {
        id: "Qwen 4+test",
        owned_by: "monstarx-studio",
        capabilities: { vision: true },
      },
    ],
  });

function setup(overrides = {}, request) {
  const errors = [];
  const done = [];
  const client = new LocalVision(
    null,
    {
      provider: "studio",
      model: "Qwen 4+test",
      preferences: "",
      arm() {},
      cancel() {},
      status() {},
      frame: async () => "data:image/jpeg;base64,YWJj",
      act: async () => {},
      done: (text) => done.push(text),
      error: (text) => errors.push(text),
      ...overrides,
    },
    request,
  );
  return { client, errors, done };
}

test("LocalVision surfaces clean errors for JSON null and non-JSON 200 responses", async () => {
  for (const [label, response, expected] of [
    ["null json", ok(null), /Missing local model response/],
    [
      "invalid json",
      {
        ok: true,
        json: async () => {
          throw new SyntaxError("Unexpected token <");
        },
      },
      /Invalid local model response/,
    ],
  ]) {
    const { client, errors, done } = setup({}, async (url) =>
      url.endsWith("/v1/models") ? studioInfo() : response,
    );
    await client.ask("describe");
    assert.equal(errors.length, 1, label);
    assert.match(errors[0], expected, label);
    assert.deepEqual(done, []);
  }
});

test("LocalVision rejects missing or malformed screen frames cleanly", async () => {
  for (const badFrame of [null, "", "not-a-data-url"]) {
    const { client, errors } = setup(
      {
        provider: "ollama",
        model: "qwen3-vl:2b-instruct",
        frame: async () => badFrame,
      },
      async (url) => {
        if (url.endsWith("/api/show")) return ok({ capabilities: ["vision"] });
        assert.fail("should not call /api/chat without a valid screen image");
      },
    );
    await client.ask("describe");
    assert.equal(errors.length, 1);
    assert.match(errors[0], /Missing screen image/);
  }
});

test("closed LocalVision client ignores ask, audio, and repeated fail calls", async () => {
  let requests = 0;
  const { client, errors } = setup({}, async () => {
    requests++;
    return studioInfo();
  });
  client.close();
  await client.ask("describe");
  for (let i = 0; i < 20; i++) client.audio(Buffer.alloc(640, 20));
  client.fail("late error");
  assert.equal(requests, 0);
  assert.deepEqual(errors, []);
});
