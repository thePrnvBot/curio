import { cn } from "@curio/ui/lib/utils";
import { memo } from "react";
import type { CSSProperties } from "react";

interface ChapterRailStyle extends CSSProperties {
  readonly "--chapter-progress": string;
}

const ChapterRailSteps = memo(
  ({
    activeIndex,
    onSelect,
    steps,
  }: {
    readonly activeIndex: number;
    readonly onSelect: (index: number) => void;
    readonly steps: readonly {
      readonly key: string;
      readonly label: string;
      readonly preview: string;
    }[];
  }) => (
    <ol className="chapter-rail-steps">
      {steps.map((step, stepIndex) => {
        const isActive = stepIndex === activeIndex;

        return (
          <li className="chapter-rail-item" key={step.key}>
            <button
              aria-current={isActive ? "step" : undefined}
              aria-label={`Step ${stepIndex + 1}: ${step.label}`}
              className="chapter-rail-step"
              onClick={() => {
                onSelect(stepIndex);
              }}
              type="button"
            >
              <span aria-hidden="true" className="chapter-rail-dot" />
              <span className="chapter-rail-step-label">
                {`Step ${stepIndex + 1}`}
              </span>
            </button>
            <span aria-hidden="true" className="chapter-rail-preview">
              {step.preview}
            </span>
          </li>
        );
      })}
    </ol>
  )
);

ChapterRailSteps.displayName = "ChapterRailSteps";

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
  const progressStyle: ChapterRailStyle = {
    "--chapter-progress": `${Math.min(Math.max(progressPercent, 0), 100)}%`,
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
      <ChapterRailSteps
        activeIndex={activeIndex}
        onSelect={onSelect}
        steps={steps}
      />
    </div>
  );
}
