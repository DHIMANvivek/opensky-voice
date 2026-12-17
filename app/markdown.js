// Answers use a little Markdown. Show it as tables, lists and headings. Only
// text is ever added to the page, never HTML: answers can quote any website.
function blocks(text) {
  const lines = text.replace(/\r/g, "").split("\n");
  const list = [];
  const cells = (line) =>
    line
      .trim()
      .replace(/^\||\|$/g, "")
      .split(/(?<!\\)\|/)
      .map((cell) => cell.trim().replace(/\\\|/g, "|"));
  const rule = (line) =>
    /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/.test(line || "") &&
    line.includes("|");
  const item = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const last = list.at(-1);
    if (/^\s*```/.test(line)) {
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i]))
        code.push(lines[i]);
      list.push({ type: "code", text: code.join("\n") });
    } else if (line.includes("|") && rule(lines[i + 1])) {
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes("|"); i++)
        rows.push(head.map((_, n) => cells(lines[i])[n] ?? ""));
      i--;
      list.push({ type: "table", head, rows });
    } else if (/^\s*#{1,6}\s/.test(line))
      list.push({ type: "heading", text: line.replace(/^\s*#+\s+/, "") });
    else if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line))
      list.push({ type: "gap" });
    else if (item.test(line)) {
      const [, number, words] = item.exec(line);
      const type = number ? "numbers" : "bullets";
      if (last?.type === type) last.items.push(words);
      else list.push({ type, from: Number(number) || 1, items: [words] });
    } else if (!line.trim()) list.push({ type: "gap" });
    else if (last?.type === "text") last.text += "\n" + line;
    else list.push({ type: "text", text: line });
  }
  return list.filter((block) => block.type !== "gap");
}
// **bold**, *italic*, `code` and [links](https://…) within a line.
const inline =
  /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(?<![\w*])\*([^*\s][^*]*)\*(?![\w*])/g;
function words(text) {
  const parts = [];
  let end = 0;
  for (const m of text.matchAll(inline)) {
    if (m.index > end) parts.push({ text: text.slice(end, m.index) });
    if (m[1]) parts.push({ tag: "strong", text: m[1] });
    else if (m[2]) parts.push({ tag: "code", text: m[2] });
    else if (m[3]) parts.push({ tag: "a", text: m[3], url: m[4] });
    else parts.push({ tag: "em", text: m[5] });
    end = m.index + m[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}
// Returns whether the answer is easier to read in a wider window.
function showAnswer(target, text, openLink) {
  const make = (tag, content, parent) => {
    const element = document.createElement(tag);
    for (const part of content == null ? [] : words(content)) {
      const child = part.tag
        ? document.createElement(part.tag)
        : document.createTextNode(part.text);
      if (part.tag) child.textContent = part.text;
      if (part.url) {
        child.title = part.url;
        child.onclick = () => openLink(part.url);
      }
      element.append(child);
    }
    parent?.append(element);
    return element;
  };
  const list = blocks(text);
  target.replaceChildren();
  for (const block of list) {
    if (block.type === "text") make("p", block.text, target);
    if (block.type === "heading") make("h4", block.text, target);
    if (block.type === "code")
      make("pre", null, target).textContent = block.text;
    if (block.type === "bullets" || block.type === "numbers") {
      const items = make(block.type === "bullets" ? "ul" : "ol", null, target);
      if (block.from > 1) items.start = block.from;
      for (const words of block.items) make("li", words, items);
    }
    if (block.type === "table") {
      const frame = make("div", null, target);
      frame.className = "table";
      const table = make("table", null, frame);
      const head = make("tr", null, table);
      for (const cell of block.head) make("th", cell, head);
      for (const row of block.rows) {
        const line = make("tr", null, table);
        for (const cell of row) make("td", cell, line);
      }
    }
  }
  return text.length > 260 || list.some((block) => block.type === "table");
}
if (typeof module !== "undefined") module.exports = { blocks, words };
