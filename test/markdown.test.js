const test = require("node:test");
const assert = require("node:assert/strict");
const { blocks, words } = require("../app/markdown");
test("an answer's tables, lists and headings are recognized", () => {
  const list = blocks(
    "## Summary\n\n| Category | NPS |\n|---|---|\n| Undergraduate | +32.3 |\n| Post Graduate | **+52.4** |\n\nBest first:\n- one\n- two\n\n1. first\n2. second\n\n```\na | b\n```",
  );
  assert.deepEqual(
    list.map((b) => b.type),
    ["heading", "table", "text", "bullets", "numbers", "code"],
  );
  assert.deepEqual(list[1].head, ["Category", "NPS"]);
  assert.deepEqual(list[1].rows[1], ["Post Graduate", "**+52.4**"]);
  assert.deepEqual(list[3].items, ["one", "two"]);
  assert.equal(list[5].text, "a | b");
});
test("ordinary text stays as it is, and only web links become links", () => {
  assert.deepEqual(blocks("Use a | b\nor 2 * 3 * 4"), [
    { type: "text", text: "Use a | b\nor 2 * 3 * 4" },
  ]);
  assert.deepEqual(words("2 * 3 * 4"), [{ text: "2 * 3 * 4" }]);
  assert.deepEqual(words("a **b** [c](https://d.e) <b>x</b>"), [
    { text: "a " },
    { tag: "strong", text: "b" },
    { text: " " },
    { tag: "a", text: "c", url: "https://d.e" },
    { text: " <b>x</b>" },
  ]);
  assert.equal(words("[x](javascript:alert(1))")[0].tag, undefined);
});
