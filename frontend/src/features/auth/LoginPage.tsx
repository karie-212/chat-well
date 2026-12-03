import { LogIn, MessageSquare, Moon, Sun } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError } from "../../shared/api/httpClient";
import { useTheme } from "../../shared/hooks/useTheme";
import { useAuth } from "./AuthContext";

export function LoginPage() {
  const { login } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Đăng nhập thất bại");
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <div className="rounded-[8px] border border-[var(--color-danger-soft-border)] bg-[var(--color-danger-soft-bg)] px-3 py-2 text-[13px] text-[var(--color-danger-soft-fg)]">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="email"
              className="mb-1.5 block text-[13px] font-medium text-[var(--color-text-secondary)]"
            >
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="cw-field"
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
            <input
              id="password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="cw-field"
              placeholder="••••••••"
            />
          </div>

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
