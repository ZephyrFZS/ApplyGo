declare const __APPLYGO_WORKFLOW_PREVIEW__: boolean;
/** Isolated M3 preview only. Production awaits the S0/S1 release review. */
export function workflowPreviewEnabled(): boolean {
  return typeof __APPLYGO_WORKFLOW_PREVIEW__ !== 'undefined' && __APPLYGO_WORKFLOW_PREVIEW__;
}
