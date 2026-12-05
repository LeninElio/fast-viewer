import React, { useCallback, useEffect, useRef, useState } from "react";
import { openExternally } from "../../services/tauriApi";

interface HeadingItem {
  id: string;
  text: string;
  level: number;
}

interface HtmlViewerProps {
  html: string;
  fileName: string;
  showMinimap: boolean;
  initialScrollTop?: number;
  onScrollChange?: (scrollTop: number) => void;
  onOpenInternalFile: (path: string) => void;
}

export const HtmlViewer: React.FC<HtmlViewerProps> = ({
  html,
  fileName,
  showMinimap,
  initialScrollTop = 0,
  onScrollChange,
  onOpenInternalFile,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const restoredRef = useRef(false);

  const [headings, setHeadings] = useState<HeadingItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);

  // Restore scrollTop ONLY once on mount so scrolling never fights React state
  useEffect(() => {
    if (!restoredRef.current && containerRef.current) {
      containerRef.current.scrollTop = initialScrollTop;
      restoredRef.current = true;
    }
  }, []);

  // Extract headings for the outline minimap
  useEffect(() => {
    const article = articleRef.current;
    if (!article) return;
    const nodes = Array.from(article.querySelectorAll("h1, h2, h3, h4"));
    const items: HeadingItem[] = nodes.map((node, idx) => {
      const id = `fv-heading-${idx}`;
      node.setAttribute("data-fv-heading", id);
      return {
        id,
        text: node.textContent?.trim() || `Sección ${idx + 1}`,
        level: Number(node.tagName.substring(1)),
      };
    });
    setHeadings(items);
    if (items.length > 0) {
      setActiveId(items[0].id);
    }
  }, [html]);

  const handleScroll = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const top = container.scrollTop;
    onScrollChange?.(top);

    const maxScroll = container.scrollHeight - container.clientHeight;
    setProgress(maxScroll > 0 ? Math.round((top / maxScroll) * 100) : 0);

    const article = articleRef.current;
    if (!article || headings.length === 0) return;

    const containerTop = container.getBoundingClientRect().top + 48;
    let current = headings[0].id;
    const nodes = article.querySelectorAll<HTMLElement>("[data-fv-heading]");
    for (const node of nodes) {
      if (node.getBoundingClientRect().top <= containerTop) {
        current = node.getAttribute("data-fv-heading") ?? current;
      } else {
        break;
      }
    }
    setActiveId(current);
  }, [headings, onScrollChange]);

  const jumpToHeading = (id: string) => {
    const node = articleRef.current?.querySelector<HTMLElement>(
      `[data-fv-heading="${id}"]`,
    );
    if (node) {
      node.scrollIntoView({ behavior: "smooth", block: "start" });
      setActiveId(id);
    }
  };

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
    <div className="viewer-split">
      {showMinimap && (
        <aside className="minimap-panel minimap-outline" aria-label="Minimapa de secciones">
          <div className="minimap-header">
            <span>Secciones</span>
            <span className="minimap-badge">{progress}%</span>
          </div>
          <div className="minimap-progress-track">
            <div
              className="minimap-progress-fill"
              style={{ width: `${progress}%` }}
            />
          </div>
          <nav className="minimap-outline-list">
            {headings.length === 0 ? (
              <div className="minimap-empty">Sin encabezados</div>
            ) : (
              headings.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  className={`minimap-outline-item level-${h.level} ${
                    activeId === h.id ? "active" : ""
                  }`}
                  onClick={() => jumpToHeading(h.id)}
                  title={h.text}
                >
                  {h.text}
                </button>
              ))
            )}
          </nav>
        </aside>
      )}

      <div
        ref={containerRef}
        className="markdown-viewport"
        onClick={handleClick}
        onScroll={handleScroll}
        aria-label={`Documento Markdown: ${fileName}`}
      >
        <article
          ref={articleRef}
          className="markdown-body"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  );
};
