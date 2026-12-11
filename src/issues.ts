// Issues found while decoding: codes, severities and English texts. Decoders report one
// with `addIssue`, which keeps `warnings` (the English texts) in step with `issues`.

import type { SwIssue, SwIssueCode, SwIssueParams } from "./types.ts";

/** Values each code's text needs; codes left out take none. */
interface IssueParams {
  "assembly-unreadable": { message: string };
  "assembly-tree-transforms": { count: number };
  "assembly-geometry-missing": { missing: number; total: number };
  "drawing-model-unreadable": { message: string };
  "drawing-model-repeated": { count: number };
  "drawing-geometry-missing": { missing: number; total: number };
  "analysis-skipped": { vertices: number; budget: number };
  "analysis-failed": { message: string };
}

interface IssueDef {
  severity: SwIssue["severity"];
  text: (p: SwIssueParams) => string;
}

const warning = (text: string | IssueDef["text"]): IssueDef => ({
  severity: "warning",
  text: typeof text === "string" ? () => text : text,
});
const info = (text: string | IssueDef["text"]): IssueDef => ({ ...warning(text), severity: "info" });

const ISSUES: Readonly<Record<SwIssueCode, IssueDef>> = {
  "stale-mesh": warning("the display mesh may be out of date"),
  "mesh-missing": warning("the file contains no display mesh or thumbnail"),
  "mesh-missing-preview": warning("the file contains no display mesh; showing the thumbnail"),
  "assembly-mesh-missing": warning("no renderable assembly cache or thumbnail"),
  "assembly-mesh-missing-preview": warning("no renderable assembly cache; showing the thumbnail"),
  "assembly-unreadable": warning((p) => `could not read the assembly display cache: ${p.message}`),
  "assembly-tree-unreadable": warning("the assembly component tree could not be read"),
  "assembly-tree-unused": warning("assembly meshes are placed without the component tree"),
  "assembly-tree-transforms": warning((p) => `${p.count} component transforms in the assembly tree are malformed; using identity`),
  "assembly-tree-truncated": warning("the assembly tree is too deep, too large or cyclic; it was cut off"),
  "assembly-records-missing": warning("the assembly has no supported component display records"),
  "assembly-cache-directory": warning("the assembly face tessellation directory could not be read"),
  "assembly-cache-order": warning("assembly meshes were matched to components by the cache directory order"),
  "assembly-geometry-missing": warning((p) => `assembly display geometry is unavailable for ${p.missing} of ${p.total} components`),
  "drawing-empty": warning("the drawing contains no sheet image or cached model"),
  "drawing-model-unreadable": warning((p) => `could not read the drawing's model cache: ${p.message}`),
  "drawing-model-repeated": info((p) => `${p.count} repeated part blocks in the drawing's model cache were ignored`),
  "drawing-geometry-missing": warning((p) => `drawing model geometry is unavailable for ${p.missing} of ${p.total} part instances`),
  "analysis-skipped": info((p) => `geometry analysis skipped: ${p.vertices} vertices exceed the budget of ${p.budget}`),
  "analysis-failed": warning((p) => `geometry analysis failed: ${p.message}`),
};

/** Every issue code. */
export const SW_ISSUE_CODES = Object.keys(ISSUES) as readonly SwIssueCode[];

/** English text of an issue, as in `SwParseResult.warnings`. */
export const issueText = (issue: Pick<SwIssue, "code" | "params">): string => ISSUES[issue.code].text(issue.params ?? {});

/** Collects issues: a parse result, or what one of its decoding steps returns. */
export interface SwIssueSink {
  issues?: SwIssue[];
  warnings: string[];
}

/** Reports an issue, with its default severity, and its text as a warning. */
export const addIssue = <C extends SwIssueCode>(
  sink: SwIssueSink,
  code: C,
  ...[params]: C extends keyof IssueParams ? [params: IssueParams[C]] : []
): void => {
  const issue: SwIssue = { code, severity: ISSUES[code].severity, ...(params ? { params: { ...params } } : {}) };
  (sink.issues ??= []).push(issue);
  sink.warnings.push(issueText(issue));
};

/** Appends everything `from` collected. Leaves `into.issues` unset when there is nothing. */
export const addIssuesFrom = (into: SwIssueSink, from: Readonly<SwIssueSink>): void => {
  if (from.issues?.length) (into.issues ??= []).push(...from.issues);
  into.warnings.push(...from.warnings);
};
