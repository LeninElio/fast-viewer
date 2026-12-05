import React, { useEffect, useRef } from "react";
import { openExternally } from "../../services/tauriApi";

interface HtmlViewerProps {
  html: string;
  fileName: string;
  initialScrollTop?: number;
  onScrollChange?: (scrollTop: number) => void;
  onOpenInternalFile: (path: string) => void;
}

export const HtmlViewer: React.FC<HtmlViewerProps> = ({
  html,
  fileName,
  initialScrollTop = 0,
  onScrollChange,
  onOpenInternalFile,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = initialScrollTop;
    }
  }, [html, initialScrollTop]);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const anchor = target?.closest("a");
    if (!anchor) return;

    const internalPath = anchor.getAttribute("data-internal-path");
    if (internalPath) {
      e.preventDefault();
      onOpenInternalFile(internalPath);
      return;
    }

    const href = anchor.getAttribute("href");
    if (href && (href.startsWith("http://") || href.startsWith("https://"))) {
      e.preventDefault();
      void openExternally(href);
    }
  };

  return (
    <div
      ref={containerRef}
      className="markdown-viewport"
      onClick={handleClick}
      onScroll={(e) => onScrollChange?.(e.currentTarget.scrollTop)}
      aria-label={`Documento Markdown: ${fileName}`}
    >
      <article
        className="markdown-body"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
};
