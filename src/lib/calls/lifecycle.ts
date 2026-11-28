/** Tina may prepare a review only after a person has ended the call. */
export function canPrepareCallReview(status: string): boolean {
  return status === "ended";
}
