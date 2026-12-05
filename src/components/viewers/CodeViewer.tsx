import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  showMinimap: boolean;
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
  showMinimap,
  initialScrollTop = 0,
  onScrollChange,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const restoredRef = useRef(false);

  const [scrollTop, setScrollTop] = useState(initialScrollTop);
  const [viewportHeight, setViewportHeight] = useState(600);
  const [copied, setCopied] = useState(false);

  // Restore scrollTop ONLY once on mount so scrolling never fights React state
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (!restoredRef.current) {
      el.scrollTop = initialScrollTop;
      setScrollTop(initialScrollTop);
      restoredRef.current = true;
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportHeight(entry.contentRect.height);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Precompute plain line lengths/indents for the minimap canvas
  const lineProfiles = useMemo(() => {
    const stripTags = /<[^>]*>/g;
    return lines.map((html) => {
      const plain = html.replace(stripTags, "");
      const indent = plain.length - plain.trimStart().length;
      return {
        indent: Math.min(indent, 40),
        len: Math.min(plain.trim().length, 100),
      };
    });
  }, [lines]);

  // Draw visual code minimap on canvas
  useEffect(() => {
    if (!showMinimap) return;
    const canvas = minimapCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = 128;
    const height = Math.max(200, viewportHeight - 40);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (lineProfiles.length === 0) return;

    const step = Math.max(1, Math.ceil(lineProfiles.length / height));
    const rowScale = height / Math.max(lineProfiles.length, 1);

    ctx.fillStyle = "rgba(128, 148, 178, 0.55)";
    for (let i = 0; i < lineProfiles.length; i += step) {
      const prof = lineProfiles[i];
      if (prof.len === 0) continue;
      const y = i * rowScale;
      const x = 6 + prof.indent * 1.1;
      const w = Math.min(width - x - 6, prof.len * 1.05);
      if (w > 1) {
        ctx.fillRect(x, y, w, Math.max(1.2, rowScale * step * 0.7));
      }
    }
  }, [showMinimap, lineProfiles, viewportHeight]);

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

  const currentLine = Math.min(
    lines.length,
    Math.max(1, Math.floor(scrollTop / ROW_HEIGHT) + 1),
  );

  const sliderTopPct =
    totalHeight > 0 ? Math.min(100, (scrollTop / totalHeight) * 100) : 0;
  const sliderHeightPct =
    totalHeight > 0
      ? Math.min(100 - sliderTopPct, Math.max(4, (viewportHeight / totalHeight) * 100))
      : 100;

  const jumpFromMinimap = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const el = scrollRef.current;
      if (!el || totalHeight <= 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
      el.scrollTop = Math.max(0, ratio * totalHeight - viewportHeight * 0.35);
    },
    [totalHeight, viewportHeight],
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
            Línea {currentLine.toLocaleString()} / {lineCount.toLocaleString()} ·{" "}
            {formatBytes(fileSize)}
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

      <div className="viewer-split">
        {showMinimap && (
          <aside className="minimap-panel minimap-code" aria-label="Minimapa de código">
            <div className="minimap-header">
              <span>Minimapa</span>
              <span className="minimap-badge">L{currentLine}</span>
            </div>
            <div
              className="minimap-code-track"
              onClick={jumpFromMinimap}
              onMouseMove={(e) => {
                if (e.buttons === 1) jumpFromMinimap(e);
              }}
            >
              <canvas ref={minimapCanvasRef} />
              <div
                className="minimap-viewport-box"
                style={{
                  top: `${sliderTopPct}%`,
                  height: `${sliderHeightPct}%`,
                }}
              />
            </div>
          </aside>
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
    </div>
  );
};
