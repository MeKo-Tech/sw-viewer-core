export {
  containerKind,
  containerVersion,
  MAX_ENTRY_SIZE,
  openSwContainer,
  SwContainerError,
  type SwContainer,
  type SwEntry,
} from "./container.ts";
export {
  buildBodyMesh,
  MAX_VERTICES,
  scanFaceTables,
  signedVolume,
} from "./displayMesh.ts";
export { parseSwFile } from "./parse.ts";
export { readSwPreview, type SwPreviewImage } from "./preview.ts";
export { issueText, SW_ISSUE_CODES } from "./issues.ts";
export type { SwParseReply, SwParseRequest } from "./protocol.ts";
export type {
  Rgb,
  SwComponentNode,
  SwConfiguration,
  SwDisplayMode,
  SwDocumentKind,
  SwEdgeInfo,
  SwFaceInfo,
  SwFeature,
  SwFeatureKind,
  SwIssue,
  SwIssueCode,
  SwIssueParams,
  SwMassProps,
  SwMaterial,
  SwMesh,
  SwModelStats,
  SwParseResult,
  SwSheet,
  Vec3,
} from "./types.ts";
export * from "./geometry/index.ts";
export {
  DEFAULT_PARSE_TIMEOUT_MS,
  DEFAULT_START_TIMEOUT_MS,
  type ParseInWorkerOptions,
  parseSwInWorker,
  SwParseTimeoutError,
  SwWorkerStartError,
} from "./client.ts";
