import { voiceTinaIntent, type TinaRequestAction } from "./tina-control";

export type SpeechRecognitionResultLike = { isFinal: boolean; 0?: { transcript?: string } };
export type SpeechRecognitionEventLike = { resultIndex: number; results: ArrayLike<SpeechRecognitionResultLike> };
export type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};
export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function createTinaSpeechDetector(
  Recognition: SpeechRecognitionConstructor | undefined,
  language: string,
  onIntent: (action: TinaRequestAction, transcript: string) => void,
  onAvailability: (available: boolean) => void,
) {
  let active = false;
  let recognition: SpeechRecognitionLike | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | undefined;
  let previousIntent: { action: TinaRequestAction; at: number } | null = null;

  const stop = () => {
    active = false;
    if (restartTimer) clearTimeout(restartTimer);
    restartTimer = undefined;
    const current = recognition;
    recognition = null;
    if (!current) return;
    current.onend = null;
    current.onresult = null;
    try { current.stop(); } catch { /* It may already have stopped. */ }
  };

  const start = () => {
    active = true;
    if (!Recognition) {
      onAvailability(false);
      return;
    }
    if (recognition) return;
    const instance = new Recognition();
    recognition = instance;
    instance.lang = language || "en-US";
    instance.continuous = true;
    instance.interimResults = true;
    instance.onstart = () => onAvailability(true);
    instance.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript?.trim();
        if (!transcript) continue;
        const action = voiceTinaIntent(transcript, result.isFinal);
        if (!action) continue;
        if (previousIntent?.action === action && Date.now() - previousIntent.at < 8_000) continue;
        previousIntent = { action, at: Date.now() };
        onIntent(action, transcript);
      }
    };
    instance.onerror = (event) => {
      if (!event.error || event.error === "no-speech" || event.error === "aborted") return;
      onAvailability(false);
      stop();
    };
    instance.onend = () => {
      if (!active || recognition !== instance) return;
      recognition = null;
      restartTimer = setTimeout(() => {
        restartTimer = undefined;
        if (active) start();
      }, 300);
    };
    try { instance.start(); }
    catch {
      onAvailability(false);
      stop();
    }
  };

  return { start, stop };
}
