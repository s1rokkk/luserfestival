import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Award, CheckCircle2, Lock, ShieldAlert } from "lucide-react";
import { supabase, type AppSettings, type Country } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { JURY_SCALE } from "@/lib/scoring";
import { TelegramIcon } from "@/components/Icons";

type JuryVoter = {
  user_id: string;
  username: string;
  country_name: string | null;
  country_flag: string | null;
  submitted_count: number;
};

export function JuryPage() {
  const { user, username, isJury, juryCountryId } = useAuth();
  const [countries, setCountries] = useState<Country[]>([]);
  const [allCountries, setAllCountries] = useState<Country[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [picks, setPicks] = useState<Record<number, string>>({});
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [voters, setVoters] = useState<JuryVoter[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function loadAll() {
    if (!user || !isJury) {
      setLoading(false);
      return;
    }
    const [cRes, sRes, vRes] = await Promise.all([
      supabase.from("countries").select("*").order("position"),
      supabase.from("settings").select("*").eq("id", true).maybeSingle(),
      supabase.rpc("get_jury_voters"),
    ]);
    const loadedSettings = (sRes.data as AppSettings | null) ?? null;
    const currentStage = loadedSettings?.stage ?? "semi";
    const jRes = await supabase
      .from("jury_votes")
      .select("country_id, points")
      .eq("user_id", user.id)
      .eq("stage", currentStage);

    const list = (cRes.data as Country[]) ?? [];
    setAllCountries(list);
    setCountries(currentStage === "final" ? list.filter((c) => c.in_final !== false) : list);
    setSettings(loadedSettings);
    const saved = (jRes.data ?? []) as { country_id: string; points: number }[];
    setHasSubmitted(saved.length > 0);
    const map: Record<number, string> = {};
    for (const row of saved) map[row.points] = row.country_id;
    setPicks(map);
    setVoters((vRes.data as JuryVoter[]) ?? []);
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
  }, [user, isJury]);

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 text-sm text-muted-foreground">Загрузка…</div>
    );
  }

  if (!isJury) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-12">
        <div className="glass rounded-2xl p-6 text-center">
          <ShieldAlert className="mx-auto size-10 text-muted-foreground" />
          <h1 className="mt-4 text-xl">Доступ только для членов жюри</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Ваш аккаунт <strong className="text-foreground">@{username}</strong> не добавлен в
            список жюри. Если вы должны судить конкурс — напишите организатору.
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Вы по-прежнему можете поддержать фаворитов в зрительском телеголосовании!
          </p>
          <Link
            to="/televote"
            className="mt-5 inline-flex h-10 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground hover:bg-primary/90"
          >
            Перейти к телеголосованию
          </Link>
        </div>
      </div>
    );
  }

  const juryOpen = settings?.jury_voting_open !== false;
  const stageLabel = settings?.stage === "final" ? "Финал" : "Полуфинал";
  const ownCountryId = juryCountryId;
  const ownCountry = allCountries.find((c) => c.id === ownCountryId) ?? null;
  const selectedIds = new Set(Object.values(picks).filter(Boolean));
  const allFilled =
    JURY_SCALE.every((pts) => Boolean(picks[pts])) && selectedIds.size === JURY_SCALE.length;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!allFilled || !juryOpen) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const payload = JURY_SCALE.map((points) => ({
      points,
      countryId: picks[points]!,
    }));
    const { error: rpcErr } = await supabase.rpc("submit_jury_votes", { p_votes: payload });
    setBusy(false);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setMessage("Баллы жюри успешно сохранены!");

    // Уведомляем админа в Telegram (в фоне)
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (token) {
      void fetch("/api/notify-vote", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ type: "jury" }),
      }).catch(() => {});
    }

    await loadAll();
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10">
      <div className="flex flex-wrap items-center gap-2 text-primary">
        <Award className="size-6" />
        <h1 className="text-3xl text-foreground">Голосование жюри</h1>
        <span className="rounded-full bg-primary/15 px-3 py-1 text-xs font-bold text-primary">
          {stageLabel}
        </span>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        Член жюри: <strong className="text-foreground">@{username}</strong>
        {ownCountry && (
          <>
            {" "}
            · Страна:{" "}
            <strong className="text-foreground">
              {ownCountry.flag ? `${ownCountry.flag} ` : ""}
              {ownCountry.name}
            </strong>
            {settings?.stage === "final" && ownCountry.in_final === false && (
              <span className="ml-1.5 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
                выбыла, но голосует в Финале
              </span>
            )}
          </>
        )}
        . Распределите все 8 оценок (
        <strong className="text-foreground">12, 10, 8, 7, 6, 4, 2, 1</strong> — в сумме 50 баллов)
        между разными странами.
      </p>
      <p className="mt-1.5 text-xs text-muted-foreground">
        По желанию вы также можете дополнительно проголосовать как телезритель на вкладке{" "}
        <Link to="/televote" className="text-primary underline underline-offset-4">
          Телеголосование
        </Link>
        .
      </p>

      {!juryOpen && (
        <div className="mt-6 flex items-center gap-3 rounded-2xl border border-border bg-muted p-4 text-sm text-muted-foreground">
          <Lock className="size-4 shrink-0" />
          <span>Голосование жюри сейчас закрыто организатором.</span>
        </div>
      )}

      <form onSubmit={(e) => void onSubmit(e)} className="mt-6 space-y-3">
        {JURY_SCALE.map((pts) => {
          const chosen = picks[pts] ?? "";
          return (
            <div
              key={pts}
              className={`glass flex items-center justify-between gap-4 rounded-2xl px-4 py-3 ${
                pts === 12 ? "ring-2 ring-primary" : ""
              }`}
            >
              <div className="flex items-center gap-3">
                <span
                  className={`flex h-10 w-12 items-center justify-center rounded-xl text-base font-bold ${
                    pts === 12
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-secondary-foreground"
                  }`}
                >
                  {pts}
                </span>
                <span className="text-xs text-muted-foreground">
                  {pts === 12 ? "Douze points" : pts >= 8 ? "Топ-3" : "Баллы"}
                </span>
              </div>

              <select
                disabled={!juryOpen}
                value={chosen}
                onChange={(e) => {
                  setMessage(null);
                  setError(null);
                  setPicks((prev) => ({ ...prev, [pts]: e.target.value }));
                }}
                className="h-10 w-full max-w-xs rounded-xl border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
              >
                <option value="">— Выберите страну —</option>
                {countries.map((c) => {
                  const takenElsewhere = selectedIds.has(c.id) && chosen !== c.id;
                  const isOwn = ownCountryId === c.id;
                  return (
                    <option key={c.id} value={c.id} disabled={takenElsewhere || isOwn}>
                      {c.flag ? `${c.flag} ` : ""}
                      {c.name}
                      {c.artist ? ` (${c.artist})` : ""}
                      {isOwn ? " (ваша страна)" : takenElsewhere ? " ✓" : ""}
                    </option>
                  );
                })}
              </select>
            </div>
          );
        })}

        {error && <p className="pt-2 text-sm text-destructive">{error}</p>}
        {message && <p className="pt-2 text-sm font-medium text-primary">{message}</p>}

        <div className="pt-4">
          <button
            type="submit"
            disabled={!juryOpen || !allFilled || busy}
            className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-45"
          >
            {busy ? "Сохранение…" : hasSubmitted ? "Обновить баллы жюри" : "Отправить баллы жюри"}
          </button>
        </div>
      </form>

      {voters.length > 0 && (
        <section className="mt-10 rounded-2xl border border-border p-5">
          <h2 className="text-base">Проголосовавшие члены жюри ({voters.length})</h2>
          <ul className="mt-3 divide-y divide-border">
            {voters.map((v) => (
              <li key={v.user_id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <div className="flex items-center gap-2">
                  <TelegramIcon className="size-4 text-[#229ED9]" />
                  <span className="font-medium">@{v.username}</span>
                  {v.country_name && (
                    <span className="text-xs text-muted-foreground">
                      ({v.country_flag ? `${v.country_flag} ` : ""}
                      {v.country_name})
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                  <CheckCircle2 className="size-3.5" />
                  50 баллов отдано
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
