// Hyprland ignores the window's own drag regions. Report the press, the
// movement and the release, and let the main process move the window.
function dragThroughHyprland() {
  document.documentElement.classList.add("hyprland");
  for (const handle of [$("command"), document.querySelector("header")]) {
    let pointer = null;
    const end = (e) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      sky.send("drag", "end");
    };
    handle.addEventListener("pointerdown", (e) => {
      if (
        pointer !== null ||
        e.button !== 0 ||
        e.target.closest(
          "button, input, textarea, select, summary, a, label, [role=button]",
        )
      )
        return;
      pointer = e.pointerId;
      handle.setPointerCapture(pointer);
      sky.send("drag", "start");
    });
    handle.addEventListener("pointermove", (e) => {
      if (e.pointerId === pointer) sky.send("drag", "move");
    });
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    handle.addEventListener("lostpointercapture", end);
  }
}
