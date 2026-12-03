import { ArrowLeft, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../../shared/api/httpClient";
import { useToast } from "../../shared/ui/Toast";
import { acceptInvite } from "./workspaceApi";

export function AcceptInvitePage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancelled = false;
    acceptInvite(token)
      .then((joined) => {
        if (cancelled) return;
        toast.success(`Đã tham gia workspace ${joined.name}`);
        navigate("/", { replace: true });
      })
      .catch((err) => {
        if (cancelled) return;
        setFailed(true);
        toast.error(getApiErrorMessage(err, "Không thể chấp nhận lời mời"));
      });
    return () => {
      cancelled = true;
    };
  }, [token, navigate, toast]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--color-bg-page)] px-4">
      <div className="cw-card w-full max-w-[380px] p-6 text-center">
        {failed || !token ? (
          <>
            <p className="text-[14px] text-[var(--color-text-secondary)]">
              Không thể tham gia workspace từ lời mời này.
            </p>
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
