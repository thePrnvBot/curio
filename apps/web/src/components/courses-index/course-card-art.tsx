import { BookOpenIcon } from "lucide-react";

/**
 * Placeholder cover art for a course. Curio does not generate course imagery,
 * so the cover is an intentional quiet After Hours surface: deep ink, a warm
 * rim light, a faint dot field, and an unframed course glyph.
 */
export function CourseCardArt({ active = false }: { active?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="bg-muted absolute inset-0 overflow-hidden"
    >
      <div className="course-card-dots absolute inset-0 opacity-25" />
      <div
        className={
          active
            ? "course-card-glow-active absolute inset-0"
            : "course-card-glow absolute inset-0"
        }
      />
      <div className="absolute inset-0 flex items-center justify-center">
        <BookOpenIcon
          className={
            active
              ? "text-primary/80 size-8"
              : "text-muted-foreground/55 size-7"
          }
          strokeWidth={1.5}
        />
      </div>
    </div>
  );
}
