// Host side of the parse worker: send the file, wait for the result, and kill the
// worker after a timeout. Parsing runs untrusted input, so the worker never
// outlives one file. Loading the worker (a slow network, a busy device) has its own
// limit, so that only the time spent on the file counts as parsing.

import type { SwParseReply, SwParseRequest } from "./protocol.ts";
import type { SwParseResult } from "./types.ts";

export const DEFAULT_PARSE_TIMEOUT_MS = 30_000;
export const DEFAULT_START_TIMEOUT_MS = 60_000;

export interface ParseInWorkerOptions {
  /** Limit for parsing, counted from the worker's "parsing" message. */
  timeoutMs?: number;
  /** Limit for the worker to load and receive the file, before it starts parsing. */
  startTimeoutMs?: number;
  signal?: AbortSignal;
  /** Called once the worker has received the file and started parsing. */
  onParsing?: () => void;
}

/** Parsing took too long. The file may hang any parser: don't parse it on the main thread. */
export class SwParseTimeoutError extends Error {
  constructor(ms: number) {
    super(`SolidWorks parse timed out after ${ms} ms`);
    this.name = "SwParseTimeoutError";
  }
}

/** The worker did not start in time. The file was never parsed. */
export class SwWorkerStartError extends Error {
  constructor(ms: number) {
    super(`SolidWorks parse worker did not start within ${ms} ms`);
    this.name = "SwWorkerStartError";
  }
}

/**
 * Parses `buffer` in a fresh worker from `createWorker` and terminates it
 * afterwards. The buffer is transferred, so it is detached after the call.
 *
 * Pass the worker factory from the app so the bundler sees the worker URL:
 * `() => new Worker(new URL("…/worker.js", import.meta.url), { type: "module" })`.
 */
export const parseSwInWorker = (
  createWorker: () => Worker,
  buffer: ArrayBuffer,
  {
    timeoutMs = DEFAULT_PARSE_TIMEOUT_MS,
    startTimeoutMs = DEFAULT_START_TIMEOUT_MS,
    signal,
    onParsing,
  }: ParseInWorkerOptions = {},
): Promise<SwParseResult> =>
  new Promise<SwParseResult>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      return;
    }
    const worker = createWorker();
    let settled = false;
    const finish = () => {
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      worker.terminate();
    };
    const fail = (error: unknown) => {
      finish();
      reject(error);
    };
    const onAbort = () => fail(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    let started = false;
    let timer = setTimeout(() => fail(new SwWorkerStartError(startTimeoutMs)), startTimeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });

    worker.onmessage = (ev: MessageEvent<SwParseReply>) => {
      // A late "parsing" would start a timer nobody clears.
      if (settled) return;
      const msg = ev.data;
      if (msg.type === "parsing") {
        if (started) return;
        started = true;
        clearTimeout(timer);
        timer = setTimeout(() => fail(new SwParseTimeoutError(timeoutMs)), timeoutMs);
        onParsing?.();
        return;
      }
      if (msg.type === "done") {
        finish();
        resolve(msg.result);
      } else {
        fail(new Error(msg.error));
      }
    };
    worker.onerror = (ev: ErrorEvent) => fail(new Error(ev.message || "SolidWorks parse worker failed"));
    worker.onmessageerror = () => fail(new Error("SolidWorks parse worker sent an unreadable reply"));
    const request: SwParseRequest = { buffer };
    try {
      worker.postMessage(request, [buffer]);
    } catch (error) {
      fail(error);
    }
  });
