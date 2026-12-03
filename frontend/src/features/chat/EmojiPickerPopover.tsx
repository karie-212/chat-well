import { useEffect, useRef } from "react";

const EMOJI_GROUPS: { label: string; emojis: string[] }[] = [
  {
    label: "Phổ biến",
    emojis: ["😀", "😂", "🥹", "😍", "🤔", "😎", "🥳", "😭", "😅", "🤯", "👍", "👏", "🙌", "🔥", "🎉", "❤️"],
  },
  {
    label: "Công việc",
    emojis: ["✅", "🚀", "💡", "📌", "📝", "💻", "🐛", "🔧", "⚡", "🎯", "📊", "☕", "🎧", "📅", "🔔", "👀"],
  },
  {
    label: "Trạng thái",
    emojis: ["🟢", "🟡", "🔴", "💤", "🏠", "🌴", "🍔", "🚗", "🤒", "🎮", "📚", "✨", "💯", "🙏", "🤝", "🫶"],
  },
];

interface EmojiPickerPopoverProps {
  onSelect: (emoji: string) => void;
  onClose: () => void;
  align?: "left" | "right";
  placement?: "top" | "bottom";
}

export function EmojiPickerPopover({
  onSelect,
  onClose,
  align = "left",
  placement = "top",
}: EmojiPickerPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className={`absolute z-40 w-72 rounded-[10px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] p-2.5 shadow-md ${
        placement === "bottom" ? "top-full mt-2" : "bottom-full mb-2"
      } ${align === "right" ? "right-0" : "left-0"}`}
    >
      <div className="max-h-56 space-y-2.5 overflow-y-auto pr-0.5">
        {EMOJI_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="mb-1 px-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              {group.label}
            </div>
            <div className="grid grid-cols-8 gap-0.5">
              {group.emojis.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onSelect(emoji)}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[6px] text-[17px] transition hover:bg-[var(--color-neutral-100)]"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
