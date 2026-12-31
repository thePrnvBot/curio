import {
  createFileRoute,
  redirect,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect, useSyncExternalStore } from "react";

import { OnboardingSlideshow } from "@/components/onboarding-slideshow";
import {
  getOnboardingComplete,
  setOnboardingComplete,
} from "@/functions/get-onboarding-complete";
import { hasCompletedOnboarding } from "@/utils/onboarding";

const ONBOARDING_TITLE = "Welcome to Curio";

const ONBOARDING_DESCRIPTION =
  "A quick tour of the Director, lesson formats and settings before you start learning.";

function subscribeToOnboarding() {
  return () => null;
}

function getServerOnboardingSnapshot() {
  return null;
}

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    if (await getOnboardingComplete()) {
      // oxlint-disable-next-line typescript/only-throw-error -- TanStack Router redirects are thrown as control flow
      throw redirect({ replace: true, to: "/chat" });
    }
  },
  component: OnboardingRoute,
  head: () => ({
    meta: [
      { title: ONBOARDING_TITLE },
      { name: "description", content: ONBOARDING_DESCRIPTION },
      { property: "og:title", content: ONBOARDING_TITLE },
      { property: "og:description", content: ONBOARDING_DESCRIPTION },
      { property: "og:site_name", content: "Curio" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function OnboardingRoute() {
  const navigate = useNavigate();

  const onboardingComplete = useSyncExternalStore<boolean | null>(
    subscribeToOnboarding,
    () => hasCompletedOnboarding(),
    getServerOnboardingSnapshot
  );

  useEffect(() => {
    let cancelled = false;

    async function redirectCompletedLearner() {
      try {
        await setOnboardingComplete();
      } catch (error: unknown) {
        console.warn("Failed to persist onboarding cookie", error);
      }

      if (!cancelled) {
        await navigate({ replace: true, to: "/chat" });
      }
    }

    if (onboardingComplete === true) {
      void redirectCompletedLearner();
    }

    return () => {
      cancelled = true;
    };
  }, [navigate, onboardingComplete]);

  if (onboardingComplete !== false) {
    return <div className="bg-background min-h-[calc(100svh-3.5rem)]" />;
  }

  return <OnboardingSlideshow />;
}
