import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

async function sendTg(botToken: string, chatId: number, text: string) {
  await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!botToken || !supabaseUrl || !serviceRoleKey) {
      return res.status(200).json({ ok: false, skipped: true });
    }

    const authHeader = req.headers.authorization || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const body = (typeof req.body === "string" ? JSON.parse(req.body) : req.body) as {
      type?: "tv" | "jury";
    };
    const voteType = body?.type === "jury" ? "jury" : "tv";

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(jwt);
    if (userErr || !userData.user) {
      return res.status(401).json({ error: "Invalid token" });
    }

    const [settingsRes, voterRes, adminsRes] = await Promise.all([
      supabaseAdmin.from("settings").select("stage, notify_votes").eq("id", true).maybeSingle(),
      supabaseAdmin
        .from("profiles")
        .select("id, username, country_id")
        .eq("id", userData.user.id)
        .maybeSingle(),
      supabaseAdmin
        .from("profiles")
        .select("telegram_id")
        .eq("role", "admin")
        .not("telegram_id", "is", null),
    ]);

    if (settingsRes.data?.notify_votes === false) {
      return res.status(200).json({ ok: true, skipped: true });
    }

    const adminChatIds = (adminsRes.data ?? [])
      .map((a) => Number(a.telegram_id))
      .filter((id) => Number.isFinite(id) && id > 0);

    if (adminChatIds.length === 0) {
      return res.status(200).json({ ok: true, skipped: true });
    }

    const stage = settingsRes.data?.stage === "final" ? "final" : "semi";
    const stageLabel = stage === "final" ? "Финал" : "Полуфинал";
    const username = voterRes.data?.username || "unknown";

    let message = "";

    if (voteType === "jury") {
      const [wlRes, jVotesRes] = await Promise.all([
        supabaseAdmin.from("jury_whitelist").select("username, country_id"),
        supabaseAdmin.from("jury_votes").select("user_id").eq("stage", stage),
      ]);

      const wlEntry = (wlRes.data ?? []).find(
        (w) => w.username.toLowerCase() === username.toLowerCase(),
      );
      const effectiveCountryId = wlEntry?.country_id ?? voterRes.data?.country_id ?? null;

      let countrySuffix = "";
      if (effectiveCountryId) {
        const { data: cData } = await supabaseAdmin
          .from("countries")
          .select("name, flag")
          .eq("id", effectiveCountryId)
          .maybeSingle();
        if (cData) {
          countrySuffix = ` (${cData.flag ? `${cData.flag} ` : ""}${cData.name})`;
        }
      }

      const votedUsers = new Set((jVotesRes.data ?? []).map((r) => r.user_id));
      const totalJurors = (wlRes.data ?? []).length;

      message = [
        `🗳 <b>Новый голос жюри (${stageLabel})</b>`,
        `👤 <b>@${username}</b>${countrySuffix}`,
        `📊 Сдали баллы: <b>${votedUsers.size}</b>${totalJurors > 0 ? ` из ${totalJurors}` : ""}`,
      ].join("\n");
    } else {
      const { data: tvVotes } = await supabaseAdmin
        .from("tv_votes")
        .select("user_id")
        .eq("stage", stage);
      const uniqueVoters = new Set((tvVotes ?? []).map((r) => r.user_id));

      message = [
        `📱 <b>Новый голос телеголосования (${stageLabel})</b>`,
        `👤 <b>@${username}</b>`,
        `📊 Всего проголосовало зрителей: <b>${uniqueVoters.size}</b>`,
      ].join("\n");
    }

    await Promise.all(adminChatIds.map((chatId) => sendTg(botToken, chatId, message)));
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("notify-vote error:", err);
    return res.status(200).json({ ok: false });
  }
}
