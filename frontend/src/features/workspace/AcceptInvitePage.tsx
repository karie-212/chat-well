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
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-slate-100">
      <div className="w-full max-w-sm rounded-xl border border-slate-800 bg-slate-900 p-6 text-center">
        {error ? (
          <>
            <p className="text-sm text-red-300">{error}</p>
            <button
              type="button"
              onClick={() => navigate("/", { replace: true })}
              className="mt-4 rounded-lg bg-slate-800 px-4 py-2 text-sm hover:bg-slate-700"
            >
              Về trang chính
            </button>
          </>
        ) : (
          <p className="text-sm text-slate-300">Đang tham gia workspace...</p>
        )}
      </div>
    </main>
  );
}
