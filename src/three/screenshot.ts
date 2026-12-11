// Composes a PNG from the rendered canvas and the dimension labels above it.

/** The label elements drawn into a screenshot, styled by `.sw-dim` and friends. */
const LABELS = ".sw-dim,.sw-dim-end,.sw-measure-point";

/**
 * Copies `canvas` right after it was rendered, in the same task (the drawing buffer is not
 * preserved), and draws the labels of `overlay` on top. Hidden labels are skipped.
 */
export const composeScreenshot = (canvas: HTMLCanvasElement, overlay: HTMLElement): HTMLCanvasElement => {
  const doc = canvas.ownerDocument;
  const out = doc.createElement("canvas");
  out.width = canvas.width;
  out.height = canvas.height;
  const g = out.getContext("2d");
  if (!g) throw new Error("screenshot: no 2D canvas");
  g.drawImage(canvas, 0, 0);
  const frame = canvas.getBoundingClientRect();
  if (!frame.width || !frame.height) return out;
  g.scale(out.width / frame.width, out.height / frame.height);
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (const el of overlay.querySelectorAll<HTMLElement>(LABELS)) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || el.classList.contains("sw-hover")) continue;
    const x = r.left - frame.left;
    const y = r.top - frame.top;
    const css = doc.defaultView!.getComputedStyle(el);
    const radius = Math.min(r.width / 2, r.height / 2, css.borderRadius.endsWith("%") ? Infinity : Number.parseFloat(css.borderRadius) || 0);
    g.beginPath();
    // Safari before 16 has no roundRect.
    if (typeof g.roundRect === "function") g.roundRect(x, y, r.width, r.height, radius);
    else g.rect(x, y, r.width, r.height);
    g.fillStyle = css.backgroundColor;
    g.fill();
    const border = Number.parseFloat(css.borderTopWidth) || 0;
    if (border) {
      g.lineWidth = border;
      g.strokeStyle = css.borderTopColor;
      g.stroke();
    }
    if (el.textContent) {
      g.fillStyle = css.color;
      g.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
      g.fillText(el.textContent, x + r.width / 2, y + r.height / 2);
    }
  }
  return out;
};

export const canvasPng = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("screenshot: no image"))), "image/png");
  });
