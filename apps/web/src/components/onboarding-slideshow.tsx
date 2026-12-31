import { Button } from "@curio/ui/components/button";
import { cn } from "@curio/ui/lib/utils";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BookOpenIcon,
  BotIcon,
  MessageSquareIcon,
  SparklesIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { setOnboardingComplete } from "@/functions/get-onboarding-complete";
import { completeOnboarding } from "@/utils/onboarding";

interface OnboardingSlide {
  readonly description: string;
  readonly eyebrow: string;
  readonly icon: LucideIcon;
  readonly title: string;
}

const SLIDES: readonly OnboardingSlide[] = [
  {
    description:
      "Curio is an AI Director that turns a conversation into a course you can keep — no syllabus to design, no blank page.",
    eyebrow: "Welcome to Curio",
    icon: SparklesIcon,
    title: "Learn anything, your way.",
  },
  {
    description:
      "Ask for any topic, question or skill. The Director asks a few questions about your level and goals, then plans and writes lessons right in the chat.",
    eyebrow: "Step one",
    icon: MessageSquareIcon,
    title: "Talk to the Director",
  },
  {
    description:
      "Video walkthroughs, card decks, interactive animations, recap quizzes, guided explanations and hands-on artifacts meet you where you are.",
    eyebrow: "Step two",
    icon: BookOpenIcon,
    title: "Learn in the format that fits",
  },
  {
    description:
      "Choose learning preferences and your model provider in Settings. Your courses, chats and progress are saved as you go.",
    eyebrow: "Make it yours",
    icon: BotIcon,
    title: "Set up your learning space",
  },
];

export function OnboardingSlideshow() {
  const navigate = useNavigate();
  const [slideIndex, setSlideIndex] = useState(0);

  const slide = SLIDES[slideIndex] ?? SLIDES[0];
  const isFirstSlide = slideIndex === 0;
  const isLastSlide = slideIndex === SLIDES.length - 1;

  async function finish() {
    completeOnboarding();

    try {
      await setOnboardingComplete();
    } catch (error: unknown) {
      console.warn("Failed to persist onboarding cookie", error);
    }

    await navigate({ replace: true, to: "/chat" });
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "ArrowRight" && !isLastSlide) {
        setSlideIndex((current) => Math.min(current + 1, SLIDES.length - 1));
      } else if (event.key === "ArrowLeft" && !isFirstSlide) {
        setSlideIndex((current) => Math.max(current - 1, 0));
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isFirstSlide, isLastSlide]);

  if (slide === undefined) {
    return null;
  }

  const SlideIcon = slide.icon;

  return (
    <div className="relative flex min-h-[calc(100svh-3.5rem)] items-center justify-center overflow-hidden px-4 py-10 sm:px-6">
      <div
        aria-hidden="true"
        className="bg-muted/40 pointer-events-none absolute inset-0"
      />
      <div
        aria-hidden="true"
        className="bg-brand/10 pointer-events-none absolute top-[-12rem] left-1/2 size-[32rem] -translate-x-1/2 rounded-full blur-3xl"
      />

      <section
        aria-label="Curio onboarding"
        className="bg-card border-border relative w-full max-w-2xl overflow-hidden rounded-2xl border shadow-xl shadow-black/[0.04]"
      >
        <div className="flex items-center justify-between gap-3 border-b px-5 py-3 sm:px-7">
          <p className="text-muted-foreground font-mono text-xs tabular-nums">
            {`${slideIndex + 1} / ${SLIDES.length}`}
          </p>
          {isLastSlide ? null : (
            <Button
              onClick={() => {
                void finish();
              }}
              size="sm"
              variant="ghost"
            >
              Skip intro
            </Button>
          )}
        </div>

        <div
          aria-live="polite"
          className="px-6 py-10 sm:px-10 sm:py-14"
        >
          <div key={slideIndex}>
            <span className="border-border bg-muted/50 text-foreground inline-flex size-11 items-center justify-center rounded-xl border">
              <SlideIcon aria-hidden="true" className="size-5" />
            </span>
            <p className="section-label mt-6">{slide.eyebrow}</p>
            <h1 className="mt-3 text-3xl leading-tight font-semibold text-balance sm:text-4xl">
              {slide.title}
            </h1>
            <p className="text-muted-foreground mt-4 max-w-xl text-base leading-7">
              {slide.description}
            </p>
          </div>
        </div>

        <div className="border-border/80 flex flex-col gap-4 border-t px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <fieldset
            aria-label="Onboarding progress"
            className="m-0 flex items-center gap-1 border-0 p-0"
          >
            {SLIDES.map((candidate, index) => (
              <button
                aria-current={index === slideIndex ? "step" : undefined}
                aria-label={`Go to slide ${index + 1}: ${candidate.title}`}
                className="focus-visible:ring-ring flex h-6 items-center justify-center rounded-full px-1 outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                key={candidate.title}
                onClick={() => {
                  setSlideIndex(index);
                }}
                type="button"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "block h-2 rounded-full transition-all duration-200",
                    index === slideIndex
                      ? "bg-brand w-6"
                      : "bg-muted-foreground/30 hover:bg-muted-foreground/50 w-2"
                  )}
                />
              </button>
            ))}
          </fieldset>

          <div className="flex items-center justify-end gap-2">
            {isFirstSlide ? null : (
              <Button
                onClick={() => {
                  setSlideIndex((current) => Math.max(current - 1, 0));
                }}
                size="sm"
                variant="outline"
              >
                <ArrowLeftIcon aria-hidden="true" />
                Back
              </Button>
            )}
            <Button
              onClick={() => {
                if (isLastSlide) {
                  void finish();
                } else {
                  setSlideIndex((current) =>
                    Math.min(current + 1, SLIDES.length - 1)
                  );
                }
              }}
              size="sm"
            >
              {isLastSlide ? "Start learning" : "Next"}
              {isLastSlide ? (
                <SparklesIcon aria-hidden="true" />
              ) : (
                <ArrowRightIcon aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
