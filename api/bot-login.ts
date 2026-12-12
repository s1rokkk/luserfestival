import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

type SignedBotPayload = {
  id: number;
  username: string;
  first_name?: string;
  exp: number;
};

type AuthIdentity = {
  id: number;
  username: string;
  first_name?: string;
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

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = (typeof req.body === "string" ? JSON.parse(req.body) : req.body) as {
      token?: string;
      code?: string;
    };

    let identity: AuthIdentity | null = null;

    if (body?.code) {
      const cleanCode = String(body.code).replace(/\D/g, "").trim();
      if (cleanCode.length !== 6) {
        return res.status(400).json({ error: "Введите ровно 6 цифр кода из Telegram-бота" });
      }

      const { data: codeRow, error: codeErr } = await supabaseAdmin
        .from("login_codes")
        .select("*")
        .eq("code", cleanCode)
        .eq("used", false)
        .maybeSingle();

      if (codeErr || !codeRow) {
        return res
          .status(401)
          .json({ error: "Неверный или уже использованный код. Запросите новый код у бота." });
      }

      if (new Date(codeRow.expires_at).getTime() < Date.now()) {
        return res
          .status(401)
          .json({ error: "Срок действия кода (10 минут) истёк. Запросите новый код у бота." });
      }

      await supabaseAdmin.from("login_codes").update({ used: true }).eq("code", cleanCode);

      identity = {
        id: Number(codeRow.telegram_id),
        username: String(codeRow.username || `tg_${codeRow.telegram_id}`),
        first_name: codeRow.first_name ?? undefined,
      };
    } else if (body?.token) {
      const token = String(body.token).trim();
      const parts = token.split(".");
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        return res.status(400).json({ error: "Некорректная ссылка входа" });
      }

      const [payloadB64, sig] = parts;
      const expectedSig = createHmac("sha256", botToken).update(payloadB64).digest("base64url");
      const a = Buffer.from(sig);
      const b = Buffer.from(expectedSig);
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        return res
          .status(401)
          .json({ error: "Подпись ссылки недействительна. Запросите новую ссылку у бота." });
      }

      const parsed = JSON.parse(
        Buffer.from(payloadB64, "base64url").toString("utf8"),
      ) as SignedBotPayload;

      if (!parsed.id || !parsed.exp) {
        return res.status(400).json({ error: "Повреждённые данные ссылки" });
      }

      if (Math.floor(Date.now() / 1000) > Number(parsed.exp)) {
        return res.status(401).json({
          error:
            "Срок действия ссылки (15 минут) истёк. Нажмите /start в боте @luserfestival_bot ещё раз.",
        });
      }

      identity = {
        id: Number(parsed.id),
        username: parsed.username,
        first_name: parsed.first_name,
      };
    } else {
      return res.status(400).json({ error: "Передайте 6-значный код или ссылку входа" });
    }

    const rawUsername = (identity.username ?? "").trim().replace(/^@+/, "").toLowerCase();
    const cleanUsername = rawUsername || `tg_${identity.id}`;
    const role = cleanUsername === "s1rok_k" ? "admin" : "user";
    const email = `tg_${identity.id}@luserfestival.app`;

    let linkRes = await supabaseAdmin.auth.admin.generateLink({
      type: "magiclink",
      email,
    });

    if (linkRes.error || !linkRes.data.user) {
      const created = await supabaseAdmin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: {
          telegram_id: Number(identity.id),
          username: cleanUsername,
          first_name: identity.first_name ?? cleanUsername,
        },
      });
      if (created.error || !created.data.user) {
        return res
          .status(500)
          .json({ error: created.error?.message || "Не удалось создать аккаунт в Supabase" });
      }

      const { error: upsertErr } = await supabaseAdmin.from("profiles").upsert({
        id: created.data.user.id,
        telegram_id: Number(identity.id),
        username: cleanUsername,
        first_name: identity.first_name ?? cleanUsername,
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
        telegram_id: Number(identity.id),
        username: cleanUsername,
        first_name: identity.first_name ?? cleanUsername,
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
