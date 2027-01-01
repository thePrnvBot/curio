"use client";

import { Button } from "@curio/ui/components/button";
import { cn } from "cn";
import { CheckIcon, CopyIcon } from "lucide-react";
import type { ComponentProps, CSSProperties, HTMLAttributes } from "react";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  getCachedTokens,
  getTokensCacheKey,
  createRawTokens,
  highlightCode,
  isHighlightableLanguage,
} from "../../lib/ai-elements/code-highlighter";
import type {
  BundledLanguage,
  ThemedToken,
  TokenizedCode,
} from "../../lib/ai-elements/code-highlighter";

export type { BundledLanguage, ThemedToken, TokenizedCode };

const isItalic = (fontStyle: number | undefined) =>
  fontStyle !== undefined && (fontStyle & 1) !== 0;

const isBold = (fontStyle: number | undefined) =>
  fontStyle !== undefined && (fontStyle & 2) !== 0;

const isUnderline = (fontStyle: number | undefined) =>
  fontStyle !== undefined && (fontStyle & 4) !== 0;

interface KeyedToken {
  token: ThemedToken;
  key: string;
}

interface KeyedLine {
  tokens: KeyedToken[];
  key: string;
}

interface ShikiTokenStyle extends CSSProperties {
  readonly "--shiki-token-bg"?: string | undefined;
  readonly "--shiki-token-color"?: string | undefined;
  readonly "--shiki-token-font-style": string;
  readonly "--shiki-token-font-weight": string;
  readonly "--shiki-token-font-decoration": string;
  readonly "--shiki-dark"?: string | undefined;
  readonly "--shiki-dark-bg"?: string | undefined;
}

interface ShikiPreStyle extends CSSProperties {
  readonly "--shiki-pre-bg": string;
  readonly "--shiki-pre-fg": string;
  readonly "--shiki-dark"?: string;
  readonly "--shiki-dark-bg"?: string;
}

const addKeysToTokens = (lines: ThemedToken[][]) =>
  lines.map((line, lineIdx) => ({
    key: `line-${lineIdx}`,
    tokens: line.map((token, tokenIdx) => ({
      key: `line-${lineIdx}-${tokenIdx}`,
      token,
    })),
  }));

const TokenSpan = ({ token }: { token: ThemedToken }) => {
  const { htmlStyle } = token;
  const baseColor = htmlStyle?.color ?? token.color;
  const baseBg = htmlStyle?.["background-color"] ?? token.bgColor;
  const darkColor = htmlStyle?.["--shiki-dark"] ?? baseColor;
  const darkBg = htmlStyle?.["--shiki-dark-bg"] ?? baseBg;

  const tokenStyle: ShikiTokenStyle = {
    "--shiki-dark": darkColor,
    "--shiki-dark-bg": darkBg ?? "transparent",
    "--shiki-token-bg": baseBg,
    "--shiki-token-color": baseColor,
    "--shiki-token-font-decoration": isUnderline(token.fontStyle)
      ? "underline"
      : "none",
    "--shiki-token-font-style": isItalic(token.fontStyle) ? "italic" : "normal",
    "--shiki-token-font-weight": isBold(token.fontStyle) ? "bold" : "normal",
  };

  return (
    <span
      className="shiki-token shiki-dark-bg shiki-dark-text"
      style={tokenStyle}
    >
      {token.content}
    </span>
  );
};

const LINE_NUMBER_CLASSES = cn(
  "block",
  "before:content-[counter(line)]",
  "before:inline-block",
  "before:[counter-increment:line]",
  "before:w-8",
  "before:mr-4",
  "before:text-right",
  "before:text-muted-foreground/50",
  "before:font-mono",
  "before:select-none"
);

const LineSpan = ({
  keyedLine,
  showLineNumbers,
}: {
  keyedLine: KeyedLine;
  showLineNumbers: boolean;
}) => (
  <span className={showLineNumbers ? LINE_NUMBER_CLASSES : "block"}>
    {keyedLine.tokens.length === 0
      ? "\n"
      : keyedLine.tokens.map(({ token, key }) => (
          <TokenSpan key={key} token={token} />
        ))}
  </span>
);

type CodeBlockProps = HTMLAttributes<HTMLDivElement> & {
  code: string;
  language: string;
  showLineNumbers?: boolean;
};

interface CodeBlockContextType {
  code: string;
}

const CodeBlockContext = createContext<CodeBlockContextType>({
  code: "",
});

const CodeBlockBody = memo(
  ({
    tokenized,
    showLineNumbers,
    className,
  }: {
    tokenized: TokenizedCode;
    showLineNumbers: boolean;
    className?: string;
  }) => {
    const keyedLines = useMemo(
      () => addKeysToTokens(tokenized.tokens),
      [tokenized.tokens]
    );

    const shikiPreStyle: ShikiPreStyle = {
      "--shiki-pre-bg": tokenized.bg,
      "--shiki-pre-fg": tokenized.fg,
      "--shiki-dark": "var(--foreground)",
      "--shiki-dark-bg": "var(--card)",
    };

    return (
      <pre
        className={cn(
          "shiki-pre shiki-dark-bg shiki-dark-text m-0 p-4 text-sm",
          className
        )}
        data-slot="code-block-body"
        style={shikiPreStyle}
      >
        <code
          className={cn(
            "font-mono text-sm",
            showLineNumbers && "[counter-increment:line_0] [counter-reset:line]"
          )}
        >
          {keyedLines.map((keyedLine) => (
            <LineSpan
              key={keyedLine.key}
              keyedLine={keyedLine}
              showLineNumbers={showLineNumbers}
            />
          ))}
        </code>
      </pre>
    );
  },
  (prevProps, nextProps) =>
    prevProps.tokenized === nextProps.tokenized &&
    prevProps.showLineNumbers === nextProps.showLineNumbers &&
    prevProps.className === nextProps.className
);

CodeBlockBody.displayName = "CodeBlockBody";

export const CodeBlockContainer = ({
  className,
  language,
  ...props
}: HTMLAttributes<HTMLDivElement> & { language: string }) => (
  <div
    className={cn(
      "code-block-container group bg-background text-foreground relative w-full max-w-full min-w-0 overflow-hidden rounded-lg border",
      className
    )}
    data-language={language}
    data-slot="code-block"
    {...props}
  />
);

export const CodeBlockHeader = ({
  children,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "bg-muted/80 text-muted-foreground flex min-w-0 items-center justify-between gap-2 border-b px-3 py-2 text-xs wrap-anywhere",
      className
    )}
    data-slot="code-block-header"
    {...props}
  >
    {children}
  </div>
);

export const CodeBlockTitle = ({
  children,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex min-w-0 items-center gap-2", className)}
    data-slot="code-block-title"
    {...props}
  >
    {children}
  </div>
);

export const CodeBlockFilename = ({
  children,
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement>) => (
  <span
    className={cn(
      "text-foreground min-w-0 truncate font-mono text-sm font-medium",
      className
    )}
    data-slot="code-block-filename"
    {...props}
  >
    {children}
  </span>
);

export const CodeBlockActions = ({
  children,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex shrink-0 items-center gap-2", className)}
    data-slot="code-block-actions"
    {...props}
  >
    {children}
  </div>
);

export const CodeBlockContent = ({
  code,
  language,
  showLineNumbers = false,
}: {
  code: string;
  language: string;
  showLineNumbers?: boolean;
}) => {
  const safeCode = code ?? "";
  const tokensCacheKey = getTokensCacheKey(safeCode, language);
  const cachedTokens = getCachedTokens(safeCode, language);
  const rawTokens = useMemo(() => createRawTokens(safeCode), [safeCode]);

  const [asyncResult, setAsyncResult] = useState<{
    key: string;
    tokenized: TokenizedCode;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timeout: number | undefined;

    if (cachedTokens === undefined && isHighlightableLanguage(language)) {
      const applyTokens = (tokenized: TokenizedCode) => {
        if (!cancelled) {
          setAsyncResult({ key: tokensCacheKey, tokenized });
        }
      };

      timeout = window.setTimeout(() => {
        const cached = highlightCode(safeCode, language, applyTokens);

        if (cached !== null) {
          applyTokens(cached);
        }
      }, 64);
    }

    return () => {
      cancelled = true;

      if (timeout !== undefined) {
        window.clearTimeout(timeout);
      }
    };
  }, [cachedTokens, language, safeCode, tokensCacheKey]);

  const tokenized =
    asyncResult !== null && asyncResult.key === tokensCacheKey
      ? asyncResult.tokenized
      : (cachedTokens ?? rawTokens);

  return (
    <div className="relative overflow-auto" data-slot="code-block-content">
      <CodeBlockBody showLineNumbers={showLineNumbers} tokenized={tokenized} />
    </div>
  );
};

export const CodeBlock = ({
  code,
  language,
  showLineNumbers = false,
  className,
  children,
  ...props
}: CodeBlockProps) => {
  const contextValue = useMemo(() => ({ code }), [code]);

  return (
    <CodeBlockContext.Provider value={contextValue}>
      <CodeBlockContainer className={className} language={language} {...props}>
        {children}
        <CodeBlockContent
          code={code}
          language={language}
          showLineNumbers={showLineNumbers}
        />
      </CodeBlockContainer>
    </CodeBlockContext.Provider>
  );
};

export type CodeBlockCopyButtonProps = ComponentProps<typeof Button> & {
  onCopy?: () => void;
  onError?: (error: Error) => void;
  timeout?: number;
};

export const CodeBlockCopyButton = ({
  onCopy,
  onError,
  timeout = 2000,
  children,
  className,
  ...props
}: CodeBlockCopyButtonProps) => {
  const [isCopied, setIsCopied] = useState(false);
  const timeoutRef = useRef<number>(0);
  const { code } = useContext(CodeBlockContext);

  const copyToClipboard = useCallback(async () => {
    if (
      typeof window === "undefined" ||
      navigator.clipboard?.writeText === undefined
    ) {
      onError?.(new Error("Clipboard API not available"));

      return;
    }

    try {
      if (!isCopied) {
        await navigator.clipboard.writeText(code);
        setIsCopied(true);
        onCopy?.();
        timeoutRef.current = window.setTimeout(() => {
          setIsCopied(false);
        }, timeout);
      }
    } catch (error) {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  }, [code, onCopy, onError, timeout, isCopied]);

  useEffect(
    () => () => {
      window.clearTimeout(timeoutRef.current);
    },
    []
  );

  const Icon = isCopied ? CheckIcon : CopyIcon;

  return (
    <Button
      aria-label={isCopied ? "Copied" : "Copy code"}
      className={cn("shrink-0", className)}
      onClick={() => {
        void copyToClipboard();
      }}
      size="icon"
      type="button"
      variant="ghost"
      {...props}
    >
      {children ?? <Icon size={14} />}
    </Button>
  );
};
