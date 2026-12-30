import { useMemo, useState } from "react";
import type { ReactNode } from "react";

import { ChatSidebarLayoutContext } from "./chat-sidebar-layout";

export function ChatSidebarLayoutProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [isLeftCollapsed, setIsLeftCollapsed] = useState(false);
  const [isRightCollapsed, setIsRightCollapsed] = useState(false);

  const value = useMemo(
    () => ({
      isLeftCollapsed,
      isRightCollapsed,
      toggleLeft: () => {
        setIsLeftCollapsed((previous) => !previous);
      },
      toggleRight: () => {
        setIsRightCollapsed((previous) => !previous);
      },
    }),
    [isLeftCollapsed, isRightCollapsed]
  );

  return (
    <ChatSidebarLayoutContext.Provider value={value}>
      {children}
    </ChatSidebarLayoutContext.Provider>
  );
}
