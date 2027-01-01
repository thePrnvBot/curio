import { useTheme } from "next-themes";
import { useCallback, useEffect, useMemo, useRef } from "react";

import {
  buildGuidedFigureDocument,
  guidedFigurePoseMessage,
} from "./guided-figure-document";
import type { GuidedFigureTheme } from "./guided-figure-document";

/**
 * One shared Anatomy figure mounted inside a sandboxed frame. The player keeps
 * this stage mounted across consecutive figure steps and only changes `pose`,
 * which is forwarded to the frame so the figure eases between poses in sync
 * with the narration instead of remounting.
 */
export function GuidedFigureStage(props: {
  readonly html: string;
  readonly pose: string | undefined;
  readonly title?: string | undefined;
}) {
  const { resolvedTheme } = useTheme();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const theme: GuidedFigureTheme = resolvedTheme === "light" ? "light" : "dark";

  const frameDocument = useMemo(
    () =>
      buildGuidedFigureDocument({
        html: props.html,
        theme,
        title: props.title,
      }),
    [props.html, props.title, theme]
  );

  const sendPose = useCallback(() => {
    const frameWindow = frameRef.current?.contentWindow;

    if (frameWindow === null || frameWindow === undefined) {
      return;
    }

    if (props.pose === undefined) {
      return;
    }

    frameWindow.postMessage(guidedFigurePoseMessage(props.pose), "*");
  }, [props.pose]);

  useEffect(() => {
    sendPose();
  }, [sendPose]);

  return (
    <div className="flex flex-1 items-center justify-center">
      <iframe
        className="bg-background h-[min(62vh,520px)] min-h-[260px] w-full rounded-xl border sm:min-h-[320px]"
        onLoad={sendPose}
        ref={frameRef}
        sandbox="allow-scripts"
        srcDoc={frameDocument}
        title={props.title ?? "Explanation figure"}
      />
    </div>
  );
}
