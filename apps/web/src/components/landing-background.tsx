/** Flat landing surfaces keep the hero and closing callout visually quiet. */
export function LandingBackground({
  variant = "hero",
}: {
  variant?: "hero" | "cta";
}) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 ${variant === "cta" ? "bg-muted/50" : "bg-muted/30"}`}
    />
  );
}
