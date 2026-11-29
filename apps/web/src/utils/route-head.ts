export interface RouteHeadInput {
  /** Page name, e.g. "Courses" — the "Curio" suffix is added here. */
  readonly title: string;
  /** One-sentence summary for search results and link previews. */
  readonly description: string;
}

/**
 * Per-route document head. The root route owns charSet, viewport, the CSP
 * meta, the stylesheet link and the global theme-color pair; routes only
 * contribute their title, description and link-preview tags, which the
 * router merges on top of the root defaults.
 */
export function createRouteHead({ title, description }: RouteHeadInput) {
  const fullTitle = title === "" ? "Curio" : `${title} · Curio`;

  return () => ({
    meta: [
      { title: fullTitle },
      { name: "description", content: description },
      { property: "og:title", content: fullTitle },
      { property: "og:description", content: description },
      { property: "og:site_name", content: "Curio" },
      { name: "twitter:card", content: "summary" },
    ],
  });
}
