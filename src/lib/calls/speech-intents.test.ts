import { describe, expect, it, vi } from "vitest";
import { createTinaSpeechDetector, type SpeechRecognitionEventLike, type SpeechRecognitionLike } from "./speech-intents";

class FakeSpeechRecognition implements SpeechRecognitionLike {
  lang = "";
  continuous = false;
  interimResults = false;
  onstart: (() => void) | null = null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null = null;
  onerror: ((event: { error?: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn(() => this.onstart?.());
  stop = vi.fn();
}

describe("Tina browser voice detection", () => {
  it("starts continuous interim recognition and turns a direct callout into a Tina request", () => {
    let recognition: FakeSpeechRecognition | undefined;
    class FakeConstructor extends FakeSpeechRecognition {
      constructor() { super(); recognition = this; }
    }
    const onIntent = vi.fn();
    const onAvailability = vi.fn();
    const detector = createTinaSpeechDetector(FakeConstructor, "en-SG", onIntent, onAvailability);

    detector.start();
    expect(recognition?.start).toHaveBeenCalledOnce();
    expect(recognition?.lang).toBe("en-SG");
    expect(recognition?.continuous).toBe(true);
    expect(recognition?.interimResults).toBe(true);
    expect(onAvailability).toHaveBeenCalledWith(true);
    recognition?.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: "Tina, quiz us" } }] });
    expect(onIntent).toHaveBeenCalledWith("quiz", "Tina, quiz us");
    detector.stop();
    expect(recognition?.stop).toHaveBeenCalledOnce();
  });

  it("catches a goodbye before recognition finalizes and only sends one final briefing", () => {
    let recognition: FakeSpeechRecognition | undefined;
    class FakeConstructor extends FakeSpeechRecognition {
      constructor() { super(); recognition = this; }
    }
    const onIntent = vi.fn();
    const detector = createTinaSpeechDetector(FakeConstructor, "en-US", onIntent, vi.fn());
    detector.start();

    recognition?.onresult?.({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: "Okay guys, bye" } }] });
    recognition?.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "Okay guys, bye" } }] });
    expect(onIntent).toHaveBeenCalledOnce();
    expect(onIntent).toHaveBeenCalledWith("final-briefing", "Okay guys, bye");
    detector.stop();
  });

  it("reports when this browser cannot keep voice detection available", () => {
    const onAvailability = vi.fn();
    const detector = createTinaSpeechDetector(undefined, "en-US", vi.fn(), onAvailability);
    detector.start();
    expect(onAvailability).toHaveBeenCalledWith(false);
    detector.stop();
  });
});
