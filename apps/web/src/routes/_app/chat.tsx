import { Outlet, createFileRoute } from "@tanstack/react-router";

import ChatSidebar from "@/components/chat-sidebar";
import { ChatSidebarLayoutProvider } from "@/components/chat-sidebar-layout-provider";

export const Route = createFileRoute("/_app/chat")({
  component: ChatLayout,
});

function ChatLayout() {
  return (
    <ChatSidebarLayoutProvider>
      <div className="flex min-h-0 flex-1">
        <ChatSidebar />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Outlet />
        </div>
      </div>
    </ChatSidebarLayoutProvider>
  );
}
