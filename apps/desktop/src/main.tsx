import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { initializeAppearance } from "./appearance-preferences";
import "./styles.css";
import "./mobileWorkspace.css";
import "./components/workDialog.css";
import "./classicPolish.css";

const root = document.getElementById("root");

if (!root) {
  document.body.insertAdjacentHTML(
    "beforeend",
    '<p role="alert">화면을 불러오지 못했어요. 새로고침해 주세요.</p>',
  );
  throw new Error("App root is missing");
}

const designPreview =
  import.meta.env.VITE_DESIGN_PREVIEW === "1" ||
  (import.meta.env.DEV &&
    new URLSearchParams(location.search).get("preview") === "1");
initializeAppearance(designPreview);

if (
  (import.meta.env.DEV || designPreview) &&
  new URLSearchParams(location.search).get("look") === "os"
) {
  await import("./workspace-look.css");
  document.documentElement.dataset.workspaceLook = "os";
}

if (designPreview) {
  const { installDesignPreview } = await import("./design-preview");
  const projectParity =
    import.meta.env.DEV &&
    new URLSearchParams(location.search).get("review") === "project-parity";
  const snapshot = projectParity
    ? await fetch("/__project-parity-snapshot", { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : undefined))
        .catch(() => undefined)
    : undefined;
  installDesignPreview(snapshot);
  if (import.meta.env.VITE_DESIGN_PREVIEW === "1") {
    const { saveDeviceSession } = await import("./device-session");
    await saveDeviceSession({
      tokens: {
        accessToken: "design-preview",
        refreshToken: "design-preview",
      },
    });
  }
}

const previewHome = designPreview ? new URLSearchParams(location.search).get("preview-home") : null;
createRoot(root).render(
  <StrictMode>
    <App previewHomeAppearance={previewHome === "assistant" || previewHome === "classic" ? previewHome : undefined} />
  </StrictMode>,
);
