import { Eye, EyeOff, LogIn, MessageSquare, Moon, Sun } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTheme } from "../../shared/hooks/useTheme";
import { useToast } from "../../shared/ui/Toast";
import { useAuth } from "./AuthContext";
import { extractLoginError, validateLogin, type LoginField } from "./authValidation";

export function LoginPage() {
  const { login } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const toast = useToast();
  const navigate = useNavigate();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [invalidField, setInvalidField] = useState<LoginField | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const validationError = validateLogin(email, password);
    if (validationError) {
      setInvalidField(validationError.field);
      toast.error(validationError.message);
      if (validationError.field === "email") {
        emailRef.current?.focus();
      } else {
        passwordRef.current?.focus();
      }
      return;
    }

    setInvalidField(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password, rememberMe);
      toast.clear();
      navigate("/", { replace: true });
    } catch (err) {
      const { field, message } = extractLoginError(err);
      setInvalidField(field);
      toast.error(message);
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
              Đăng nhập Chat-Well
            </h1>
            <p className="text-[13px] text-[var(--color-text-muted)]">
              Chào mừng quay lại workspace của bạn
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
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
              autoComplete="email"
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
              Mật khẩu
            </label>
            <div className="relative">
              <input
                ref={passwordRef}
                id="password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                aria-invalid={invalidField === "password"}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (invalidField === "password") setInvalidField(null);
                }}
                className={
                  invalidField === "password" ? "cw-field cw-field--error pr-10" : "cw-field pr-10"
                }
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                aria-pressed={showPassword}
                title={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                className="absolute top-1/2 right-1.5 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[6px] text-[var(--color-text-muted)] transition hover:bg-[var(--color-neutral-100)] hover:text-[var(--color-text-primary)]"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <label
            htmlFor="rememberMe"
            className="flex cursor-pointer items-center gap-2 select-none text-[13px] text-[var(--color-text-secondary)]"
          >
            <input
              id="rememberMe"
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="h-4 w-4 cursor-pointer rounded-[4px] border border-[var(--color-border-input)] accent-[var(--color-action-primary)]"
            />
            <span>Ghi nhớ đăng nhập</span>
          </label>

          <button type="submit" disabled={submitting} className="cw-btn cw-btn-primary w-full">
            <LogIn size={16} />
            <span>{submitting ? "Đang đăng nhập..." : "Đăng nhập"}</span>
          </button>
        </form>

        <p className="mt-5 text-center text-[13px] text-[var(--color-text-muted)]">
          Chưa có tài khoản?{" "}
          <Link
            to="/register"
            className="font-semibold text-[var(--color-action-primary)] hover:underline"
          >
            Đăng ký
          </Link>
        </p>
      </div>
    </main>
  );
}
