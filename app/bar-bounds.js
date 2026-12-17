const compact = { width: 400, height: 76 };
const small = { width: 100, height: 48 };
// How far the anchor is from the left. Resting, the bar is only its right end,
// so the microphone stays under the pointer when the rest opens.
// Hyprland measures in its own units, `scale` times as many.
const anchor = (width, scale = 1) =>
  Math.min(width / 2, width - (compact.width / 2) * scale);

// Keep the bar's top center as its anchor. A panel that grows near a
// display edge may have to shift, but closing it should undo that shift.
// Dragging either size establishes a new anchor on the current display.
class BarBounds {
  place(area, current, height, size = "") {
    const widths = { small: small.width, wide: 520, large: 760 };
    const width = Math.min(
      area.width,
      widths[size === true ? "wide" : size] || compact.width,
    );
    height = Math.min(
      area.height,
      size === "large" ? area.height * 0.9 : 670,
      Math.max(
        size === "small" ? small.height : compact.height,
        Math.ceil(height),
      ),
    );
    if (!current) {
      this.center = area.x + area.width / 2;
      this.top = area.y + 12;
    } else if (
      !this.last ||
      // Fractional display scaling can round a position by one pixel.
      Math.abs(current.x - this.last.x) > 1 ||
      Math.abs(current.y - this.last.y) > 1
    ) {
      this.center = current.x + anchor(current.width);
      this.top = current.y;
    }
    const x = Math.max(
      area.x,
      Math.min(
        Math.round(this.center - anchor(width)),
        area.x + area.width - width,
      ),
    );
    const y = Math.max(
      area.y,
      Math.min(this.top, area.y + area.height - height),
    );
    this.last = { x, y, width, height };
    return this.last;
  }
}
module.exports = { compact, small, anchor, BarBounds };
