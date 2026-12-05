import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ChevronLeft, ChevronRight, FileText, Plus, X } from "lucide-react";

export interface DocumentTab {
  path: string;
  name: string;
  deleted?: boolean;
  page?: number;
  zoom?: number;
  scrollTop?: number;
}

interface TabBarProps {
  tabs: DocumentTab[];
  activePath: string | null;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
  onAdd: () => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activePath,
  onSelect,
  onClose,
  onAdd,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollButtons = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    const el = scrollerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(updateScrollButtons);
    observer.observe(el);
    return () => observer.disconnect();
  }, [tabs.length, updateScrollButtons]);

  // Keep the active tab visible when switching or opening tabs
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !activePath) return;
    const activeNode = el.querySelector<HTMLElement>('[aria-selected="true"]');
    if (activeNode) {
      activeNode.scrollIntoView({
        behavior: "smooth",
        inline: "nearest",
        block: "nearest",
      });
    }
    requestAnimationFrame(updateScrollButtons);
  }, [activePath, tabs.length, updateScrollButtons]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta !== 0) {
      e.preventDefault();
      el.scrollLeft += delta;
      updateScrollButtons();
    }
  };

  const scrollByAmount = (delta: number) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: "smooth" });
  };

  return (
    <div className="tabbar-inline">
      {tabs.length > 0 && canScrollLeft && (
        <button
          type="button"
          className="tabbar-scroll-btn"
          onClick={() => scrollByAmount(-200)}
          title="Desplazar pestañas a la izquierda"
          aria-label="Desplazar pestañas a la izquierda"
        >
          <ChevronLeft size={14} />
        </button>
      )}

      {tabs.length > 0 && (
        <div
          ref={scrollerRef}
          className="tabbar"
          role="tablist"
          aria-label="Documentos abiertos"
          onWheel={handleWheel}
          onScroll={updateScrollButtons}
        >
          {tabs.map((tab) => {
            const isActive = tab.path === activePath;
            return (
              <div
                key={tab.path}
                role="tab"
                aria-selected={isActive}
                className={`tab-item ${isActive ? "active" : ""} ${tab.deleted ? "deleted" : ""}`}
                onClick={() => onSelect(tab.path)}
                onMouseDown={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    onClose(tab.path);
                  }
                }}
                title={tab.deleted ? `${tab.path} (eliminado en disco)` : tab.path}
              >
                {tab.deleted ? (
                  <AlertCircle size={13} className="tab-deleted-icon" />
                ) : (
                  <FileText size={13} className="tab-file-icon" />
                )}
                <span className="tab-title">{tab.name}</span>
                <button
                  type="button"
                  className="tab-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose(tab.path);
                  }}
                  title="Cerrar pestaña (Ctrl+W)"
                  aria-label={`Cerrar ${tab.name}`}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {tabs.length > 0 && canScrollRight && (
        <button
          type="button"
          className="tabbar-scroll-btn"
          onClick={() => scrollByAmount(200)}
          title="Desplazar pestañas a la derecha"
          aria-label="Desplazar pestañas a la derecha"
        >
          <ChevronRight size={14} />
        </button>
      )}

      <button
        type="button"
        className="tabbar-add-btn"
        onClick={onAdd}
        title="Abrir archivo(s) (Ctrl+O)"
        aria-label="Abrir archivo"
      >
        <Plus size={15} />
      </button>

      <div className="titlebar-drag-spacer" data-tauri-drag-region />
    </div>
  );
};
