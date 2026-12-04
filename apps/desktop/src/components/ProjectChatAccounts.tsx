import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Link2, Unplug } from "lucide-react";

import {
  GoogleChatRequestError,
  type GoogleChatAccount,
} from "../api/googleChat";
import { chatAccountsCopy as c } from "../copy/chatAccounts";
import {
  needsGoogleChatReauthorization,
  type GoogleChatAuthFeedback,
} from "../googleChatRecovery";
import { registerMobileBackHandler } from "../mobileBack";
import "./chatAccounts.css";
import "./projectWorkspaceLayout.css";

type AccountControls = {
  available: boolean | undefined;
  busy?: boolean;
  auth: GoogleChatAuthFeedback;
  onConnect(): Promise<void>;
};

export function GoogleChatRecoveryNotice({
  accounts,
  available,
  auth,
  onConnect,
}: Omit<AccountControls, "busy"> & { accounts: readonly GoogleChatAccount[] }) {
  if (!available || accounts.length === 0) return null;
  return (
    <section className="chat-recovery-notice" aria-label={c.disconnectedTitle}>
      <Unplug aria-hidden="true" />
      <div className="chat-recovery-notice__copy">
        <p role="status">
          <strong>{c.disconnectedTitle}</strong>
          <span>{accounts.map((account) => account.email).join(", ")}</span>
        </p>
        <p>{c.disconnectedHelp}</p>
        <AuthorizationFeedback auth={auth} />
      </div>
      <button
        type="button"
        className="secondary-button focus-visible-control"
        disabled={auth.launching || (auth.waiting && !auth.cancelWaiting)}
        onClick={() =>
          auth.waiting ? auth.cancelWaiting?.() : void onConnect()
        }
      >
        {auth.launching
          ? c.launching
          : auth.waiting
            ? c.cancelWaiting
            : c.reconnectAction}
      </button>
    </section>
  );
}

export function GoogleChatAccountSettings({
  accounts,
  available,
  auth,
  onConnect,
  loadFailed,
  onReload,
  busy,
  connectedHere,
  onDisconnect,
}: AccountControls & {
  accounts: readonly GoogleChatAccount[];
  loadFailed?: boolean;
  onReload?(): void;
  connectedHere: ReadonlyMap<string, number>;
  onDisconnect?(account: GoogleChatAccount): Promise<void>;
}) {
  const headingId = useId();
  return (
    <section className="project-chat-settings" aria-labelledby={headingId}>
      <header className="project-chat-settings__heading">
        <div>
          <h3 id={headingId} tabIndex={-1}>
            {c.settingsTitle}
          </h3>
          <p>{c.settingsDescription}</p>
        </div>
        <button
          type="button"
          className="secondary-button focus-visible-control"
          disabled={
            !available ||
            busy ||
            auth.launching ||
            (auth.waiting && !auth.cancelWaiting)
          }
          onClick={() =>
            auth.waiting ? auth.cancelWaiting?.() : void onConnect()
          }
        >
          <Link2 aria-hidden="true" />
          {auth.launching
            ? c.launching
            : auth.waiting
              ? c.cancelWaiting
              : accounts.length
                ? c.connectAnother
                : c.connect}
        </button>
      </header>
      {loadFailed ? (
        <div className="project-chat-settings__problem">
          <p role="alert">{c.loadFailed}</p>
          {onReload && (
            <button
              type="button"
              className="secondary-button focus-visible-control"
              onClick={onReload}
            >
              {c.reload}
            </button>
          )}
        </div>
      ) : available === undefined ? (
        <p role="status">{c.loading}</p>
      ) : (
        !available && <p className="project-inflow__empty">{c.unavailable}</p>
      )}
      <AuthorizationFeedback auth={auth} />
      <ProjectChatAccounts
        accounts={accounts}
        available={Boolean(available)}
        busy={Boolean(busy || auth.launching || auth.waiting)}
        connectedHere={connectedHere}
        onConnect={onConnect}
        onDisconnect={onDisconnect}
      />
    </section>
  );
}

function AuthorizationFeedback({ auth }: { auth: GoogleChatAuthFeedback }) {
  if (auth.error)
    return (
      <p className="project-chat-settings__error" role="alert">
        {auth.error}
      </p>
    );
  if (auth.waiting)
    return (
      <p role="status">
        {auth.externalBrowser ? c.waitingInBrowser : c.waiting}
      </p>
    );
  return null;
}

export function ProjectChatAccounts({
  accounts,
  available,
  busy,
  connectedHere,
  onConnect,
  onDisconnect,
}: {
  accounts: readonly GoogleChatAccount[];
  available: boolean;
  busy: boolean;
  connectedHere: ReadonlyMap<string, number>;
  onConnect(): Promise<void>;
  onDisconnect?(account: GoogleChatAccount): Promise<void>;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const [target, setTarget] = useState<GoogleChatAccount>();
  const [statusMessage, setStatusMessage] = useState("");

  return (
    <section className="project-inflow__group" aria-labelledby={id}>
      <h4 id={id} ref={heading} tabIndex={-1}>
        {c.title}
      </h4>
      {!accounts.length && available && (
        <p className="project-inflow__empty">{c.empty}</p>
      )}
      {accounts.length > 0 && (
        <ul className="project-inflow__sources" aria-labelledby={id}>
          {accounts.map((account) => {
            const shown = connectedHere.get(account.id) ?? 0;
            const count = account.connectedSpaceCount;
            const used = Math.max(shown, count ?? 0);
            const canRemove =
              available && Boolean(onDisconnect) && count === 0 && used === 0;
            const reconnect = needsGoogleChatReauthorization(account);
            return (
              <li key={account.id}>
                <div>
                  <strong title={account.email}>{account.email}</strong>
                  <span>
                    {used > 0
                      ? c.used(used)
                      : count === 0
                        ? c.unused
                        : c.unknown}
                  </span>
                  {reconnect && <span>{c.reconnect}</span>}
                </div>
                <div className="project-chat-settings__actions">
                  {reconnect && (
                    <button
                      type="button"
                      className="secondary-button focus-visible-control"
                      aria-label={c.reconnectAccount(account.email)}
                      disabled={!available || busy}
                      onClick={() => void onConnect()}
                    >
                      {c.reconnectAction}
                    </button>
                  )}
                  {canRemove && (
                    <button
                      type="button"
                      className="secondary-button focus-visible-control"
                      aria-label={c.removeLabel(account.email)}
                      disabled={busy}
                      onClick={(event) => {
                        opener.current = event.currentTarget;
                        setStatusMessage("");
                        setTarget(account);
                      }}
                    >
                      {c.remove}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div role="status">{statusMessage}</div>
      {target && onDisconnect && (
        <DisconnectAccountDialog
          account={target}
          onDisconnect={onDisconnect}
          onClose={(removed) => {
            if (removed) setStatusMessage(c.removed(target.email));
            setTarget(undefined);
            const returnTarget = removed ? heading.current : opener.current;
            (returnTarget?.isConnected ? returnTarget : heading.current)?.focus(
              { preventScroll: true },
            );
          }}
        />
      )}
    </section>
  );
}

function DisconnectAccountDialog({
  account,
  onDisconnect,
  onClose,
}: {
  account: GoogleChatAccount;
  onDisconnect(account: GoogleChatAccount): Promise<void>;
  onClose(removed: boolean): void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const running = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<"changed" | "inUse" | "retry">();
  const blocked = failure === "changed" || failure === "inUse";

  function finish(removed: boolean) {
    dialog.current?.close();
    onClose(removed);
  }

  const handleBack = useEffectEvent(() => {
    if (!running.current) finish(false);
    return true;
  });

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    cancel.current?.focus({ preventScroll: true });
    const unregister = registerMobileBackHandler(() => handleBack(), 110);
    return () => {
      unregister();
      element.close();
    };
  }, []);

  useEffect(() => {
    if (blocked && !pending) cancel.current?.focus({ preventScroll: true });
  }, [blocked, pending]);

  async function submit() {
    if (running.current || blocked) return;
    running.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      await onDisconnect(account);
      if (dialog.current) finish(true);
    } catch (error) {
      if (!dialog.current) return;
      if (
        error instanceof GoogleChatRequestError &&
        error.code === "conflict"
      ) {
        setFailure(
          error.serverCode === "google_chat.connection_in_use"
            ? "inUse"
            : "changed",
        );
      } else {
        setFailure("retry");
      }
    } finally {
      running.current = false;
      if (dialog.current) setPending(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="work-dialog chat-account-disconnect"
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-account ${id}-message`}
      aria-busy={pending}
      onCancel={(event) => {
        event.preventDefault();
        if (!running.current) finish(false);
      }}
    >
      <form
        className="work-dialog__layout"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <header className="work-dialog__header">
          <h2 id={`${id}-title`}>{c.confirmTitle}</h2>
        </header>
        <div className="work-dialog__body">
          <strong id={`${id}-account`}>{account.email}</strong>
          <p id={`${id}-message`}>{c.confirmDescription}</p>
          {failure && (
            <p className="inline-alert" role="alert">
              {failure === "inUse"
                ? c.usedAfterOpening
                : failure === "changed"
                  ? c.changed
                  : c.removalFailed}
            </p>
          )}
        </div>
        <footer className="work-dialog__footer">
          <button
            ref={cancel}
            type="button"
            className="secondary-button focus-visible-control"
            disabled={pending}
            onClick={() => finish(false)}
          >
            {c.cancel}
          </button>
          <button
            type="submit"
            className="destructive-button focus-visible-control"
            disabled={pending || blocked}
          >
            {pending ? c.removing : c.remove}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
