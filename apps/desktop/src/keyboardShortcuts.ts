const requiredShortcutActions = ["ask", "calendar", "scheduled"] as const;
export const optionalShortcutActions = [
  "quick",
  "inbox",
  "today",
  "taskEdit",
  "taskComplete",
  "homeMode",
] as const;
export const shortcutActions = [
  ...requiredShortcutActions,
  ...optionalShortcutActions,
] as const;
export type ShortcutAction = (typeof shortcutActions)[number];
export type Shortcut = { code: string; alt: boolean; shift: boolean };
type RequiredShortcutAction = (typeof requiredShortcutActions)[number];
type OptionalShortcutAction = (typeof optionalShortcutActions)[number];
export type Shortcuts = Record<RequiredShortcutAction, Shortcut> &
  Partial<Record<OptionalShortcutAction, Shortcut | null>>;
const storageKey = "jimin-os.keyboard-shortcuts.v1";

export const defaultShortcuts: Shortcuts = {
  ask: { code: "KeyK", alt: false, shift: false },
  calendar: { code: "Digit1", alt: true, shift: false },
  scheduled: { code: "Digit2", alt: true, shift: false },
  quick: { code: "KeyK", alt: false, shift: true },
  homeMode: { code: "Digit3", alt: true, shift: false },
};

export function optionalShortcut(
  action: ShortcutAction,
): action is OptionalShortcutAction {
  return optionalShortcutActions.some((candidate) => candidate === action);
}

export function appleKeyboard() {
  return (
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad|iPod/i.test(navigator.platform)
  );
}

function validShortcut(value: unknown): value is Shortcut {
  if (!value || typeof value !== "object") return false;
  const s = value as Partial<Shortcut>;
  return (
    typeof s.code === "string" &&
    /^(Key[A-Z]|Digit[0-9])$/.test(s.code) &&
    typeof s.alt === "boolean" &&
    typeof s.shift === "boolean"
  );
}

export const sameShortcut = (
  a: Shortcut | null | undefined,
  b: Shortcut | null | undefined,
) =>
  Boolean(
    a && b && a.code === b.code && a.alt === b.alt && a.shift === b.shift,
  );

export function reservedShortcut(shortcut: Shortcut) {
  // Do not replace common editing, browser, or operating system shortcuts.
  return (
    !shortcut.alt &&
    !shortcut.shift &&
    /^(Digit[0-9]|Key[ACFLNOPQRSTVWXZ])$/.test(shortcut.code)
  );
}

export function readShortcuts(): Shortcuts {
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "null");
    if (
      saved &&
      requiredShortcutActions.every(
        (action) =>
          validShortcut(saved[action]) && !reservedShortcut(saved[action]),
      ) &&
      !requiredShortcutActions.some((action, i) =>
        requiredShortcutActions
          .slice(i + 1)
          .some((other) => sameShortcut(saved[action], saved[other])),
      )
    ) {
      const result: Shortcuts = {
        ask: saved.ask,
        calendar: saved.calendar,
        scheduled: saved.scheduled,
      };
      for (const action of optionalShortcutActions) {
        const binding = Object.hasOwn(saved, action)
          ? saved[action]
          : defaultShortcuts[action];
        if (binding === null) result[action] = null;
        else if (
          validShortcut(binding) &&
          !reservedShortcut(binding) &&
          !shortcutActions.some((other) => sameShortcut(result[other], binding))
        ) {
          result[action] = binding;
        }
      }
      return result;
    }
  } catch {
    // The default bindings still work when local storage is unavailable.
  }
  return defaultShortcuts;
}

export function saveShortcuts(shortcuts: Shortcuts) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(shortcuts));
    return true;
  } catch {
    return false;
  }
}

export function shortcutFromEvent(event: KeyboardEvent, apple: boolean) {
  if (
    event.isComposing ||
    event.key === "Process" ||
    event.repeat ||
    event.getModifierState("AltGraph") ||
    (apple ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)
  ) {
    return undefined;
  }
  const shortcut = {
    code: event.code,
    alt: event.altKey,
    shift: event.shiftKey,
  };
  return validShortcut(shortcut) ? shortcut : undefined;
}

export function shortcutLabel(
  shortcut: Shortcut,
  apple: boolean,
  aria = false,
) {
  const key = shortcut.code.replace(/^(Key|Digit)/, "");
  const names = [
    apple ? (aria ? "Meta" : "⌘") : "Ctrl",
    ...(shortcut.alt ? [apple && !aria ? "⌥" : "Alt"] : []),
    ...(shortcut.shift ? [apple && !aria ? "⇧" : "Shift"] : []),
    key,
  ];
  if (aria && !apple) names[0] = "Control";
  return names.join(apple && !aria ? "" : "+");
}

export function editableShortcutTarget(target: EventTarget | null) {
  return (
    target instanceof Element &&
    Boolean(
      target.closest(
        'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
      ),
    )
  );
}
