import { describe, expect, it } from "vitest";
import type { GoogleChatAccount } from "./api/googleChat";
import { usedGoogleChatAccountsNeedingReauth } from "./googleChatRecovery";

const usedAccount: GoogleChatAccount = {
  id: "company",
  email: "company@example.test",
  status: "reauth_required",
  reauthRequired: true,
  connectedSpaceCount: 2,
  lastSuccessfulSyncAt: null,
  lastErrorCode: null,
  version: 1,
};

describe("Home Google Chat recovery", () => {
  it("shows only used accounts with an explicit reconnection state", () => {
    expect(
      usedGoogleChatAccountsNeedingReauth([
        {
          ...usedAccount,
          id: "healthy",
          status: "active",
          reauthRequired: false,
        },
        {
          ...usedAccount,
          id: "brief-outage",
          status: "error",
          reauthRequired: false,
        },
        { ...usedAccount, id: "unused", connectedSpaceCount: 0 },
        { ...usedAccount, id: "unconfirmed", connectedSpaceCount: undefined },
        { ...usedAccount, id: "revoked", status: "revoked" },
        usedAccount,
      ]),
    ).toEqual([usedAccount]);
  });

  it("clears the alert when the same account recovers", () => {
    expect(
      usedGoogleChatAccountsNeedingReauth([
        { ...usedAccount, status: "active", reauthRequired: false, version: 2 },
      ]),
    ).toEqual([]);
  });
});
