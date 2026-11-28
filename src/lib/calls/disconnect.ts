export function callDispositionAfterDisconnect(status: string | null | undefined, statusCheckFailed = false): "reconnect" | "review" {
  return !statusCheckFailed && status === "ended" ? "review" : "reconnect";
}
