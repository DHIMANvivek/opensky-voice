const test = require("node:test");
const assert = require("node:assert/strict");
const mail = require("../app/mail");
const win = (title, over = {}) => ({
  title,
  class: "google-chrome",
  monitor: 0,
  at: [0, 0],
  size: [500, 1000],
  workspace: { id: 1 },
  focusHistoryID: 0,
  ...over,
});
const monitors = [
  { id: 0, name: "A", activeWorkspace: { id: 1 }, specialWorkspace: { id: 0 } },
];
const inbox = win("Inbox (3) - me@gmail.com - Gmail - Google Chrome");
const other = win("MU Brain - Google Chrome", {
  at: [500, 0],
  focusHistoryID: 1,
});
const layout = { clients: [inbox, other], monitors, active: inbox };
const blocked = (step, at = layout, point) =>
  assert.equal(mail.usesMail(step, at, point, 1), true, JSON.stringify(step));
const allowed = (step, at = layout, point) =>
  assert.equal(mail.usesMail(step, at, point, 1), false, JSON.stringify(step));

test("mail windows are recognized, other pages aren't", () => {
  for (const title of [
    "Gmail",
    "Gmail - Google Chrome",
    "Compose Mail - me@x.com - Gmail — Mozilla Firefox",
    "Inbox (2) - me@acme.com - Acme Mail - Google Chrome",
    "mail.google.com/mail/u/0",
  ])
    assert(mail.isMail(win(title)), title);
  assert(mail.isMail(win("x", { class: "chrome-mail.google.com__-Default" })));
  for (const title of [
    "MU Brain",
    "Hey Jude - YouTube",
    "notes about gmail.md",
  ])
    assert(!mail.isMail(win(title)), title);
  assert(!mail.isMail(undefined));
});
test("using or opening mail needs a yes", () => {
  blocked({ action: "type", text: "hello" });
  blocked({ action: "press", text: "enter" });
  allowed({ action: "press", text: "primary+t" });
  blocked({ action: "click" }, layout, { x: 100, y: 100 });
  blocked({ action: "scroll", dy: 100 }, layout, { x: 100, y: 100 });
  blocked({ action: "record", seconds: 2 });
  allowed({ action: "click" }, layout, { x: 700, y: 100 });
  const away = { ...layout, active: other };
  allowed({ action: "type", text: "hello" }, away);
  allowed({ action: "type", text: "sam@gmail.com" }, away);
  for (const text of [
    "mail.google.com",
    "https://gmail.com/",
    "gmail",
    "www.gmail.com",
  ])
    blocked({ action: "type", text }, away);
  blocked({ action: "open", text: "https://mail.google.com/mail/u/0" }, away);
  allowed({ action: "open", text: "https://github.com" }, away);
});
test("a window in front of Gmail can still be used", () => {
  const front = win("Notes", { floating: true, focusHistoryID: 5 });
  allowed(
    { action: "click" },
    { ...layout, clients: [inbox, front] },
    { x: 5, y: 5 },
  );
  const elsewhere = win(inbox.title, { workspace: { id: 2 } });
  allowed({ action: "record" }, { ...layout, clients: [elsewhere, other] });
});
test("Gmail is blacked out of screenshots", () => {
  const output = { name: "A", x: 0, y: 0, width: 1000, height: 1000 };
  const areas = mail.regions(layout, output);
  assert.deepEqual(areas, [{ left: 0, top: 0, right: 0.5, bottom: 1 }]);
  const pixels = mail.cover(Buffer.alloc(4 * 2 * 4, 200), 4, 2, areas);
  for (let y = 0; y < 2; y++)
    for (let x = 0; x < 4; x++)
      assert.equal(pixels[(y * 4 + x) * 4], x < 2 ? 0 : 200);
});

test("other mail apps count too, and only commands that can't be undone are important", () => {
  assert(mail.isMail(win("Inbox", { class: "org.mozilla.Thunderbird" })));
  assert(mail.isMail(win("Mail - Sam - Outlook - Google Chrome")));
  const away = { ...layout, active: other };
  blocked({ action: "open", text: "mail" }, away);
  blocked({ action: "open", text: "https://outlook.live.com/mail" }, away);
  allowed({ action: "type", text: "email the team tomorrow" }, away);
  const important = (text) => mail.important({ action: "type", text });
  for (const text of [
    "rm -rf ~/old",
    "sudo rm -r -f build",
    "git push origin main --force",
    "shutdown now",
    "DROP TABLE users;",
  ])
    assert(important(text), text);
  for (const text of [
    "rm notes.txt",
    "git push",
    "npm run build",
    "please reboot your router",
  ])
    assert(!important(text), text);
});
