export const ONBOARDING_COMPLETE_KEY = "curio:onboarding-complete";
export const ONBOARDING_COOKIE_NAME = "curio_onboarding_complete";

function browserStorage() {
  try {
    if (typeof window === "undefined") {
      return null;
    }

    return window.localStorage;
  } catch {
    return null;
  }
}

export function hasCompletedOnboarding(
  storage: Pick<Storage, "getItem"> | null = browserStorage()
) {
  if (storage === null) {
    return false;
  }

  try {
    return storage.getItem(ONBOARDING_COMPLETE_KEY) === "1";
  } catch {
    return false;
  }
}

export function completeOnboarding(
  storage: Pick<Storage, "setItem"> | null = browserStorage()
) {
  if (storage === null) {
    return;
  }

  try {
    storage.setItem(ONBOARDING_COMPLETE_KEY, "1");
  } catch (error: unknown) {
    console.warn("Failed to save onboarding state", error);
  }
}
