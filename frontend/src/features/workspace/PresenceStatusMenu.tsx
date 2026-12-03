import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getApiErrorMessage } from "../../shared/api/httpClient";
import { Select } from "../../shared/ui/Select";
import { useToast } from "../../shared/ui/Toast";
import {
  updateMyPresence,
  type PresenceStatus,
  type UserPresence,
} from "../channel/channelApi";

const QUICK_EMOJIS = ["🎧", "💼", "☕", "🌴", "🔥", "💬", "🎯", "🤒"];

const STATUS_OPTIONS: { value: PresenceStatus; label: string; desc: string }[] = [
  { value: "ONLINE", label: "Trực tuyến", desc: "Đang sẵn sàng trao đổi" },
  { value: "IDLE", label: "Tạm vắng", desc: "Sẽ tự chuyển sau 5 phút không thao tác" },
  { value: "DND", label: "Không làm phiền", desc: "Tắt âm báo và thông báo đẩy" },
  { value: "INVISIBLE", label: "Ẩn danh", desc: "Hiển thị ngoại tuyến với người khác" },
];

// eslint-disable-next-line react-refresh/only-export-components
export function getPresenceDotClass(status: PresenceStatus): string {
  switch (status) {
    case "ONLINE":
      return "bg-emerald-500";
    case "IDLE":
      return "bg-amber-400";
    case "DND":
      return "bg-rose-500";
    default:
      return "bg-[var(--color-neutral-200)]";
  }
}

// eslint-disable-next-line react-refresh/only-export-components
export function getPresenceLabel(status: PresenceStatus): string {
  switch (status) {
    case "ONLINE":
      return "Trực tuyến";
    case "IDLE":
      return "Tạm vắng";
    case "DND":
      return "Không làm phiền";
    case "INVISIBLE":
      return "Ẩn danh";
    default:
      return "Ngoại tuyến";
  }
}

interface PresenceStatusMenuProps {
  myPresence: UserPresence | undefined;
  displayName: string;
  initials: string;
  workspaceId: string | null;
  placement?: "bottom" | "top";
}

export function PresenceStatusMenu({
  myPresence,
  displayName,
  initials,
  workspaceId,
  placement = "bottom",
}: PresenceStatusMenuProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const rootRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [customEmoji, setCustomEmoji] = useState(myPresence?.customEmoji ?? "");
  const [customText, setCustomText] = useState(myPresence?.customText ?? "");
  const [expiresInMinutes, setExpiresInMinutes] = useState("60");

  const currentStatus: PresenceStatus = myPresence?.status ?? "ONLINE";

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const updateMutation = useMutation({
    mutationFn: updateMyPresence,
    onSuccess: (updated) => {
      queryClient.setQueryData(["my-presence"], updated);
      if (workspaceId) {
        queryClient.invalidateQueries({ queryKey: ["workspace-presence", workspaceId] });
      }
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Không thể cập nhật trạng thái")),
  });

  function handleToggle() {
    if (!open) {
      setCustomEmoji(myPresence?.customEmoji ?? "");
      setCustomText(myPresence?.customText ?? "");
    }
    setOpen((v) => !v);
  }

  function handleSelectStatus(nextStatus: PresenceStatus) {
    updateMutation.mutate({
      status: nextStatus,
      customEmoji: myPresence?.customEmoji ?? undefined,
      customText: myPresence?.customText ?? undefined,
    });
  }

  function handleSaveCustom() {
    updateMutation.mutate(
      {
        status: currentStatus === "OFFLINE" ? "ONLINE" : currentStatus,
        customEmoji: customEmoji.trim() || undefined,
        customText: customText.trim() || undefined,
        expiresInMinutes: Number(expiresInMinutes) || 0,
      },
      {
        onSuccess: () => {
          toast.success("Đã cập nhật trạng thái");
          setOpen(false);
        },
      },
    );
  }

  function handleClearCustom() {
    setCustomEmoji("");
    setCustomText("");
    updateMutation.mutate({
      status: currentStatus === "OFFLINE" ? "ONLINE" : currentStatus,
      customEmoji: "",
      customText: "",
      expiresInMinutes: 0,
    });
  }

  const isTop = placement === "top";

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${displayName} · ${getPresenceLabel(currentStatus)}${
          myPresence?.customText ? ` — ${myPresence.customText}` : ""
        }`}
        className={`group cw-btn cw-btn-ghost !font-medium !text-[var(--color-text-primary)] ${
          isTop
            ? "w-full justify-between !h-9 !gap-2 !px-2 !text-[13px]"
            : "!h-8 !gap-2 !pl-1.5 !pr-2 !text-[13px]"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-avatar-bg)] text-[11px] font-bold text-[var(--color-avatar-fg)]">
            {initials}
            <span
              className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ${
                open ? "ring-[var(--color-neutral-100)]" : "ring-[var(--color-bg-surface)]"
              } group-hover:ring-[var(--color-neutral-100)] group-focus-visible:ring-[var(--color-neutral-100)] group-active:ring-[var(--color-neutral-200)] ${getPresenceDotClass(
                currentStatus,
              )}`}
            />
          </span>
          <span className={isTop ? "truncate" : "hidden max-w-[120px] truncate sm:inline"}>
            {displayName}
          </span>
          {myPresence?.customEmoji && (
            <span className={isTop ? "shrink-0 text-[13px]" : "hidden text-[13px] sm:inline"}>
              {myPresence.customEmoji}
            </span>
          )}
        </span>
        {isTop ? (
          <ChevronUp
            size={14}
            aria-hidden="true"
            className={`shrink-0 text-[var(--color-text-muted)] transition-transform duration-150 ${
              open ? "rotate-180" : ""
            }`}
          />
        ) : (
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={`shrink-0 text-[var(--color-text-muted)] transition-transform duration-150 ${
              open ? "rotate-180" : ""
            }`}
          />
        )}
      </button>

      {open && (
        <div
          className={`cw-card absolute z-50 w-72 max-w-[calc(100vw-80px)] p-3 ${
            isTop ? "bottom-full left-0 mb-1.5" : "top-full right-0 mt-1.5"
          }`}
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              Trạng thái hiện diện
            </span>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => setOpen(false)}
              className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
            >
              <X size={14} />
            </button>
          </div>

          <div role="menu" className="space-y-1">
            {STATUS_OPTIONS.map((opt) => {
              const active = currentStatus === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => handleSelectStatus(opt.value)}
                  className="cw-menu-item rounded-[8px] px-2.5 py-1.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${getPresenceDotClass(
                        opt.value,
                      )}`}
                    />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[var(--color-text-primary)]">
                        {opt.label}
                      </div>
                      <div className="truncate text-[11px] text-[var(--color-text-muted)]">
                        {opt.desc}
                      </div>
                    </div>
                  </div>
                  {active && <Check size={14} className="shrink-0 text-[var(--color-action-primary)]" />}
                </button>
              );
            })}
          </div>

          <div className="mt-3 border-t border-[var(--color-border-subtle)] pt-3">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[var(--color-text-secondary)]">
                Trạng thái tùy chỉnh
              </span>
              {(myPresence?.customText || myPresence?.customEmoji) && (
                <button
                  type="button"
                  onClick={handleClearCustom}
                  className="cw-btn cw-btn-ghost !h-6 !px-2 !text-[11.5px] !font-medium hover:!text-[var(--color-danger)]"
                >
                  Xóa
                </button>
              )}
            </div>

            <div className="mb-2 flex flex-wrap gap-1">
              {QUICK_EMOJIS.map((em) => {
                const selected = customEmoji === em;
                return (
                  <button
                    key={em}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setCustomEmoji(selected ? "" : em)}
                    className={`flex h-7 w-7 cursor-pointer select-none items-center justify-center rounded-[6px] border text-[14px] transition-colors duration-120 ${
                      selected
                        ? "border-[var(--color-action-primary)] bg-[var(--color-brand-soft)] active:opacity-80"
                        : "border-transparent hover:bg-[var(--color-neutral-100)] focus-visible:border-[var(--color-border-focus)] focus-visible:bg-[var(--color-neutral-100)] active:bg-[var(--color-neutral-200)]"
                    }`}
                  >
                    {em}
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              maxLength={80}
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              placeholder="Ví dụ: Đang họp, đi ăn trưa..."
              className="cw-field cw-field--sm"
            />

            <div className="mt-2 flex items-center gap-2">
              <Select
                value={expiresInMinutes}
                onChange={setExpiresInMinutes}
                className="flex-1"
                options={[
                  { value: "30", label: "Xóa sau 30 phút" },
                  { value: "60", label: "Xóa sau 1 giờ" },
                  { value: "240", label: "Xóa sau 4 giờ" },
                  { value: "1440", label: "Xóa sau 24 giờ" },
                  { value: "0", label: "Không tự xóa" },
                ]}
              />
              <button
                type="button"
                disabled={updateMutation.isPending}
                onClick={handleSaveCustom}
                className="cw-btn cw-btn-primary cw-btn--sm"
              >
                Lưu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
