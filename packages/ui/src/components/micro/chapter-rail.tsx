import { cn } from "@curio/ui/lib/utils";
import { useState } from "react";
import type { CSSProperties } from "react";

interface ChapterRailStyle extends CSSProperties {
  readonly "--chapter-progress": string;
}

interface ChapterRailPreviewStyle extends CSSProperties {
  readonly "--preview-center": string;
}

export function ChapterRail({
  activeIndex,
  className,
  onSelect,
  progressPercent,
  steps,
}: {
  readonly activeIndex: number;
  readonly className?: string;
  readonly onSelect: (index: number) => void;
  readonly progressPercent: number;
  readonly steps: readonly {
    readonly key: string;
    readonly label: string;
    readonly preview: string;
  }[];
}) {
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const clampedProgress = Number.isFinite(progressPercent)
    ? Math.min(Math.max(progressPercent, 0), 100)
    : 0;

  const progressStyle: ChapterRailStyle = {
    "--chapter-progress": `${clampedProgress}%`,
  };

  const previewStep = previewIndex === null ? undefined : steps[previewIndex];

  const previewStyle: ChapterRailPreviewStyle = {
    "--preview-center": `${(((previewIndex ?? 0) + 0.5) / Math.max(steps.length, 1)) * 100}%`,
  };

  return (
    <div
      aria-label="Lesson chapters"
      className={cn("chapter-rail", className)}
      role="group"
    >
      <div aria-hidden="true" className="chapter-rail-track">
        <div className="chapter-rail-progress" style={progressStyle} />
      </div>
      <ol className="chapter-rail-steps">
        {steps.map((step, stepIndex) => {
          const isActive = stepIndex === activeIndex;

          return (
            <li className="chapter-rail-item" key={step.key}>
              <button
                aria-current={isActive ? "step" : undefined}
                aria-label={`Step ${stepIndex + 1}: ${step.label}`}
                className="chapter-rail-step"
                onBlur={() => {
                  setPreviewIndex((current) =>
                    current === stepIndex ? null : current
                  );
                }}
                onClick={() => {
                  onSelect(stepIndex);
                }}
                onFocus={() => {
                  setPreviewIndex(stepIndex);
                }}
                onMouseEnter={() => {
                  setPreviewIndex(stepIndex);
                }}
                onMouseLeave={() => {
                  setPreviewIndex((current) =>
                    current === stepIndex ? null : current
                  );
                }}
                type="button"
              >
                <span aria-hidden="true" className="chapter-rail-dot" />
                <span className="chapter-rail-step-label">
                  {`Step ${stepIndex + 1}`}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <span
        aria-hidden="true"
        className="chapter-rail-preview"
        data-visible={previewIndex === null ? "false" : "true"}
        style={previewStyle}
      >
        {previewStep?.preview}
      </span>
    </div>
  );
}
