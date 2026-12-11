// Issue codes, their English texts (also the `warnings`), and collecting them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addIssue, addIssuesFrom, issueText, SW_ISSUE_CODES, type SwIssueSink } from "../src/issues.ts";
import type { SwIssue } from "../src/types.ts";

describe("issues", () => {
  it("every code has a text of its own", () => {
    const params = { count: 2, missing: 3, total: 9, vertices: 7, budget: 5, message: "boom" };
    const texts = SW_ISSUE_CODES.map((code) => issueText({ code, params }));
    for (const t of texts) assert.doesNotMatch(t, /undefined|^\s*$/);
    assert.equal(new Set(texts).size, SW_ISSUE_CODES.length);
  });

  it("the texts are the warnings of earlier versions", () => {
    const text = (code: SwIssue["code"], params?: SwIssue["params"]) => issueText({ code, params });
    assert.equal(text("assembly-geometry-missing", { missing: 3, total: 9 }), "assembly display geometry is unavailable for 3 of 9 components");
    assert.equal(text("analysis-skipped", { vertices: 1200, budget: 1000 }), "geometry analysis skipped: 1200 vertices exceed the budget of 1000");
    assert.equal(text("mesh-missing-preview"), "the file contains no display mesh; showing the thumbnail");
    assert.equal(text("drawing-model-unreadable", { message: "boom" }), "could not read the drawing's model cache: boom");
    assert.match(text("stale-mesh"), /may be out of date/);
  });

  it("addIssue keeps the warnings in step", () => {
    const sink: SwIssueSink = { warnings: [] };
    addIssue(sink, "stale-mesh");
    addIssue(sink, "drawing-model-repeated", { count: 2 });
    assert.deepEqual(sink.issues, [
      { code: "stale-mesh", severity: "warning" },
      { code: "drawing-model-repeated", severity: "info", params: { count: 2 } },
    ]);
    assert.deepEqual(sink.warnings, sink.issues.map(issueText));
    // Issues cross the worker boundary.
    assert.deepEqual(structuredClone(sink), sink);
    // @ts-expect-error the values its text needs are required (type check only)
    assert.ok(() => addIssue(sink, "analysis-failed"));
  });

  it("addIssuesFrom appends another collection and adds no empty list", () => {
    const into: SwIssueSink = { warnings: [] };
    addIssuesFrom(into, { warnings: [] });
    assert.deepEqual(Object.keys(into), ["warnings"]);
    const from: SwIssueSink = { warnings: [] };
    addIssue(from, "drawing-empty");
    addIssuesFrom(into, from);
    addIssuesFrom(into, from);
    assert.equal(into.issues?.length, 2);
    assert.equal(into.warnings.length, 2);
    assert.equal(from.issues?.length, 1);
  });
});
