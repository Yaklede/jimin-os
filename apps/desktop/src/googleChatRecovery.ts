import type { GoogleChatAccount } from "./api/googleChat";

export type GoogleChatAuthFeedback = {
  launching: boolean;
  waiting: boolean;
  error?: string;
  externalBrowser?: boolean;
  cancelWaiting?(): void;
};

export function needsGoogleChatReauthorization(
  account: GoogleChatAccount,
): boolean {
  return (
    account.status === "reauth_required" ||
    (account.status === "error" && account.reauthRequired)
  );
}

export function usedGoogleChatAccountsNeedingReauth(
  accounts: readonly GoogleChatAccount[],
): GoogleChatAccount[] {
  return accounts.filter(
    (account) =>
      (account.connectedSpaceCount ?? 0) > 0 &&
      needsGoogleChatReauthorization(account),
  );
}
