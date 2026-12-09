import { expect, it } from "vitest";
import { applySyncProjections } from "./syncProjections";

it("updates independent projections but keeps a failed page replayable", async () => {
  let cursor = "10";
  let conversations = 0;
  let failSchedule = true;
  const apply = async () => {
    await applySyncProjections({
      schedule: async () => {
        if (failSchedule) throw new Error("synthetic offline");
      },
      conversations: async () => {
        conversations++;
      },
    });
    cursor = "11";
  };
  await expect(apply()).rejects.toBeInstanceOf(AggregateError);
  expect(conversations).toBe(1);
  expect(cursor).toBe("10");
  failSchedule = false;
  await apply();
  expect(cursor).toBe("11");
});
