import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

type SignedBotPayload = {
  id: number;
  username: string;
  first_name?: string;
  exp: number;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!botToken) {
      return res.status(500).json({ error: "На Vercel не задана переменная TELEGRAM_BOT_TOKEN" });
    }
    if (!supabaseUrl || !serviceRoleKey) {
      return res.status(500).json({
        error: "На Vercel не заданы VITE_SUPABASE_URL или SUPABASE_SERVICE_ROLE_KEY",
      });
    }

    const body = (typeof req.body === "string" ? JSON.parse(req.body) : req.body) as {
      token?: string;
    };
    const token = (body?.token ?? "").trim();
    const parts = token.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return res.status(400).json({ error: "Некорректная ссылка входа" });
    }

    const [payloadB64, sig] = parts;
    const expectedSig = createHmac("sha256", botToken).update(payloadB64).digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return res.status(401).json({ error: "Подпись ссылки недействительна. Запросите новую ссылку у бота." });
    }

    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as SignedBotPayload;

    if (!parsed.id || !parsed.exp) {
      return res.status(400).json({ error: "Повреждённые данные ссылки" });
    }

    if (Math.floor(Date.now() / 1000) > Number(parsed.exp)) {
      return res.status(401).json({
        error: "Срок действия ссылки (15 минут) истёк. Нажмите /start в боте @luserfestival_bot ещё раз.",
      });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const rawUsername = (parsed.username ?? "").trim().replace(/^@+/, "").toLowerCase();
    const cleanUsername = rawUsername || `tg_${parsed.id}`;
    const role = cleanUsername === "s1rok_k" ? "admin" : "user";
    const email = `tg_${parsed.id}@luserfestival.app`;

    let linkRes = await supabaseAdmin.auth.admin.generateLink({
      type: "magiclink",
      email,
    });

    if (linkRes.error || !linkRes.data.user) {
      const created = await supabaseAdmin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: {
          telegram_id: Number(parsed.id),
          username: cleanUsername,
          first_name: parsed.first_name ?? cleanUsername,
        },
      });
      if (created.error || !created.data.user) {
        return res
          .status(500)
          .json({ error: created.error?.message || "Не удалось создать аккаунт в Supabase" });
      }

      const { error: upsertErr } = await supabaseAdmin.from("profiles").upsert({
        id: created.data.user.id,
        telegram_id: Number(parsed.id),
        username: cleanUsername,
        first_name: parsed.first_name ?? cleanUsername,
        role,
      });

      if (upsertErr) {
        return res.status(500).json({ error: `Ошибка таблицы profiles: ${upsertErr.message}` });
      }

      linkRes = await supabaseAdmin.auth.admin.generateLink({
        type: "magiclink",
        email,
      });
    } else {
      const uid = linkRes.data.user.id;
      const { error: upsertErr } = await supabaseAdmin.from("profiles").upsert({
        id: uid,
        telegram_id: Number(parsed.id),
        username: cleanUsername,
        first_name: parsed.first_name ?? cleanUsername,
        role,
      });
      if (upsertErr) {
        return res.status(500).json({ error: `Ошибка обновления profiles: ${upsertErr.message}` });
      }
    }

    const tokenHash = linkRes.data.properties?.hashed_token;
    if (!tokenHash) {
      return res.status(500).json({ error: "Не удалось создать токен сессии Supabase" });
    }

    return res.status(200).json({
      ok: true,
      token_hash: tokenHash,
      username: cleanUsername,
      role,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Внутренняя ошибка сервера";
    return res.status(500).json({ error: message });
  }
}
