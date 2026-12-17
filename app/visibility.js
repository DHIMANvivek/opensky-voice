// Only restore a window we parked ourselves. User-initiated hides take priority.
class Visibility {
  constructor(win, release = null) {
    this.win = win;
    this.release = release;
  }
  // Hyprland focuses a window when it opens, even one shown as inactive. Hand
  // that focus back, or the next spoken command looks like a takeover.
  reveal() {
    this.keep();
    if (this.release) {
      const back = () => {
        this.keep();
        this.release();
      };
      const timer = setTimeout(() => this.keep(), 300);
      // Focus during this time isn't the person clicking the bar.
      this.handing = true;
      setTimeout(() => (this.handing = false), 400);
      this.keep = () => {
        clearTimeout(timer);
        this.win.off("focus", back);
        delete this.keep;
      };
      this.win.on("focus", back);
    }
    this.win.showInactive();
  }
  // Leave focus alone once the person opens the bar themselves.
  keep() {}
  park(point) {
    if (this.win.isDestroyed() || !this.win.isVisible() || this.win.isFocused())
      return false;
    if (point) {
      const b = this.win.getBounds();
      if (
        point.x < b.x ||
        point.y < b.y ||
        point.x >= b.x + b.width ||
        point.y >= b.y + b.height
      )
        return false;
    }
    this.parked = true;
    this.win.hide();
    return true;
  }
  restore() {
    if (!this.parked) return;
    this.parked = false;
    if (!this.win.isDestroyed() && !this.win.isVisible()) this.reveal();
  }
}

function watchActiveWindow(win, onActive, intervalMs = 200) {
  const timer = setInterval(() => {
    if (win.isDestroyed()) {
      clearInterval(timer);
      return;
    }
    if (!win.isFocused()) onActive();
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

module.exports = { Visibility, watchActiveWindow };
