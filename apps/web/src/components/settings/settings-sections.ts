import { BookOpenIcon, BotIcon, MonitorIcon } from "lucide-react";

export const SETTINGS_SECTIONS = [
  {
    href: "#appearance",
    icon: MonitorIcon,
    label: "Appearance",
  },
  {
    href: "#learning",
    icon: BookOpenIcon,
    label: "Learning",
  },
  {
    href: "#model",
    icon: BotIcon,
    label: "Model",
  },
] as const;
