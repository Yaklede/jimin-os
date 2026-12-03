import {
  BellRing,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clipboard,
  ExternalLink,
  Link2,
  LoaderCircle,
  Mail,
  Plus,
  RefreshCw,
  Smartphone,
  Unlink,
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useRef, useState } from "react";

import {
  type AgentAuthentication,
  type AgentModelSettings,
} from "../api/agent";
import { type GoogleCalendarConnection } from "../api/calendar";
import { type DeviceSignalState } from "../api/deviceSignals";
import { type GmailAccount } from "../api/gmail";
import { type Workspace } from "../api/projects";
import { copy } from "../copy";
import { workspaceNextActionCopy as nextActionCopy } from "../copy/workspaceNextActions";
import { focusWorkspaceActionTarget, WorkspaceNextAction } from "./WorkspaceNextAction";
import {
  deviceSignalsSupported,
  openCallLogSettings,
  type NativeCallLogPermission,
} from "../device-signals";
import {
  getNotificationPermissionStatus,
  localNotificationsSupported,
  openNotificationSettings,
  type NotificationPermissionStatus,
  type RemoteReminderStatus,
  type ReminderSyncStatus,
  requestNotificationPermission,
} from "../local-notifications";
import { DesktopInflowNotificationSettings } from "./DesktopInflowNotificationSettings";
import { ShortcutSettings } from "./ShortcutSettings";
import { type Shortcuts } from "../keyboardShortcuts";

export type GmailSettingsAction =
  | { kind: "authorizing"; workspaceId: string; accountId?: string }
  | { kind: "syncing" | "disconnecting"; accountId: string };

type SettingsWorkspaceProps = {
  shortcuts: Shortcuts;
  onSaveShortcuts(value: Shortcuts): boolean;
  authentication: AgentAuthentication | undefined;
  requesting: boolean;
  modelSettings: AgentModelSettings | undefined;
  modelsLoading: boolean;
  modelsSaving: boolean;
  modelsError: string | undefined;
  calendarConnection: GoogleCalendarConnection | undefined;
  calendarLoading: boolean;
  calendarAction: "authorizing" | "syncing" | "disconnecting" | undefined;
  calendarAuthorizationPending: boolean;
  calendarError: string | undefined;
  workspaces: Workspace[];
  gmailAvailable: boolean;
  gmailAccounts: GmailAccount[];
  gmailLoading: boolean;
  gmailActions: GmailSettingsAction[];
  gmailAuthorizationPendingWorkspaceId: string | undefined;
  gmailError: string | undefined;
  reminderSyncStatus: ReminderSyncStatus;
  reminderSyncError: string | undefined;
  remoteReminderStatus: RemoteReminderStatus;
  deviceSignalStates: DeviceSignalState[];
  nativeCallLogPermission: NativeCallLogPermission | undefined;
  deviceSignalsLoading: boolean;
  deviceSignalsError: string | undefined;
  onStartAuthentication(): Promise<void>;
  onReloadModels(): Promise<void>;
  onSaveModel(
    modelId: string | null,
    reasoningEffort: string | null,
  ): Promise<boolean>;
  onStartCalendarConnection(): Promise<void>;
  onReloadCalendarConnection(): Promise<GoogleCalendarConnection | undefined>;
  onSyncCalendar(): Promise<void>;
  onDisconnectCalendar(): Promise<boolean>;
  onReloadGmailAccounts(): Promise<GmailAccount[] | undefined>;
  onStartGmailConnection(
    workspaceId: string,
    accountId?: string,
  ): Promise<void>;
  onCancelGmailAuthorization(): void;
  onSyncGmailAccount(accountId: string): Promise<void>;
  onDisconnectGmailAccount(
    accountId: string,
    expectedVersion: number,
  ): Promise<boolean>;
  onRetryReminderSync(): Promise<boolean>;
  onEnableDeviceSignals(): Promise<boolean>;
  onRefreshDeviceSignals(): Promise<boolean>;
};

export function SettingsWorkspace({
  shortcuts,
  onSaveShortcuts,
  authentication,
  requesting,
  modelSettings,
  modelsLoading,
  modelsSaving,
  modelsError,
  calendarConnection,
  calendarLoading,
  calendarAction,
  calendarAuthorizationPending,
  calendarError,
  workspaces,
  gmailAvailable,
  gmailAccounts,
  gmailLoading,
  gmailActions,
  gmailAuthorizationPendingWorkspaceId,
  gmailError,
  reminderSyncStatus,
  reminderSyncError,
  remoteReminderStatus,
  deviceSignalStates,
  nativeCallLogPermission,
  deviceSignalsLoading,
  deviceSignalsError,
  onStartAuthentication,
  onReloadModels,
  onSaveModel,
  onStartCalendarConnection,
  onReloadCalendarConnection,
  onSyncCalendar,
  onDisconnectCalendar,
  onReloadGmailAccounts,
  onStartGmailConnection,
  onCancelGmailAuthorization,
  onSyncGmailAccount,
  onDisconnectGmailAccount,
  onRetryReminderSync,
  onEnableDeviceSignals,
  onRefreshDeviceSignals,
}: SettingsWorkspaceProps) {
  const assistantConnectionRow = useRef<HTMLDivElement>(null);
  const savedModelId = modelSettings?.selectedModelId ?? "";
  const savedReasoningEffort = modelSettings?.selectedReasoningEffort ?? "";
  const [draftModelId, setDraftModelId] = useState(savedModelId);
  const [draftReasoningEffort, setDraftReasoningEffort] =
    useState(savedReasoningEffort);
  const [modelSaved, setModelSaved] = useState(false);
  const [authenticationCodeCopied, setAuthenticationCodeCopied] =
    useState(false);
  const [authenticationBrowserError, setAuthenticationBrowserError] =
    useState(false);
  const [calendarDisconnectConfirmation, setCalendarDisconnectConfirmation] =
    useState(false);
  const [gmailDisconnectConfirmation, setGmailDisconnectConfirmation] =
    useState<string>();
  const [notificationPermission, setNotificationPermission] =
    useState<NotificationPermissionStatus>();
  const [notificationPermissionLoading, setNotificationPermissionLoading] =
    useState(localNotificationsSupported);
  const [
    notificationPermissionRequesting,
    setNotificationPermissionRequesting,
  ] = useState(false);
  const [notificationPermissionError, setNotificationPermissionError] =
    useState<string>();
  const [notificationSettingsOpening, setNotificationSettingsOpening] =
    useState(false);
  const [deviceSignalSettingsOpening, setDeviceSignalSettingsOpening] =
    useState(false);
  const [deviceSignalSettingsError, setDeviceSignalSettingsError] =
    useState<string>();
  const calendarDisconnectTrigger = useRef<HTMLButtonElement>(null);
  const calendarDisconnectSafeAction = useRef<HTMLButtonElement>(null);
  const calendarConnectionRow = useRef<HTMLDivElement>(null);
  const gmailSection = useRef<HTMLDivElement>(null);
  const gmailDisconnectSafeAction = useRef<HTMLButtonElement>(null);
  const gmailDisconnectTriggers = useRef(new Map<string, HTMLButtonElement>());
  const gmailDisconnectFocusTarget = useRef<string | undefined>(undefined);
  const calendarDisconnectFocusTarget = useRef<"trigger" | "row" | undefined>(
    undefined,
  );
  useEffect(() => {
    setDraftModelId(savedModelId);
    setDraftReasoningEffort(savedReasoningEffort);
  }, [savedModelId, savedReasoningEffort]);

  const state = authentication?.state ?? "requested";
  const ready = state === "ready";
  const waiting = state === "requested" || state === "awaiting_authorization";
  const failed = state === "failed";
  const awaitingAuthorization =
    state === "awaiting_authorization" &&
    Boolean(authentication?.verificationUrl && authentication.userCode);
  const detail = ready
    ? copy.settings.chatgptReady
    : state === "awaiting_authorization"
      ? copy.settings.chatgptAwaiting
      : failed
        ? copy.settings.chatgptFailed
        : waiting
          ? copy.settings.chatgptPreparing
          : copy.settings.chatgptNeedsLogin;
  const defaultModel = modelSettings?.items.find((model) => model.isDefault);
  const draftModel =
    modelSettings?.items.find((model) => model.id === draftModelId) ??
    defaultModel;
  const waitingForModels = modelsLoading || (!modelSettings && !modelsError);
  const settingsChanged =
    draftModelId !== savedModelId ||
    draftReasoningEffort !== savedReasoningEffort;
  const calendarReady =
    calendarConnection?.status === "active" ||
    calendarConnection?.status === "error";
  const calendarUnavailable = calendarConnection?.available === false;
  const calendarNeedsAttention =
    calendarConnection?.status === "reauth_required" ||
    calendarConnection?.status === "revoked";
  const calendarHasSyncProblem =
    calendarConnection?.status === "error" ||
    (calendarConnection?.status === "active" &&
      Boolean(calendarConnection.lastErrorCode));
  const calendarBusy = calendarLoading || Boolean(calendarAction);
  const calendarDetail = calendarConnectionDetail(
    calendarConnection,
    calendarLoading,
    calendarAuthorizationPending,
  );
  const gmailWorkspaceGroups = groupGmailAccounts(workspaces, gmailAccounts);
  const gmailBusy = gmailLoading || gmailActions.length > 0;
  const localDeviceSignals = deviceSignalsSupported();
  const connectedDeviceSignal = deviceSignalStates.find(
    (state) =>
      state.callLogPermission === "granted" && Boolean(state.lastSyncedAt),
  );
  const deviceSignalsConnected = Boolean(connectedDeviceSignal);
  const deviceSignalsDetail = deviceSignalConnectionDetail(
    connectedDeviceSignal,
    localDeviceSignals,
    nativeCallLogPermission,
    deviceSignalsLoading,
  );

  useEffect(() => {
    if (!calendarReady) setCalendarDisconnectConfirmation(false);
  }, [calendarReady]);

  useEffect(() => {
    const target = gmailDisconnectConfirmation
      ? gmailDisconnectSafeAction.current
      : gmailDisconnectFocusTarget.current === "section"
        ? gmailSection.current
        : gmailDisconnectFocusTarget.current
          ? gmailDisconnectTriggers.current.get(
              gmailDisconnectFocusTarget.current,
            )
          : undefined;
    if (!target) return;
    const frame = window.requestAnimationFrame(() => {
      target.focus();
      if (!gmailDisconnectConfirmation) {
        gmailDisconnectFocusTarget.current = undefined;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [gmailDisconnectConfirmation]);

  useEffect(() => {
    if (!localNotificationsSupported()) return;
    let active = true;
    let refreshInFlight = false;
    const refreshPermission = async (showLoading: boolean) => {
      if (refreshInFlight) return;
      refreshInFlight = true;
      if (showLoading) setNotificationPermissionLoading(true);
      try {
        const status = await getNotificationPermissionStatus();
        if (!active) return;
        setNotificationPermission((current) =>
          current?.status === status.status &&
          current.canRequest === status.canRequest
            ? current
            : status,
        );
        setNotificationPermissionError(undefined);
      } catch {
        if (!active) return;
        setNotificationPermissionError(copy.settings.notificationsLoadNotice);
      } finally {
        refreshInFlight = false;
        if (active && showLoading) setNotificationPermissionLoading(false);
      }
    };
    const refreshPermissionWhenVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshPermission(false);
      }
    };
    void refreshPermission(true);
    window.addEventListener("focus", refreshPermissionWhenVisible);
    document.addEventListener("visibilitychange", refreshPermissionWhenVisible);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshPermissionWhenVisible);
      document.removeEventListener(
        "visibilitychange",
        refreshPermissionWhenVisible,
      );
    };
  }, []);

  useEffect(() => {
    const target = calendarDisconnectConfirmation
      ? calendarDisconnectSafeAction.current
      : calendarDisconnectFocusTarget.current === "row"
        ? calendarConnectionRow.current
        : calendarDisconnectFocusTarget.current === "trigger"
          ? calendarDisconnectTrigger.current
          : undefined;
    if (!target) return;
    const frame = window.requestAnimationFrame(() => {
      target.focus();
      if (!calendarDisconnectConfirmation) {
        calendarDisconnectFocusTarget.current = undefined;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [calendarDisconnectConfirmation]);

  function closeCalendarDisconnectConfirmation() {
    calendarDisconnectFocusTarget.current = "trigger";
    setCalendarDisconnectConfirmation(false);
  }

  async function askForNotificationPermission() {
    if (notificationPermissionRequesting) return;
    setNotificationPermissionRequesting(true);
    setNotificationPermissionError(undefined);
    try {
      const status = await requestNotificationPermission();
      setNotificationPermission(status);
      if (status.status === "granted") void onRetryReminderSync();
    } catch {
      setNotificationPermissionError(copy.settings.notificationsRequestNotice);
    } finally {
      setNotificationPermissionRequesting(false);
    }
  }

  async function refreshNotificationPermission() {
    if (notificationPermissionLoading) return;
    setNotificationPermissionLoading(true);
    setNotificationPermissionError(undefined);
    try {
      setNotificationPermission(await getNotificationPermissionStatus());
    } catch {
      setNotificationPermissionError(copy.settings.notificationsLoadNotice);
    } finally {
      setNotificationPermissionLoading(false);
    }
  }

  async function openPhoneNotificationSettings() {
    if (notificationSettingsOpening) return;
    setNotificationSettingsOpening(true);
    setNotificationPermissionError(undefined);
    try {
      await openNotificationSettings();
    } catch {
      setNotificationPermissionError(copy.settings.notificationsSettingsNotice);
    } finally {
      setNotificationSettingsOpening(false);
    }
  }

  async function openPhoneCallLogSettings() {
    if (deviceSignalSettingsOpening) return;
    setDeviceSignalSettingsOpening(true);
    setDeviceSignalSettingsError(undefined);
    try {
      await openCallLogSettings();
    } catch {
      setDeviceSignalSettingsError(copy.settings.deviceSignalsLoadNotice);
    } finally {
      setDeviceSignalSettingsOpening(false);
    }
  }

  async function confirmCalendarDisconnect() {
    const disconnected = await onDisconnectCalendar();
    calendarDisconnectFocusTarget.current = disconnected ? "row" : "trigger";
    setCalendarDisconnectConfirmation(false);
  }

  function closeGmailDisconnectConfirmation(accountId: string) {
    gmailDisconnectFocusTarget.current = accountId;
    setGmailDisconnectConfirmation(undefined);
  }

  async function confirmGmailDisconnect(account: GmailAccount) {
    const disconnected = await onDisconnectGmailAccount(
      account.id,
      account.version,
    );
    gmailDisconnectFocusTarget.current = disconnected ? "section" : account.id;
    setGmailDisconnectConfirmation(undefined);
  }

  async function saveModel() {
    setModelSaved(false);
    if (await onSaveModel(draftModelId || null, draftReasoningEffort || null)) {
      setModelSaved(true);
    }
  }

  async function copyAuthenticationCode() {
    if (!authentication?.userCode) return;
    try {
      await navigator.clipboard.writeText(authentication.userCode);
      setAuthenticationCodeCopied(true);
    } catch {
      setAuthenticationCodeCopied(false);
    }
  }

  async function openAuthenticationPage() {
    if (!authentication?.verificationUrl) return;
    setAuthenticationBrowserError(false);
    try {
      if (isTauri()) {
        await openUrl(authentication.verificationUrl);
      } else {
        const opened = window.open(
          authentication.verificationUrl,
          "_blank",
          "noopener,noreferrer",
        );
        if (!opened) throw new Error("external navigation unavailable");
      }
    } catch {
      setAuthenticationBrowserError(true);
    }
  }

  return (
    <section className="settings-page">
      <header className="page-heading">
        <p>개인 워크스페이스</p>
        <h1>{copy.settings.title}</h1>
        <span>{copy.settings.description}</span>
      </header>
      {authentication && !ready && !waiting ? (
        <WorkspaceNextAction
          kind="connection"
          icon={Link2}
          reason={nextActionCopy.chatgpt}
          action={nextActionCopy.openChatgpt}
          disabled={requesting}
          onOpen={() => focusWorkspaceActionTarget(assistantConnectionRow.current)}
        />
      ) : calendarConnection?.available && (calendarNeedsAttention || calendarHasSyncProblem) ? (
        <WorkspaceNextAction
          kind="connection"
          icon={CalendarDays}
          reason={calendarNeedsAttention ? nextActionCopy.calendarReconnect : nextActionCopy.calendar}
          action={nextActionCopy.openCalendar}
          disabled={calendarBusy}
          onOpen={() => focusWorkspaceActionTarget(calendarConnectionRow.current)}
        />
      ) : null}
      <section className="settings-list" aria-label={copy.settings.title}>
        <ShortcutSettings shortcuts={shortcuts} onSave={onSaveShortcuts} />
        <div className="settings-model-field">
          <div className="settings-model-field__heading">
            <strong>{copy.settings.modelTitle}</strong>
            <p id="processing-model-description">
              {copy.settings.modelDescription}
            </p>
          </div>
          <div className="settings-model-field__control">
            <div className="settings-model-field__option">
              <label htmlFor="processing-model">
                {copy.settings.modelFieldLabel}
              </label>
              <select
                id="processing-model"
                className="focus-visible-control"
                value={draftModelId}
                aria-describedby="processing-model-description processing-model-feedback"
                disabled={waitingForModels || modelsSaving}
                onChange={(event) => {
                  const nextModelId = event.target.value;
                  const nextModel =
                    modelSettings?.items.find(
                      (model) => model.id === nextModelId,
                    ) ?? defaultModel;
                  setDraftModelId(nextModelId);
                  if (
                    draftReasoningEffort &&
                    !nextModel?.supportedReasoningEfforts.some(
                      (effort) => effort.id === draftReasoningEffort,
                    )
                  ) {
                    setDraftReasoningEffort("");
                  }
                  setModelSaved(false);
                }}
              >
                <option value="">
                  {copy.settings.modelAutomatic(defaultModel?.displayName)}
                </option>
                {modelSettings?.items.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.displayName}
                  </option>
                ))}
              </select>
            </div>
            <div className="settings-model-field__option">
              <label htmlFor="reasoning-effort">
                {copy.settings.effortTitle}
              </label>
              <select
                id="reasoning-effort"
                className="focus-visible-control"
                value={draftReasoningEffort}
                aria-describedby="processing-model-description processing-model-feedback"
                disabled={
                  waitingForModels ||
                  modelsSaving ||
                  !draftModel?.supportedReasoningEfforts.length
                }
                onChange={(event) => {
                  setDraftReasoningEffort(event.target.value);
                  setModelSaved(false);
                }}
              >
                <option value="">
                  {copy.settings.effortAutomatic(
                    draftModel?.defaultReasoningEffort,
                  )}
                </option>
                {draftModel?.supportedReasoningEfforts.map((effort) => (
                  <option key={effort.id} value={effort.id}>
                    {copy.settings.effortLabel(effort.id)}
                  </option>
                ))}
              </select>
            </div>
            <button
              className="primary-button focus-visible-control"
              type="button"
              disabled={waitingForModels || modelsSaving || !settingsChanged}
              onClick={() => void saveModel()}
            >
              {modelsSaving ? (
                <LoaderCircle className="spin" aria-hidden="true" />
              ) : null}
              {modelsSaving
                ? copy.settings.modelSaving
                : copy.settings.modelSave}
            </button>
          </div>
          <div
            id="processing-model-feedback"
            className="settings-model-field__feedback"
            aria-live="polite"
          >
            {waitingForModels ? (
              <span>{copy.settings.modelLoading}</span>
            ) : modelsError ? (
              <span className="settings-model-field__error" role="alert">
                {modelsError}
                <button
                  className="text-button focus-visible-control"
                  type="button"
                  disabled={modelsLoading}
                  onClick={() => void onReloadModels()}
                >
                  {copy.settings.modelReload}
                </button>
              </span>
            ) : modelSettings?.items.length === 0 ? (
              <span>{copy.settings.modelEmpty}</span>
            ) : modelSaved ? (
              <span className="settings-model-field__success">
                <CheckCircle2 aria-hidden="true" />
                {copy.settings.modelSaved}
              </span>
            ) : (
              <span>
                {copy.settings.modelCurrent(
                  modelSettings?.items.find(
                    (model) => model.id === savedModelId,
                  )?.displayName ?? defaultModel?.displayName,
                  copy.settings.effortLabel(
                    modelSettings?.selectedReasoningEffort ??
                      (
                        modelSettings?.items.find(
                          (model) => model.id === savedModelId,
                        ) ?? defaultModel
                      )?.defaultReasoningEffort,
                  ),
                )}
              </span>
            )}
          </div>
        </div>
        <div className="settings-list__section-heading">
          <strong>{copy.settings.connectionsTitle}</strong>
          <p>{copy.settings.connectionsDescription}</p>
        </div>
        <div ref={assistantConnectionRow} tabIndex={-1} className="settings-row focus-visible-control" data-state={ready ? "active" : undefined}>
          <span className="settings-row__icon" aria-hidden="true">
            {ready ? (
              <CheckCircle2 />
            ) : failed ? (
              <CircleAlert />
            ) : waiting ? (
              <LoaderCircle className="spin" />
            ) : (
              <Link2 />
            )}
          </span>
          <div className="settings-row__copy">
            <strong>{copy.settings.chatgptTitle}</strong>
            {!ready && <p>{detail}</p>}
            {awaitingAuthorization ? (
              <div className="settings-authentication">
                <div className="settings-authentication__code">
                  <span>{copy.authentication.codeLabel}</span>
                  <output>{authentication?.userCode}</output>
                </div>
                <div className="settings-authentication__actions">
                  <button
                    className="text-button focus-visible-control"
                    type="button"
                    onClick={() => void copyAuthenticationCode()}
                  >
                    <Clipboard aria-hidden="true" />
                    {authenticationCodeCopied
                      ? copy.authentication.copiedCode
                      : copy.actions.copyAuthenticationCode}
                  </button>
                  <button
                    className="text-button focus-visible-control"
                    type="button"
                    onClick={() => void openAuthenticationPage()}
                  >
                    <ExternalLink aria-hidden="true" />
                    {copy.actions.openChatgpt}
                  </button>
                  <button
                    className="text-button focus-visible-control"
                    type="button"
                    disabled={requesting}
                    onClick={() => void onStartAuthentication()}
                  >
                    <RefreshCw aria-hidden="true" />
                    {copy.actions.restartChatgptConnection}
                  </button>
                </div>
                {authenticationBrowserError ? (
                  <p className="settings-row__error" role="alert">
                    {copy.authentication.browserOpenFailed}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
          {ready || awaitingAuthorization ? null : (
            <button
              className="text-button focus-visible-control"
              type="button"
              onClick={() => void onStartAuthentication()}
              disabled={requesting || waiting}
            >
              {failed
                ? copy.actions.retryChatgptConnection
                : copy.actions.connectChatgpt}
              <ChevronRight aria-hidden="true" />
            </button>
          )}
        </div>
        <div
          ref={calendarConnectionRow}
          className="settings-row focus-visible-control"
          tabIndex={-1}
          aria-busy={calendarBusy}
          data-state={
            calendarUnavailable ? "unavailable" : calendarConnection?.status
          }
        >
          <span className="settings-row__icon" aria-hidden="true">
            {calendarBusy ? (
              <LoaderCircle className="spin" />
            ) : calendarReady && !calendarHasSyncProblem ? (
              <CheckCircle2 />
            ) : calendarUnavailable ||
              calendarNeedsAttention ||
              calendarHasSyncProblem ? (
              <CircleAlert />
            ) : (
              <CalendarDays />
            )}
          </span>
          <div className="settings-row__copy">
            <strong>{copy.settings.calendarTitle}</strong>
            {!calendarError && <p>{calendarDetail}</p>}
            {calendarError && (
              <p className="settings-row__error" role="alert">
                {calendarError}
              </p>
            )}
          </div>
          <div className="settings-row__actions">
            {calendarUnavailable ? (
              <span className="settings-row__state settings-row__state--warning">
                {copy.settings.calendarConfigurationRequired}
              </span>
            ) : !calendarConnection ? (
              <button
                className="settings-connection-badge settings-connection-badge--attention settings-connection-refresh focus-visible-control"
                type="button"
                disabled={calendarLoading}
                onClick={() => void onReloadCalendarConnection()}
              >
                <span className="settings-connection-dot" aria-hidden="true" />
                확인 필요
              </button>
            ) : calendarReady ? (
              <>
                {!calendarDisconnectConfirmation ? (
                  <button
                    className="text-button focus-visible-control"
                    type="button"
                    disabled={calendarBusy}
                    onClick={() => void onSyncCalendar()}
                  >
                    {calendarAction === "syncing" ? (
                      <LoaderCircle className="spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw aria-hidden="true" />
                    )}
                    {calendarAction === "syncing"
                      ? copy.settings.calendarSyncing
                      : copy.settings.calendarSync}
                  </button>
                ) : null}
                {calendarDisconnectConfirmation ? (
                  <div
                    className="settings-row__disconnect-confirmation"
                    role="group"
                    aria-label={copy.settings.calendarDisconnectTitle}
                  >
                    <p>{copy.settings.calendarDisconnectDescription}</p>
                    <div>
                      <button
                        ref={calendarDisconnectSafeAction}
                        className="text-button focus-visible-control"
                        type="button"
                        disabled={calendarBusy}
                        onClick={closeCalendarDisconnectConfirmation}
                      >
                        {copy.settings.calendarKeepConnected}
                      </button>
                      <button
                        className="text-button text-button--danger focus-visible-control"
                        type="button"
                        disabled={calendarBusy}
                        onClick={() => void confirmCalendarDisconnect()}
                      >
                        {calendarAction === "disconnecting" ? (
                          <LoaderCircle className="spin" aria-hidden="true" />
                        ) : (
                          <Unlink aria-hidden="true" />
                        )}
                        {calendarAction === "disconnecting"
                          ? copy.settings.calendarDisconnectingAction
                          : copy.settings.calendarConfirmDisconnect}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    ref={calendarDisconnectTrigger}
                    className="text-button text-button--danger focus-visible-control"
                    type="button"
                    disabled={calendarBusy}
                    onClick={() => setCalendarDisconnectConfirmation(true)}
                  >
                    <Unlink aria-hidden="true" />
                    {copy.settings.calendarDisconnect}
                  </button>
                )}
              </>
            ) : calendarAuthorizationPending ? (
              <button
                className="settings-connection-badge settings-connection-badge--attention settings-connection-refresh focus-visible-control"
                type="button"
                disabled={calendarBusy}
                onClick={() => void onReloadCalendarConnection()}
              >
                <span className="settings-connection-dot" aria-hidden="true" />
                확인 필요
              </button>
            ) : (
              <button
                className="text-button focus-visible-control"
                type="button"
                disabled={calendarBusy}
                onClick={() => void onStartCalendarConnection()}
              >
                {calendarAction === "authorizing" ? (
                  <LoaderCircle className="spin" aria-hidden="true" />
                ) : null}
                {calendarAction === "authorizing"
                  ? copy.settings.calendarOpening
                  : calendarNeedsAttention
                    ? copy.settings.calendarReconnect
                    : copy.settings.calendarConnect}
                {!calendarBusy && <ChevronRight aria-hidden="true" />}
              </button>
            )}
          </div>
        </div>
        <div
          ref={gmailSection}
          className="settings-gmail focus-visible-control"
          tabIndex={-1}
          aria-busy={gmailBusy}
          data-state={
            !gmailAvailable ? "unavailable" : gmailError ? "error" : undefined
          }
        >
          <div className="settings-gmail__heading">
            <span className="settings-row__icon" aria-hidden="true">
              {gmailBusy ? <LoaderCircle className="spin" /> : <Mail />}
            </span>
            <div>
              <strong>{copy.settings.gmailTitle}</strong>
              <p>{copy.settings.gmailDescription}</p>
              {gmailError ? (
                <p className="settings-row__error" role="alert">
                  {gmailError}
                </p>
              ) : null}
            </div>
            {gmailLoading ? (
              <span className="settings-row__state" role="status">
                <LoaderCircle className="spin" aria-hidden="true" />
                {copy.settings.gmailChecking}
              </span>
            ) : !gmailAvailable ? (
              <span className="settings-row__state settings-row__state--warning">
                {copy.settings.gmailConfigurationRequired}
              </span>
            ) : gmailError ? (
              <button
                className="settings-connection-badge settings-connection-badge--attention settings-connection-refresh focus-visible-control"
                type="button"
                disabled={gmailLoading}
                onClick={() => void onReloadGmailAccounts()}
              >
                <span className="settings-connection-dot" aria-hidden="true" />
                확인 필요
              </button>
            ) : null}
          </div>

          {gmailWorkspaceGroups.length === 0 ? (
            <div className="settings-gmail__empty">
              <CircleAlert aria-hidden="true" />
              <div>
                <strong>{copy.settings.gmailWorkspaceMissing}</strong>
                <p>{copy.settings.gmailWorkspaceMissingDescription}</p>
              </div>
            </div>
          ) : (
            <div className="settings-gmail__workspace-grid">
              {gmailWorkspaceGroups.map(({ workspace, accounts }) => {
                const authorizing = gmailActions.some(
                  (action) =>
                    action.kind === "authorizing" &&
                    action.workspaceId === workspace.id,
                );
                const anotherWorkspaceAuthorizing = gmailActions.some(
                  (action) =>
                    action.kind === "authorizing" &&
                    action.workspaceId !== workspace.id,
                );
                const authorizationPending =
                  gmailAuthorizationPendingWorkspaceId === workspace.id;
                return (
                  <section
                    className="settings-gmail__workspace"
                    key={workspace.id}
                    aria-labelledby={`gmail-workspace-${workspace.id}`}
                  >
                    <header>
                      <div>
                        <strong id={`gmail-workspace-${workspace.id}`}>
                          {workspace.scope === "company"
                            ? copy.settings.gmailCompanyWorkspace
                            : copy.settings.gmailPersonalWorkspace}{" "}
                          Gmail
                        </strong>
                        <p>{workspace.name}</p>
                      </div>

                      <span className="settings-gmail__count">
                        연결 계정 {accounts.length}개
                      </span>
                    </header>
                    {authorizationPending ? (
                      <div className="settings-gmail__pending" role="status">
                        <LoaderCircle className="spin" aria-hidden="true" />
                        <div>
                          <strong>{copy.settings.gmailAwaitingTitle}</strong>
                          <p>{copy.settings.gmailAwaitingDescription}</p>
                        </div>
                        <div className="settings-gmail__pending-actions">
                          <button
                            className="text-button focus-visible-control"
                            type="button"
                            disabled={gmailLoading}
                            onClick={() => void onReloadGmailAccounts()}
                          >
                            {copy.settings.gmailCheckConnection}
                          </button>
                          <button
                            className="text-button focus-visible-control"
                            type="button"
                            onClick={onCancelGmailAuthorization}
                          >
                            {copy.settings.gmailCancelConnection}
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {accounts.length === 0 ? (
                      <p className="settings-gmail__workspace-empty">
                        {copy.settings.gmailEmpty}
                      </p>
                    ) : (
                      <div className="settings-gmail__accounts">
                        {accounts.map((account) => {
                          const syncing = gmailAccountActionActive(
                            gmailActions,
                            account.id,
                            "syncing",
                          );
                          const disconnecting = gmailAccountActionActive(
                            gmailActions,
                            account.id,
                            "disconnecting",
                          );
                          const accountAuthorizing = gmailActions.some(
                            (action) =>
                              action.kind === "authorizing" &&
                              action.accountId === account.id,
                          );
                          const accountBusy =
                            syncing ||
                            disconnecting ||
                            accountAuthorizing ||
                            authorizationPending;
                          const needsReconnect =
                            account.reauthRequired ||
                            account.status === "reauth_required" ||
                            account.status === "revoked";
                          const canManuallySync =
                            gmailManualSyncAvailable(account);
                          const hasProblem =
                            Boolean(account.lastErrorCode) ||
                            account.status === "error";
                          const confirming =
                            gmailDisconnectConfirmation === account.id;
                          return (
                            <article
                              className="settings-gmail__account"
                              data-state={
                                hasProblem || needsReconnect
                                  ? "warning"
                                  : account.status
                              }
                              key={account.id}
                            >
                              <div className="settings-gmail__account-copy">
                                {account.status === "active" && !hasProblem ? (
                                  <CheckCircle2 aria-hidden="true" />
                                ) : (
                                  <CircleAlert aria-hidden="true" />
                                )}
                                <div>
                                  <strong>{account.email}</strong>
                                  <p>{gmailAccountDetail(account)}</p>
                                </div>
                              </div>
                              {confirming ? (
                                <div
                                  className="settings-row__disconnect-confirmation"
                                  role="group"
                                  aria-label={copy.settings.gmailDisconnectTitle(
                                    account.email,
                                  )}
                                >
                                  <p>
                                    {copy.settings.gmailDisconnectDescription}
                                  </p>
                                  <div>
                                    <button
                                      ref={gmailDisconnectSafeAction}
                                      className="text-button focus-visible-control"
                                      type="button"
                                      disabled={disconnecting}
                                      onClick={() =>
                                        closeGmailDisconnectConfirmation(
                                          account.id,
                                        )
                                      }
                                    >
                                      {copy.settings.gmailKeepConnected}
                                    </button>
                                    <button
                                      className="text-button text-button--danger focus-visible-control"
                                      type="button"
                                      disabled={disconnecting}
                                      onClick={() =>
                                        void confirmGmailDisconnect(account)
                                      }
                                    >
                                      {disconnecting ? (
                                        <LoaderCircle
                                          className="spin"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <Unlink aria-hidden="true" />
                                      )}
                                      {disconnecting
                                        ? copy.settings.gmailDisconnecting
                                        : copy.settings.gmailConfirmDisconnect}
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="settings-gmail__account-actions">
                                  {canManuallySync ? (
                                    <button
                                      className="text-button focus-visible-control"
                                      type="button"
                                      disabled={
                                        !gmailAvailable ||
                                        gmailLoading ||
                                        accountBusy
                                      }
                                      onClick={() =>
                                        void onSyncGmailAccount(account.id)
                                      }
                                    >
                                      {syncing ? (
                                        <LoaderCircle
                                          className="spin"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <RefreshCw aria-hidden="true" />
                                      )}
                                      {syncing
                                        ? copy.settings.gmailSyncing
                                        : copy.settings.gmailSync}
                                    </button>
                                  ) : null}
                                  {needsReconnect ? (
                                    <button
                                      className="text-button focus-visible-control"
                                      type="button"
                                      disabled={
                                        !gmailAvailable ||
                                        gmailLoading ||
                                        accountBusy
                                      }
                                      onClick={() =>
                                        void onStartGmailConnection(
                                          workspace.id,
                                          account.id,
                                        )
                                      }
                                    >
                                      {accountAuthorizing ? (
                                        <LoaderCircle
                                          className="spin"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <RefreshCw aria-hidden="true" />
                                      )}
                                      {accountAuthorizing
                                        ? copy.settings.gmailOpening
                                        : copy.settings.gmailReconnect}
                                    </button>
                                  ) : null}
                                  <button
                                    ref={(element) => {
                                      if (element) {
                                        gmailDisconnectTriggers.current.set(
                                          account.id,
                                          element,
                                        );
                                      } else {
                                        gmailDisconnectTriggers.current.delete(
                                          account.id,
                                        );
                                      }
                                    }}
                                    className="text-button text-button--danger focus-visible-control"
                                    type="button"
                                    disabled={gmailLoading || accountBusy}
                                    onClick={() =>
                                      setGmailDisconnectConfirmation(account.id)
                                    }
                                  >
                                    <Unlink aria-hidden="true" />
                                    {copy.settings.gmailDisconnect}
                                  </button>
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}
                    <footer className="settings-gmail__workspace-footer">
                      <button
                        className="primary-button settings-gmail__add-account focus-visible-control"
                        type="button"
                        disabled={
                          !gmailAvailable ||
                          gmailLoading ||
                          authorizing ||
                          anotherWorkspaceAuthorizing ||
                          authorizationPending
                        }
                        onClick={() =>
                          void onStartGmailConnection(workspace.id)
                        }
                      >
                        {authorizing ? (
                          <LoaderCircle className="spin" aria-hidden="true" />
                        ) : (
                          <Plus aria-hidden="true" />
                        )}
                        {authorizing
                          ? copy.settings.gmailOpening
                          : copy.settings.gmailAddAccount}
                      </button>
                    </footer>
                  </section>
                );
              })}
            </div>
          )}
        </div>
        <div
          className="settings-row"
          aria-busy={deviceSignalsLoading || deviceSignalSettingsOpening}
          data-state={
            deviceSignalsError
              ? "error"
              : deviceSignalsConnected
                ? "granted"
                : nativeCallLogPermission?.status
          }
        >
          <span className="settings-row__icon" aria-hidden="true">
            {deviceSignalsLoading || deviceSignalSettingsOpening ? (
              <LoaderCircle className="spin" />
            ) : deviceSignalsError ||
              nativeCallLogPermission?.status === "denied" ? (
              <CircleAlert />
            ) : deviceSignalsConnected ? (
              <CheckCircle2 />
            ) : (
              <Smartphone />
            )}
          </span>
          <div className="settings-row__copy">
            <strong>{copy.settings.deviceSignalsTitle}</strong>
            <p>{deviceSignalsDetail}</p>
            <p>{copy.settings.deviceSignalsPrivacy}</p>
            {deviceSignalsError || deviceSignalSettingsError ? (
              <p className="settings-row__error" role="alert">
                {deviceSignalsError ?? deviceSignalSettingsError}
              </p>
            ) : null}
          </div>
          <div className="settings-row__actions">
            {localDeviceSignals &&
            nativeCallLogPermission?.status === "not_determined" ? (
              <button
                className="text-button focus-visible-control"
                type="button"
                disabled={deviceSignalsLoading}
                onClick={() => void onEnableDeviceSignals()}
              >
                <Smartphone aria-hidden="true" />
                {copy.settings.deviceSignalsAllow}
              </button>
            ) : localDeviceSignals &&
              nativeCallLogPermission?.status === "denied" ? (
              <button
                className="text-button focus-visible-control"
                type="button"
                disabled={deviceSignalSettingsOpening}
                onClick={() => void openPhoneCallLogSettings()}
              >
                {deviceSignalSettingsOpening ? (
                  <LoaderCircle className="spin" aria-hidden="true" />
                ) : (
                  <Smartphone aria-hidden="true" />
                )}
                {copy.settings.deviceSignalsOpenSettings}
              </button>
            ) : (
              <button
                className="settings-connection-badge settings-connection-badge--disconnected settings-connection-refresh focus-visible-control"
                type="button"
                disabled={deviceSignalsLoading}
                onClick={() => void onRefreshDeviceSignals()}
              >
                <span className="settings-connection-dot" aria-hidden="true" />
                연결 안 됨
              </button>
            )}
          </div>
        </div>
        <DesktopInflowNotificationSettings />
        {localNotificationsSupported() ? (
          <div
            className="settings-row"
            aria-busy={
              notificationPermissionLoading ||
              notificationPermissionRequesting ||
              notificationSettingsOpening ||
              reminderSyncStatus === "syncing" ||
              remoteReminderStatus === "syncing"
            }
            data-state={
              notificationPermissionError ||
              reminderSyncError ||
              remoteReminderStatus === "error"
                ? "error"
                : notificationPermission?.status
            }
          >
            <span className="settings-row__icon" aria-hidden="true">
              {notificationPermissionLoading ||
              notificationPermissionRequesting ? (
                <LoaderCircle className="spin" />
              ) : notificationPermissionError ||
                reminderSyncError ||
                remoteReminderStatus === "error" ||
                notificationPermission?.status === "denied" ? (
                <CircleAlert />
              ) : notificationPermission?.status === "granted" ? (
                <CheckCircle2 />
              ) : (
                <BellRing />
              )}
            </span>
            <div className="settings-row__copy">
              <strong>{copy.settings.notificationsTitle}</strong>
              <p>
                {notificationPermissionLoading
                  ? copy.settings.notificationsChecking
                  : notificationPermission?.status === "granted"
                    ? reminderSyncStatus === "syncing" ||
                      reminderSyncStatus === "idle"
                      ? copy.settings.notificationsSyncing
                      : reminderSyncStatus === "error"
                        ? copy.settings.notificationsSyncProblem
                        : remoteReminderStatus === "error"
                          ? copy.settings.notificationsRemoteProblem
                          : remoteReminderStatus === "connected"
                            ? copy.settings.notificationsRemoteReady
                            : copy.settings.notificationsLocalOnly
                    : notificationPermission?.canRequest
                      ? copy.settings.notificationsNeedsPermission
                      : copy.settings.notificationsNeedsSettings}
              </p>
              {notificationPermissionError ? (
                <p className="settings-row__error" role="alert">
                  {notificationPermissionError}
                </p>
              ) : null}
              {!notificationPermissionError && reminderSyncError ? (
                <p className="settings-row__error" role="alert">
                  {reminderSyncError}
                </p>
              ) : null}
            </div>
            <div className="settings-row__actions">
              {notificationPermissionError ? (
                <button
                  className="text-button focus-visible-control"
                  type="button"
                  disabled={notificationPermissionLoading}
                  onClick={() => void refreshNotificationPermission()}
                >
                  {notificationPermissionLoading ? (
                    <LoaderCircle className="spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw aria-hidden="true" />
                  )}
                  {copy.settings.notificationsRetry}
                </button>
              ) : notificationPermission?.status === "granted" ? (
                reminderSyncStatus === "error" ||
                remoteReminderStatus === "error" ? (
                  <button
                    className="text-button focus-visible-control"
                    type="button"
                    onClick={() => void onRetryReminderSync()}
                  >
                    <RefreshCw aria-hidden="true" />
                    {copy.settings.notificationsSyncRetry}
                  </button>
                ) : (
                  <span className="settings-row__state" role="status">
                    {reminderSyncStatus === "syncing" ||
                    reminderSyncStatus === "idle" ||
                    remoteReminderStatus === "syncing" ? (
                      <LoaderCircle className="spin" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 aria-hidden="true" />
                    )}
                    {reminderSyncStatus === "syncing" ||
                    reminderSyncStatus === "idle" ||
                    remoteReminderStatus === "syncing"
                      ? copy.settings.notificationsSyncingAction
                      : remoteReminderStatus === "connected"
                        ? copy.settings.notificationsAlwaysEnabled
                        : copy.settings.notificationsEnabled}
                  </span>
                )
              ) : notificationPermission?.canRequest ? (
                <button
                  className="text-button focus-visible-control"
                  type="button"
                  disabled={notificationPermissionRequesting}
                  onClick={() => void askForNotificationPermission()}
                >
                  {notificationPermissionRequesting ? (
                    <LoaderCircle className="spin" aria-hidden="true" />
                  ) : (
                    <BellRing aria-hidden="true" />
                  )}
                  {notificationPermissionRequesting
                    ? copy.settings.notificationsRequesting
                    : copy.settings.notificationsAllow}
                </button>
              ) : notificationPermission?.status === "denied" ? (
                <button
                  className="text-button focus-visible-control"
                  type="button"
                  disabled={notificationSettingsOpening}
                  onClick={() => void openPhoneNotificationSettings()}
                >
                  {notificationSettingsOpening ? (
                    <LoaderCircle className="spin" aria-hidden="true" />
                  ) : (
                    <BellRing aria-hidden="true" />
                  )}
                  {notificationSettingsOpening
                    ? copy.settings.notificationsOpeningSettings
                    : copy.settings.notificationsOpenSettings}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>
    </section>
  );
}

function deviceSignalConnectionDetail(
  connected: DeviceSignalState | undefined,
  localSupported: boolean,
  nativePermission: NativeCallLogPermission | undefined,
  loading: boolean,
): string {
  if (loading) return copy.settings.deviceSignalsChecking;
  if (localSupported && !nativePermission) {
    return copy.settings.deviceSignalsChecking;
  }
  if (localSupported && nativePermission?.status === "not_determined") {
    return copy.settings.deviceSignalsNeedsPermission;
  }
  if (localSupported && nativePermission?.status === "denied") {
    return copy.settings.deviceSignalsNeedsSettings;
  }
  if (connected?.lastSyncedAt) {
    return copy.settings.deviceSignalsReady(
      connected.deviceName,
      formatDeviceSignalTime(connected.lastSyncedAt),
    );
  }
  if (localSupported && nativePermission?.status === "granted") {
    return copy.settings.deviceSignalsChecking;
  }
  return copy.settings.deviceSignalsNotConnected;
}

function formatDeviceSignalTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function calendarConnectionDetail(
  connection: GoogleCalendarConnection | undefined,
  loading: boolean,
  authorizationPending: boolean,
): string {
  if (!connection && loading) return copy.settings.calendarLoading;
  if (!connection) return copy.settings.calendarLoadFailed;
  if (!connection.available) return copy.settings.calendarConfigurationMissing;
  if (authorizationPending && connection.status !== "active") {
    return copy.settings.calendarAwaitingAuthorization;
  }
  if (connection.status === "active") {
    if (connection.lastErrorCode) {
      return copy.settings.calendarSyncProblem;
    }
    return copy.settings.calendarConnected(
      connection.email ?? undefined,
      connection.lastSuccessfulSyncAt ?? undefined,
    );
  }
  if (connection.status === "reauth_required") {
    return copy.settings.calendarReauthRequired;
  }
  if (connection.status === "connecting") {
    return copy.settings.calendarAwaitingAuthorization;
  }
  if (connection.status === "revoking") {
    return copy.settings.calendarDisconnecting;
  }
  if (connection.status === "error") {
    return copy.settings.calendarSyncProblem;
  }
  if (connection.status === "revoked") {
    return copy.settings.calendarNeedsReconnect;
  }
  return copy.settings.calendarNotConnected;
}

type GmailWorkspaceGroup = {
  workspace: Pick<Workspace, "id" | "scope" | "name">;
  accounts: GmailAccount[];
};

export function groupGmailAccounts(
  workspaces: Workspace[],
  accounts: GmailAccount[],
): GmailWorkspaceGroup[] {
  const workspaceById = new Map<
    string,
    Pick<Workspace, "id" | "scope" | "name">
  >(
    workspaces.map((workspace) => [
      workspace.id,
      {
        id: workspace.id,
        scope: workspace.scope,
        name: workspace.name,
      },
    ]),
  );
  for (const account of accounts) {
    if (!workspaceById.has(account.workspaceId)) {
      workspaceById.set(account.workspaceId, {
        id: account.workspaceId,
        scope: account.workspaceScope,
        name: account.workspaceName,
      });
    }
  }
  return [...workspaceById.values()]
    .sort(
      (left, right) =>
        workspaceScopeOrder(left.scope) - workspaceScopeOrder(right.scope) ||
        left.name.localeCompare(right.name, "ko"),
    )
    .map((workspace) => ({
      workspace,
      accounts: accounts
        .filter((account) => account.workspaceId === workspace.id)
        .sort((left, right) => left.email.localeCompare(right.email)),
    }));
}

export function gmailAccountDetail(account: GmailAccount): string {
  if (account.lastErrorCode === "gmail.api_not_enabled") {
    return copy.settings.gmailApiNotEnabled;
  }
  if (
    account.lastErrorCode === "gmail.permission_denied" ||
    account.lastErrorCode === "gmail.required_scope_missing"
  ) {
    return copy.settings.gmailPermissionDenied;
  }
  if (account.status === "connecting") {
    return copy.settings.gmailConnecting;
  }
  if (account.status === "revoking") {
    return copy.settings.gmailDisconnectingDetail;
  }
  if (account.status === "revoked") {
    return copy.settings.gmailRevoked;
  }
  if (account.reauthRequired || account.status === "reauth_required") {
    if (!account.canRetryStoredCredential) {
      return copy.settings.gmailReconnectRequired;
    }
    return copy.settings.gmailNeedsReconnect;
  }
  if (account.status === "error" || account.lastErrorCode) {
    return copy.settings.gmailSyncProblem;
  }
  if (!account.lastSuccessfulSyncAt) {
    return copy.settings.gmailNotSynced;
  }
  return copy.settings.gmailLastSynced(
    formatGmailSyncTime(account.lastSuccessfulSyncAt),
  );
}

export function gmailManualSyncAvailable(account: GmailAccount): boolean {
  return (
    account.canRetryStoredCredential &&
    !["connecting", "revoking", "revoked"].includes(account.status)
  );
}

export function gmailAccountActionActive(
  actions: GmailSettingsAction[],
  accountId: string,
  kind?: "syncing" | "disconnecting",
): boolean {
  return actions.some(
    (action) =>
      action.kind !== "authorizing" &&
      action.accountId === accountId &&
      (!kind || action.kind === kind),
  );
}

function workspaceScopeOrder(scope: Workspace["scope"]): number {
  return scope === "personal" ? 0 : 1;
}

function formatGmailSyncTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}
