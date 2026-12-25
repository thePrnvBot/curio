import { useTheme } from "next-themes";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { ReactElement } from "react";

import { ANATOMY_ISO_CSS, ANATOMY_KIT_SCRIPT } from "./anatomy-kit-assets";

/** Message type the parent posts into the sandboxed frame to change pose. */
export const FIGURE_POSE_MESSAGE_TYPE = "curio-figure-pose";

export type GuidedFigureTheme = "dark" | "light";

const FIGURE_FRAME_CSS = `
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:var(--anatomy-page)}
body{color:var(--anatomy-text);font:14px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;overflow:hidden}
.curio-figure-stage{display:flex;align-items:center;justify-content:center;width:100%;height:100%;padding:18px}
.curio-figure-stage>div{display:flex;align-items:center;justify-content:center;width:100%;height:100%;min-width:0;min-height:0}
.curio-figure-stage svg{display:block;width:100%;height:100%;max-width:100%;max-height:100%}
`;

/**
 * Runs inside the sandboxed frame after the Anatomy kit and before the figure
 * fragment. The fragment defines `window.curioFigure = { setPose(pose) }`; this
 * bridge forwards the parent's pose messages to it and remembers the latest
 * pose if a message lands before the figure has registered itself.
 */
const FIGURE_POSE_BRIDGE = `(function () {
  var pendingPose = null;
  function applyPose(pose) {
    if (window.curioFigure && typeof window.curioFigure.setPose === "function") {
      try {
        window.curioFigure.setPose(pose);
        pendingPose = null;
      } catch (error) {
        console.error("curioFigure.setPose failed", error);
      }
    } else {
      pendingPose = pose;
    }
  }
  window.addEventListener("message", function (event) {
    var data = event.data;
    if (!data || data.type !== "${FIGURE_POSE_MESSAGE_TYPE}") return;
    applyPose(data.pose);
  });
  window.addEventListener("load", function () {
    if (pendingPose !== null) applyPose(pendingPose);
  });
  window.curioFigureBridge = { applyPose: applyPose };
})();`;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Keeps inline script source from terminating its own `<script>` element. The
 * kit ships pageHtml(), whose template string mentions `</script>`. */
function escapeInlineScript(source: string): string {
  return source.replaceAll(/<\/(?<closing>script)/giu, "<\\/$<closing>");
}

/**
 * Wraps one authored figure fragment in the sandboxed document Curio runs:
 * the Anatomy kit and stylesheet, the theme class, and the pose bridge. The
 * figure fragment stays responsible for its own SVG, scoped styles and the
 * single script that defines `window.curioFigure.setPose`.
 */
export function buildGuidedFigureDocument(options: {
  readonly html: string;
  readonly theme: GuidedFigureTheme;
  readonly title?: string | undefined;
}): string {
  const title = escapeHtml(options.title ?? "Guided explanation figure");
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${title}</title>`,
    `<style>${ANATOMY_ISO_CSS}${FIGURE_FRAME_CSS}</style>`,
    `<script>${escapeInlineScript(ANATOMY_KIT_SCRIPT)}</script>`,
    `<script>${escapeInlineScript(FIGURE_POSE_BRIDGE)}</script>`,
    "</head>",
    `<body class="iso" data-theme="${options.theme}">`,
    `<main class="curio-figure-stage">${options.html}</main>`,
    "</body>",
    "</html>",
  ].join("\n");
}

/** The message posted into the figure frame for one step's pose. */
export function guidedFigurePoseMessage(pose: string): {
  readonly pose: string;
  readonly type: typeof FIGURE_POSE_MESSAGE_TYPE;
} {
  return { pose, type: FIGURE_POSE_MESSAGE_TYPE };
}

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
}): ReactElement {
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

  const sendPose = useCallback((): void => {
    const frameWindow = frameRef.current?.contentWindow;
    if (frameWindow === null || frameWindow === undefined) {
      return;
    }
    if (props.pose === undefined) {
      return;
    }
    frameWindow.postMessage(guidedFigurePoseMessage(props.pose), "*");
  }, [props.pose]);

  // Pose changes while the frame is already mounted are forwarded straight to
  // the figure. `onLoad` covers the initial document and theme reloads.
  useEffect(() => {
    sendPose();
  }, [sendPose]);

  return (
    <div className="flex flex-1 items-center justify-center">
      <iframe
        className="bg-background h-[min(62vh,520px)] min-h-[320px] w-full rounded-xl border"
        onLoad={sendPose}
        ref={frameRef}
        sandbox="allow-scripts"
        srcDoc={frameDocument}
        title={props.title ?? "Explanation figure"}
      />
    </div>
  );
}
