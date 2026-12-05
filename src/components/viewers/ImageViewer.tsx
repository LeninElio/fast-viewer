import React, { useRef, useState } from "react";
import { Maximize2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";

interface ImageViewerProps {
  url: string;
  fileName: string;
  mime: string;
  isSvg: boolean;
}

export const ImageViewer: React.FC<ImageViewerProps> = ({
  url,
  fileName,
  mime,
  isSvg,
}) => {
  const [scale, setScale] = useState(1);
  const [fitMode, setFitMode] = useState(true);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(
    null,
  );

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    setFitMode(false);
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setScale((prev) => Math.min(8, Math.max(0.1, +(prev * factor).toFixed(3))));
  };

  const resetView = () => {
    setFitMode(true);
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  return (
    <div className="viewer-container">
      <div className="viewer-stage">
        <div
          className={`image-viewport ${panning ? "panning" : ""}`}
          onWheel={handleWheel}
          onMouseDown={(e) => {
            if (fitMode) return;
            setPanning(true);
            panStartRef.current = {
              x: e.clientX,
              y: e.clientY,
              ox: offset.x,
              oy: offset.y,
            };
          }}
          onMouseMove={(e) => {
            if (!panning || !panStartRef.current) return;
            setOffset({
              x: panStartRef.current.ox + (e.clientX - panStartRef.current.x),
              y: panStartRef.current.oy + (e.clientY - panStartRef.current.y),
            });
          }}
          onMouseUp={() => {
            setPanning(false);
            panStartRef.current = null;
          }}
          onMouseLeave={() => {
            setPanning(false);
            panStartRef.current = null;
          }}
        >
          <img
            src={url}
            alt={fileName}
            draggable={false}
            className={fitMode ? "image-fit" : "image-free"}
            style={
              fitMode
                ? undefined
                : {
                    transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
                  }
            }
          />
        </div>

        <div className="floating-dock-anchor">
          <div className="floating-dock" role="toolbar" aria-label="Controles de imagen">
            <div className="dock-group">
              <button
                type="button"
                className="dock-btn"
                onClick={() => {
                  setFitMode(false);
                  setScale((s) => Math.max(0.1, +(s * 0.85).toFixed(2)));
                }}
                title="Alejar"
                aria-label="Alejar"
              >
                <ZoomOut size={15} />
              </button>
              <span className="dock-value">
                {fitMode ? "Ajustar" : `${Math.round(scale * 100)}%`}
              </span>
              <button
                type="button"
                className="dock-btn"
                onClick={() => {
                  setFitMode(false);
                  setScale((s) => Math.min(8, +(s * 1.15).toFixed(2)));
                }}
                title="Acercar"
                aria-label="Acercar"
              >
                <ZoomIn size={15} />
              </button>
            </div>

            <span className="dock-divider" aria-hidden="true" />

            <div className="dock-group">
              <button
                type="button"
                className="dock-pill-btn"
                onClick={() => {
                  setFitMode(false);
                  setScale(1);
                  setOffset({ x: 0, y: 0 });
                }}
                title="Tamaño real (100%)"
              >
                <Maximize2 size={13} />
                100%
              </button>
              <button
                type="button"
                className="dock-pill-btn"
                onClick={resetView}
                title="Ajustar a la ventana"
              >
                <RotateCcw size={13} />
                Ajustar
              </button>
            </div>

            <span className="dock-divider" aria-hidden="true" />

            <span className="dock-meta">
              {mime}
              {isSvg ? " · SVG" : ""}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
