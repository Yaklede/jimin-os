import { ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { quickActionsCopy as q, shortcutCopy as c } from "../copy/shortcuts";
import {
  appleKeyboard,
  shortcutLabel,
  type ShortcutAction,
  type Shortcuts,
} from "../keyboardShortcuts";
import {
  InflowPromotionDialog,
  inflowPromotionDialogCopy,
} from "./InflowPromotionDialog";
import { ShortcutSettings } from "./ShortcutSettings";
import "./quickActions.css";

export const quickMenuCommands = [
  "taskEdit",
  "taskComplete",
  "inbox",
  "today",
  "ask",
  "calendar",
  "scheduled",
  "homeMode",
] as const;
export type QuickMenuCommand = (typeof quickMenuCommands)[number];

export function QuickActions({
  taskTitle,
  commands,
  shortcuts,
  onSaveShortcuts,
  onCommand,
  onClose,
}: {
  taskTitle?: string;
  commands: readonly QuickMenuCommand[];
  shortcuts: Shortcuts;
  onSaveShortcuts(value: Shortcuts): boolean;
  onCommand(command: QuickMenuCommand): void;
  onClose(): void;
}) {
  const [settings, setSettings] = useState(false);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const switched = useRef(false);
  const apple = appleKeyboard();
  const settingsActions: readonly ShortcutAction[] = [
    "quick",
    ...quickMenuCommands,
  ];
  function switchView(next: boolean) {
    switched.current = true;
    setSettings(next);
  }
  useLayoutEffect(() => {
    if (!switched.current) return;
    switched.current = false;
    if (settings)
      view.current?.querySelector<HTMLButtonElement>("button")?.focus();
    else settingsButton.current?.focus();
  }, [settings]);
  return (
    <InflowPromotionDialog
      open
      busy={false}
      dirty={false}
      onClose={() => (settings ? switchView(false) : onClose())}
      className="quick-actions-dialog"
      initialFocusSelector=".quick-actions__list button"
      dialogCopy={{
        ...inflowPromotionDialogCopy,
        title: q.title,
        description: q.help,
        close: q.close,
      }}
    >
      <div ref={view} className="work-dialog__body quick-actions__body">
        {settings ? (
          <>
            <ShortcutSettings
              actions={settingsActions}
              shortcuts={shortcuts}
              onSave={onSaveShortcuts}
            />
            <button
              type="button"
              className="secondary-button focus-visible-control"
              onClick={() => switchView(false)}
            >
              {q.back}
            </button>
          </>
        ) : (
          <>
            <div className="quick-actions__context">
              {taskTitle && <p>{taskTitle}</p>}
              <button
                ref={settingsButton}
                type="button"
                className="secondary-button focus-visible-control"
                onClick={() => switchView(true)}
              >
                {q.settings}
              </button>
            </div>
            <ul className="quick-actions__list">
              {commands.map((command) => {
                const binding = shortcuts[command];
                return (
                  <li key={command}>
                    <button
                      type="button"
                      className="secondary-button focus-visible-control"
                      aria-keyshortcuts={
                        binding
                          ? shortcutLabel(binding, apple, true)
                          : undefined
                      }
                      onClick={() => onCommand(command)}
                    >
                      <span>{c.actions[command]}</span>
                      {binding ? (
                        <kbd aria-hidden="true">
                          {shortcutLabel(binding, apple)}
                        </kbd>
                      ) : (
                        <ChevronRight aria-hidden="true" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </InflowPromotionDialog>
  );
}
