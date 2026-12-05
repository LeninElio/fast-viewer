import React, { useCallback, useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from "lucide-react";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

interface PdfViewerProps {
  url: string;
  fileName: string;
  initialPage?: number;
  initialZoom?: number;
  onStateChange?: (state: { page: number; zoom: number }) => void;
}

export const PdfViewer: React.FC<PdfViewerProps> = ({
  url,
  fileName,
  initialPage = 1,
  initialZoom = 1.15,
  onStateChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);

  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(initialPage);
  const [zoom, setZoom] = useState(initialZoom);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [matchingPages, setMatchingPages] = useState<number[]>([]);
  const [matchIndex, setMatchIndex] = useState(0);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setMatchingPages([]);
    setMatchIndex(0);

    const loadingTask = pdfjsLib.getDocument({
      url,
      disableRange: false,
      disableAutoFetch: false,
      isEvalSupported: false,
    });

    loadingTask.promise
      .then((doc) => {
        if (cancelled) {
          void doc.destroy();
          return;
        }
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setPage((prev) => Math.min(Math.max(1, prev), doc.numPages));
        setLoading(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(`Error cargando PDF: ${String(err)}`);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
      if (pdfDocRef.current) {
        void pdfDocRef.current.destroy();
        pdfDocRef.current = null;
      } else {
        void loadingTask.destroy();
      }
    };
  }, [url]);

  useEffect(() => {
    onStateChange?.({ page, zoom });
  }, [page, zoom, onStateChange]);

  useEffect(() => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || numPages === 0) return;

    let cancelled = false;

    const renderPage = async () => {
      try {
        renderTaskRef.current?.cancel();
        const pdfPage = await doc.getPage(page);
        if (cancelled) return;

        const dpr = window.devicePixelRatio || 1;
        const viewport = pdfPage.getViewport({ scale: zoom });
        const context = canvas.getContext("2d");
        if (!context) return;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        const task = pdfPage.render({ canvasContext: context, viewport });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err: unknown) {
        const name = (err as { name?: string })?.name;
        if (name !== "RenderingCancelledException" && !cancelled) {
          setError(`Error renderizando página ${page}: ${String(err)}`);
        }
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
    };
  }, [page, zoom, numPages]);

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
        setPage(hits[0]);
      }
    } finally {
      setSearching(false);
    }
  }, [searchQuery]);

  const goNextMatch = () => {
    if (matchingPages.length === 0) return;
    const next = (matchIndex + 1) % matchingPages.length;
    setMatchIndex(next);
    setPage(matchingPages[next]);
  };

  return (
    <div className="viewer-container">
      <div className="viewer-toolbar">
        <div className="viewer-toolbar-group">
          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            title="Página anterior"
            aria-label="Página anterior"
          >
            <ChevronLeft size={15} />
          </button>
          <span className="toolbar-label">
            Página{" "}
            <input
              type="number"
              className="page-input"
              min={1}
              max={Math.max(1, numPages)}
              value={page}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (!Number.isNaN(v) && v >= 1 && v <= numPages) {
                  setPage(v);
                }
              }}
              aria-label="Número de página"
            />{" "}
            de {numPages || "—"}
          </span>
          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setPage((p) => Math.min(numPages, p + 1))}
            disabled={page >= numPages}
            title="Página siguiente"
            aria-label="Página siguiente"
          >
            <ChevronRight size={15} />
          </button>
        </div>

        <div className="viewer-toolbar-group">
          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}
            title="Alejar"
            aria-label="Alejar"
          >
            <ZoomOut size={15} />
          </button>
          <span className="toolbar-label">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setZoom((z) => Math.min(3.5, +(z + 0.15).toFixed(2)))}
            title="Acercar"
            aria-label="Acercar"
          >
            <ZoomIn size={15} />
          </button>
          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setZoom(1.15)}
            title="Restablecer zoom"
            aria-label="Restablecer zoom"
          >
            <RotateCcw size={14} />
          </button>
        </div>

        <div className="viewer-toolbar-group">
          <input
            type="search"
            className="toolbar-search"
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
            className="btn"
            onClick={() => void handleSearch()}
            disabled={searching || !searchQuery.trim()}
          >
            <Search size={14} />
            {searching ? "..." : "Buscar"}
          </button>
          {matchingPages.length > 0 && (
            <button type="button" className="btn" onClick={goNextMatch}>
              {matchIndex + 1}/{matchingPages.length}
            </button>
          )}
        </div>
      </div>

      <div className="pdf-viewport" aria-label={`Visor PDF: ${fileName}`}>
        {loading && <div className="viewer-status">Cargando documento PDF...</div>}
        {error && <div className="viewer-error">{error}</div>}
        {!error && (
          <div className="pdf-canvas-wrapper">
            <canvas ref={canvasRef} />
          </div>
        )}
      </div>
    </div>
  );
};
