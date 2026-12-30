"use client";

import { cn } from "cn";
import { memo } from "react";
import type { CSSProperties } from "react";

interface ShimmerStyle extends CSSProperties {
  readonly "--shimmer-duration": string;
}

export interface ShimmerProps {
  children: string;
  as?: "p" | "span" | "h1" | "h2" | "h3" | "h4";
  className?: string;
  /** Seconds for one pulse cycle. */
  duration?: number;
}

const ShimmerComponent = ({
  children,
  as: Tag = "p",
  className,
  duration = 2,
}: ShimmerProps) => {
  const shimmerStyle: ShimmerStyle = {
    "--shimmer-duration": `${duration}s`,
  };

  return (
    <Tag
      className={cn(
        "shimmer-animation inline-block animate-pulse text-inherit",
        className
      )}
      data-slot="shimmer"
      style={shimmerStyle}
    >
      {children}
    </Tag>
  );
};

export const Shimmer = memo(ShimmerComponent);
