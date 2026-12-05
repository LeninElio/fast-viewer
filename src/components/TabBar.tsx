import React from "react";
import { AlertCircle, FileText, X } from "lucide-react";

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
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activePath,
  onSelect,
  onClose,
}) => {
  if (tabs.length === 0) return null;

  return (
    <div className="tabbar" role="tablist" aria-label="Documentos abiertos">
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
              <FileText size={13} />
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
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
