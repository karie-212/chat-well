import { AlertCircle, CheckCircle2, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

type ToastVariant = "error" | "success";

interface ToastItem {
  id: number;
  variant: ToastVariant;
  message: string;
}

interface ToastContextValue {
  error: (message: string) => void;
  success: (message: string) => void;
  dismiss: (id: number) => void;
  clear: () => void;
}

const TOAST_DURATION_MS = 4000;
const MAX_TOASTS = 3;

const VARIANT_STYLES: Record<
  ToastVariant,
  { border: string; iconBg: string; fg: string; role: "alert" | "status" }
> = {
  error: {
    border: "border-[var(--color-danger-soft-border)]",
    iconBg: "bg-[var(--color-danger-soft-bg)]",
    fg: "text-[var(--color-danger-soft-fg)]",
    role: "alert",
  },
  success: {
    border: "border-[var(--color-success-soft-border)]",
    iconBg: "bg-[var(--color-success-soft-bg)]",
    fg: "text-[var(--color-success-soft-fg)]",
    role: "status",
  },
};

const ToastContext = createContext<ToastContextValue | null>(null);

function ToastBanner({
  item,
  onDismiss,
}: {
  item: ToastItem;
  onDismiss: (id: number) => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(item.id), TOAST_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [item.id, onDismiss]);

  const style = VARIANT_STYLES[item.variant];

  return (
    <div
      role={style.role}
      className={`cw-toast-enter pointer-events-auto flex items-start gap-2.5 rounded-[10px] border ${style.border} bg-[var(--color-bg-surface)] px-3 py-2.5 text-[13px] text-[var(--color-text-primary)]`}
    >
      <span
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] ${style.iconBg} ${style.fg}`}
      >
        {item.variant === "error" ? (
          <AlertCircle size={14} strokeWidth={2.2} />
        ) : (
          <CheckCircle2 size={14} strokeWidth={2.2} />
        )}
      </span>
      <span className={`min-w-0 flex-1 leading-snug ${style.fg}`}>{item.message}</span>
      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        aria-label="Đóng thông báo"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-[var(--color-text-muted)] transition hover:bg-[var(--color-neutral-100)] hover:text-[var(--color-text-primary)]"
      >
        <X size={13} />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clear = useCallback(() => {
    setToasts([]);
  }, []);

  const push = useCallback((variant: ToastVariant, message: string) => {
    const id = ++nextIdRef.current;
    setToasts((prev) =>
      [
        ...prev.filter((item) => !(item.variant === variant && item.message === message)),
        { id, variant, message },
      ].slice(-MAX_TOASTS),
    );
  }, []);

  const error = useCallback((message: string) => push("error", message), [push]);
  const success = useCallback((message: string) => push("success", message), [push]);

  const value = useMemo(
    () => ({ error, success, dismiss, clear }),
    [error, success, dismiss, clear],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed top-16 left-1/2 z-[60] flex w-[calc(100%-2rem)] max-w-[380px] -translate-x-1/2 flex-col gap-2 sm:top-4"
        >
          {toasts.map((item) => (
            <ToastBanner key={item.id} item={item} onDismiss={dismiss} />
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return ctx;
}
