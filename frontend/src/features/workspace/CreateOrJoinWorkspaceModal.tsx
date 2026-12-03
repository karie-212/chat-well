import {
  Building2,
  KeyRound,
  Link2,
  Plus,
  RotateCcw,
  Sparkles,
  UserPlus,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { getApiErrorMessage } from "../../shared/api/httpClient";
import {
  extractCreateWorkspaceError,
  extractInviteToken,
  getInitials,
  slugify,
  validateCreateWorkspace,
  type WorkspaceFieldError,
} from "./workspaceUtils";

export type WorkspaceModalTab = "create" | "join";

interface CreateWorkspaceFormProps {
  isPending: boolean;
  onSubmit: (payload: { name: string; slug: string }) => Promise<unknown>;
  onCancel?: () => void;
  autoFocus?: boolean;
}

export function CreateWorkspaceForm({
  isPending,
  onSubmit,
  onCancel,
  autoFocus = false,
}: CreateWorkspaceFormProps) {
  const nameId = useId();
  const slugId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const slugInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [fieldError, setFieldError] = useState<WorkspaceFieldError | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  useEffect(() => {
    if (!autoFocus) return;
    requestAnimationFrame(() => nameInputRef.current?.focus());
  }, [autoFocus]);

  const trimmedName = name.trim();
  const suggestedSlug = slugify(name);
  const effectiveSlug = slug.trim() || suggestedSlug;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setGeneralError(null);

    const validationError = validateCreateWorkspace(name, slug);
    if (validationError) {
      setFieldError(validationError);
      if (validationError.field === "name") {
        nameInputRef.current?.focus();
      } else {
        slugInputRef.current?.focus();
      }
      return;
    }

    setFieldError(null);
    try {
      await onSubmit({ name: trimmedName, slug: effectiveSlug });
      setName("");
      setSlug("");
      setSlugTouched(false);
    } catch (err) {
      const parsed = extractCreateWorkspaceError(err);
      if (parsed.field) {
        setFieldError({ field: parsed.field, message: parsed.message });
        if (parsed.field === "name") {
          nameInputRef.current?.focus();
        } else {
          slugInputRef.current?.focus();
        }
      } else {
        setGeneralError(parsed.message);
      }
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="flex items-center gap-3 rounded-[10px] border border-[var(--color-border-default)] bg-[var(--color-neutral-50)] p-3">
        <div
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border text-[15px] font-bold transition-colors ${
            trimmedName
              ? "border-[var(--color-action-primary)] bg-[var(--color-brand-soft)] text-[var(--color-brand-soft-fg)]"
              : "border-[var(--color-border-default)] bg-[var(--color-bg-surface)] text-[var(--color-text-muted)]"
          }`}
        >
          {trimmedName ? getInitials(trimmedName) : <Building2 size={18} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[14px] font-semibold text-[var(--color-text-primary)]">
              {trimmedName || "Tên workspace mới"}
            </span>
            <span className="cw-badge cw-badge-brand shrink-0 !px-2 !py-0 !text-[11px]">
              OWNER
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1 truncate font-mono text-[12px] text-[var(--color-text-muted)]">
            <span>chat-well</span>
            <span>/</span>
            <span
              className={
                effectiveSlug
                  ? "text-[var(--color-text-secondary)]"
                  : "italic text-[var(--color-text-muted)]"
              }
            >
              {effectiveSlug || "slug-workspace"}
            </span>
          </div>
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label
            htmlFor={nameId}
            className="text-[12.5px] font-medium text-[var(--color-text-secondary)]"
          >
            Tên workspace <span className="text-[var(--color-danger)]">*</span>
          </label>
          <span className="font-mono text-[11px] text-[var(--color-text-muted)]">
            {name.length}/80
          </span>
        </div>
        <input
          ref={nameInputRef}
          id={nameId}
          type="text"
          maxLength={80}
          required
          aria-invalid={fieldError?.field === "name"}
          value={name}
          onChange={(e) => {
            const nextName = e.target.value;
            setName(nextName);
            if (!slugTouched) {
              setSlug(slugify(nextName));
            }
            if (fieldError?.field === "name") setFieldError(null);
            if (generalError) setGeneralError(null);
          }}
          placeholder="Ví dụ: Đội Kỹ Thuật, Product Studio..."
          className={fieldError?.field === "name" ? "cw-field cw-field--error" : "cw-field"}
        />
        {fieldError?.field === "name" && (
          <p className="mt-1 text-[12px] text-[var(--color-danger)]">{fieldError.message}</p>
        )}
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label
            htmlFor={slugId}
            className="text-[12.5px] font-medium text-[var(--color-text-secondary)]"
          >
            Đường dẫn định danh (Slug) <span className="text-[var(--color-danger)]">*</span>
          </label>
          {slugTouched && suggestedSlug && slug !== suggestedSlug && (
            <button
              type="button"
              onClick={() => {
                setSlug(suggestedSlug);
                setSlugTouched(false);
                if (fieldError?.field === "slug") setFieldError(null);
              }}
              className="inline-flex cursor-pointer items-center gap-1 text-[11.5px] font-medium text-[var(--color-action-primary)] hover:underline"
            >
              <RotateCcw size={11} />
              <span>Đồng bộ theo tên</span>
            </button>
          )}
        </div>
        <div
          className={`flex items-center overflow-hidden rounded-[8px] border bg-[var(--color-bg-surface)] transition-colors ${
            fieldError?.field === "slug"
              ? "border-[var(--color-danger)]"
              : "border-[var(--color-border-input)] focus-within:border-[var(--color-border-focus)] hover:border-[var(--color-border-focus)]"
          }`}
        >
          <span className="flex h-[38px] shrink-0 items-center border-r border-[var(--color-border-subtle)] bg-[var(--color-neutral-50)] px-3 font-mono text-[13px] text-[var(--color-text-muted)]">
            /
          </span>
          <input
            ref={slugInputRef}
            id={slugId}
            type="text"
            maxLength={50}
            required
            aria-invalid={fieldError?.field === "slug"}
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value.toLowerCase());
              setSlugTouched(true);
              if (fieldError?.field === "slug") setFieldError(null);
              if (generalError) setGeneralError(null);
            }}
            placeholder="doi-ky-thuat"
            className="h-[38px] w-full bg-transparent px-3 font-mono text-[13.5px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)]"
          />
        </div>
        {fieldError?.field === "slug" ? (
          <p className="mt-1 text-[12px] text-[var(--color-danger)]">{fieldError.message}</p>
        ) : (
          <p className="mt-1 text-[11.5px] text-[var(--color-text-muted)]">
            2–50 ký tự, gồm chữ thường không dấu, số và dấu gạch ngang. Tự động tạo từ tên.
          </p>
        )}
      </div>

      {generalError && (
        <div className="rounded-[8px] border border-[var(--color-danger-soft-border)] bg-[var(--color-danger-soft-bg)] px-3 py-2 text-[12.5px] text-[var(--color-danger-soft-fg)]">
          {generalError}
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="cw-btn cw-btn-secondary cw-btn--sm"
          >
            Hủy
          </button>
        )}
        <button
          type="submit"
          disabled={isPending}
          className={`cw-btn cw-btn-primary ${onCancel ? "cw-btn--sm" : "w-full"}`}
        >
          <Plus size={15} />
          <span>{isPending ? "Đang tạo..." : "Tạo workspace"}</span>
        </button>
      </div>
    </form>
  );
}

interface JoinWorkspaceFormProps {
  isPending: boolean;
  onSubmit: (token: string) => Promise<unknown>;
  onCancel?: () => void;
  autoFocus?: boolean;
}

export function JoinWorkspaceForm({
  isPending,
  onSubmit,
  onCancel,
  autoFocus = false,
}: JoinWorkspaceFormProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [rawInput, setRawInput] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!autoFocus) return;
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [autoFocus]);

  const parsed = extractInviteToken(rawInput);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!parsed.token) {
      setErrorMessage("Vui lòng dán mã lời mời hoặc đường link mời");
      inputRef.current?.focus();
      return;
    }

    setErrorMessage(null);
    try {
      await onSubmit(parsed.token);
      setRawInput("");
    } catch (err) {
      setErrorMessage(getApiErrorMessage(err, "Không thể tham gia workspace"));
      inputRef.current?.focus();
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="rounded-[10px] border border-[var(--color-border-default)] bg-[var(--color-neutral-50)] p-3 text-[12.5px] leading-relaxed text-[var(--color-text-secondary)]">
        <div className="flex items-start gap-2.5">
          <KeyRound size={16} className="mt-0.5 shrink-0 text-[var(--color-action-primary)]" />
          <div>
            Bạn có thể dán <strong className="font-semibold text-[var(--color-text-primary)]">mã lời mời</strong>{" "}
            hoặc <strong className="font-semibold text-[var(--color-text-primary)]">đường dẫn mời đầy đủ</strong>{" "}
            do quản trị viên workspace chia sẻ.
          </div>
        </div>
      </div>

      <div>
        <label
          htmlFor={inputId}
          className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-text-secondary)]"
        >
          Mã mời hoặc đường link mời <span className="text-[var(--color-danger)]">*</span>
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          aria-invalid={Boolean(errorMessage)}
          value={rawInput}
          onChange={(e) => {
            setRawInput(e.target.value);
            if (errorMessage) setErrorMessage(null);
          }}
          placeholder="Ví dụ: xY9k2a... hoặc http://localhost:5174/invite/..."
          className={errorMessage ? "cw-field cw-field--error font-mono" : "cw-field font-mono"}
        />

        {parsed.fromUrl && parsed.token && !errorMessage && (
          <div className="mt-1.5 flex items-center gap-1.5 text-[12px] text-[var(--color-success-soft-fg)]">
            <Link2 size={13} className="shrink-0" />
            <span className="truncate">
              Đã nhận diện mã mời: <code className="font-semibold">{parsed.token}</code>
            </span>
          </div>
        )}

        {errorMessage ? (
          <p className="mt-1 text-[12px] text-[var(--color-danger)]">{errorMessage}</p>
        ) : (
          !parsed.fromUrl && (
            <p className="mt-1 text-[11.5px] text-[var(--color-text-muted)]">
              Sau khi tham gia, bạn sẽ được chuyển ngay vào workspace mới.
            </p>
          )
        )}
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="cw-btn cw-btn-secondary cw-btn--sm"
          >
            Hủy
          </button>
        )}
        <button
          type="submit"
          disabled={isPending}
          className={`cw-btn cw-btn-primary ${onCancel ? "cw-btn--sm" : "w-full"}`}
        >
          <UserPlus size={15} />
          <span>{isPending ? "Đang tham gia..." : "Tham gia workspace"}</span>
        </button>
      </div>
    </form>
  );
}

interface CreateOrJoinWorkspaceModalProps {
  open: boolean;
  initialTab: WorkspaceModalTab;
  onClose: () => void;
  isCreating: boolean;
  isJoining: boolean;
  onCreateWorkspace: (payload: { name: string; slug: string }) => Promise<unknown>;
  onJoinWorkspace: (token: string) => Promise<unknown>;
}

export function CreateOrJoinWorkspaceModal({
  open,
  initialTab,
  onClose,
  isCreating,
  isJoining,
  onCreateWorkspace,
  onJoinWorkspace,
}: CreateOrJoinWorkspaceModalProps) {
  const titleId = useId();
  const [activeTab, setActiveTab] = useState<WorkspaceModalTab>(initialTab);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4 py-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="cw-card w-full max-w-[460px] overflow-hidden shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border-subtle)] px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--color-brand-soft)] text-[var(--color-brand-soft-fg)]">
              {activeTab === "create" ? <Sparkles size={17} /> : <UserPlus size={17} />}
            </span>
            <div>
              <h2
                id={titleId}
                className="text-[15.5px] font-semibold leading-tight text-[var(--color-text-primary)]"
              >
                {activeTab === "create" ? "Tạo Workspace mới" : "Tham gia Workspace"}
              </h2>
              <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">
                {activeTab === "create"
                  ? "Thiết lập không gian làm việc riêng cho đội nhóm của bạn"
                  : "Nhập mã mời hoặc link để gia nhập không gian có sẵn"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="cw-btn cw-btn-ghost !h-8 !w-8 !p-0"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-5 pt-4">
          <div
            role="tablist"
            aria-label="Chọn thao tác workspace"
            className="grid grid-cols-2 gap-1 rounded-[9px] border border-[var(--color-border-default)] bg-[var(--color-neutral-50)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "create"}
              onClick={() => setActiveTab("create")}
              className={`flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] text-[13px] font-semibold transition ${
                activeTab === "create"
                  ? "bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-xs"
                  : "text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              <Plus size={14} />
              <span>Tạo mới</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "join"}
              onClick={() => setActiveTab("join")}
              className={`flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] text-[13px] font-semibold transition ${
                activeTab === "join"
                  ? "bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-xs"
                  : "text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              <KeyRound size={14} />
              <span>Bằng mã mời</span>
            </button>
          </div>
        </div>

        <div className="p-5">
          {activeTab === "create" ? (
            <CreateWorkspaceForm
              key="modal-create"
              isPending={isCreating}
              onSubmit={onCreateWorkspace}
              onCancel={onClose}
              autoFocus
            />
          ) : (
            <JoinWorkspaceForm
              key="modal-join"
              isPending={isJoining}
              onSubmit={onJoinWorkspace}
              onCancel={onClose}
              autoFocus
            />
          )}
        </div>
      </div>
    </div>
  );
}
