// Lists drawn inside the window. A native menu is a window of its own, which
// Hyprland closes as soon as the focus moves, often before it can be used.
let closeList = null;
function openList(after, items, current, choose) {
  closeList?.();
  const list = document.createElement("div");
  list.className = "picker";
  list.setAttribute("role", "listbox");
  const rows = document.createElement("div");
  rows.className = "rows";
  const find = document.createElement("input");
  find.placeholder = "Search…";
  find.setAttribute("aria-label", "Search");
  const buttons = () => [...rows.querySelectorAll("button")];
  const draw = () => {
    const words = find.value.trim().toLowerCase();
    rows.replaceChildren();
    let group;
    for (const item of items) {
      if (!(item.name + " " + (item.group || "")).toLowerCase().includes(words))
        continue;
      if (item.group && item.group !== group) {
        const heading = document.createElement("small");
        heading.textContent = item.group;
        rows.append(heading);
      }
      group = item.group;
      const row = document.createElement("button");
      row.type = "button";
      row.textContent = item.name;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(item.value === current));
      row.onclick = (e) => {
        // Inside a label, a click would go on to the menu and open it again.
        e.preventDefault();
        closeList?.();
        choose(item.value);
      };
      rows.append(row);
    }
  };
  draw();
  find.oninput = draw;
  if (items.length > 12) list.append(find);
  list.append(rows);
  list.onkeydown = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeList?.();
      after.focus?.();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const all = buttons();
      const at = all.indexOf(document.activeElement);
      const next = at + (e.key === "ArrowDown" ? 1 : -1);
      all[Math.max(0, Math.min(all.length - 1, next))]?.focus();
    } else if (e.key === "Enter" && e.target === find) {
      e.preventDefault();
      buttons()[0]?.click();
    }
  };
  const outside = (e) => {
    if (!list.contains(e.target) && !after.contains(e.target)) closeList?.();
  };
  document.addEventListener("pointerdown", outside, true);
  closeList = () => {
    document.removeEventListener("pointerdown", outside, true);
    list.remove();
    closeList = null;
  };
  list.for = after;
  (after.closest("label") || after).after(list);
  const selected = rows.querySelector('[aria-selected="true"]');
  if (selected) rows.scrollTop = selected.offsetTop - rows.offsetTop - 60;
  if (find.isConnected) find.focus();
  else (selected || buttons()[0])?.focus({ preventScroll: true });
  list.scrollIntoView({ block: "nearest" });
  return list;
}
let openedList = null;
function toggleSelect(select) {
  const open = openedList?.isConnected && openedList.for === select;
  closeList?.();
  if (open || select.disabled) return;
  const items = [...select.options]
    .filter((o) => !o.disabled && !o.hidden)
    .map((o) => ({
      value: o.value,
      name: o.textContent.trim(),
      group: o.parentElement.label,
    }));
  if (!items.length) return;
  openedList = openList(select, items, select.value, (value) => {
    select.focus();
    if (select.value === value) return;
    select.value = value;
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
document.addEventListener("mousedown", (e) => {
  const select = e.button === 0 && e.target.closest?.("select");
  if (!select) return;
  e.preventDefault();
  toggleSelect(select);
});
document.addEventListener(
  "keydown",
  (e) => {
    if (e.target.tagName !== "SELECT") return;
    if (!["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    toggleSelect(e.target);
  },
  true,
);
// The line that names the AI: choose another one and use it at once.
let aiList = null;
$("identity").onclick = async () => {
  if (aiList?.isConnected) return closeList?.();
  const more = { value: "settings", name: "More settings…", group: "Other" };
  const draw = (ais) => {
    aiList = openList(
      $("command"),
      [
        ...ais.map((ai) => ({
          value: ai.provider + "/" + ai.model,
          name: ai.name,
          group: ai.service,
        })),
        more,
      ],
      ais.find((ai) => ai.current) &&
        ais.find((ai) => ai.current).provider +
          "/" +
          ais.find((ai) => ai.current).model,
      async (value) => {
        if (value === "settings") return openSettings();
        const ai = ais.find((a) => a.provider + "/" + a.model === value);
        try {
          prefs = await sky.invoke("useModel", ai.provider, ai.model);
          displayModel(ai.provider, ai.model);
          refresh();
          status("Now using " + ai.service + " · " + ai.name);
        } catch (e) {
          fail(e);
        }
      },
    );
  };
  const quick = await sky.invoke("aiModels", false);
  draw(quick);
  const mine = aiList;
  const all = await sky.invoke("aiModels", true).catch(() => quick);
  if (aiList === mine && mine.isConnected) draw(all);
};
