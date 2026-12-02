import { unstable_rethrow } from "next/navigation";

export const NETWORK_ERROR = "Terjadi kesalahan jaringan. Coba lagi.";

export type CallFailure = { ok: false; error: string; fields?: Record<string, string> };

/**
 * Client-side wrapper for calling a server action. Actions report their own failures as results; this catches
 * what never reaches the action (network down, body too large, a non-action response) and turns it into an
 * error result, so the page does not crash and the form keeps its values. Next's own redirect/notFound
 * signals are rethrown so a redirecting action still navigates.
 */
export async function callAction<T>(fn: () => Promise<T>): Promise<T | CallFailure> {
  try {
    return await fn();
  } catch (err) {
    unstable_rethrow(err);
    console.error("action call failed", err);
    return { ok: false, error: NETWORK_ERROR };
  }
}
