import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ExternalLink, KeyRound, RefreshCw } from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { LuserfestivalLogo, TelegramIcon } from "@/components/Icons";

const BOT_USERNAME = (
  (import.meta.env.VITE_TELEGRAM_BOT_USERNAME as string | undefined) || "luserfestival_bot"
).replace(/^@/, "");

export function TelegramWelcomeScreen() {
  const { refreshProfile } = useAuth();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [webhookStatus, setWebhookStatus] = useState<"idle" | "checking" | "ready" | "fail">("idle");
  const processedTokenRef = useRef<string | null>(null);

  async function activateBotWebhook(silent = true) {
    if (!silent) setWebhookStatus("checking");
    try {
      const resp = await fetch("/api/telegram-webhook");
      const json = (await resp.json()) as { ok?: boolean };
      if (!silent) {
        setWebhookStatus(json.ok ? "ready" : "fail");
      }
    } catch {
      if (!silent) setWebhookStatus("fail");
    }
  }

  async function completeLogin(body: { token?: string; code?: string }) {
    setBusy(true);
    setError(null);
    try {
      const resp = await fetch("/api/bot-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await resp.json()) as {
        ok?: boolean;
        token_hash?: string;
        error?: string;
      };

      if (!resp.ok || !payload.token_hash) {
        throw new Error(payload.error || "Не удалось выполнить вход");
      }

      const { error: otpErr } = await supabase.auth.verifyOtp({
        token_hash: payload.token_hash,
        type: "magiclink",
      });
      if (otpErr) throw new Error(otpErr.message);

      await refreshProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка входа через Telegram");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    const params = new URLSearchParams(window.location.search);
    const authToken = params.get("auth_token");

    if (!authToken) {
      void activateBotWebhook(true);
      return;
    }

    if (processedTokenRef.current === authToken) return;
    processedTokenRef.current = authToken;

    window.history.replaceState({}, document.title, window.location.pathname);
    void completeLogin({ token: authToken });
  }, [refreshProfile]);

  async function handleCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) {
      setError("Введите 6-значный код из Telegram-бота");
      return;
    }
    await completeLogin({ code: digits });
  }

  const botDeepLink = `https://t.me/${BOT_USERNAME}?start=login`;

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4.5rem)] w-full max-w-md flex-col items-center justify-center px-4 py-12 text-center">
      <div className="glass animate-rise w-full rounded-3xl p-8">
        <div className="flex justify-center">
          <LuserfestivalLogo large />
        </div>

        <div className="mx-auto mt-6 flex size-16 items-center justify-center rounded-2xl bg-[#229ED9]/15 text-[#229ED9]">
          <TelegramIcon className="size-9" />
        </div>

        <h1 className="mt-5 text-2xl">Вход через Telegram-бота</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Нажмите кнопку ниже, чтобы получить 6-значный код в{" "}
          <span className="font-medium text-foreground">@{BOT_USERNAME}</span>, и введите его на
          сайте (или войдите по запасной ссылке из бота).
        </p>

        {!isSupabaseConfigured ? (
          <div className="mt-6 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-left text-xs text-destructive">
            <div className="flex items-center gap-2 font-bold">
              <AlertCircle className="size-4 shrink-0" />
              <span>Подключите проект Supabase</span>
            </div>
            <p className="mt-1.5 leading-relaxed">
              Добавьте <code>VITE_SUPABASE_URL</code>, <code>VITE_SUPABASE_ANON_KEY</code>,{" "}
              <code>SUPABASE_SERVICE_ROLE_KEY</code> и <code>TELEGRAM_BOT_TOKEN</code> в{" "}
              <strong>Vercel → Settings → Environment Variables</strong>.
            </p>
          </div>
        ) : busy ? (
          <div className="mt-6 rounded-2xl bg-[#229ED9]/10 p-4 text-sm font-medium text-[#229ED9]">
            Проверяем код и выполняем вход…
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            <a
              href={botDeepLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-12 w-full items-center justify-center gap-2.5 rounded-2xl bg-[#229ED9] px-5 text-sm font-bold text-white shadow-sm transition-opacity hover:opacity-90"
            >
              <TelegramIcon className="size-5" />
              <span>Получить код в @{BOT_USERNAME}</span>
              <ExternalLink className="size-4 opacity-80" />
            </a>

            <form onSubmit={(e) => void handleCodeSubmit(e)} className="space-y-3 pt-1">
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => {
                    setError(null);
                    setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                  }}
                  placeholder="000000"
                  className="h-12 w-full rounded-2xl border border-input bg-background pr-4 pl-10 text-center font-mono text-lg font-bold tracking-[0.35em] focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <button
                type="submit"
                disabled={code.length !== 6 || busy}
                className="inline-flex h-11 w-full items-center justify-center rounded-2xl bg-primary px-5 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-45"
              >
                Войти по коду
              </button>
            </form>

            <div className="rounded-2xl border border-border bg-muted/50 p-3.5 text-left text-xs text-muted-foreground space-y-1">
              <p>
                <strong className="text-foreground">1.</strong> Нажмите «Получить код» — откроется{" "}
                <strong>@{BOT_USERNAME}</strong>.
              </p>
              <p>
                <strong className="text-foreground">2.</strong> Нажмите{" "}
                <strong className="text-foreground">Запустить / Start</strong>. Бот пришлёт
                6-значный код и кнопку для входа по ссылке.
              </p>
              <p>
                <strong className="text-foreground">3.</strong> Скопируйте код (нажатием на цифры) и
                вставьте его в поле выше — либо просто перейдите по ссылке из бота.
              </p>
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={() => void activateBotWebhook(false)}
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
              >
                <RefreshCw className="size-3" />
                <span>Проверить / подключить автоответ бота</span>
              </button>
              {webhookStatus === "ready" && (
                <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-primary">
                  <CheckCircle2 className="size-3.5" />
                  Бот подключён к этому сайту и готов выдавать коды
                </p>
              )}
              {webhookStatus === "fail" && (
                <p className="mt-1.5 text-xs text-destructive">
                  Не удалось подключить бота — проверьте <code>TELEGRAM_BOT_TOKEN</code> в Vercel.
                </p>
              )}
            </div>
          </div>
        )}

        {error && <p className="mt-4 text-sm text-destructive">{error}</p>}
      </div>
    </div>
  );
}
