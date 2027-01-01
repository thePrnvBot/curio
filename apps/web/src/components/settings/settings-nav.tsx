import { useEffect, useRef } from "react";

import { SETTINGS_SECTIONS } from "./settings-sections";

export function SettingsNav({
  activeSection,
  onSelect,
}: {
  activeSection: string;
  onSelect: (section: string) => void;
}) {
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const nav = navRef.current;

    if (nav === null || nav.scrollWidth <= nav.clientWidth) {
      return;
    }

    const activeLink = nav.querySelector<HTMLAnchorElement>(
      `a[href="#${activeSection}"]`
    );

    if (activeLink === null) {
      return;
    }

    const navRect = nav.getBoundingClientRect();
    const linkRect = activeLink.getBoundingClientRect();

    if (linkRect.left >= navRect.left && linkRect.right <= navRect.right) {
      return;
    }

    nav.scrollBy({
      left:
        linkRect.left -
        navRect.left -
        (nav.clientWidth - activeLink.clientWidth) / 2,
    });
  }, [activeSection]);

  return (
    <nav
      aria-label="Settings sections"
      className="surface-card flex gap-1 overflow-x-auto overscroll-x-contain p-1.5 lg:sticky lg:top-16 lg:flex-col lg:overflow-visible"
      ref={navRef}
    >
      {SETTINGS_SECTIONS.map((section) => {
        const Icon = section.icon;
        const isActive = activeSection === section.href.slice(1);

        return (
          <a
            aria-current={isActive ? "location" : undefined}
            className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring aria-[current=location]:bg-secondary aria-[current=location]:text-foreground flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
            href={section.href}
            key={section.href}
            onClick={() => {
              onSelect(section.href.slice(1));
            }}
          >
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            {section.label}
          </a>
        );
      })}
    </nav>
  );
}
