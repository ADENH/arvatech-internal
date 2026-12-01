import { redirect } from "next/navigation";
import { AuthError, requireActor, type Actor } from "./actor";

/** The signed-in actor, MFA pending or not; anyone else is sent to the login page. For the two TOTP pages and their actions. */
export async function requireSignedIn(): Promise<Actor> {
  try {
    return await requireActor({ allowPendingMfa: true });
  } catch (err) {
    if (err instanceof AuthError) redirect("/masuk");
    throw err;
  }
}
