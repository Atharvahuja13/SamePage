import { describe, expect, it } from "vitest";
import { createCallParticipantIdentity, participantMatchesUser } from "./participants";

describe("call participant identities", () => {
  it("gives separate connections distinct room identities", () => {
    expect(createCallParticipantIdentity("tab-one")).not.toBe(createCallParticipantIdentity("tab-two"));
  });

  it("maps per-device identities back to their signed-in teammate", () => {
    expect(participantMatchesUser({ identity: "samepage-tab-one", attributes: { samepageUserId: "user-1" } }, "user-1")).toBe(true);
    expect(participantMatchesUser({ identity: "samepage-tab-one", attributes: { samepageUserId: "user-1" } }, "user-2")).toBe(false);
  });

  it("recognizes existing participant tokens during a rolling update", () => {
    expect(participantMatchesUser({ identity: "user-1" }, "user-1")).toBe(true);
  });
});
