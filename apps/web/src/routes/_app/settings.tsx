import { TooltipProvider } from "@curio/ui/components/tooltip";
import { createFileRoute } from "@tanstack/react-router";

import { PageContainer, PageHeader } from "@/components/page-layout";
import { SettingsPageSkeleton } from "@/components/page-skeletons";
import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { LearningPreferencesSection } from "@/components/settings/learning-preferences-section";
import { ModelProviderSection } from "@/components/settings/model-provider-section";
import { NarrationSettings } from "@/components/settings/narration-settings";
import { SettingsNav } from "@/components/settings/settings-nav";
import {
  SettingsGroup,
  SettingsRow,
} from "@/components/settings/settings-primitives";
import { useInteractionSounds } from "@/components/settings/use-interaction-sounds";
import { useSettingsSectionSpy } from "@/components/settings/use-settings-section-spy";
import { createRouteHead } from "@/utils/route-head";

export const Route = createFileRoute("/_app/settings")({
  component: SettingsRoute,
  loader: async ({ context }) => {
    await Promise.allSettled([
      context.queryClient.query(context.trpc.modelSettings.get.queryOptions()),
      context.queryClient.query(
        context.trpc.learningPreferences.get.queryOptions()
      ),
    ]);
  },
  pendingComponent: SettingsPageSkeleton,
  head: createRouteHead({
    description: "Sound, narration, and the model that powers the Director.",
    title: "Settings",
  }),
});

function SettingsRoute() {
  const { soundState, toggleSound } = useInteractionSounds();

  const { activeSection, scrollContainerRef, setActiveSection } =
    useSettingsSectionSpy();

  return (
    <TooltipProvider>
      <div
        className="-mt-14 min-h-0 flex-1 overflow-y-auto overscroll-none"
        ref={scrollContainerRef}
      >
        <PageContainer className="pt-20" width="default">
          <PageHeader title="Settings" />

          <div className="grid items-start gap-5 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8">
            <SettingsNav
              activeSection={activeSection}
              onSelect={setActiveSection}
            />

            <div className="min-w-0 space-y-5 lg:space-y-6">
              <SettingsGroup id="sound" label="Sound">
                <AppearanceSettings
                  onToggleSound={toggleSound}
                  soundState={soundState}
                />
              </SettingsGroup>

              <SettingsGroup id="learning" label="Learning">
                <SettingsRow
                  description="Tell the Director how you learn best. These notes shape every lesson: pace, depth, tone, examples, and study strategies."
                  title="Learning preferences"
                >
                  <LearningPreferencesSection />
                </SettingsRow>

                <NarrationSettings
                  soundHydrated={soundState.kind !== "uninitialized"}
                />
              </SettingsGroup>

              <SettingsGroup id="model" label="Model">
                <SettingsRow
                  description="The AI model that powers the Director. Use OpenAI, or connect any service that supports the same API."
                  title="Model provider"
                >
                  <ModelProviderSection />
                </SettingsRow>
              </SettingsGroup>
            </div>
          </div>
        </PageContainer>
      </div>
    </TooltipProvider>
  );
}
