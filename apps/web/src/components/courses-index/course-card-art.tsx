import { BookOpenIcon } from "lucide-react";

/**
 * Placeholder cover art for a course. Curio does not generate course imagery,
 * so the cover is an intentional quiet surface: a soft warm field, a faint
 * dot grid, and the course glyph. The content sits in its own footer below
 * the art, so nothing is ever typeset over the texture.
 */
export function CourseCardArt({ active = false }: { active?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="bg-muted absolute inset-0 overflow-hidden"
    >
      <div className="course-card-dots absolute inset-0 opacity-30" />
      <div
        className={
          active
            ? "course-card-glow-active absolute inset-0"
            : "course-card-glow absolute inset-0"
        }
      />
      <div className="absolute inset-0 flex items-center justify-center">
        <span
          className={
            active
              ? "border-brand/20 bg-brand/10 text-brand flex size-11 items-center justify-center rounded-xl border"
              : "border-border bg-background/70 text-muted-foreground flex size-11 items-center justify-center rounded-xl border"
          }
        >
          <BookOpenIcon className="size-5" />
        </span>
      </div>
    </div>
  );
}
