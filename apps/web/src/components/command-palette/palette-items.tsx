import {
  BookOpenIcon,
  MessageSquareIcon,
  MoonStarIcon,
  PlusIcon,
  SettingsIcon,
  SquareIcon,
  SunIcon,
  Trash2Icon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";

import { requestNewChat } from "@/utils/chat-runtime";
import { currentChatId } from "@/utils/command-palette";
import { readVoicePreferences } from "@/utils/voice/voice-manager";

import { stopStreamingChat, toggleNarration } from "./palette-actions";
import type { PaletteBuildContext, PaletteItem } from "./palette-types";

const PAGE_LINKS = [
  { icon: MessageSquareIcon, label: "Director", to: "/chat" },
  { icon: BookOpenIcon, label: "Courses", to: "/courses" },
  { icon: SettingsIcon, label: "Settings", to: "/settings" },
] as const;

function isCurrentPage(to: string, pathname: string) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

function buildPageItems(context: PaletteBuildContext) {
  const items: PaletteItem[] = [];

  for (const page of PAGE_LINKS) {
    if (isCurrentPage(page.to, context.pathname)) {
      continue;
    }

    const PageIcon = page.icon;
    items.push({
      group: "Pages",
      icon: <PageIcon />,
      id: `page-${page.to}`,
      label: page.label,
      prefetch: () => {
        context.prefetchPage(page.to);
      },
      run: () => {
        context.navigate({ to: page.to });
      },
    });
  }

  return items;
}

function buildActionItems(context: PaletteBuildContext) {
  const nextTheme = context.resolvedTheme === "dark" ? "light" : "dark";
  const ThemeIcon = nextTheme === "dark" ? MoonStarIcon : SunIcon;

  const items: PaletteItem[] = [
    {
      group: "Actions",
      icon: <ThemeIcon />,
      id: "action-theme",
      keywords: "dark light appearance color scheme",
      label: `Switch to ${nextTheme} theme`,
      run: () => {
        context.setTheme(nextTheme);
      },
    },
    {
      group: "Actions",
      icon: <PlusIcon />,
      id: "action-new-chat",
      keywords: "new conversation start",
      label: "New chat",
      run: () => {
        if (context.pathname === "/chat") {
          requestNewChat();

          return;
        }

        context.navigate({ to: "/chat" });
      },
    },
  ];

  if (context.streamingChats.length > 0) {
    const runningCount = context.streamingChats.length;
    items.push({
      group: "Actions",
      hint: runningCount === 1 ? "1 running" : `${runningCount} running`,
      icon: <SquareIcon />,
      id: "action-stop-generating",
      keywords: "stop abort cancel generating",
      label: "Stop generating",
      run: () => {
        for (const chat of context.streamingChats) {
          stopStreamingChat(chat.chatId);
        }
      },
    });
  }

  const narrationEnabled = readVoicePreferences().enabled;
  const NarrationIcon = narrationEnabled ? VolumeXIcon : Volume2Icon;
  items.push({
    group: "Actions",
    icon: <NarrationIcon />,
    id: "action-toggle-narration",
    keywords: "voice speech read aloud narration sound",
    label: narrationEnabled ? "Turn narration off" : "Turn narration on",
    run: () => {
      toggleNarration();
    },
  });

  const viewedChatId = currentChatId(context.pathname);

  if (viewedChatId !== null) {
    items.push({
      group: "Actions",
      icon: <Trash2Icon />,
      id: "action-delete-chat",
      keywords: "remove conversation delete",
      label: "Delete this chat",
      run: () => {
        context.requestDeleteChat(viewedChatId);
      },
    });
  }

  return items;
}

function buildChatItems(context: PaletteBuildContext) {
  return context.chats.slice(0, 24).map((chat) => ({
    group: "Chats" as const,
    icon: <MessageSquareIcon />,
    id: `chat-${chat.id}`,
    label: chat.title,
    prefetch: () => {
      context.prefetchChat(chat.id);
    },
    run: () => {
      context.navigateToChat(chat.id);
    },
  }));
}

function coursePercent(course: {
  completedLessonCount: number;
  lessonCount: number;
}) {
  if (course.lessonCount === 0) {
    return 0;
  }

  return Math.min(
    Math.round((course.completedLessonCount / course.lessonCount) * 100),
    100
  );
}

function buildCourseItems(context: PaletteBuildContext) {
  return context.courses.slice(0, 16).map((course) => {
    const percent = coursePercent(course);

    return {
      group: "Courses" as const,
      hint: `${percent}%`,
      icon: <BookOpenIcon />,
      id: `course-${course.id}`,
      keywords: `${course.status} ${percent}%`,
      label: course.title,
      prefetch: () => {
        context.prefetchCourse(course.id);
      },
      run: () => {
        context.navigateToCourse(course.id);
      },
    };
  });
}

export function buildPaletteItems(context: PaletteBuildContext) {
  return [
    ...buildPageItems(context),
    ...buildActionItems(context),
    ...buildChatItems(context),
    ...buildCourseItems(context),
  ];
}
