import { ChevronDownIcon, ExternalLinkIcon } from "lucide-react";

function sourceHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./u, "");
  } catch {
    return url;
  }
}

function sourceInitial(title: string, url: string) {
  const host = sourceHost(url);
  const match = /[a-z0-9]/iu.exec(host) ?? /[a-z0-9]/iu.exec(title);

  return match?.[0]?.toUpperCase() ?? "↗";
}

export function SourceStack({
  sources,
}: {
  readonly sources: readonly {
    readonly title: string;
    readonly url: string;
    readonly snippet?: string | undefined;
  }[];
}) {
  if (sources.length === 0) {
    return null;
  }

  const visibleSources = sources.slice(0, 4);
  const extraCount = sources.length - visibleSources.length;

  return (
    <details className="source-stack">
      <summary className="source-stack-summary">
        <span aria-hidden="true" className="source-stack-stack">
          {visibleSources.map((source, sourceIndex) => (
            <span
              className="source-stack-icon"
              key={`${source.url}-${sourceIndex}`}
            >
              {sourceInitial(source.title, source.url)}
            </span>
          ))}
          {extraCount > 0 ? (
            <span className="source-stack-icon source-stack-extra">
              {`+${extraCount}`}
            </span>
          ) : null}
        </span>
        <span className="text-foreground text-sm font-medium">
          {`${sources.length} source${sources.length === 1 ? "" : "s"}`}
        </span>
        <ChevronDownIcon aria-hidden="true" className="source-stack-chevron" />
      </summary>
      <ul className="source-stack-list">
        {sources.map((source, sourceIndex) => (
          <li
            className="source-stack-item"
            key={`${source.url}-${sourceIndex}`}
          >
            <a
              className="source-stack-link"
              href={source.url}
              rel="noreferrer noopener"
              target="_blank"
            >
              <span className="min-w-0 truncate text-sm font-medium">
                {source.title.length > 0 ? source.title : source.url}
              </span>
              <ExternalLinkIcon
                aria-hidden="true"
                className="size-3 shrink-0 opacity-70"
              />
            </a>
            <p className="text-muted-foreground text-xs">
              {sourceHost(source.url)}
            </p>
            {source.snippet !== undefined && source.snippet !== "" ? (
              <p className="text-muted-foreground line-clamp-2 text-xs leading-5">
                {source.snippet}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}
