import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, Info, X } from 'lucide-react';

interface ToastItem {
  id: number;
  message: string;
  tone?: 'ok' | 'info' | 'warn';
}

const ToastContext = createContext<(msg: string, tone?: 'ok' | 'info' | 'warn') => void>(() => {});

export const useToast = () => useContext(ToastContext);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string, tone: 'ok' | 'info' | 'warn' = 'ok') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  return (
    <ToastContext.Provider value={pushToast}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-5 right-5 z-[80] flex flex-col gap-2 pointer-events-none max-w-sm"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto animate-rise flex items-center gap-2.5 px-4 py-2.5 rounded-full border shadow-[var(--shadow-3)] text-xs font-medium"
            style={{
              background: 'var(--surface)',
              borderColor:
                t.tone === 'warn'
                  ? 'var(--dio-coral-deep)'
                  : t.tone === 'info'
                  ? 'var(--dio-sky-deep)'
                  : 'var(--dio-mint-deep)',
              color: 'var(--text)',
            }}
          >
            {t.tone === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--dio-mint-deep)' }} />
            ) : (
              <Info
                className="w-4 h-4 shrink-0"
                style={{ color: t.tone === 'warn' ? 'var(--dio-coral-deep)' : 'var(--dio-sky-deep)' }}
              />
            )}
            <span>{t.message}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              className="opacity-60 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
