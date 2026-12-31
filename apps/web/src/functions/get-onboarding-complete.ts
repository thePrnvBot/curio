import { createServerFn } from "@tanstack/react-start";
import { getCookie, setCookie } from "@tanstack/react-start/server";

import { ONBOARDING_COOKIE_NAME } from "@/utils/onboarding";

const ONBOARDING_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/** Reads the completion cookie during SSR so returning learners never see a
 * blank onboarding frame before the client redirect runs. */
export const getOnboardingComplete = createServerFn({ method: "GET" }).handler(
  () => getCookie(ONBOARDING_COOKIE_NAME) === "1"
);

/** Persists onboarding completion for future SSR requests before navigation. */
export const setOnboardingComplete = createServerFn({ method: "POST" }).handler(
  () => {
    setCookie(ONBOARDING_COOKIE_NAME, "1", {
      httpOnly: true,
      maxAge: ONBOARDING_COOKIE_MAX_AGE_SECONDS,
      path: "/",
      sameSite: "lax",
    });
  }
);
