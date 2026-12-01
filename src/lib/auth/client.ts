"use client";

import { magicLinkClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// Same-origin: no baseURL needed. Used by the login buttons, "Hubungkan Google" and sign-out.
export const authClient = createAuthClient({ plugins: [magicLinkClient()] });
