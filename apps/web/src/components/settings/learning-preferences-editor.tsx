import {
  COURSE_LESSON_KINDS,
  COURSE_LESSON_KIND_DETAILS,
} from "@curio/api/domain/course";
import type { CourseLessonKind } from "@curio/api/domain/course";
import { MAX_CUSTOM_INSTRUCTIONS_LENGTH } from "@curio/api/domain/learning-preferences";
import { Button } from "@curio/ui/components/button";
import { Textarea } from "@curio/ui/components/textarea";
import { cn } from "@curio/ui/lib/utils";
import { InfoIcon } from "lucide-react";

import {
  SettingsInfoIcon,
  SettingsTooltip,
} from "@/components/settings-help-title";

function CourseModulePicker({
  moduleKinds,
  onToggleModuleKind,
}: {
  moduleKinds: readonly CourseLessonKind[];
  onToggleModuleKind: (kind: CourseLessonKind) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-foreground flex items-center gap-1 text-sm font-medium">
        <span>Course modules</span>
        <SettingsInfoIcon
          description="Choose which lesson types the Director can include in a course. Keep at least one enabled."
          label="Course modules"
        />
      </legend>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {COURSE_LESSON_KINDS.map((kind) => {
          const detail = COURSE_LESSON_KIND_DETAILS[kind];
          const isEnabled = moduleKinds.includes(kind);
          const isLastEnabled = isEnabled && moduleKinds.length === 1;

          return (
            <SettingsTooltip
              description={
                isLastEnabled
                  ? `${detail.summary} Keep at least one course module enabled.`
                  : detail.summary
              }
              key={kind}
            >
              <button
                aria-label={detail.label}
                aria-pressed={isEnabled}
                className={cn(
                  "focus-visible:ring-ring/40 flex min-h-11 w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-2",
                  isEnabled
                    ? "border-border bg-muted/40"
                    : "border-border/70 hover:bg-muted/20 border-dashed",
                  isLastEnabled
                    ? "cursor-not-allowed opacity-60"
                    : "cursor-pointer"
                )}
                aria-disabled={isLastEnabled}
                onClick={() => {
                  if (isLastEnabled) {
                    return;
                  }

                  onToggleModuleKind(kind);
                }}
                type="button"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    isEnabled ? "bg-brand" : "bg-muted-foreground/40"
                  )}
                />
                <span className="min-w-0 flex-1 text-sm leading-tight font-medium">
                  {detail.label}
                </span>
                <InfoIcon
                  aria-hidden="true"
                  className="text-muted-foreground/60 size-3.5 shrink-0"
                />
              </button>
            </SettingsTooltip>
          );
        })}
      </div>
    </fieldset>
  );
}

export function LearningPreferencesEditor({
  instructions,
  isDirty,
  isPending,
  isTooLong,
  moduleKinds,
  onCancel,
  onInstructionsChange,
  onSave,
  onToggleModuleKind,
}: {
  instructions: string;
  isDirty: boolean;
  isPending: boolean;
  isTooLong: boolean;
  moduleKinds: readonly CourseLessonKind[];
  onCancel: () => void;
  onInstructionsChange: (value: string) => void;
  onSave: () => void;
  onToggleModuleKind: (kind: CourseLessonKind) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        <Textarea
          aria-describedby={
            isTooLong
              ? "learning-preferences-count learning-preferences-too-long"
              : "learning-preferences-count"
          }
          aria-invalid={isTooLong ? true : undefined}
          aria-label="Learning preferences for the Director"
          className="min-h-28"
          onChange={(changeEvent) => {
            onInstructionsChange(changeEvent.target.value);
          }}
          placeholder="e.g. Explain with analogies and concrete examples. Keep lessons under 10 minutes. Quiz me every few lessons. Avoid jargon until I ask for it."
          rows={5}
          value={instructions}
        />
        <div className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
          <span
            className={cn(
              "font-mono tabular-nums",
              isTooLong && "text-destructive"
            )}
            id="learning-preferences-count"
          >
            {`${instructions.length}/${MAX_CUSTOM_INSTRUCTIONS_LENGTH}`}
          </span>
          <SettingsInfoIcon
            description="These preferences are used in every Director chat."
            label="Learning preference scope"
          />
        </div>
        {isTooLong ? (
          <p
            className="text-destructive text-xs break-words"
            id="learning-preferences-too-long"
            role="alert"
          >
            {`Shorten by ${
              instructions.length - MAX_CUSTOM_INSTRUCTIONS_LENGTH
            } character${
              instructions.length - MAX_CUSTOM_INSTRUCTIONS_LENGTH === 1
                ? ""
                : "s"
            } to save.`}
          </p>
        ) : null}
      </div>

      <CourseModulePicker
        moduleKinds={moduleKinds}
        onToggleModuleKind={onToggleModuleKind}
      />

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          disabled={isPending}
          onClick={onCancel}
          size="sm"
          variant="ghost"
        >
          Cancel
        </Button>
        <Button
          aria-busy={isPending}
          disabled={!isDirty || isTooLong || isPending}
          onClick={onSave}
          size="sm"
        >
          {isPending ? "Saving…" : "Save preferences"}
        </Button>
      </div>
    </div>
  );
}
