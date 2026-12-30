import { Button } from "@curio/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@curio/ui/components/dropdown-menu";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { MenuIcon, SearchIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { authClient } from "@/lib/auth-client";
import { playInteractionCue } from "@/utils/sound";
import { useTRPC } from "@/utils/trpc";

import { CommandPalette } from "./command-palette";
import { ThemeToggle } from "./theme-toggle";
import UserMenu from "./user-menu";

interface DockPillStyle extends CSSProperties {
  readonly "--dock-pill-left": string;
  readonly "--dock-pill-width": string;
}

const NAV_LINKS = [
  { match: (pathname: string) => pathname === "/", label: "Home", to: "/" },
  {
    match: (pathname: string) =>
      pathname === "/chat" || pathname.startsWith("/chat/"),
    label: "Director",
    to: "/chat",
  },
  {
    match: (pathname: string) =>
      pathname === "/courses" || pathname.startsWith("/courses/"),
    label: "Courses",
    to: "/courses",
  },
  {
    match: (pathname: string) =>
      pathname === "/settings" || pathname.startsWith("/settings/"),
    label: "Settings",
    to: "/settings",
  },
] as const;

function DesktopDock({ onOpenCommand }: { onOpenCommand: () => void }) {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  const activeIndex = NAV_LINKS.findIndex((navLink) => navLink.match(pathname));
  const queryClient = useQueryClient();
  const trpc = useTRPC();
  const { data: session } = authClient.useSession();

  async function prefetchForPath(to: string) {
    if (session === null || session === undefined) {
      return;
    }

    try {
      if (to === "/chat") {
        await queryClient.query(trpc.chats.list.queryOptions());

        return;
      }

      if (to === "/courses") {
        await queryClient.query(trpc.courses.list.queryOptions());
        await queryClient.query(trpc.courses.listBadges.queryOptions());
      }
    } catch (error) {
      console.warn("Route prefetch failed", error);
    }
  }

  const containerRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLAnchorElement | null>>({});

  const [activePill, setActivePill] = useState<{
    readonly left: number;
    readonly width: number;
  } | null>(null);

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const [hoveredPill, setHoveredPill] = useState<{
    readonly left: number;
    readonly width: number;
  } | null>(null);

  function updateHoveredIndex(index: number | null) {
    setHoveredIndex(index);

    if (index === null) {
      return;
    }

    const hoveredItem = itemRefs.current[String(index)];

    if (hoveredItem !== null && hoveredItem !== undefined) {
      setHoveredPill({
        left: hoveredItem.offsetLeft,
        width: hoveredItem.offsetWidth,
      });
    }
  }

  useLayoutEffect(() => {
    function measureActivePill() {
      const container = containerRef.current;

      if (container === null) {
        return;
      }

      const activeItem = itemRefs.current[String(activeIndex)];

      if (activeItem === null || activeItem === undefined) {
        setActivePill(null);

        return;
      }

      setActivePill({
        left: activeItem.offsetLeft,
        width: activeItem.offsetWidth,
      });
    }

    measureActivePill();

    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measureActivePill);

    if (resizeObserver !== null) {
      for (const item of Object.values(itemRefs.current)) {
        if (item !== null) {
          resizeObserver.observe(item);
        }
      }

      if (containerRef.current !== null) {
        resizeObserver.observe(containerRef.current);
      }
    }

    let cancelled = false;

    async function measureAfterFonts() {
      await document.fonts.ready;

      if (!cancelled) {
        measureActivePill();
      }
    }

    if (document.fonts !== undefined) {
      void measureAfterFonts();
    }

    const fitTimer = window.setTimeout(measureActivePill, 300);

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      window.clearTimeout(fitTimer);
    };
  }, [activeIndex]);

  useLayoutEffect(() => {
    const hoveredItem =
      hoveredIndex === null || hoveredIndex === activeIndex
        ? null
        : itemRefs.current[String(hoveredIndex)];

    let resizeObserver: ResizeObserver | undefined;

    if (hoveredItem !== null && hoveredItem !== undefined) {
      const measureHoveredPill = () => {
        setHoveredPill({
          left: hoveredItem.offsetLeft,
          width: hoveredItem.offsetWidth,
        });
      };

      measureHoveredPill();
      resizeObserver = new ResizeObserver(measureHoveredPill);
      resizeObserver.observe(hoveredItem);
    }

    return () => {
      resizeObserver?.disconnect();
    };
  }, [activeIndex, hoveredIndex]);

  const showHoverPill =
    hoveredIndex !== null &&
    hoveredIndex !== activeIndex &&
    hoveredPill !== null;

  const hoveredPillStyle: DockPillStyle | undefined =
    hoveredPill === null
      ? undefined
      : {
          "--dock-pill-left": `${hoveredPill.left}px`,
          "--dock-pill-width": `${hoveredPill.width}px`,
        };

  const activePillStyle: DockPillStyle | undefined =
    activePill === null
      ? undefined
      : {
          "--dock-pill-left": `${activePill.left}px`,
          "--dock-pill-width": `${activePill.width}px`,
        };

  return (
    <nav
      className="border-border bg-card/85 pointer-events-auto relative hidden items-center rounded-full border p-1 shadow-xs shadow-black/[0.03] backdrop-blur-xl sm:flex"
      onPointerLeave={() => {
        updateHoveredIndex(null);
      }}
      ref={containerRef}
    >
      {hoveredPill === null ? null : (
        <span
          aria-hidden="true"
          className={`dock-pill bg-foreground/[0.06] absolute top-1 bottom-1 rounded-full transition duration-200 ease-out ${
            showHoverPill ? "scale-100 opacity-100" : "scale-90 opacity-0"
          }`}
          style={hoveredPillStyle}
        />
      )}
      {activePill === null ? null : (
        <span
          aria-hidden="true"
          className="dock-pill bg-primary absolute top-1 bottom-1 rounded-full shadow-xs transition duration-300 ease-out"
          style={activePillStyle}
        />
      )}
      {NAV_LINKS.map((navLink, navLinkIndex) => {
        const isActive = navLinkIndex === activeIndex;

        return (
          <Link
            aria-current={isActive ? "page" : undefined}
            className={
              isActive
                ? "text-primary-foreground focus-visible:ring-ring relative z-10 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2"
                : "text-muted-foreground hover:text-foreground focus-visible:ring-ring relative z-10 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2"
            }
            data-cue="navigate"
            key={navLink.to}
            onFocus={() => {
              void prefetchForPath(navLink.to);
            }}
            onMouseEnter={() => {
              updateHoveredIndex(navLinkIndex);
              void prefetchForPath(navLink.to);
            }}
            preload="intent"
            ref={(anchor) => {
              itemRefs.current[String(navLinkIndex)] = anchor;
            }}
            to={navLink.to}
          >
            {navLink.label}
          </Link>
        );
      })}
      <div aria-hidden="true" className="bg-border/80 mx-1 h-5 w-px" />
      <div className="flex items-center gap-1 px-1">
        <Button
          aria-label="Search commands"
          onClick={onOpenCommand}
          rounding="circle"
          size="icon"
          variant="ghost"
        >
          <SearchIcon />
        </Button>
        <ThemeToggle />
        <UserMenu />
      </div>
    </nav>
  );
}

function MobileDock({
  onMenuOpenChange,
  onOpenCommand,
}: {
  onMenuOpenChange: (open: boolean) => void;
  onOpenCommand: () => void;
}) {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  const activeIndex = NAV_LINKS.findIndex((navLink) => navLink.match(pathname));

  return (
    <nav className="border-border bg-card/85 pointer-events-auto flex w-28 items-center gap-1 rounded-full border p-1 shadow-xs shadow-black/[0.03] backdrop-blur-xl sm:hidden">
      <DropdownMenu
        onOpenChange={(open) => {
          onMenuOpenChange(open);

          if (open) {
            playInteractionCue("toggle", { emphasis: "subtle" });
          }
        }}
      >
        <DropdownMenuTrigger
          render={
            <Button
              aria-label="Open navigation menu"
              rounding="circle"
              size="icon"
              variant="ghost"
            />
          }
        >
          <MenuIcon aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          alignOffset={-4}
          className="w-28 min-w-28"
        >
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={onOpenCommand}>
              <SearchIcon className="size-3.5" />
              Search
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            {NAV_LINKS.map((navLink, navLinkIndex) => {
              const isActive = navLinkIndex === activeIndex;

              return (
                <DropdownMenuItem
                  key={navLink.to}
                  render={
                    <Link
                      aria-current={isActive ? "page" : undefined}
                      data-cue="navigate"
                      to={navLink.to}
                    />
                  }
                >
                  {navLink.label}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="flex items-center gap-1">
        <ThemeToggle />
        <UserMenu compact />
      </div>
    </nav>
  );
}

/**
 * Floating nav dock: a glassy pill fixed to the top of the viewport. On
 * sm+ screens the highlighted "button" is one absolutely-positioned pill
 * that glides to whichever link the current route selects. Below sm the
 * dock collapses to a hamburger menu so four labels + controls stop
 * fighting for a ~320px viewport.
 */
export default function Header() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [hiddenPathname, setHiddenPathname] = useState<string | null>(null);

  const [revealedChatPathname, setRevealedChatPathname] = useState<
    string | null
  >(null);

  const headerRef = useRef<HTMLElement | null>(null);

  const isDirectorChat =
    pathname === "/chat" || pathname.startsWith("/chat/");

  const isChatHeaderRevealed = revealedChatPathname === pathname;
  const isHeaderHidden = hiddenPathname === pathname;

  useEffect(() => {
    const previousPositions = new WeakMap<EventTarget, number>();

    function handleScroll(event: Event) {
      if (isDirectorChat) {
        return;
      }

      const source =
        event.target instanceof Document ||
        event.target instanceof HTMLElement
          ? event.target
          : document;

      const currentPosition =
        source instanceof Document
          ? (source.scrollingElement?.scrollTop ?? window.scrollY)
          : source.scrollTop;

      const previousPosition = previousPositions.get(source);
      previousPositions.set(source, currentPosition);

      if (
        headerRef.current?.contains(document.activeElement) === true ||
        isMobileMenuOpen ||
        isCommandOpen
      ) {
        setHiddenPathname(null);

        return;
      }

      if (currentPosition <= 24) {
        setHiddenPathname(null);

        return;
      }

      if (previousPosition === undefined) {
        return;
      }

      const scrollDelta = currentPosition - previousPosition;

      if (scrollDelta > 4) {
        setHiddenPathname(pathname);
      } else if (scrollDelta < -4) {
        setHiddenPathname(null);
      }
    }

    // oxlint-disable-next-line github/prefer-observers -- the dock hides on scroll direction deltas, which IntersectionObserver does not expose
    document.addEventListener("scroll", handleScroll, {
      capture: true,
    });

    function handlePointerMove(event: PointerEvent) {
      if (!isDirectorChat || event.pointerType !== "mouse") {
        return;
      }

      if (
        event.clientY <= 24 ||
        headerRef.current?.contains(document.activeElement) === true ||
        isMobileMenuOpen ||
        isCommandOpen
      ) {
        setRevealedChatPathname(pathname);
      } else if (event.clientY > 96) {
        setRevealedChatPathname(null);
      }
    }

    function handlePointerDown(event: PointerEvent) {
      if (isDirectorChat && event.clientY <= 48) {
        setRevealedChatPathname(pathname);
      }
    }

    document.addEventListener("pointermove", handlePointerMove );
    document.addEventListener("pointerdown", handlePointerDown );

    return () => {
      document.removeEventListener("scroll", handleScroll, true);
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isCommandOpen, isDirectorChat, isMobileMenuOpen, pathname]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        playInteractionCue("toggle", { emphasis: "subtle" });
        setIsCommandOpen((currentlyOpen) => !currentlyOpen);
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () =>{  window.removeEventListener("keydown", handleKeyDown); };
  }, []);

  return (
    <header
      className={`pointer-events-none fixed inset-x-0 top-2.5 z-50 flex justify-center px-3 transition-transform duration-300 ease-out motion-reduce:transition-none ${
        (isDirectorChat
          ? !isChatHeaderRevealed && !isMobileMenuOpen && !isCommandOpen
          : isHeaderHidden)
          ? "-translate-y-[calc(100%+1rem)]"
          : "translate-y-0"
      }`}
      onFocusCapture={() => {
        setHiddenPathname(null);
        setRevealedChatPathname(pathname);
      }}
      ref={headerRef}
    >
      <DesktopDock
        onOpenCommand={() => {
          setIsCommandOpen(true);
        }}
      />
      <MobileDock
        onMenuOpenChange={setIsMobileMenuOpen}
        onOpenCommand={() => {
          setIsCommandOpen(true);
        }}
      />
      <CommandPalette onOpenChange={setIsCommandOpen} open={isCommandOpen} />
    </header>
  );
}
