import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

async function sendTg(botToken: string, chatId: number, text: string): Promise<boolean> {
  try {
    const resp = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
    const json = (await resp.json()) as { ok?: boolean };
    return Boolean(json?.ok);
  } catch {
    return false;
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!botToken || !supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({ error: "Не заданы переменные окружения в Vercel" });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const isManual = req.method === "POST";

  if (isManual) {
    const authHeader = req.headers.authorization || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) return res.status(401).json({ error: "Unauthorized" });

    const { data: userData } = await supabaseAdmin.auth.getUser(jwt);
    if (!userData.user) return res.status(401).json({ error: "Invalid token" });

    const { data: prof } = await supabaseAdmin
      .from("profiles")
      .select("role")
      .eq("id", userData.user.id)
      .maybeSingle();

    if (prof?.role !== "admin") {
      return res.status(403).json({ error: "Только для администратора" });
    }
  } else if (req.method !== "GET") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  try {
    const { data: settings } = await supabaseAdmin
      .from("settings")
      .select("stage, jury_voting_open, reminder_at, reminder_sent_at")
      .eq("id", true)
      .maybeSingle();

    const stage = settings?.stage === "final" ? "final" : "semi";
    const stageLabel = stage === "final" ? "Финал" : "Полуфинал";

    // При автоматическом запуске (GET / cron) проверяем заданное время
    if (!isManual) {
      if (!settings?.jury_voting_open || !settings?.reminder_at) {
        return res.status(200).json({ ok: true, skipped: "no_schedule_or_closed" });
      }
      const dueTime = new Date(settings.reminder_at).getTime();
      const now = Date.now();
      if (now < dueTime) {
        return res.status(200).json({ ok: true, skipped: "not_due_yet" });
      }
      if (settings.reminder_sent_at && new Date(settings.reminder_sent_at).getTime() >= dueTime) {
        return res.status(200).json({ ok: true, skipped: "already_sent" });
      }
    }

    const [wlRes, profRes, votesRes] = await Promise.all([
      supabaseAdmin.from("jury_whitelist").select("username"),
      supabaseAdmin.from("profiles").select("id, username, telegram_id, role"),
      supabaseAdmin.from("jury_votes").select("user_id").eq("stage", stage),
    ]);

    const whitelist = (wlRes.data ?? []).map((w) => w.username.toLowerCase());
    const profiles = profRes.data ?? [];
    const votedUserIds = new Set((votesRes.data ?? []).map((v) => v.user_id));
    const profileByUsername = new Map(profiles.map((p) => [p.username.toLowerCase(), p]));

    const siteUrl = (process.env.SITE_URL || "https://luserfestival.vercel.app")
      .trim()
      .replace(/\/+$/, "");

    const sent: string[] = [];
    const noTelegram: string[] = [];
    let alreadyVotedCount = 0;

    for (const handle of whitelist) {
      const prof = profileByUsername.get(handle);
      if (prof && votedUserIds.has(prof.id)) {
        alreadyVotedCount++;
        continue;
      }
      if (!prof || !prof.telegram_id) {
        noTelegram.push(`@${handle}`);
        continue;
      }

      const text = [
        `⏰ <b>Напоминание о голосовании жюри — Luserfestival (${stageLabel})</b>`,
        ``,
        `Привет, @${handle}! Ты ещё не отправил(а) свои 50 баллов жюри.`,
        `Пожалуйста, зайди на сайт и проголосуй до закрытия голосования:`,
        `🔗 ${siteUrl}/jury`,
      ].join("\n");

      const ok = await sendTg(botToken, Number(prof.telegram_id), text);
      if (ok) sent.push(`@${handle}`);
      else noTelegram.push(`@${handle}`);
    }

    await supabaseAdmin
      .from("settings")
      .update({ reminder_sent_at: new Date().toISOString() })
      .eq("id", true);

    // Отчёт админу при автоматической отправке
    if (!isManual) {
      const adminIds = profiles
        .filter((p) => p.role === "admin" && p.telegram_id)
        .map((p) => Number(p.telegram_id));
      const report = [
        `⏰ <b>Авто-напоминание жюри (${stageLabel}) выполнено</b>`,
        `✅ Отправлено в ЛС (${sent.length}): ${sent.length ? sent.join(", ") : "никому"}`,
        `⚠️ Не запускали бота (${noTelegram.length}): ${noTelegram.length ? noTelegram.join(", ") : "нет"}`,
        `🗳 Уже проголосовали: ${alreadyVotedCount}`,
      ].join("\n");
      await Promise.all(adminIds.map((cid) => sendTg(botToken, cid, report)));
    }

    return res.status(200).json({
      ok: true,
      sent,
      noTelegram,
      alreadyVotedCount,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Ошибка рассылки напоминаний";
    return res.status(500).json({ error: message });
  }
}
