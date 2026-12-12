import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHmac, randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

type TgUser = {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
};

type TgUpdate = {
  update_id?: number;
  message?: {
    message_id: number;
    chat: { id: number; type: string };
    from?: TgUser;
    text?: string;
  };
};

function getSiteOrigin(req: VercelRequest): string {
  const configured = (process.env.SITE_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const proto = (req.headers["x-forwarded-proto"] as string | undefined) || "https";
  const host =
    (req.headers["x-forwarded-host"] as string | undefined) ||
    req.headers.host ||
    "luserfestival.vercel.app";
  return `${proto}://${host}`;
}

function buildSignedLoginUrl(origin: string, user: TgUser, botToken: string): string {
  const cleanUsername = (user.username ?? "").trim().replace(/^@+/, "").toLowerCase();
  const payloadObj = {
    id: Number(user.id),
    username: cleanUsername || `tg_${user.id}`,
    first_name: (user.first_name ?? "").slice(0, 64),
    exp: Math.floor(Date.now() / 1000) + 15 * 60,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = createHmac("sha256", botToken).update(payloadB64).digest("base64url");
  return `${origin}/?auth_token=${encodeURIComponent(`${payloadB64}.${sig}`)}`;
}

async function createLoginCode(
  user: TgUser,
): Promise<{ code: string | null; error?: string }> {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl) {
    return { code: null, error: "Не задан SUPABASE_URL / VITE_SUPABASE_URL в Vercel" };
  }
  if (!serviceRoleKey) {
    return { code: null, error: "Не задан SUPABASE_SERVICE_ROLE_KEY в Vercel" };
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const cleanUsername = (user.username ?? "").trim().replace(/^@+/, "").toLowerCase();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  await supabaseAdmin
    .from("login_codes")
    .delete()
    .eq("telegram_id", Number(user.id));

  let lastError = "Неизвестная ошибка записи в login_codes";

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = String(randomInt(100000, 1000000));
    const { error } = await supabaseAdmin.from("login_codes").insert({
      code,
      telegram_id: Number(user.id),
      username: cleanUsername || `tg_${user.id}`,
      first_name: (user.first_name ?? "").slice(0, 64),
      expires_at: expiresAt,
      used: false,
    });
    if (!error) return { code };
    lastError = error.message;
  }

  return { code: null, error: lastError };
}

async function sendTelegramMessage(
  botToken: string,
  chatId: number,
  text: string,
  loginUrl: string,
) {
  await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "🎤 Войти по ссылке (альтернатива)",
              url: loginUrl,
            },
          ],
        ],
      },
    }),
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    return res.status(500).json({ error: "TELEGRAM_BOT_TOKEN не задан в Vercel" });
  }

  const origin = getSiteOrigin(req);

  if (req.method === "GET") {
    const webhookUrl = `${origin}/api/telegram-webhook`;
    const tgResp = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: webhookUrl,
        allowed_updates: ["message"],
      }),
    });
    const tgJson = await tgResp.json();
    return res.status(200).json({
      ok: Boolean(tgJson?.ok),
      webhook_url: webhookUrl,
      telegram_response: tgJson,
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  try {
    const update = (typeof req.body === "string" ? JSON.parse(req.body) : req.body) as TgUpdate;
    const msg = update?.message;
    if (!msg || !msg.from || msg.from.is_bot) {
      return res.status(200).json({ ok: true });
    }

    const chatId = msg.chat.id;
    const user = msg.from;
    const rawUsername = (user.username ?? "").trim().replace(/^@+/, "");
    const displayTag = rawUsername ? `@${rawUsername}` : user.first_name || `ID ${user.id}`;
    const loginUrl = buildSignedLoginUrl(origin, user, botToken);
    const { code, error: codeErr } = await createLoginCode(user);

    const lines = [`Привет, <b>${displayTag}</b>! 👋`, ``];

    if (code) {
      lines.push(
        `🔑 Твой 6-значный код для входа на <b>Luserfestival</b>:`,
        ``,
        `<code>${code}</code> <i>(нажми на цифры, чтобы скопировать)</i>`,
        ``,
        `Введи этот код на сайте — он действует 10 минут.`,
        ``,
        `Или нажми кнопку ниже для быстрого входа по ссылке:`,
      );
    } else {
      lines.push(
        `⚠️ Не удалось создать 6-значный код:`,
        `<code>${codeErr || "Ошибка базы данных"}</code>`,
        ``,
        `Пока можно войти по кнопке ниже:`,
      );
    }

    await sendTelegramMessage(botToken, chatId, lines.join("\n"), loginUrl);
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("Webhook error:", err);
    return res.status(200).json({ ok: true });
  }
}
