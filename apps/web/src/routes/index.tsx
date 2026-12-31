import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useSyncExternalStore } from "react";

import { OnboardingSlideshow } from "@/components/onboarding-slideshow";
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
    if (onboardingComplete === true) {
      void navigate({ replace: true, to: "/chat" });
    }
  }, [navigate, onboardingComplete]);

  if (onboardingComplete !== false) {
    return <div className="bg-background min-h-[calc(100svh-3.5rem)]" />;
  }

  return <OnboardingSlideshow />;
}
