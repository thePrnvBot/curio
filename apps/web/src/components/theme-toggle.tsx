import { Button } from "@curio/ui/components/button";
import { MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";

import { playInteractionCue } from "@/utils/sound";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();

  const nextTheme = resolvedTheme === "dark" ? "light" : "dark";

  return (
    <Button
      aria-label={`Switch to ${nextTheme} theme`}
      className="rounded-full"
      onClick={() => {
        playInteractionCue("toggle", { emphasis: "subtle" });
        setTheme(nextTheme);
      }}
      size="icon"
      variant="ghost"
    >
      <SunIcon className="hidden dark:block" />
      <MoonIcon className="dark:hidden" />
    </Button>
  );
}
