import { createContext } from "react";

// The home owns its history and mode commands; the shell owns the single toolbar.
export const MobileAssistantHeaderHost = createContext<HTMLDivElement | null>(
  null,
);
