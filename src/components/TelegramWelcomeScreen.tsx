import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ExternalLink, RefreshCw } from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { LuserfestivalLogo, TelegramIcon } from "@/components/Icons";

const BOT_USERNAME = (
  (import.meta.env.VITE_TELEGRAM_BOT_USERNAME as string | undefined) || "luserfestival_bot"
).replace(/^@/, "");

export function TelegramWelcomeScreen() {
  const { refreshProfile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [webhookStatus, setWebhookStatus] = useState<"idle" | "checking" | "ready" | "fail">("idle");
  const processedTokenRef = useRef<string | null>(null);

  // Автоматически активируем webhook бота, чтобы @luserfestival_bot отвечал ссылкой на этот сайт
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

    (async () => {
      setBusy(true);
      setError(null);
      try {
        const resp = await fetch("/api/bot-login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: authToken }),
        });
        const payload = (await resp.json()) as {
          ok?: boolean;
          token_hash?: string;
          error?: string;
        };

        // Очищаем параметр auth_token из адресной строки
        window.history.replaceState({}, document.title, window.location.pathname);

        if (!resp.ok || !payload.token_hash) {
          throw new Error(payload.error || "Не удалось выполнить вход по ссылке из бота");
        }

        const { error: otpErr } = await supabase.auth.verifyOtp({
          token_hash: payload.token_hash,
          type: "magiclink",
        });
        if (otpErr) throw new Error(otpErr.message);

        await refreshProfile();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Ошибка входа по ссылке из Telegram");
      } finally {
        setBusy(false);
      }
    })();
  }, [refreshProfile]);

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
          Без ввода номера телефона и ожидания системных кодов: откройте{" "}
          <span className="font-medium text-foreground">@{BOT_USERNAME}</span>, нажмите{" "}
          <strong className="text-foreground">Запустить (Start)</strong> и перейдите по присланной
          ссылке.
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
            Проверяем ссылку от бота и выполняем вход…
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
              <span>Получить ссылку в @{BOT_USERNAME}</span>
              <ExternalLink className="size-4 opacity-80" />
            </a>

            <div className="rounded-2xl border border-border bg-muted/50 p-3.5 text-left text-xs text-muted-foreground space-y-1">
              <p>
                <strong className="text-foreground">1.</strong> Нажмите синюю кнопку выше —
                откроется чат с <strong>@{BOT_USERNAME}</strong>.
              </p>
              <p>
                <strong className="text-foreground">2.</strong> Нажмите{" "}
                <strong className="text-foreground">Запустить / Start</strong> (или отправьте{" "}
                <code>/start</code>).
              </p>
              <p>
                <strong className="text-foreground">3.</strong> Бот сразу пришлёт кнопку{" "}
                <strong className="text-foreground">«Войти на Luserfestival»</strong> — нажмите её,
                и ваш <code>@username</code> автоматически подтянется на сайт.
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
                  Бот подключён к этому сайту и готов выдавать ссылки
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
