import { useEffect, useRef, useState } from "react";

import { SETTINGS_SECTIONS } from "./settings-sections";

export function useSettingsSectionSpy() {
  const [activeSection, setActiveSection] = useState("sound");
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = scrollContainerRef.current;

    const sectionIds = new Set<string>(
      SETTINGS_SECTIONS.map((section) => section.href.slice(1))
    );

    function syncFromHash() {
      const hashSection = window.location.hash.slice(1);

      if (sectionIds.has(hashSection)) {
        setActiveSection(hashSection);
      }
    }

    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);

    const sectionElements = SETTINGS_SECTIONS.flatMap((section) => {
      try {
        const element = document.querySelector<HTMLElement>(section.href);

        return element === null ? [] : [element];
      } catch {
        return [];
      }
    });

    const observer =
      container === null || typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            (entries) => {
              const atScrollEnd =
                container !== null &&
                container.scrollHeight > container.clientHeight &&
                container.scrollTop > 0 &&
                container.scrollTop + container.clientHeight >=
                  container.scrollHeight - 2;

              const lastSection = SETTINGS_SECTIONS.at(-1);

              if (atScrollEnd && lastSection !== undefined) {
                setActiveSection(lastSection.href.slice(1));

                return;
              }

              const visibleSections = entries
                .filter((entry) => entry.isIntersecting)
                .toSorted(
                  (left, right) =>
                    left.boundingClientRect.top - right.boundingClientRect.top
                );

              const firstVisibleSection = visibleSections.at(0);

              if (firstVisibleSection !== undefined) {
                setActiveSection(firstVisibleSection.target.id);
              }
            },
            {
              root: container,
              rootMargin: "-96px 0px -60% 0px",
              threshold: 0,
            }
          );

    if (observer !== null) {
      for (const element of sectionElements) {
        observer.observe(element);
      }
    }

    return () => {
      window.removeEventListener("hashchange", syncFromHash);
      observer?.disconnect();
    };
  }, []);

  return { activeSection, scrollContainerRef, setActiveSection };
}
