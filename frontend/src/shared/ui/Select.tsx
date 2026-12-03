import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  size?: "sm" | "md";
  variant?: "field" | "ghost";
  icon?: ReactNode;
  className?: string;
  disabled?: boolean;
}

export function Select({
  value,
  onChange,
  options,
  placeholder = "Chọn...",
  size = "sm",
  variant = "field",
  icon,
  className = "",
  disabled = false,
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    function handleClickOutside(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const selected = options.find((opt) => opt.value === value);
  const isGhost = variant === "ghost";

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={
          isGhost
            ? "cw-btn cw-btn-ghost !h-8 !gap-1.5 !px-2.5 !text-[13px] !font-medium justify-between text-left"
            : `cw-field cw-select-field flex items-center justify-between gap-2 whitespace-nowrap text-left ${
                size === "sm" ? "cw-field--sm" : ""
              }`
        }
      >
        {icon && <span className="shrink-0">{icon}</span>}
        <span
          className={`min-w-0 flex-1 truncate ${
            isGhost
              ? ""
              : selected
                ? "text-[var(--color-text-primary)]"
                : "text-[var(--color-text-muted)]"
          }`}
        >
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          size={14}
          className={`shrink-0 opacity-75 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute z-50 mt-1 max-h-56 overflow-y-auto rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] p-1 ${
            isGhost ? "right-0 min-w-[192px]" : "right-0 left-0"
          }`}
        >
          {options.length === 0 ? (
            <div className="px-2.5 py-1.5 text-[12px] text-[var(--color-text-muted)]">
              Không có lựa chọn
            </div>
          ) : (
            options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`cw-menu-item px-2.5 py-1.5 text-[13px] ${
                    isSelected ? "font-semibold" : "font-medium"
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && <Check size={14} className="shrink-0 text-[var(--color-text-secondary)]" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
