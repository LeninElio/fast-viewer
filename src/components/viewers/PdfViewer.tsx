import React, { useCallback, useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

interface PdfViewerProps {
  url: string;
  fileName: string;
  showMinimap: boolean;
  initialPage?: number;
  initialZoom?: number;
  onStateChange?: (state: { page: number; zoom: number }) => void;
}

interface PdfPageItemProps {
  doc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  zoom: number;
  defaultSize: { width: number; height: number };
  scrollRoot: HTMLDivElement | null;
  onRegisterEl: (pageNumber: number, el: HTMLDivElement | null) => void;
}

const PdfPageItem: React.FC<PdfPageItemProps> = React.memo(
  ({ doc, pageNumber, zoom, defaultSize, scrollRoot, onRegisterEl }) => {
    const wrapperRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [shouldRender, setShouldRender] = useState(pageNumber <= 3);
    const [dimensions, setDimensions] = useState(defaultSize);

    useEffect(() => {
      onRegisterEl(pageNumber, wrapperRef.current);
      return () => onRegisterEl(pageNumber, null);
    }, [pageNumber, onRegisterEl]);

    useEffect(() => {
      const el = wrapperRef.current;
      if (!el || !scrollRoot) return;
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              setShouldRender(true);
            }
          }
        },
        { root: scrollRoot, rootMargin: "700px 0px" },
      );
      observer.observe(el);
      return () => observer.disconnect();
    }, [scrollRoot]);

    useEffect(() => {
      if (!shouldRender) return;
      let cancelled = false;
      let renderTask: pdfjsLib.RenderTask | null = null;

      const draw = async () => {
        try {
          const pdfPage = await doc.getPage(pageNumber);
          if (cancelled) return;
          const viewport = pdfPage.getViewport({ scale: zoom });
          const width = Math.floor(viewport.width);
          const height = Math.floor(viewport.height);
          setDimensions({ width, height });

          const canvas = canvasRef.current;
          if (!canvas) return;
          const ctx = canvas.getContext("2d");
          if (!ctx) return;

          const dpr = window.devicePixelRatio || 1;
          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${width}px`;
          canvas.style.height = `${height}px`;

          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderTask = pdfPage.render({ canvasContext: ctx, viewport });
          await renderTask.promise;
        } catch (err: unknown) {
          const name = (err as { name?: string })?.name;
          if (name !== "RenderingCancelledException") {
            // Ignore cancellation
          }
        }
      };

      void draw();
      return () => {
        cancelled = true;
        renderTask?.cancel();
      };
    }, [doc, pageNumber, zoom, shouldRender]);

    return (
      <div
        ref={wrapperRef}
        data-page={pageNumber}
        className="pdf-canvas-wrapper"
        style={{
          width: dimensions.width,
          minHeight: dimensions.height,
        }}
      >
        <canvas ref={canvasRef} />
      </div>
    );
  },
);

interface PdfThumbItemProps {
  doc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  active: boolean;
  scrollRoot: HTMLDivElement | null;
  onSelect: (pageNumber: number) => void;
}

const PdfThumbItem: React.FC<PdfThumbItemProps> = React.memo(
  ({ doc, pageNumber, active, scrollRoot, onSelect }) => {
    const itemRef = useRef<HTMLButtonElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [visible, setVisible] = useState(pageNumber <= 8);

    useEffect(() => {
      const el = itemRef.current;
      if (!el || !scrollRoot) return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setVisible(true);
          }
        },
        { root: scrollRoot, rootMargin: "250px 0px" },
      );
      observer.observe(el);
      return () => observer.disconnect();
    }, [scrollRoot]);

    useEffect(() => {
      if (active && itemRef.current) {
        itemRef.current.scrollIntoView({ block: "nearest" });
      }
    }, [active]);

    useEffect(() => {
      if (!visible) return;
      let cancelled = false;
      let renderTask: pdfjsLib.RenderTask | null = null;

      const drawThumb = async () => {
        try {
          const pdfPage = await doc.getPage(pageNumber);
          if (cancelled) return;
          const base = pdfPage.getViewport({ scale: 1 });
          const targetWidth = 112;
          const scale = targetWidth / base.width;
          const viewport = pdfPage.getViewport({ scale });

          const canvas = canvasRef.current;
          if (!canvas) return;
          const ctx = canvas.getContext("2d");
          if (!ctx) return;

          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;

          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderTask = pdfPage.render({ canvasContext: ctx, viewport });
          await renderTask.promise;
        } catch {
          // Ignore thumbnail cancellation
        }
      };

      void drawThumb();
      return () => {
        cancelled = true;
        renderTask?.cancel();
      };
    }, [doc, pageNumber, visible]);

    return (
      <button
        ref={itemRef}
        type="button"
        className={`minimap-thumb ${active ? "active" : ""}`}
        onClick={() => onSelect(pageNumber)}
        aria-current={active ? "page" : undefined}
      >
        <div className="minimap-thumb-canvas">
          <canvas ref={canvasRef} />
        </div>
        <span className="minimap-thumb-label">{pageNumber}</span>
      </button>
    );
  },
);

export const PdfViewer: React.FC<PdfViewerProps> = ({
  url,
  fileName,
  showMinimap,
  initialPage = 1,
  initialZoom = 1.15,
  onStateChange,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const minimapRef = useRef<HTMLDivElement | null>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [defaultSize, setDefaultSize] = useState({ width: 680, height: 880 });
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [zoom, setZoom] = useState(initialZoom);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [matchingPages, setMatchingPages] = useState<number[]>([]);
  const [matchIndex, setMatchIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const registerPageEl = useCallback(
    (pageNum: number, el: HTMLDivElement | null) => {
      if (el) {
        pageElsRef.current.set(pageNum, el);
      } else {
        pageElsRef.current.delete(pageNum);
      }
    },
    [],
  );

  const scrollToPage = useCallback((targetPage: number, smooth = true) => {
    const el = pageElsRef.current.get(targetPage);
    if (el) {
      el.scrollIntoView({
        behavior: smooth ? "smooth" : "auto",
        block: "start",
      });
      setCurrentPage(targetPage);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPdfDoc(null);
    setNumPages(0);
    setMatchingPages([]);
    setMatchIndex(0);

    const loadingTask = pdfjsLib.getDocument({
      url,
      disableRange: false,
      disableAutoFetch: false,
      isEvalSupported: false,
    });

    loadingTask.promise
      .then(async (doc) => {
        if (cancelled) {
          void doc.destroy();
          return;
        }
        pdfDocRef.current = doc;
        const firstPage = await doc.getPage(1);
        if (cancelled) return;
        const vp = firstPage.getViewport({ scale: initialZoom });
        setDefaultSize({
          width: Math.floor(vp.width),
          height: Math.floor(vp.height),
        });
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setLoading(false);

        if (initialPage > 1 && initialPage <= doc.numPages) {
          requestAnimationFrame(() => scrollToPage(initialPage, false));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(`Error cargando PDF: ${String(err)}`);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (pdfDocRef.current) {
        void pdfDocRef.current.destroy();
        pdfDocRef.current = null;
      } else {
        void loadingTask.destroy();
      }
    };
  }, [url]);

  useEffect(() => {
    onStateChange?.({ page: currentPage, zoom });
  }, [currentPage, zoom, onStateChange]);

  // Track active page while scrolling smoothly
  const handleScroll = useCallback(() => {
    const container = viewportRef.current;
    if (!container || numPages === 0) return;
    const containerRect = container.getBoundingClientRect();
    const anchorY = containerRect.top + containerRect.height * 0.35;

    let bestPage = currentPage;
    let bestDist = Number.POSITIVE_INFINITY;

    pageElsRef.current.forEach((el, pageNum) => {
      const rect = el.getBoundingClientRect();
      const center = rect.top + rect.height / 2;
      const dist = Math.abs(center - anchorY);
      if (dist < bestDist) {
        bestDist = dist;
        bestPage = pageNum;
      }
    });

    if (bestPage !== currentPage) {
      setCurrentPage(bestPage);
    }
  }, [numPages, currentPage]);

  const handleSearch = useCallback(async () => {
    const doc = pdfDocRef.current;
    const q = searchQuery.trim().toLowerCase();
    if (!doc || !q) {
      setMatchingPages([]);
      setMatchIndex(0);
      return;
    }

    setSearching(true);
    const hits: number[] = [];
    try {
      for (let i = 1; i <= doc.numPages; i++) {
        const p = await doc.getPage(i);
        const textContent = await p.getTextContent();
        const fullText = textContent.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ")
          .toLowerCase();
        if (fullText.includes(q)) {
          hits.push(i);
        }
      }
      setMatchingPages(hits);
      setMatchIndex(0);
      if (hits.length > 0) {
        scrollToPage(hits[0]);
      }
    } finally {
      setSearching(false);
    }
  }, [searchQuery, scrollToPage]);

  const goNextMatch = () => {
    if (matchingPages.length === 0) return;
    const next = (matchIndex + 1) % matchingPages.length;
    setMatchIndex(next);
    scrollToPage(matchingPages[next]);
  };

  const pages = Array.from({ length: numPages }, (_, i) => i + 1);

  useEffect(() => {
    if (showSearch) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [showSearch]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setShowSearch(true);
      } else if (e.key === "Escape" && showSearch) {
        setShowSearch(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showSearch]);

  return (
    <div className="viewer-container">
      <div className="viewer-split">
        {showMinimap && pdfDoc && (
          <aside
            ref={minimapRef}
            className="minimap-panel minimap-pdf"
            aria-label="Minimapa de páginas PDF"
          >
            <div className="minimap-header">
              <span>Páginas</span>
              <span className="minimap-badge">
                {currentPage}/{numPages}
              </span>
            </div>
            <div className="minimap-thumbs">
              {pages.map((p) => (
                <PdfThumbItem
                  key={p}
                  doc={pdfDoc}
                  pageNumber={p}
                  active={p === currentPage}
                  scrollRoot={minimapRef.current}
                  onSelect={(pageNum) => scrollToPage(pageNum)}
                />
              ))}
            </div>
          </aside>
        )}

        <div className="viewer-stage">
          <div
            ref={viewportRef}
            className="pdf-viewport"
            onScroll={handleScroll}
            aria-label={`Visor PDF: ${fileName}`}
          >
            {loading && <div className="viewer-status">Cargando documento PDF...</div>}
            {error && <div className="viewer-error">{error}</div>}
            {!error && pdfDoc && (
              <div className="pdf-pages-stack">
                {pages.map((p) => (
                  <PdfPageItem
                    key={p}
                    doc={pdfDoc}
                    pageNumber={p}
                    zoom={zoom}
                    defaultSize={defaultSize}
                    scrollRoot={viewportRef.current}
                    onRegisterEl={registerPageEl}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="floating-dock-anchor">
            {showSearch && (
              <div className="floating-search-bar" role="search">
                <Search size={14} className="floating-search-icon" />
                <input
                  ref={searchInputRef}
                  type="search"
                  className="floating-search-input"
                  placeholder="Buscar en PDF..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      if (matchingPages.length > 0 && !searching) {
                        goNextMatch();
                      } else {
                        void handleSearch();
                      }
                    }
                  }}
                  aria-label="Buscar texto en el PDF"
                />
                <button
                  type="button"
                  className="dock-pill-btn"
                  onClick={() => void handleSearch()}
                  disabled={searching || !searchQuery.trim()}
                >
                  {searching ? "..." : "Buscar"}
                </button>
                {matchingPages.length > 0 && (
                  <button
                    type="button"
                    className="dock-pill-btn"
                    onClick={goNextMatch}
                    title="Siguiente coincidencia"
                  >
                    {matchIndex + 1}/{matchingPages.length}
                  </button>
                )}
                <button
                  type="button"
                  className="dock-btn"
                  onClick={() => setShowSearch(false)}
                  title="Cerrar búsqueda (Esc)"
                  aria-label="Cerrar búsqueda"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            <div className="floating-dock" role="toolbar" aria-label="Controles de PDF">
              <div className="dock-group">
                <button
                  type="button"
                  className="dock-btn"
                  onClick={() => scrollToPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage <= 1}
                  title="Página anterior"
                  aria-label="Página anterior"
                >
                  <ChevronLeft size={15} />
                </button>
                <span className="dock-page-indicator">
                  <input
                    type="number"
                    className="dock-page-input"
                    min={1}
                    max={Math.max(1, numPages)}
                    value={currentPage}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (!Number.isNaN(v) && v >= 1 && v <= numPages) {
                        scrollToPage(v);
                      }
                    }}
                    aria-label="Número de página"
                  />
                  <span className="dock-muted">/ {numPages || "—"}</span>
                </span>
                <button
                  type="button"
                  className="dock-btn"
                  onClick={() => scrollToPage(Math.min(numPages, currentPage + 1))}
                  disabled={currentPage >= numPages}
                  title="Página siguiente"
                  aria-label="Página siguiente"
                >
                  <ChevronRight size={15} />
                </button>
              </div>

              <span className="dock-divider" aria-hidden="true" />

              <div className="dock-group">
                <button
                  type="button"
                  className="dock-btn"
                  onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}
                  title="Alejar"
                  aria-label="Alejar"
                >
                  <ZoomOut size={15} />
                </button>
                <span className="dock-value">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  className="dock-btn"
                  onClick={() => setZoom((z) => Math.min(3.5, +(z + 0.15).toFixed(2)))}
                  title="Acercar"
                  aria-label="Acercar"
                >
                  <ZoomIn size={15} />
                </button>
                <button
                  type="button"
                  className="dock-btn"
                  onClick={() => setZoom(initialZoom)}
                  title="Restablecer zoom"
                  aria-label="Restablecer zoom"
                >
                  <RotateCcw size={13} />
                </button>
              </div>

              <span className="dock-divider" aria-hidden="true" />

              <button
                type="button"
                className={`dock-btn ${showSearch ? "dock-btn-active" : ""}`}
                onClick={() => setShowSearch((v) => !v)}
                title="Buscar en PDF (Ctrl+F)"
                aria-label="Buscar en PDF"
                aria-pressed={showSearch}
              >
                <Search size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
