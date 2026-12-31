import { SETTINGS_SECTIONS } from "./settings-sections";

export function SettingsNav({
  activeSection,
  onSelect,
}: {
  activeSection: string;
  onSelect: (section: string) => void;
}) {
  return (
    <nav
      aria-label="Settings sections"
      className="bg-card border-border/80 flex gap-1 overflow-x-auto rounded-lg border p-1.5 lg:sticky lg:top-16 lg:flex-col"
    >
      {SETTINGS_SECTIONS.map((section) => {
        const Icon = section.icon;

        return (
          <a
            aria-current={
              activeSection === section.href.slice(1) ? "location" : undefined
            }
            className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring flex min-h-10 shrink-0 items-center gap-2 rounded-md px-3 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none aria-[current=location]:bg-muted aria-[current=location]:text-foreground"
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
