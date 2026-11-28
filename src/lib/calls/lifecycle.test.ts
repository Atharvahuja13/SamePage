import { describe, expect, it } from "vitest";
import { canPrepareCallReview } from "./lifecycle";

describe("call lifecycle", () => {
  it("keeps an active call open if Tina disconnects", () => {
    expect(canPrepareCallReview("active")).toBe(false);
  });

  it("does not prepare a review for a failed call", () => {
    expect(canPrepareCallReview("failed")).toBe(false);
  });

  it("prepares a review only after the host ends the call", () => {
    expect(canPrepareCallReview("ended")).toBe(true);
  });
});
