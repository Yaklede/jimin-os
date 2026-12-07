import {
  AudioLines,
  History,
  CalendarDays,
  FolderKanban,
  House,
  Mic,
  MoreHorizontal,
  ListTodo,
  RefreshCw,
  Settings2,
  Sparkles,
} from "lucide-react";
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { copy } from "../copy";
import { useMobileViewport } from "../useMobileLayout";
import { workspaceScrollport } from "../workspaceScroll";
import { AppearanceControl } from "./appearance-control";
import { RepresentativeImage } from "./RepresentativeImage";
import { MobileAssistantHeaderHost, MobileAssistantMenuHost } from "./mobileAssistantHeader";
import { type VoiceCommandOutcome } from "./VoiceCommandSheet";
import { registerMobileBackHandler } from "../mobileBack";
import {
  appleKeyboard,
  defaultShortcuts,
  editableShortcutTarget,
  sameShortcut,
  shortcutActions,
  shortcutFromEvent,
  shortcutLabel,
  type ShortcutAction,
  type Shortcuts,
} from "../keyboardShortcuts";
import { quickActionsCopy } from "../copy/shortcuts";
import {
  navigateWorkspaceByKey,
  workspaceControlAvailable,
} from "../workspaceKeyboard";
import {
  QuickActions,
  quickMenuCommands,
  type QuickMenuCommand,
} from "./QuickActions";
import {
  mobileCapabilitySnapshot,
  type MobilePlatform,
} from "../mobile-capabilities";
import "./operationWorkspace.css";

const VoiceCommandSheet = lazy(() =>
  import("./VoiceCommandSheet").then((module) => ({
    default: module.VoiceCommandSheet,
  })),
);

export type OsDestination =
  | "home"
  | "calendar"
  | "projects"
  | "meetings"
  | "decisions"
  | "chat"
  | "settings";

type OsShellProps = {
  destination: OsDestination;
  homeChatVisible?: boolean;
  children: ReactNode;
  onNavigate(destination: OsDestination): void;
  onOpenHomeChat?(): void;
  shortcuts?: Shortcuts;
  onQuestionShortcut?(): void;
  onCalendarShortcut?(): void;
  onScheduledWorkShortcut?(): void;
  onInboxShortcut?(): void;
  onTodayShortcut?(): void;
  onHomeModeShortcut?(): void;
  onQuickTaskComplete?(id: string): Promise<void>;
  onSaveShortcuts?(value: Shortcuts): boolean;
  onVoiceTranscript(value: string): void;
  onVoiceCommand(value: string): Promise<VoiceCommandOutcome>;
  onRefresh(): void;
  refreshing: boolean;
  platform?: MobilePlatform;
};

export function OsShell({
  destination,
  homeChatVisible,
  children,
  onNavigate,
  onOpenHomeChat,
  shortcuts = defaultShortcuts,
  onQuestionShortcut,
  onCalendarShortcut,
  onScheduledWorkShortcut,
  onInboxShortcut,
  onTodayShortcut,
  onHomeModeShortcut,
  onQuickTaskComplete,
  onSaveShortcuts,
  onVoiceTranscript,
  onVoiceCommand,
  onRefresh,
  refreshing,
  platform: platformOverride,
}: OsShellProps) {
  useMobileViewport();
  const navigateFromSidebar = (target: OsDestination) => onNavigate(target);
  const [voiceSheetOpen, setVoiceSheetOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState<{ task?: HTMLElement }>();
  const queuedQuick = useRef<{ command: QuickMenuCommand; task?: HTMLElement }>(
    undefined,
  );
  const shellRef = useRef<HTMLDivElement>(null);
  const quickLauncherRef = useRef<HTMLButtonElement>(null);
  const [phoneMenuHost, setPhoneMenuHost] = useState<HTMLDivElement | null>(null);
  const [phoneHeaderHost, setPhoneHeaderHost] = useState<HTMLDivElement | null>(
    null,
  );
  const [runtimePlatform] = useState(
    () => platformOverride ?? mobileCapabilitySnapshot().platform,
  );
  const deferredRefreshing = useDeferredBusy(refreshing);
  const previousDestinationRef = useRef(destination);
  const workspaceRef = useRef<HTMLElement>(null);
  const scrollPositions = useRef(new Map<string, number>());
  const scrollKey =
    destination === "home" && homeChatVisible ? "home-chat" : destination;
  const mobileMoreRef = useRef<HTMLDetailsElement>(null);
  const routeDirection = destinationDirection(
    previousDestinationRef.current,
    destination,
  );
  const openChat = () => {
    if (destination === "home" && onOpenHomeChat) onOpenHomeChat();
    else onNavigate("chat");
  };
  const openVoiceSheet = (event: { currentTarget: HTMLButtonElement }) => {
    // WebKit does not always focus a tapped button. Give the sheet its actual
    // invoker so dismissing it returns to the mic instead of the last task.
    event.currentTarget.focus({ preventScroll: true });
    setVoiceSheetOpen(true);
  };
  const apple = appleKeyboard();

  function taskFromFocus(source: EventTarget | null = document.activeElement) {
    if (destination !== "projects") return undefined;
    const workspace = workspaceRef.current;
    const focused =
      source instanceof Element
        ? source.closest<HTMLElement>("[data-quick-task]")
        : null;
    if (
      focused &&
      workspace?.contains(focused) &&
      workspaceControlAvailable(focused)
    )
      return focused;
    const selected = workspace
      ?.querySelector('[data-quick-task-select][aria-expanded="true"]')
      ?.closest<HTMLElement>("[data-quick-task]");
    return workspaceControlAvailable(selected) ? selected : undefined;
  }

  function quickCommandAvailable(command: ShortcutAction, task?: HTMLElement) {
    if (command === "quick") return Boolean(onSaveShortcuts);
    if (command === "scheduled") return Boolean(onScheduledWorkShortcut);
    if (command === "inbox") return Boolean(onInboxShortcut);
    if (command === "today") return Boolean(onTodayShortcut);
    if (command === "homeMode") return Boolean(onHomeModeShortcut);
    if (command === "taskEdit")
      return workspaceControlAvailable(
        task?.querySelector<HTMLElement>("[data-quick-task-edit]"),
      );
    if (command === "taskComplete")
      return Boolean(
        onQuickTaskComplete &&
        workspaceControlAvailable(task) &&
        task.dataset.quickCompletable === "true",
      );
    return true;
  }

  function runQuickCommand(command: ShortcutAction, task?: HTMLElement) {
    if (!quickCommandAvailable(command, task)) return;
    if (command === "quick") setQuickOpen({ task });
    else if (command === "ask") (onQuestionShortcut ?? openChat)();
    else if (command === "calendar") {
      if (onCalendarShortcut) onCalendarShortcut();
      else onNavigate("calendar");
    } else if (command === "scheduled") onScheduledWorkShortcut?.();
    else if (command === "inbox") onInboxShortcut?.();
    else if (command === "today") onTodayShortcut?.();
    else if (command === "homeMode") onHomeModeShortcut?.();
    else if (command === "taskEdit") {
      const button = task?.querySelector<HTMLButtonElement>(
        "[data-quick-task-edit]",
      );
      button?.focus();
      button?.click();
    } else if (command === "taskComplete" && task?.dataset.quickTask) {
      task.querySelector<HTMLElement>("[data-quick-task-select]")?.focus();
      void onQuickTaskComplete?.(task.dataset.quickTask).then(() => {
        if (task.isConnected || document.activeElement !== document.body)
          return;
        const workspace = workspaceRef.current;
        const next =
          workspace?.querySelector<HTMLElement>("[data-quick-task-select]") ??
          workspace?.querySelector<HTMLElement>(
            '.project-detail-tabs [aria-selected="true"]',
          );
        if (workspaceControlAvailable(next)) next.focus();
      });
    }
  }

  function activateQuickMenuCommand(command: QuickMenuCommand) {
    queuedQuick.current = { command, task: quickOpen?.task };
    setQuickOpen(undefined);
  }

  const runQueuedQuick = useEffectEvent(() => {
    const pending = queuedQuick.current;
    queuedQuick.current = undefined;
    if (!pending) return;
    if (pending.command !== "taskEdit" && pending.command !== "taskComplete") {
      // The opener can be a row in the outgoing route. Keep focus on a stable
      // control until the destination's keyboard target is ready.
      (quickLauncherRef.current?.getClientRects().length
        ? quickLauncherRef.current
        : mobileMoreRef.current?.querySelector("summary")
      )?.focus({ preventScroll: true });
    }
    runQuickCommand(pending.command, pending.task);
  });
  useEffect(() => {
    if (!quickOpen) runQueuedQuick();
  }, [quickOpen]);

  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    if (shellRef.current) navigateWorkspaceByKey(event, shellRef.current);
    if (event.defaultPrevented || voiceSheetOpen) return;
    const binding = shortcutFromEvent(event, apple);
    if (!binding) return;
    const action = shortcutActions.find((kind) =>
      sameShortcut(binding, shortcuts[kind]),
    );
    if (!action) return;
    const target = event.target;
    if (
      quickOpen &&
      action !== "quick" &&
      target instanceof Element &&
      target
        .closest("dialog.quick-actions-dialog")
        ?.querySelector(".quick-actions__list") &&
      quickCommandAvailable(action, quickOpen.task)
    ) {
      event.preventDefault();
      activateQuickMenuCommand(action);
      return;
    }
    if (
      (target instanceof Element &&
        target.closest("[data-shortcut-recorder]")) ||
      Array.from(
        document.querySelectorAll(
          'dialog[open], [role="dialog"][aria-modal="true"]',
        ),
      ).some((dialog) => dialog.getClientRects().length > 0)
    )
      return;
    const emptyQuestion =
      target instanceof HTMLTextAreaElement &&
      target.id === "agent-message" &&
      !target.value;
    const refocusingQuestion =
      action === "ask" &&
      (homeChatVisible ||
        destination === "chat" ||
        (target instanceof Element && target.closest(".home-assistant-entry")));
    if (
      editableShortcutTarget(target) &&
      !(action === "ask" && (emptyQuestion || refocusingQuestion))
    )
      return;
    const task = taskFromFocus(target);
    if (!quickCommandAvailable(action, task)) return;
    event.preventDefault();
    runQuickCommand(action, task);
  });

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => onShortcut(event);
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    previousDestinationRef.current = destination;
    if (mobileMoreRef.current) mobileMoreRef.current.open = false;
  }, [destination]);

  useLayoutEffect(() => {
    const viewport = workspaceScrollport(workspaceRef.current);
    if (viewport)
      viewport.scrollTop = scrollPositions.current.get(scrollKey) ?? 0;
  }, [scrollKey]);

  useEffect(() => {
    if (!voiceSheetOpen) return;
    return registerMobileBackHandler(() => {
      setVoiceSheetOpen(false);
      return true;
    }, 100);
  }, [voiceSheetOpen]);

  useEffect(
    () =>
      registerMobileBackHandler(() => {
        if (!mobileMoreRef.current?.open) return false;
        mobileMoreRef.current.open = false;
        mobileMoreRef.current.querySelector("summary")?.focus();
        return true;
      }, 80),
    [],
  );

  function openTextInput(value?: string) {
    setVoiceSheetOpen(false);
    if (value) {
      onVoiceTranscript(value);
      return;
    }
    openChat();
  }

  function openVoiceDestination(destination: "home" | "calendar") {
    setVoiceSheetOpen(false);
    onNavigate(destination);
  }

  function closeMobileMenu() {
    const menu = mobileMoreRef.current;
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary")?.focus({ preventScroll: true });
  }

  const mobileMoreMenu = (
    <details
      className="os-mobile-more"
      ref={mobileMoreRef}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}
    >
      <summary
        className="os-nav__button focus-visible-control"
        aria-label={copy.navigation.more}
        data-active={["settings", "decisions"].includes(destination)}
      >
        <MoreHorizontal aria-hidden="true" />
        <span className="sr-only">{copy.navigation.more}</span>
      </summary>
      <nav className="os-mobile-more__items" aria-label={copy.navigation.more}>
        <div className="os-mobile-more__assistant-tools">
          <time dateTime={new Date().toISOString()}>{todayLabel()}</time>
          <div ref={setPhoneMenuHost} className="os-mobile-more__mode" />
          {onSaveShortcuts && (
            <button
              type="button"
              className="os-nav__button focus-visible-control"
              aria-haspopup="dialog"
              onClick={() => {
                closeMobileMenu();
                setQuickOpen({ task: taskFromFocus() });
              }}
            >
              <ListTodo aria-hidden="true" />
              {quickActionsCopy.title}
            </button>
          )}
          <button
            type="button"
            className="os-nav__button focus-visible-control"
            disabled={refreshing}
            onClick={() => {
              closeMobileMenu();
              onRefresh();
            }}
          >
            <RefreshCw aria-hidden="true" />
            {copy.actions.refresh}
          </button>
        </div>
        {(
          [
            [
              "settings",
              copy.navigation.settings,
              <Settings2 aria-hidden="true" />,
            ],
            [
              "decisions",
              copy.home.openDecisionInbox,
              <History aria-hidden="true" />,
            ],
          ] as const
        ).map(([target, label, icon]) => (
          <NavigationButton
            key={target}
            active={destination === target}
            icon={icon}
            label={label}
            onClick={() => {
              if (mobileMoreRef.current) mobileMoreRef.current.open = false;
              onNavigate(target);
            }}
          />
        ))}
      </nav>
    </details>
  );

  return (
    <div
      className="os-shell"
      ref={shellRef}
      data-destination={destination}
      data-home-chat={homeChatVisible || undefined}
      data-platform={runtimePlatform}
    >
      <a
        className="skip-link"
        href="#workspace-main"
        onClick={(event) => {
          // Focus the content itself so the next Tab lands on its first control.
          event.preventDefault();
          workspaceRef.current?.focus();
        }}
      >
        {copy.navigation.skipToContent}
      </a>
      <aside className="os-sidebar" aria-label={copy.navigation.label}>
        <button
          className="os-brand focus-visible-control"
          type="button"
          onClick={() => navigateFromSidebar("home")}
          aria-label={copy.actions.goHome}
        >
          <span
            className="os-brand__mark os-brand__mark--hamster"
            aria-hidden="true"
          >
            <RepresentativeImage />
          </span>
          <span>{copy.productName.toLocaleLowerCase("en-US")}</span>
        </button>

        <nav
          id="primary-navigation"
          className="os-nav"
          aria-label={copy.navigation.label}
        >
          <NavigationButton
            active={destination === "home"}
            icon={<House aria-hidden="true" />}
            label={copy.navigation.home}
            onClick={() => onNavigate("home")}
          />
          <NavigationButton
            active={destination === "calendar"}
            icon={<CalendarDays aria-hidden="true" />}
            label={copy.navigation.schedule}
            onClick={() => onNavigate("calendar")}
          />
          <NavigationButton
            active={destination === "projects"}
            icon={<FolderKanban aria-hidden="true" />}
            label={copy.navigation.projects}
            onClick={() => navigateFromSidebar("projects")}
          />
          <NavigationButton
            active={destination === "meetings"}
            icon={<AudioLines aria-hidden="true" />}
            label={copy.navigation.meetings}
            onClick={() => navigateFromSidebar("meetings")}
          />
          <NavigationButton
            active={destination === "settings"}
            icon={<Settings2 aria-hidden="true" />}
            label={copy.navigation.settings}
            onClick={() => navigateFromSidebar("settings")}
          />
        </nav>

        <button
          className="os-sidebar__assistant focus-visible-control"
          type="button"
          onClick={openChat}
          aria-label={copy.actions.startAssistantConversation}
        >
          <Mic aria-hidden="true" />
          <span>{copy.actions.startAssistantConversation}</span>
        </button>
      </aside>

      <section
        className="os-workspace"
        onScrollCapture={(event) => {
          const node = event.target;
          if (node !== event.currentTarget && node !== workspaceRef.current)
            return;
          if (
            node instanceof HTMLElement &&
            getComputedStyle(node).overflowY === "auto"
          ) {
            scrollPositions.current.set(scrollKey, node.scrollTop);
          }
        }}
      >
        <header className="os-topbar">
          <div className="os-topbar__inner">
            <div
              ref={setPhoneHeaderHost}
              className="os-phone-assistant-header-host"
            />
            <button
              className="os-command-launcher focus-visible-control"
              type="button"
              aria-label={`${copy.home.compactCommand} · ${copy.home.commandPlaceholder}`}
              aria-keyshortcuts={
                runtimePlatform === "android" || runtimePlatform === "ios"
                  ? undefined
                  : shortcutLabel(shortcuts.ask, apple, true)
              }
              onClick={
                runtimePlatform === "android" || runtimePlatform === "ios"
                  ? openVoiceSheet
                  : openChat
              }
            >
              <Mic aria-hidden="true" />
              <span className="os-command-launcher__full">
                {copy.home.commandPlaceholder}
              </span>
              <span className="os-command-launcher__compact">
                {copy.home.compactCommand}
              </span>
              {runtimePlatform !== "android" && runtimePlatform !== "ios" && (
                <kbd>{shortcutLabel(shortcuts.ask, apple)}</kbd>
              )}
            </button>
            <time
              className="os-topbar__date"
              dateTime={new Date().toISOString()}
            >
              {todayLabel()}
            </time>
            <div className="os-topbar__controls">
              {onSaveShortcuts && (
                <button
                  ref={quickLauncherRef}
                  className="os-quick-launcher secondary-button focus-visible-control"
                  type="button"
                  aria-label={quickActionsCopy.title}
                  aria-haspopup="dialog"
                  aria-keyshortcuts={
                    shortcuts.quick
                      ? shortcutLabel(shortcuts.quick, apple, true)
                      : undefined
                  }
                  onClick={(event) => {
                    const task = taskFromFocus();
                    event.currentTarget.focus({ preventScroll: true });
                    setQuickOpen({ task });
                  }}
                >
                  <ListTodo aria-hidden="true" />
                  <span>{quickActionsCopy.title}</span>
                </button>
              )}
              <button
                className="os-topbar__refresh focus-visible-control"
                type="button"
                aria-label={copy.actions.refresh}
                onClick={onRefresh}
                disabled={refreshing}
              >
                {/* The bar under the top bar shows the refresh; the icon stays still. */}
                <RefreshCw aria-hidden="true" />
              </button>
              <AppearanceControl />
              {mobileMoreMenu}
            </div>
          </div>
        </header>
        <div
          className="os-page-load"
          data-active={deferredRefreshing}
          aria-hidden={!deferredRefreshing}
        >
          <span className="os-page-load__bar" aria-hidden="true" />
          {deferredRefreshing && (
            <span className="sr-only" role="status" aria-live="polite">
              {copy.home.loadingDescription}
            </span>
          )}
        </div>
        <main
          id="workspace-main"
          className="os-content"
          ref={workspaceRef}
          tabIndex={-1}
        >
          <div
            className="os-content__view"
            data-route-direction={routeDirection}
            key={destination}
          >
            <MobileAssistantHeaderHost.Provider value={phoneHeaderHost}>
              <MobileAssistantMenuHost.Provider value={phoneMenuHost}>
                {children}
              </MobileAssistantMenuHost.Provider>
            </MobileAssistantHeaderHost.Provider>
          </div>
        </main>
      </section>

      <nav className="os-mobile-nav" aria-label={copy.navigation.label}>
        <NavigationButton
          active={destination === "home"}
          icon={<House aria-hidden="true" />}
          label={copy.navigation.mobileHome}
          onClick={() => onNavigate("home")}
        />
        <NavigationButton
          active={destination === "projects"}
          icon={<FolderKanban aria-hidden="true" />}
          label={copy.navigation.projects}
          onClick={() => onNavigate("projects")}
        />
        <button
          className="os-mobile-nav__assistant focus-visible-control"
          type="button"
          aria-label={copy.actions.startAssistantConversation}
          onClick={openVoiceSheet}
        >
          <Mic aria-hidden="true" />
        </button>
        <NavigationButton
          active={destination === "calendar"}
          icon={<CalendarDays aria-hidden="true" />}
          label={copy.navigation.schedule}
          onClick={() => onNavigate("calendar")}
        />
        <NavigationButton
          active={destination === "meetings"}
          icon={<AudioLines aria-hidden="true" />}
          label={copy.navigation.meetings}
          onClick={() => onNavigate("meetings")}
        />
      </nav>

      {voiceSheetOpen && (
        <Suspense fallback={null}>
          <VoiceCommandSheet
            open
            onClose={() => setVoiceSheetOpen(false)}
            onOpenTextInput={openTextInput}
            onOpenDestination={openVoiceDestination}
            onProcessTranscript={onVoiceCommand}
          />
        </Suspense>
      )}
      {quickOpen && onSaveShortcuts && (
        <QuickActions
          taskTitle={quickOpen.task
            ?.querySelector("strong")
            ?.textContent?.trim()}
          commands={quickMenuCommands.filter((command) =>
            quickCommandAvailable(command, quickOpen.task),
          )}
          shortcuts={shortcuts}
          onSaveShortcuts={onSaveShortcuts}
          onCommand={activateQuickMenuCommand}
          onClose={() => setQuickOpen(undefined)}
        />
      )}
    </div>
  );
}

function useDeferredBusy(
  busy: boolean,
  delayMs = 180,
  minimumMs = 260,
): boolean {
  const [visible, setVisible] = useState(false);
  const visibleSince = useRef<number | undefined>(undefined);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    if (busy && !visible) {
      timer = setTimeout(() => {
        visibleSince.current = Date.now();
        setVisible(true);
      }, delayMs);
    } else if (!busy && visible) {
      const elapsed = Date.now() - (visibleSince.current ?? Date.now());
      timer = setTimeout(
        () => {
          visibleSince.current = undefined;
          setVisible(false);
        },
        Math.max(0, minimumMs - elapsed),
      );
    }

    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [busy, delayMs, minimumMs, visible]);

  return visible;
}

function todayLabel(): string {
  return new Intl.DateTimeFormat("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(new Date());
}

function destinationDirection(
  previous: OsDestination,
  next: OsDestination,
): "backward" | "forward" | "neutral" {
  const order: Partial<Record<OsDestination, number>> = {
    home: 0,
    projects: 1,
    calendar: 2,
    meetings: 3,
  };
  const previousIndex = order[previous];
  const nextIndex = order[next];
  if (previousIndex === undefined || nextIndex === undefined) return "neutral";
  if (previousIndex === nextIndex) return "neutral";
  return nextIndex > previousIndex ? "forward" : "backward";
}

function NavigationButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  onClick(): void;
}) {
  return (
    <button
      className="os-nav__button focus-visible-control"
      data-active={active}
      type="button"
      onClick={onClick}
      aria-label={label}
      {...(active ? { "aria-current": "page" as const } : {})}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
