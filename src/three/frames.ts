// Renders on demand: at most one animation frame is pending, and a frame asks for the
// next one only while something still moves. No three.js and no DOM types beyond the
// injectable frame functions, so it is testable in Node.

export class SwFrameScheduler {
  private pending: number | null = null;
  private disposed = false;
  private readonly draw: (now: number) => boolean;
  private readonly raf: (fn: (now: number) => void) => number;
  private readonly caf: (handle: number) => void;

  /** `draw` renders one frame and returns true when another one should follow. */
  constructor(
    draw: (now: number) => boolean,
    raf: (fn: (now: number) => void) => number = (fn) => requestAnimationFrame(fn),
    caf: (handle: number) => void = (handle) => cancelAnimationFrame(handle),
  ) {
    this.draw = draw;
    this.raf = raf;
    this.caf = caf;
  }

  /** Draws in the next animation frame (once, however often it is called). */
  readonly request = () => {
    if (this.disposed || this.pending !== null) return;
    this.pending = this.raf((now) => {
      this.pending = null;
      this.run(now);
    });
  };

  /** Draws right now instead of in the pending frame. */
  flush(now: number) {
    if (this.disposed) return;
    this.cancel();
    this.run(now);
  }

  dispose() {
    this.disposed = true;
    this.cancel();
  }

  private run(now: number) {
    if (this.draw(now)) this.request();
  }

  private cancel() {
    if (this.pending !== null) this.caf(this.pending);
    this.pending = null;
  }
}
