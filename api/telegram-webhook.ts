import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHmac } from "node:crypto";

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
    exp: Math.floor(Date.now() / 1000) + 15 * 60, // ссылка действует 15 минут
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = createHmac("sha256", botToken).update(payloadB64).digest("base64url");
  return `${origin}/?auth_token=${encodeURIComponent(`${payloadB64}.${sig}`)}`;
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
              text: "🎤 Войти на Luserfestival",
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

  // Удобная одноразовая настройка webhook прямо из браузера или из кнопки на сайте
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

    const text = [
      `Привет, <b>${displayTag}</b>! 👋`,
      ``,
      `Нажми на кнопку ниже, чтобы моментально войти на сайт голосования <b>Luserfestival</b> без ввода номера телефона:`,
      ``,
      `🔗 Или открой ссылку: ${loginUrl}`,
      ``,
      `<i>Ссылка действует 15 минут и привязана только к твоему аккаунту Telegram.</i>`,
    ].join("\n");

    await sendTelegramMessage(botToken, chatId, text, loginUrl);
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("Webhook error:", err);
    return res.status(200).json({ ok: true });
  }
}
