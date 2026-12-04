import type { ProjectInflowItem } from "./api/googleChat";

// A shared, browser-only fixture. Both recorded versions use the same event times.
export const homeFlowFixtureDate = new Date("2026-12-02T12:00:00+09:00");
export const homeFlowFixtureItem = "preview-inflow-3";
export const homeFlowSaveDelay = 1050;
export const homeFlowPreviewReady = "preview:home-flow-ready";

export function addHomeFlowEvidence(items: ProjectInflowItem[]) {
  const item = items.find(({ id }) => id === homeFlowFixtureItem);
  if (!item) return;
  const url = "https://itsm.example/issues/4201";
  item.referenceLinks = [url];
  item.referenceDocuments = [
    {
      provider: "itsm",
      externalId: "4201",
      url,
      title: "결제 결과 조회 오류",
      originalContent: item.contentText,
      errorCode: null,
    },
  ];
}

export function createHomeFlowPreview() {
  let analysisEndsAt: number | undefined;

  function markViewed() {
    if (analysisEndsAt === undefined) {
      analysisEndsAt = Date.now() + 6200;
      // The design preview bypasses native sync; deliver the next fixture once.
      const cancel = () => window.clearTimeout(timer);
      const timer = window.setTimeout(() => {
        window.removeEventListener("pagehide", cancel);
        window.dispatchEvent(new Event(homeFlowPreviewReady));
      }, 6200);
      window.addEventListener("pagehide", cancel, { once: true });
    }
    return analysisEndsAt;
  }

  function present(items: ProjectInflowItem[]) {
    const active = Date.now() < markViewed();
    return items.map((item): ProjectInflowItem =>
      active && item.id === homeFlowFixtureItem && item.status === "pending"
        ? {
            ...item,
            analysisStatus: "running",
            analysisClassification: null,
            analyzedRevision: null,
            analysisConfidence: null,
            analysisSummary: null,
            assignmentEvidence: null,
          }
        : item,
    );
  }

  return { present };
}
