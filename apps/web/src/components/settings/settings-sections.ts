import { BookOpenIcon, BotIcon, Volume2Icon } from "lucide-react";

export const SETTINGS_SECTIONS = [
  {
    href: "#sound",
    icon: Volume2Icon,
    label: "Sound",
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
