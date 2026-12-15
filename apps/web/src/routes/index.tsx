import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  Share2,
  Sparkles,
  TrendingUp,
  Trophy,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";

import { LandingBackground } from "@/components/landing-background";
import { Reveal } from "@/components/reveal";
import { authClient } from "@/lib/auth-client";
import { stagePendingLandingPrompt } from "@/utils/chat-drafts";

const LANDING_TITLE = "Curio — Learn anything, your way";
const LANDING_DESCRIPTION =
  "Name any topic and Curio builds a course for it — guided teaching, exercises on the go, and progress that remembers.";

const FEATURES: {
  icon: LucideIcon;
  title: string;
  description: string;
}[] = [
  {
    icon: Sparkles,
    title: "Courses on anything",
    description:
      "Name any topic and Curio builds a course for it - guided teaching and exercises you can take on the go.",
  },
  {
    icon: TrendingUp,
    title: "Progress that remembers",
    description:
      "Every step is tracked, and recap exercises are waiting for you the moment you come back.",
  },
  {
    icon: Trophy,
    title: "Points & badges",
    description:
      "Earn points for every milestone and add completion badges to your profile as you level up.",
  },
  {
    icon: Share2,
    title: "Share the win",
    description:
      "Post your course badges to social media, and share your custom courses for others to experience - and edit to their own learning style.",
  },
];

const STEPS: { title: string; description: string }[] = [
  {
    title: "Ask for anything",
    description:
      "Name a topic, a question, or a skill. The Director turns it into a structured course.",
  },
  {
    title: "Learn by doing",
    description:
      "Move through guided lessons, visuals, and exercises sized to the time you actually have.",
  },
  {
    title: "Come back to a recap",
    description:
      "Your progress is kept, and the next recap is ready when you are.",
  },
];

const QUICK_PROMPTS = [
  "How ray tracing works",
  "SQL joins, visually",
  "Music theory you can hear",
] as const;

const EXAMPLE_COURSES = [
  "How ray tracing works",
  "Photosynthesis, from the ground up",
  "SQL joins, visually",
  "Stoicism for everyday decisions",
  "Music theory you can hear",
  "Behavioral economics in practice",
] as const;

const CURRENT_YEAR = new Date().getFullYear();

/**
 * The hero affordance is a real input: whatever the learner types is carried
 * through to the chat (across the sign-in detour when logged out), so the
 * first message is already waiting when the Director opens.
 */
function HeroPromptForm({
  onSubmitPrompt,
}: {
  onSubmitPrompt: (prompt: string) => void;
}) {
  const [prompt, setPrompt] = useState("");

  return (
    <form
      aria-label="Start learning with a prompt"
      className="group border-border bg-card hover:border-foreground/20 focus-within:border-ring focus-within:ring-ring/15 flex items-center gap-3 rounded-xl border p-1 pl-3.5 text-left shadow-xs shadow-black/[0.03] transition-[border-color,box-shadow] duration-200 focus-within:ring-2"
      data-cue="navigate"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmitPrompt(prompt);
      }}
    >
      <Sparkles className="text-brand size-4 shrink-0" aria-hidden="true" />
      <input
        aria-label="What do you want to learn?"
        autoComplete="off"
        className="text-foreground placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-[13px] outline-none"
        enterKeyHint="go"
        maxLength={2000}
        onChange={(event) => {
          setPrompt(event.target.value);
        }}
        placeholder="What do you want to learn?"
        type="text"
        value={prompt}
      />
      <button
        className="bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-ring flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
        type="submit"
      >
        Start
        <ArrowRightIcon
          aria-hidden="true"
          className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
        />
      </button>
    </form>
  );
}

function HomeComponent() {
  const navigate = useNavigate();
  const { data: session } = authClient.useSession();
  const isSignedIn = session !== null && session !== undefined;

  function startWithPrompt(prompt: string): void {
    const trimmed = prompt.trim();
    if (trimmed !== "") {
      stagePendingLandingPrompt(trimmed);
    }
    if (!isSignedIn) {
      void navigate({
        search: { redirect: "/chat" },
        to: "/login",
      });
      return;
    }
    void navigate({ to: "/chat" });
  }

  return (
    <div className="bg-background text-foreground">
      {/* Hero */}
      <section className="relative -mt-14 flex min-h-svh flex-col items-center justify-center overflow-hidden px-6 py-28">
        <LandingBackground />

        <div className="relative z-10 flex w-full max-w-3xl flex-col items-center text-center">
          <Reveal enter className="mb-5">
            <span className="border-border bg-card/80 text-muted-foreground inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium tracking-wide shadow-xs backdrop-blur-sm">
              <Sparkles className="text-brand size-3" aria-hidden="true" />
              Your personal AI Director
            </span>
          </Reveal>
          <Reveal enter delayMs={80}>
            <h1 className="text-[clamp(2.75rem,7vw,5.25rem)] leading-[0.98] font-semibold tracking-[-0.045em] text-balance">
              Learn anything, <span className="text-brand">your way.</span>
            </h1>
          </Reveal>
          <Reveal enter delayMs={180} className="mt-6 max-w-xl">
            <p className="text-muted-foreground text-[15px] leading-7 text-balance">
              Curio creates courses on anything you want to learn - with guided
              teaching, exercises on the go, and progress that keeps track of
              itself.
            </p>
          </Reveal>

          <Reveal enter delayMs={280} className="mt-10 w-full max-w-lg">
            <HeroPromptForm onSubmitPrompt={startWithPrompt} />
          </Reveal>

          <Reveal
            enter
            delayMs={360}
            className="mt-4 flex flex-wrap items-center justify-center gap-2"
          >
            {QUICK_PROMPTS.map((quickPrompt) => (
              <button
                aria-label={`Start a course: ${quickPrompt}`}
                className="border-border bg-card/70 text-muted-foreground hover:border-foreground/20 hover:text-foreground focus-visible:ring-ring inline-flex cursor-pointer items-center rounded-full border px-3 py-1.5 text-[11.5px] font-medium transition-[color,border-color,background-color] duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
                data-cue="navigate"
                key={quickPrompt}
                onClick={() => {
                  startWithPrompt(quickPrompt);
                }}
                type="button"
              >
                {quickPrompt}
              </button>
            ))}
          </Reveal>

          <Reveal enter delayMs={440} className="mt-6">
            <Link
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1 rounded-sm text-[12px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
              data-cue="navigate"
              to="/courses"
            >
              Track your progress
              <ArrowUpRightIcon aria-hidden="true" className="size-3" />
            </Link>
          </Reveal>
        </div>
      </section>

      {/* How it works */}
      <section className="border-y" id="how-it-works">
        <div className="mx-auto max-w-5xl px-6 py-20 sm:py-24">
          <div className="grid gap-10 md:grid-cols-[240px_minmax(0,1fr)] md:gap-16">
            <Reveal>
              <h2 className="text-[26px] leading-[1.15] font-semibold tracking-[-0.03em] text-balance sm:text-[28px]">
                From a prompt to a plan.
              </h2>
              <p className="text-muted-foreground mt-4 max-w-[220px] text-[13px] leading-6">
                No syllabus to design. No blank page. Just tell Curio what you
                want to understand.
              </p>
            </Reveal>

            <div className="grid gap-8 sm:grid-cols-3">
              {STEPS.map((step, index) => (
                <Reveal
                  className="border-border/80 border-t pt-5"
                  key={step.title}
                >
                  <span className="text-muted-foreground/70 font-mono text-[11px] tracking-[0.14em] tabular-nums">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className="mt-5 text-sm font-medium tracking-[-0.01em]">
                    {step.title}
                  </h3>
                  <p className="text-muted-foreground mt-2 text-[13px] leading-6">
                    {step.description}
                  </p>
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Editorial statement */}
      <section className="mx-auto max-w-4xl px-6 py-24 sm:py-28">
        <Reveal>
          <p className="text-[26px] leading-[1.45] font-medium tracking-[-0.025em] text-balance sm:text-[32px]">
            You choose what to learn and how; Curio does the rest - guided
            teaching, exercises that meet you where you are, and recaps that
            greet you when you come back.
          </p>
          <p className="text-muted-foreground mt-6 max-w-xl text-[13px] leading-6">
            The Director keeps the thread: what you have covered, what is still
            shaky, and what to try next. You get a course that feels built for
            the moment, not a generic track with your name on it.
          </p>
        </Reveal>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-5xl px-6 pb-24">
        <Reveal>
          <h2 className="mb-10 text-[26px] leading-[1.15] font-semibold tracking-[-0.03em] text-balance sm:text-[28px]">
            Built around how you learn.
          </h2>
        </Reveal>

        <div className="grid gap-x-12 sm:grid-cols-2">
          {FEATURES.map(({ icon: FeatureIcon, title, description }) => (
            <Reveal className="border-border/80 border-t py-6" key={title}>
              <div className="group hover:bg-muted/25 -mx-3 rounded-lg px-3 py-2 transition-colors duration-200">
                <div className="flex items-center gap-3">
                  <span className="border-border bg-card text-foreground flex size-8 shrink-0 items-center justify-center rounded-lg border">
                    <FeatureIcon aria-hidden="true" className="size-4" />
                  </span>
                  <h3 className="text-sm font-medium tracking-[-0.01em]">
                    {title}
                  </h3>
                </div>
                <p className="text-muted-foreground mt-3 text-[13px] leading-6">
                  {description}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Course shelf */}
      <section className="border-y">
        <div className="mx-auto max-w-5xl px-6 py-20 sm:py-24">
          <Reveal className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <h2 className="text-[26px] leading-[1.15] font-semibold tracking-[-0.03em] text-balance sm:text-[28px]">
              Start with a question. Leave with a course.
            </h2>
            <Link
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex shrink-0 items-center gap-1 rounded-sm text-[12px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
              data-cue="navigate"
              to="/chat"
            >
              Ask for your own
              <ArrowUpRightIcon aria-hidden="true" className="size-3" />
            </Link>
          </Reveal>

          <div className="mt-10 grid gap-x-12 sm:grid-cols-2">
            {EXAMPLE_COURSES.map((course, index) => (
              <Reveal className="border-border/80 border-t" key={course}>
                <button
                  aria-label={`Start a course: ${course}`}
                  className="group hover:bg-muted/25 focus-visible:ring-ring -mx-3 flex w-[calc(100%+1.5rem)] cursor-pointer items-center gap-4 rounded-lg px-3 py-4 text-left transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none"
                  data-cue="navigate"
                  onClick={() => {
                    startWithPrompt(course);
                  }}
                  type="button"
                >
                  <span className="text-muted-foreground/70 font-mono text-[11px] tracking-[0.14em] tabular-nums">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="flex-1 text-[14px] font-medium tracking-[-0.01em]">
                    {course}
                  </span>
                  <ArrowUpRightIcon
                    aria-hidden="true"
                    className="text-muted-foreground/50 group-hover:text-foreground size-3.5 shrink-0 transition-[color,transform] duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  />
                </button>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="relative overflow-hidden px-6 py-28 sm:py-36">
        <LandingBackground variant="cta" />
        <Reveal className="relative z-10 mx-auto max-w-2xl text-center">
          <h2 className="text-[32px] leading-[1.12] font-semibold tracking-[-0.035em] text-balance sm:text-[40px]">
            Your next skill is one prompt away.
          </h2>
          <p className="text-muted-foreground mx-auto mt-5 max-w-md text-[13px] leading-6 text-balance">
            Create a course, work through guided lessons, and earn badges worth
            sharing. Curio keeps the streak alive while life does its thing.
          </p>
          <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              className="bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-ring focus-visible:ring-offset-background inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[13px] font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
              data-cue="navigate"
              to="/chat"
            >
              {isSignedIn ? "Open the Director" : "Create your first course"}
              <ArrowRightIcon aria-hidden="true" className="size-3.5" />
            </Link>
            {isSignedIn ? (
              <Link
                className="border-border bg-card hover:bg-muted/60 focus-visible:ring-ring focus-visible:ring-offset-background inline-flex h-9 items-center rounded-lg border px-4 text-[13px] font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                data-cue="navigate"
                to="/courses"
              >
                See your courses
              </Link>
            ) : (
              <Link
                className="border-border bg-card hover:bg-muted/60 focus-visible:ring-ring focus-visible:ring-offset-background inline-flex h-9 items-center rounded-lg border px-4 text-[13px] font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                data-cue="navigate"
                search={{ redirect: "/chat" }}
                to="/login"
              >
                Sign in
              </Link>
            )}
          </div>
          <p className="text-muted-foreground mt-16 text-[11px]">
            © {CURRENT_YEAR} Curio
          </p>
        </Reveal>
      </section>
    </div>
  );
}

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: LANDING_TITLE },
      { name: "description", content: LANDING_DESCRIPTION },
      { property: "og:title", content: LANDING_TITLE },
      { property: "og:description", content: LANDING_DESCRIPTION },
      { property: "og:site_name", content: "Curio" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HomeComponent,
});
