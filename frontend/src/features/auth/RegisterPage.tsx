import { MessageSquare, Moon, Sun, UserPlus } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTheme } from "../../shared/hooks/useTheme";
import { useToast } from "../../shared/ui/Toast";
import { useAuth } from "./AuthContext";
import { extractRegisterError, validateRegister, type RegisterField } from "./authValidation";

export function RegisterPage() {
  const { register } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const toast = useToast();
  const navigate = useNavigate();
  const displayNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [invalidField, setInvalidField] = useState<RegisterField | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function focusField(field: RegisterField | null) {
    if (field === "displayName") displayNameRef.current?.focus();
    else if (field === "email") emailRef.current?.focus();
    else if (field === "password") passwordRef.current?.focus();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const validationError = validateRegister(displayName, email, password);
    if (validationError) {
      setInvalidField(validationError.field);
      toast.error(validationError.message);
      focusField(validationError.field);
      return;
    }

    setInvalidField(null);
    setSubmitting(true);
    try {
      await register(email.trim(), password, displayName.trim());
      toast.clear();
      navigate("/", { replace: true });
    } catch (err) {
      const { field, message } = extractRegisterError(err);
      setInvalidField(field);
      toast.error(message);
      focusField(field);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-[var(--color-bg-page)] px-4">
      <button
        type="button"
        onClick={toggleTheme}
        title={theme === "dark" ? "Chuyển giao diện sáng" : "Chuyển giao diện tối"}
        className="cw-btn cw-btn-ghost cw-btn--icon fixed top-4 right-4"
      >
        {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
      </button>

      <div className="cw-card w-full max-w-[380px] p-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-[var(--color-brand-soft)] text-[var(--color-brand-soft-fg)]">
            <MessageSquare size={18} strokeWidth={2} />
          </span>
          <div>
            <h1 className="text-[18px] font-semibold leading-tight text-[var(--color-text-primary)]">
              Tạo tài khoản Chat-Well
            </h1>
            <p className="text-[13px] text-[var(--color-text-muted)]">
              Bắt đầu trò chuyện cùng đội nhóm
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="displayName"
              className="mb-1.5 block text-[13px] font-medium text-[var(--color-text-secondary)]"
            >
              Tên hiển thị
            </label>
            <input
              ref={displayNameRef}
              id="displayName"
              type="text"
              required
              maxLength={50}
              aria-invalid={invalidField === "displayName"}
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                if (invalidField === "displayName") setInvalidField(null);
              }}
              className={invalidField === "displayName" ? "cw-field cw-field--error" : "cw-field"}
              placeholder="Nguyễn Văn A"
            />
          </div>

          <div>
            <label
              htmlFor="email"
              className="mb-1.5 block text-[13px] font-medium text-[var(--color-text-secondary)]"
            >
              Email
            </label>
            <input
              ref={emailRef}
              id="email"
              type="email"
              required
              aria-invalid={invalidField === "email"}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (invalidField === "email") setInvalidField(null);
              }}
              className={invalidField === "email" ? "cw-field cw-field--error" : "cw-field"}
              placeholder="ban@example.com"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1.5 block text-[13px] font-medium text-[var(--color-text-secondary)]"
            >
              Mật khẩu (tối thiểu 8 ký tự)
            </label>
            <input
              ref={passwordRef}
              id="password"
              type="password"
              required
              minLength={8}
              aria-invalid={invalidField === "password"}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (invalidField === "password") setInvalidField(null);
              }}
              className={invalidField === "password" ? "cw-field cw-field--error" : "cw-field"}
              placeholder="••••••••"
            />
          </div>

          <button type="submit" disabled={submitting} className="cw-btn cw-btn-primary w-full">
            <UserPlus size={16} />
            <span>{submitting ? "Đang tạo tài khoản..." : "Đăng ký"}</span>
          </button>
        </form>

        <p className="mt-5 text-center text-[13px] text-[var(--color-text-muted)]">
          Đã có tài khoản?{" "}
          <Link
            to="/login"
            className="font-semibold text-[var(--color-action-primary)] hover:underline"
          >
            Đăng nhập
          </Link>
        </p>
      </div>
    </main>
  );
}
