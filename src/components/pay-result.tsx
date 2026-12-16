export function PayResult({ kind }: { kind: "success" | "cancel" }) {
  const success = kind === "success";

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-7 text-center shadow-sm">
        <div
          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full ${
            success
              ? "bg-emerald-100 text-emerald-700"
              : "bg-amber-100 text-amber-700"
          }`}
          aria-hidden="true"
        >
          {success ? (
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 6 9 17l-5-5" />
            </svg>
          ) : (
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          )}
        </div>

        <h1 className="mt-4 text-lg font-semibold text-zinc-900">
          {success
            ? "Payment received, you can return to the chat"
            : "Payment cancelled"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-zinc-500">
          {success
            ? "Your payment was confirmed. You can close this tab to return to the chat."
            : "No payment was taken. You can close this tab to return to the chat."}
        </p>
      </div>
    </main>
  );
}
