"use client";

import {
  CircleCheckIcon,
  InfoIcon,
  LoaderCircleIcon,
  OctagonAlertIcon,
  TriangleAlertIcon,
} from "lucide-react";
import * as React from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

interface SonnerThemeStyle extends React.CSSProperties {
  readonly "--border-radius": string;
  readonly "--normal-bg": string;
  readonly "--normal-border": string;
  readonly "--normal-text": string;
}

const SONNER_THEME_STYLE: SonnerThemeStyle = {
  "--normal-bg": "var(--popover)",
  "--normal-text": "var(--popover-foreground)",
  "--normal-border": "var(--border)",
  "--border-radius": "var(--radius)",
};

const Toaster = ({ ...props }: ToasterProps) => (
  <Sonner
    theme="dark"
    className="group"
    icons={{
      success: <CircleCheckIcon aria-hidden="true" className="size-4" />,
      info: <InfoIcon aria-hidden="true" className="size-4" />,
      warning: <TriangleAlertIcon aria-hidden="true" className="size-4" />,
      error: <OctagonAlertIcon aria-hidden="true" className="size-4" />,
      loading: (
        <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
      ),
    }}
    style={SONNER_THEME_STYLE}
    toastOptions={{
      classNames: {
        description: "text-xs",
        title: "text-sm font-medium",
        toast: "cn-toast",
      },
    }}
    {...props}
  />
);

export { Toaster };
