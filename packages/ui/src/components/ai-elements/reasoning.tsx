"use client";

import {
  Collapsible,
  CollapsibleTrigger,
} from "@curio/ui/components/collapsible";
import { cn } from "cn";
import { BrainIcon, ChevronDownIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Shimmer } from "./shimmer";

interface ReasoningContextValue {
  isStreaming: boolean;
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  duration: number | undefined;
}

const ReasoningContext = createContext<ReasoningContextValue | null>(null);

export const useReasoning = () => {
  const context = useContext(ReasoningContext);

  if (!context) {
    throw new Error("Reasoning components must be used within Reasoning");
  }

  return context;
};

export type ReasoningProps = ComponentProps<typeof Collapsible> & {
  isStreaming?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  duration?: number;
};

const AUTO_CLOSE_DELAY = 1000;
const MS_IN_S = 1000;

function useControlledOpenState({
  defaultOpen,
  open,
  onOpenChange,
}: {
  defaultOpen: boolean;
  open: boolean | undefined;
  onOpenChange: ((open: boolean) => void) | undefined;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isControlled = open !== undefined;
  const value = isControlled ? open : internalOpen;

  const setValue = useCallback(
    (nextValue: boolean) => {
      if (!isControlled) {
        setInternalOpen(nextValue);
      }

      onOpenChange?.(nextValue);
    },
    [isControlled, onOpenChange]
  );

  return [value, setValue] as const;
}

export const Reasoning = memo(
  ({
    className,
    isStreaming = false,
    open,
    defaultOpen,
    onOpenChange,
    duration: durationProp,
    children,
    ...props
  }: ReasoningProps) => {
    const resolvedDefaultOpen = defaultOpen ?? isStreaming;
    const isExplicitlyClosed = defaultOpen === false;

    const [isOpen, setIsOpen] = useControlledOpenState({
      defaultOpen: resolvedDefaultOpen,
      onOpenChange,
      open,
    });

    const [duration, setDuration] = useState<number | undefined>(durationProp);
    const [syncedDurationProp, setSyncedDurationProp] = useState(durationProp);

    if (durationProp !== syncedDurationProp) {
      setSyncedDurationProp(durationProp);

      if (durationProp !== undefined) {
        setDuration(durationProp);
      }
    }

    const hasEverStreamedRef = useRef(isStreaming);
    const [hasAutoClosed, setHasAutoClosed] = useState(false);
    const startTimeRef = useRef<number | null>(null);
    const accumulatedMsRef = useRef((durationProp ?? 0) * MS_IN_S);

    useEffect(() => {
      if (isStreaming) {
        hasEverStreamedRef.current = true;

        startTimeRef.current ??= Date.now();
      } else if (startTimeRef.current !== null) {
        accumulatedMsRef.current += Date.now() - startTimeRef.current;
        setDuration(Math.ceil(accumulatedMsRef.current / MS_IN_S));
        startTimeRef.current = null;
      }
    }, [isStreaming]);

    const [wasStreaming, setWasStreaming] = useState(isStreaming);

    if (wasStreaming !== isStreaming) {
      setWasStreaming(isStreaming);

      if (isStreaming && !isOpen && !isExplicitlyClosed) {
        setIsOpen(true);
      }
    }

    useEffect(() => {
      let timer: ReturnType<typeof setTimeout> | undefined;

      if (
        hasEverStreamedRef.current &&
        !isStreaming &&
        isOpen &&
        !hasAutoClosed
      ) {
        timer = setTimeout(() => {
          setIsOpen(false);
          setHasAutoClosed(true);
        }, AUTO_CLOSE_DELAY);
      }

      return () => {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      };
    }, [isStreaming, isOpen, setIsOpen, hasAutoClosed]);

    const handleOpenChange = useCallback(
      (newOpen: boolean) => {
        setIsOpen(newOpen);
      },
      [setIsOpen]
    );

    const contextValue = useMemo(
      () => ({ duration, isOpen, isStreaming, setIsOpen }),
      [duration, isOpen, isStreaming, setIsOpen]
    );

    return (
      <ReasoningContext.Provider value={contextValue}>
        <Collapsible
          className={cn("mb-1", className)}
          data-slot="reasoning"
          onOpenChange={handleOpenChange}
          open={isOpen}
          {...props}
        >
          {children}
        </Collapsible>
      </ReasoningContext.Provider>
    );
  }
);

export type ReasoningTriggerProps = ComponentProps<
  typeof CollapsibleTrigger
> & {
  getThinkingMessage?: (isStreaming: boolean, duration?: number) => ReactNode;
};

const defaultGetThinkingMessage = (isStreaming: boolean, duration?: number) => {
  if (isStreaming || duration === 0) {
    return (
      <Shimmer as="span" duration={1}>
        Thinking...
      </Shimmer>
    );
  }

  if (duration === undefined) {
    return <span>Thought for a few seconds</span>;
  }

  return (
    <span>
      Thought for {duration} {duration === 1 ? "second" : "seconds"}
    </span>
  );
};

export const ReasoningTrigger = memo(
  ({
    className,
    children,
    getThinkingMessage = defaultGetThinkingMessage,
    ...props
  }: ReasoningTriggerProps) => {
    const { isStreaming, isOpen, duration } = useReasoning();

    return (
      <CollapsibleTrigger
        className={cn("flex w-full items-center text-left", className)}
        data-slot="reasoning-trigger"
        type="button"
        variant="reasoning"
        {...props}
      >
        {children ?? (
          <>
            <BrainIcon className="size-4 shrink-0" />
            {getThinkingMessage(isStreaming, duration)}
            <ChevronDownIcon
              className={cn(
                "ml-auto size-4 shrink-0 transition-transform",
                isOpen ? "rotate-180" : "rotate-0"
              )}
            />
          </>
        )}
      </CollapsibleTrigger>
    );
  }
);

Reasoning.displayName = "Reasoning";

ReasoningTrigger.displayName = "ReasoningTrigger";
