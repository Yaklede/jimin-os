import { createContext } from "react";

// The home owns its history and mode commands; the shell owns the single toolbar.
export const MobileAssistantHeaderHost = createContext<HTMLDivElement | null>(
  null,
);

// The phone more menu: where the home puts its mode switch, so the toolbar keeps only the name.
export const MobileAssistantMenuHost = createContext<HTMLDivElement | null>(null);
