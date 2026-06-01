"use client";

import * as React from "react";

interface ToastContextValue {
  toasts: Toast[];
  addToast: (toast: Omit<Toast, "id">) => void;
  removeToast: (id: string) => void;
}

interface Toast {
  id: string;
  title: string;
  description?: string;
  type: "success" | "error" | "info";
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<Toast[]>([]);

  const addToast = React.useCallback((toast: Omit<Toast, "id">) => {
    const id = Math.random().toString(36).substr(2, 9);
    setToasts((prev) => [...prev, { ...toast, id }]);

    // Auto remove after 5 seconds
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const removeToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toasts, addToast, removeToast }}>
      {children}
      <ToastContainer />
    </ToastContext.Provider>
  );
}

function ToastContainer() {
  const context = React.useContext(ToastContext);
  if (!context) return null;

  return (
    <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:w-80 z-50 flex flex-col gap-2">
      {context.toasts.map((toast) => (
        <div
          key={toast.id}
          className="w-full rounded-lg border p-4 shadow-lg animate-toast-in overflow-hidden"
          style={{
            backgroundColor: 'var(--bg-secondary)',
            borderColor: toast.type === "error"
              ? '#ef4444'
              : toast.type === "success"
              ? '#22c55e'
              : 'var(--border-color)',
          }}
        >
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium break-words" style={{ color: 'var(--text-primary)' }}>{toast.title}</p>
              {toast.description && (
                <p className="text-sm break-words line-clamp-3" style={{ color: 'var(--text-secondary)' }}>
                  {toast.description.length > 150
                    ? toast.description.slice(0, 147) + '...'
                    : toast.description}
                </p>
              )}
            </div>
            <button
              onClick={() => context.removeToast(toast.id)}
              className="transition-colors"
              style={{ color: 'var(--text-muted)' }}
              onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
              onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
            >
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function useToast() {
  const context = React.useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return {
    toast: (toast: Omit<Toast, "id">) => context.addToast(toast),
    success: (title: string, description?: string) =>
      context.addToast({ type: "success", title, description }),
    error: (title: string, description?: string) =>
      context.addToast({ type: "error", title, description }),
    info: (title: string, description?: string) =>
      context.addToast({ type: "info", title, description }),
  };
}
