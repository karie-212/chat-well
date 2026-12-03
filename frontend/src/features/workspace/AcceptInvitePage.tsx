import { ArrowLeft, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ApiError } from "../../shared/api/httpClient";
import { acceptInvite } from "./workspaceApi";

export function AcceptInvitePage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      return;
    }
    acceptInvite(token)
      .then(() => navigate("/", { replace: true }))
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : "Không thể chấp nhận lời mời");
      });
  }, [token, navigate]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--color-bg-page)] px-4">
      <div className="cw-card w-full max-w-[380px] p-6 text-center">
        {error ? (
          <>
            <div className="rounded-[8px] border border-[var(--color-danger-soft-border)] bg-[var(--color-danger-soft-bg)] px-3 py-2 text-[13px] text-[var(--color-danger-soft-fg)]">
              {error}
            </div>
            <button
              type="button"
              onClick={() => navigate("/", { replace: true })}
              className="cw-btn cw-btn-secondary mt-4"
            >
              <ArrowLeft size={16} />
              <span>Về trang chính</span>
            </button>
          </>
        ) : (
          <div className="flex items-center justify-center gap-2 text-[14px] text-[var(--color-text-secondary)]">
            <Loader2 size={16} className="animate-spin" />
            <span>Đang tham gia workspace...</span>
          </div>
        )}
      </div>
    </main>
  );
}
