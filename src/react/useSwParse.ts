// React hook around parseSwInWorker: parses a file/blob/buffer in a fresh worker
// and exposes the progress as a small state machine. Changing the source or
// unmounting aborts the running parse.

import { useEffect, useRef, useState } from "react";
import { type ParseInWorkerOptions, parseSwInWorker, SwParseTimeoutError } from "../client.ts";
import { readSwPreview, type SwPreviewImage } from "../preview.ts";
import type { SwParseResult } from "../types.ts";

export type SwSource = File | Blob | ArrayBuffer | Uint8Array;

/**
 * Always returns a fresh ArrayBuffer the caller may transfer. ArrayBuffer and
 * Uint8Array input is copied, so the caller's data is never detached.
 */
export const toArrayBuffer = async (source: SwSource): Promise<ArrayBuffer> => {
  if (source instanceof ArrayBuffer) return source.slice(0);
  if (ArrayBuffer.isView(source)) {
    const copy = new ArrayBuffer(source.byteLength);
    new Uint8Array(copy).set(source);
    return copy;
  }
  return (source as Blob).arrayBuffer();
};

export type SwParseState =
  | { status: "idle" }
  | { status: "parsing" }
  | { status: "done"; result: SwParseResult }
  /** `preview`: the embedded thumbnail, when the file has one that can be read. */
  | { status: "error"; error: Error; preview?: SwPreviewImage };

export interface UseSwParseOptions {
  /** Worker timeout, default from parseSwInWorker (30 s). */
  timeoutMs?: number;
  /** Limit for the worker to load, default from parseSwInWorker (60 s). */
  startTimeoutMs?: number;
}

const IDLE: SwParseState = { status: "idle" };

const toError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)));

/** The thumbnail of a file that failed to parse. Reads it on the main thread. */
const previewOf = async (source: SwSource): Promise<SwPreviewImage | undefined> => {
  try {
    return await readSwPreview(new Uint8Array(await toArrayBuffer(source)));
  } catch {
    return undefined;
  }
};

/** Parses `source` in a worker and, when that fails, looks for the embedded thumbnail. Never rejects. */
export const parseSource = async (
  source: SwSource,
  createWorker: () => Worker,
  options: ParseInWorkerOptions = {},
): Promise<Extract<SwParseState, { status: "done" | "error" }>> => {
  const { signal } = options;
  try {
    const buffer = await toArrayBuffer(source);
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    return { status: "done", result: await parseSwInWorker(createWorker, buffer, options) };
  } catch (err) {
    const error = toError(err);
    // A file that hangs the worker would hang the page.
    const preview = signal?.aborted || error instanceof SwParseTimeoutError ? undefined : await previewOf(source);
    return { status: "error", error, ...(preview ? { preview } : {}) };
  }
};

/**
 * Parses `source` in a worker from `createWorker`. Pass null to stay idle.
 * `createWorker` may be an inline function; only a new `source` or other time limits
 * start a new parse.
 */
export const useSwParse = (
  source: SwSource | null,
  createWorker: () => Worker,
  options: UseSwParseOptions = {},
): SwParseState => {
  const { timeoutMs, startTimeoutMs } = options;
  const [state, setState] = useState<SwParseState>(IDLE);
  const createWorkerRef = useRef(createWorker);

  // Declared before the parse effect, so the ref is current when that runs.
  useEffect(() => {
    createWorkerRef.current = createWorker;
  });

  useEffect(() => {
    if (!source) {
      setState((s) => (s.status === "idle" ? s : IDLE));
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setState({ status: "parsing" });
    void parseSource(source, () => createWorkerRef.current(), { timeoutMs, startTimeoutMs, signal }).then((s) => {
      if (!signal.aborted) setState(s);
    });
    return () => controller.abort();
  }, [source, timeoutMs, startTimeoutMs]);

  return state;
};
