import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  FileText,
  Plus,
  X,
  XCircle,
} from "lucide-react";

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
  onCloseLeft: (path: string) => void;
  onCloseRight: (path: string) => void;
  onCloseAll: () => void;
  onAdd: () => void;
}

type PopoverElement = HTMLDivElement & {
  showPopover: (options?: { source?: HTMLElement }) => void;
  hidePopover: () => void;
};

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activePath,
  onSelect,
  onClose,
  onCloseLeft,
  onCloseRight,
  onCloseAll,
  onAdd,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();

  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [menuTargetPath, setMenuTargetPath] = useState<string | null>(null);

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

  // Focus first enabled item when context menu opens; clear target when closed
  useEffect(() => {
    const menuEl = menuRef.current;
    if (!menuEl) return;

    const handleToggle = (event: Event) => {
      const toggleEvent = event as ToggleEvent;
      if (toggleEvent.newState === "open") {
        const firstBtn = menuEl.querySelector<HTMLButtonElement>(
          'button[role="menuitem"]:not(:disabled)',
        );
        firstBtn?.focus();
      } else {
        setMenuTargetPath(null);
      }
    };

    menuEl.addEventListener("toggle", handleToggle);
    return () => menuEl.removeEventListener("toggle", handleToggle);
  }, []);

  const hideContextMenu = useCallback(() => {
    const menuEl = menuRef.current as PopoverElement | null;
    if (!menuEl) return;
    try {
      if (menuEl.matches(":popover-open")) {
        menuEl.hidePopover();
      }
    } catch {
      // Ignore if popover is already closed
    }
    setMenuTargetPath(null);
  }, []);

  const handleTabContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>, tabPath: string) => {
      e.preventDefault();
      e.stopPropagation();

      const menuEl = menuRef.current as PopoverElement | null;
      const anchorEl = anchorRef.current;
      if (!menuEl || !anchorEl) return;

      const isKeyboardTrigger = e.clientX === 0 && e.clientY === 0;
      const rect = e.currentTarget.getBoundingClientRect();
      const x = isKeyboardTrigger ? rect.left : e.clientX;
      const y = isKeyboardTrigger ? rect.bottom : e.clientY;

      setMenuTargetPath(tabPath);

      try {
        if (menuEl.matches(":popover-open")) {
          menuEl.hidePopover();
        }
      } catch {
        // Ignore
      }

      const supportsAnchor =
        typeof CSS !== "undefined" &&
        CSS.supports("position-area: block-end span-inline-end");

      if (supportsAnchor) {
        anchorEl.style.left = `${x}px`;
        anchorEl.style.top = `${y}px`;
        menuEl.style.removeProperty("left");
        menuEl.style.removeProperty("top");
        try {
          menuEl.showPopover({ source: anchorEl });
        } catch {
          menuEl.showPopover();
        }
      } else {
        menuEl.style.left = `${x}px`;
        menuEl.style.top = `${y}px`;
        menuEl.showPopover();
        const menuRect = menuEl.getBoundingClientRect();
        const clampedX = Math.max(
          4,
          Math.min(x, window.innerWidth - menuRect.width - 4),
        );
        const clampedY = Math.max(
          4,
          Math.min(y, window.innerHeight - menuRect.height - 4),
        );
        menuEl.style.left = `${clampedX}px`;
        menuEl.style.top = `${clampedY}px`;
      }
    },
    [],
  );

  const handleMenuKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (Object.hasOwn(HTMLElement.prototype, "focusGroup")) {
        return;
      }
      const items = Array.from(
        e.currentTarget.querySelectorAll<HTMLButtonElement>(
          'button[role="menuitem"]:not(:disabled)',
        ),
      );
      if (items.length === 0) return;

      const currentIdx = items.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      let nextIdx = -1;

      if (e.key === "ArrowDown") {
        nextIdx = currentIdx === -1 ? 0 : (currentIdx + 1) % items.length;
      } else if (e.key === "ArrowUp") {
        nextIdx =
          currentIdx === -1
            ? items.length - 1
            : (currentIdx - 1 + items.length) % items.length;
      } else if (e.key === "Home") {
        nextIdx = 0;
      } else if (e.key === "End") {
        nextIdx = items.length - 1;
      }

      if (nextIdx !== -1) {
        e.preventDefault();
        items[nextIdx].focus();
      }
    },
    [],
  );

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

  const targetIndex = menuTargetPath
    ? tabs.findIndex((t) => t.path === menuTargetPath)
    : -1;
  const hasLeft = targetIndex > 0;
  const hasRight = targetIndex !== -1 && targetIndex < tabs.length - 1;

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
                onContextMenu={(e) => handleTabContextMenu(e, tab.path)}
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

      <span ref={anchorRef} className="tab-menu-anchor" aria-hidden="true" />
      <div
        ref={menuRef}
        id={menuId}
        className="tab-context-menu"
        onContextMenu={(e) => e.preventDefault()}
        {...({ popover: "auto" } as Record<string, string>)}
      >
        <div
          className="tab-context-menu-list"
          role="menu"
          aria-label="Opciones de pestaña"
          onKeyDown={handleMenuKeyDown}
          {...({ focusgroup: "menu nomemory" } as Record<string, string>)}
        >
          <button
            type="button"
            role="menuitem"
            className="tab-context-menu-item"
            disabled={!menuTargetPath}
            onClick={() => {
              if (menuTargetPath) {
                onClose(menuTargetPath);
              }
              hideContextMenu();
            }}
          >
            <X size={14} aria-hidden="true" />
            <span>Cerrar archivo</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className="tab-context-menu-item"
            disabled={!hasLeft}
            onClick={() => {
              if (menuTargetPath) {
                onCloseLeft(menuTargetPath);
              }
              hideContextMenu();
            }}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Cerrar a la izquierda</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className="tab-context-menu-item"
            disabled={!hasRight}
            onClick={() => {
              if (menuTargetPath) {
                onCloseRight(menuTargetPath);
              }
              hideContextMenu();
            }}
          >
            <ArrowRight size={14} aria-hidden="true" />
            <span>Cerrar a la derecha</span>
          </button>

          <hr className="tab-context-menu-sep" />

          <button
            type="button"
            role="menuitem"
            className="tab-context-menu-item danger"
            disabled={tabs.length === 0}
            onClick={() => {
              onCloseAll();
              hideContextMenu();
            }}
          >
            <XCircle size={14} aria-hidden="true" />
            <span>Cerrar todos</span>
          </button>
        </div>
      </div>
    </div>
  );
};
