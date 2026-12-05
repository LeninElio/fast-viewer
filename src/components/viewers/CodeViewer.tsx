import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Copy } from "lucide-react";
import { formatBytes } from "../../services/tauriApi";

interface CodeViewerProps {
  lines: string[];
  language: string;
  lineCount: number;
  fileName: string;
  fileSize: number;
  truncated: boolean;
  truncatedAtBytes: number | null;
  highlighted: boolean;
  initialScrollTop?: number;
  onScrollChange?: (scrollTop: number) => void;
}

const ROW_HEIGHT = 21;
const OVERSCAN = 30;

export const CodeViewer: React.FC<CodeViewerProps> = ({
  lines,
  language,
  lineCount,
  fileName,
  fileSize,
  truncated,
  truncatedAtBytes,
  highlighted,
  initialScrollTop = 0,
  onScrollChange,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(initialScrollTop);
  const [viewportHeight, setViewportHeight] = useState(600);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = initialScrollTop;
    setScrollTop(initialScrollTop);

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportHeight(entry.contentRect.height);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [initialScrollTop, fileName]);

  const totalHeight = lines.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIndex = Math.min(
    lines.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN,
  );

  const visibleSlice = useMemo(
    () => lines.slice(startIndex, endIndex),
    [lines, startIndex, endIndex],
  );

  const handleCopy = async () => {
    const tmp = document.createElement("div");
    const plain = lines
      .map((line) => {
        tmp.innerHTML = line;
        return tmp.textContent ?? "";
      })
      .join("\n");
    try {
      await navigator.clipboard.writeText(plain);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="viewer-container">
      <div className="viewer-toolbar">
        <div className="viewer-toolbar-group">
          <span className="toolbar-badge">{language}</span>
          <span className="toolbar-label">
            {lineCount.toLocaleString()} líneas · {formatBytes(fileSize)}
            {highlighted ? " · syntect" : " · texto plano"}
          </span>
        </div>
        <div className="viewer-toolbar-group">
          <button type="button" className="btn" onClick={() => void handleCopy()}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? "Copiado" : "Copiar"}
          </button>
        </div>
      </div>

      {truncated && (
        <div className="viewer-warning" role="status">
          <AlertTriangle size={15} />
          <span>
            Archivo extenso ({formatBytes(fileSize)}): se muestran los primeros{" "}
            {formatBytes(truncatedAtBytes ?? 0)} sin resaltado sintáctico para
            mantener la fluidez.
          </span>
        </div>
      )}

      <div
        ref={scrollRef}
        className="code-viewport"
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          setScrollTop(top);
          onScrollChange?.(top);
        }}
        aria-label={`Visor de código: ${fileName}`}
      >
        <div className="code-virtual-spacer" style={{ height: totalHeight }}>
          <div
            className="code-virtual-window"
            style={{ transform: `translateY(${startIndex * ROW_HEIGHT}px)` }}
          >
            {visibleSlice.map((lineHtml, idx) => {
              const lineNum = startIndex + idx + 1;
              return (
                <div
                  key={lineNum}
                  className="code-row"
                  style={{ height: ROW_HEIGHT }}
                >
                  <span className="code-gutter" aria-hidden="true">
                    {lineNum}
                  </span>
                  <span
                    className="code-content"
                    dangerouslySetInnerHTML={{
                      __html: lineHtml.length > 0 ? lineHtml : " ",
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
