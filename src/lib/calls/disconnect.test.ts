import { describe, expect, it } from "vitest";
import { callDispositionAfterDisconnect } from "./disconnect";

describe("call disconnect recovery", () => {
  it("keeps an active room on the reconnect path", () => {
    expect(callDispositionAfterDisconnect("active")).toBe("reconnect");
  });

  it("opens the review only after the server confirms the call ended", () => {
    expect(callDispositionAfterDisconnect("ended")).toBe("review");
  });

  it("does not pretend the call ended when the status check fails", () => {
    expect(callDispositionAfterDisconnect(null, true)).toBe("reconnect");
    expect(callDispositionAfterDisconnect("active", true)).toBe("reconnect");
  });
});
