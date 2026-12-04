/** A phone scrolls the topbar with the page; a desktop scrolls only its main pane.
 * Internal lists, conversations and dialogs own their scroll independently. */
export function workspaceScrollport(source: Element | null) {
  const report = source?.closest<HTMLElement>(".mobile-report-body");
  if (report && report.clientHeight > 0) return report;
  const workspace = source?.closest(".os-workspace");
  if (!(workspace instanceof HTMLElement)) return null;
  const content = workspace.querySelector<HTMLElement>(":scope > .os-content");
  return (
    [content, workspace].find(
      (node): node is HTMLElement =>
        !!node && getComputedStyle(node).overflowY === "auto",
    ) ?? null
  );
}
