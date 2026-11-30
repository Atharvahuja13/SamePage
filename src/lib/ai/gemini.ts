import { GoogleGenAI, ThinkingLevel } from "@google/genai";

export const GEMINI_LOW_THINKING = { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };

export function geminiTextModel() {
  return process.env.GEMINI_TEXT_MODEL || process.env.AI_MODEL || "gemini-3.5-flash-lite";
}

export function createGeminiClient(timeoutMs: number) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Gemini is not configured on the server.");
  return new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: timeoutMs, retryOptions: { attempts: 1 } },
  });
}

export function logGeminiFailure(scope: string, model: string, error: unknown, elapsedMs: number) {
  const value = error instanceof Error ? error as Error & { status?: number; code?: number } : null;
  const message = (value?.message ?? String(error))
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[redacted]")
    .slice(0, 320);
  console.error(`[${scope}] Gemini request failed`, {
    model,
    elapsedMs,
    name: value?.name ?? "UnknownError",
    status: value?.status ?? value?.code ?? null,
    message,
  });
}

export function geminiFailureMessage(scope: string, error: unknown) {
  const value = error instanceof Error ? error as Error & { status?: number; code?: number } : null;
  const status = value?.status ?? value?.code;
  const message = value?.message ?? String(error);
  if (value?.name === "TimeoutError" || value?.name === "AbortError" || /timed?\s*out|timeout|aborted/i.test(message)) {
    return `${scope} timed out while contacting Gemini. Your saved work is intact; try again shortly.`;
  }
  if (status === 401 || status === 403) {
    return `Gemini rejected the server credentials or model access. The app owner needs to check the API key and model access.`;
  }
  if (status === 429) {
    return `Gemini reached a rate or usage limit. Your saved work is intact; wait a little and try again.`;
  }
  if (typeof status === "number" && status >= 500) {
    return `Gemini is temporarily unavailable (status ${status}). Your saved work is intact; try again shortly.`;
  }
  if (typeof status === "number") {
    return `Gemini rejected the ${scope.toLowerCase()} request (status ${status}). The app owner needs to check the model configuration.`;
  }
  return `Gemini could not complete ${scope.toLowerCase()}. Your saved work is intact; try again shortly.`;
}
