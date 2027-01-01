import { withCurioArtifactBaseline } from "@curio/api/domain/curio-baseline-style";
import { Option } from "effect";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { z } from "zod";

import { decodeArtifactHeight } from "@/utils/chat-schemas";

interface ArtifactFrameStyle extends CSSProperties {
  readonly "--frame-height": string;
}

const MIN_FRAME_HEIGHT_PX = 120;
const MAX_FRAME_HEIGHT_PX = 10_000;

const BODY_CLOSING_TAG = /<\/body>/giu;

const ARTIFACT_HEIGHT_PROBE_SCRIPT =
  "<script>(function(){var lastHeight=-1,post=function(){var height=document.body?document.body.scrollHeight:document.documentElement.scrollHeight;if(height!==lastHeight){lastHeight=height;parent.postMessage(JSON.stringify({type:'curio-artifact-height',height:height}),'*')}};window.addEventListener('load',post);window.addEventListener('resize',post);if(document.readyState!=='loading'){post()}if('ResizeObserver' in window){var observer=new ResizeObserver(post);observer.observe(document.documentElement);if(document.body){observer.observe(document.body)}}})();</script>";

function injectSandboxedHeightProbe(htmlContent: string) {
  let closingIndex = -1;

  for (const match of htmlContent.matchAll(BODY_CLOSING_TAG)) {
    closingIndex = match.index ?? closingIndex;
  }

  if (closingIndex === -1) {
    return htmlContent + ARTIFACT_HEIGHT_PROBE_SCRIPT;
  }

  return `${htmlContent.slice(0, closingIndex)}${ARTIFACT_HEIGHT_PROBE_SCRIPT}${htmlContent.slice(closingIndex)}`;
}

export function ArtifactHtmlFrame({
  htmlContent,
  title,
}: {
  htmlContent: string;
  title: Option.Option<string>;
}) {
  const htmlFrameRef = useRef<HTMLIFrameElement>(null);
  const { resolvedTheme } = useTheme();

  const [reportedFrameHeight, setReportedFrameHeight] =
    useState(MIN_FRAME_HEIGHT_PX);

  const [measuredContent, setMeasuredContent] = useState(htmlContent);

  useEffect(() => {
    function receiveArtifactMessage(windowMessage: MessageEvent) {
      if (windowMessage.source !== htmlFrameRef.current?.contentWindow) {
        return;
      }

      const parsedData = z.string().safeParse(windowMessage.data);

      if (!parsedData.success) {
        return;
      }

      try {
        const probeMessage: unknown = JSON.parse(parsedData.data);
        Option.match(decodeArtifactHeight(probeMessage), {
          onNone: () => null,
          onSome: (probeHeight) => {
            if (!Number.isFinite(probeHeight)) {
              return null;
            }

            setReportedFrameHeight(
              Math.min(
                Math.max(probeHeight, MIN_FRAME_HEIGHT_PX),
                MAX_FRAME_HEIGHT_PX
              )
            );

            return null;
          },
        });
      } catch (error) {
        console.warn("Ignoring malformed artifact height message", error);
      }
    }

    window.addEventListener("message", receiveArtifactMessage);

    return () => {
      window.removeEventListener("message", receiveArtifactMessage);
    };
  }, []);

  let frameHeight = reportedFrameHeight;

  if (measuredContent !== htmlContent) {
    setMeasuredContent(htmlContent);
    setReportedFrameHeight(MIN_FRAME_HEIGHT_PX);
    frameHeight = MIN_FRAME_HEIGHT_PX;
  }

  const artifactScheme =
    resolvedTheme === "dark" || resolvedTheme === "light"
      ? resolvedTheme
      : undefined;

  const framedContent = useMemo(
    () =>
      injectSandboxedHeightProbe(
        withCurioArtifactBaseline(htmlContent, artifactScheme)
      ),
    [artifactScheme, htmlContent]
  );

  const frameStyle: ArtifactFrameStyle = {
    "--frame-height": `${frameHeight}px`,
  };

  const frameTitle = Option.getOrElse(title, () => "").trim();

  return (
    <iframe
      className="artifact-frame-height bg-background border-border block w-full max-w-full rounded-xl border"
      ref={htmlFrameRef}
      sandbox="allow-scripts allow-forms"
      srcDoc={framedContent}
      style={frameStyle}
      title={frameTitle.length > 0 ? frameTitle : "Artifact preview"}
    />
  );
}
