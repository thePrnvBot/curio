import type { ReactNode } from "react";

import type { PaletteGroup } from "@/utils/command-palette";

export interface PaletteItem {
  readonly group: PaletteGroup;
  readonly hint?: string;
  readonly id: string;
  readonly icon: ReactNode;
  readonly keywords?: string;
  readonly label: string;
  readonly prefetch?: () => void;
  readonly run: () => void;
}

export type IndexedPaletteItem = PaletteItem & { readonly index: number };

export interface PaletteBuildContext {
  chats: readonly { readonly id: string; readonly title: string }[];
  courses: readonly {
    readonly completedLessonCount: number;
    readonly id: string;
    readonly lessonCount: number;
    readonly status: string;
    readonly title: string;
  }[];
  prefetchChat: (chatId: string) => void;
  prefetchCourse: (courseId: string) => void;
  prefetchPage: (to: string) => void;
  pathname: string;
  requestDeleteChat: (chatId: string) => void;
  setTheme: (theme: "dark" | "light") => void;
  streamingChats: readonly { readonly chatId: string }[];
  navigate: (options: { to: string }) => void;
  navigateToChat: (chatId: string) => void;
  navigateToCourse: (courseId: string) => void;
  resolvedTheme: string | undefined;
}
