import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowUp,
  Award,
  Bell,
  Clock,
  FileSpreadsheet,
  RotateCcw,
  Save,
  Send,
  Trash2,
  Tv,
  Upload,
  UserPlus,
  Youtube,
} from "lucide-react";
import {
  supabase,
  type AppSettings,
  type Country,
  type JuryWhitelistEntry,
  type UserProfile,
} from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import {
  distributeTelevotePool,
  exportDouzePointsExcel,
  type JurorBallotExport,
} from "@/lib/scoring";

type TvVoteRow = {
  user_id: string;
  country_id: string;
  amount: number;
  stage?: "semi" | "final";
};

type JuryVoteRow = {
  user_id: string;
  country_id: string;
  points: number;
  stage?: "semi" | "final";
};

const emptyCountryForm = {
  name: "",
  flag: "",
  flag_image_url: "",
  artist: "",
  song_title: "",
  duration: "",
  photo_url: "",
  video_url: "",
};

function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, "").toLowerCase();
}

function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localInputToIso(val: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function ToggleSwitch({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
          checked ? "bg-primary" : "bg-input"
        }`}
      >
        <span
          className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-5.5" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  );
}

export function AdminPage() {
  const { isAdmin } = useAuth();
  const [countries, setCountries] = useState<Country[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [whitelist, setWhitelist] = useState<JuryWhitelistEntry[]>([]);
  const [tvVotes, setTvVotes] = useState<TvVoteRow[]>([]);
  const [juryVotes, setJuryVotes] = useState<JuryVoteRow[]>([]);
  const [manualInputs, setManualInputs] = useState<Record<string, string>>({});

  const [newJurorHandles, setNewJurorHandles] = useState("");
  const [newJurorCountryId, setNewJurorCountryId] = useState("");

  const [form, setForm] = useState(emptyCountryForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [winnersTitle, setWinnersTitle] = useState("");
  const [winnersSubtitle, setWinnersSubtitle] = useState("");

  // Таймеры и напоминание
  const [votingEndsInput, setVotingEndsInput] = useState("");
  const [votingTimerLabel, setVotingTimerLabel] = useState("До закрытия голосования");
  const [eventStartsInput, setEventStartsInput] = useState("");
  const [eventTimerLabel, setEventTimerLabel] = useState("До начала Полуфинала");
  const [reminderAtInput, setReminderAtInput] = useState("");
  const [remindingNow, setRemindingNow] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);

  // Рекапы (YouTube)
  const [semiRecapUrl, setSemiRecapUrl] = useState("");
  const [finalRecapUrl, setFinalRecapUrl] = useState("");
  const [recapSemiTv, setRecapSemiTv] = useState(true);
  const [recapSemiJury, setRecapSemiJury] = useState(false);
  const [recapFinalTv, setRecapFinalTv] = useState(true);
  const [recapFinalJury, setRecapFinalJury] = useState(true);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadAll() {
    setError(null);
    const [cRes, sRes, pRes, jwRes, tvRes, jRes] = await Promise.all([
      supabase.from("countries").select("*").order("position"),
      supabase.from("settings").select("*").eq("id", true).maybeSingle(),
      supabase.from("profiles").select("*").order("created_at"),
      supabase.from("jury_whitelist").select("*").order("created_at"),
      supabase.from("tv_votes").select("user_id, country_id, amount, stage"),
      supabase.from("jury_votes").select("user_id, country_id, points, stage"),
    ]);

    const cList = (cRes.data as Country[]) ?? [];
    setCountries(cList);
    const st = (sRes.data as AppSettings | null) ?? null;
    setSettings(st);
    setWinnersTitle(st?.winners_title ?? "Победитель Luserfestival");
    setWinnersSubtitle(st?.winners_subtitle ?? "");
    setVotingEndsInput(isoToLocalInput(st?.voting_ends_at));
    setVotingTimerLabel(st?.voting_timer_label ?? "До закрытия голосования");
    setEventStartsInput(isoToLocalInput(st?.event_starts_at));
    setEventTimerLabel(st?.event_timer_label ?? "До начала Полуфинала");
    setReminderAtInput(isoToLocalInput(st?.reminder_at));
    setSemiRecapUrl(st?.semi_recap_url ?? "");
    setFinalRecapUrl(st?.final_recap_url ?? "");
    setRecapSemiTv(st?.recap_semi_tv !== false);
    setRecapSemiJury(st?.recap_semi_jury === true);
    setRecapFinalTv(st?.recap_final_tv !== false);
    setRecapFinalJury(st?.recap_final_jury !== false);

    setProfiles((pRes.data as UserProfile[]) ?? []);
    setWhitelist((jwRes.data as JuryWhitelistEntry[]) ?? []);
    setTvVotes((tvRes.data as TvVoteRow[]) ?? []);
    setJuryVotes((jRes.data as JuryVoteRow[]) ?? []);
    setManualInputs(
      Object.fromEntries(
        cList.map((c) => [c.id, c.manual_televote !== null ? String(c.manual_televote) : ""]),
      ),
    );
    setLoading(false);
  }

  useEffect(() => {
    if (isAdmin) void loadAll();
    else setLoading(false);
  }, [isAdmin]);

  const currentStage: "semi" | "final" = settings?.stage === "final" ? "final" : "semi";

  const stageCountries = useMemo(
    () =>
      currentStage === "final"
        ? countries.filter((c) => c.in_final !== false)
        : countries,
    [countries, currentStage],
  );

  const stageTvVotes = useMemo(
    () => tvVotes.filter((v) => (v.stage ?? "semi") === currentStage),
    [tvVotes, currentStage],
  );

  const stageJuryVotes = useMemo(
    () => juryVotes.filter((j) => (j.stage ?? "semi") === currentStage),
    [juryVotes, currentStage],
  );

  const whitelistMap = useMemo(
    () => new Map(whitelist.map((w) => [w.username.toLowerCase(), w])),
    [whitelist],
  );

  const profileByUsername = useMemo(
    () => new Map(profiles.map((p) => [p.username.toLowerCase(), p])),
    [profiles],
  );

  const { rows, pool } = useMemo(() => {
    const rawMap = new Map<string, { raw: number; voters: number }>();
    for (const c of stageCountries) {
      const siteVotes = stageTvVotes.filter((v) => v.country_id === c.id);
      const siteSum = siteVotes.reduce((s, v) => s + v.amount, 0);
      const manualVal = manualInputs[c.id]?.trim();
      const parsedManual = manualVal !== "" && manualVal !== undefined ? Number(manualVal) : null;
      const effectiveRaw =
        parsedManual !== null && Number.isFinite(parsedManual) && parsedManual >= 0
          ? parsedManual
          : siteSum;
      rawMap.set(c.id, { raw: effectiveRaw, voters: siteVotes.length });
    }
    const juryMap = new Map<string, number>();
    for (const j of stageJuryVotes) {
      juryMap.set(j.country_id, (juryMap.get(j.country_id) ?? 0) + j.points);
    }
    return distributeTelevotePool(stageCountries, rawMap, juryMap, countries.length);
  }, [stageCountries, countries.length, stageTvVotes, stageJuryVotes, manualInputs]);

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <h1 className="text-2xl">Админ-панель</h1>
        <p className="mt-4 text-sm text-muted-foreground">
          Доступ к этому разделу открыт только для администратора <strong>@s1rok_k</strong>.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-sm text-muted-foreground">Загрузка…</div>
    );
  }

  async function patchSettings(patch: Partial<AppSettings>, okMessage?: string) {
    setError(null);
    setStatusMsg(null);
    const { error: err } = await supabase
      .from("settings")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", true);
    if (err) {
      setError(err.message);
    } else {
      if (okMessage) setStatusMsg(okMessage);
      await loadAll();
    }
  }

  async function saveTimersAndReminder() {
    const nextReminderIso = localInputToIso(reminderAtInput);
    const prevReminderIso = settings?.reminder_at ?? null;
    const reminderChanged = nextReminderIso !== prevReminderIso;

    await patchSettings(
      {
        voting_ends_at: localInputToIso(votingEndsInput),
        voting_timer_label: votingTimerLabel.trim() || "До закрытия голосования",
        event_starts_at: localInputToIso(eventStartsInput),
        event_timer_label: eventTimerLabel.trim() || "До начала Полуфинала",
        reminder_at: nextReminderIso,
        ...(reminderChanged ? { reminder_sent_at: null } : {}),
      },
      "Таймеры и расписание напоминания сохранены!",
    );
  }

  async function saveRecapSettings() {
    await patchSettings(
      {
        semi_recap_url: semiRecapUrl.trim() || null,
        final_recap_url: finalRecapUrl.trim() || null,
        recap_semi_tv: recapSemiTv,
        recap_semi_jury: recapSemiJury,
        recap_final_tv: recapFinalTv,
        recap_final_jury: recapFinalJury,
      },
      "Настройки рекапа (YouTube) сохранены!",
    );
  }

  async function triggerRemindJuryNow() {
    setRemindingNow(true);
    setError(null);
    setStatusMsg(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Сессия не найдена, перезайдите на сайт");

      const resp = await fetch("/api/remind-jury", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        sent?: string[];
        noTelegram?: string[];
        alreadyVotedCount?: number;
        error?: string;
      };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || "Не удалось отправить напоминания");
      }

      const sentList = json.sent ?? [];
      const noTgList = json.noTelegram ?? [];
      const parts = [
        `Отправлено напоминаний: ${sentList.length}${sentList.length ? ` (${sentList.join(", ")})` : ""}`,
      ];
      if (noTgList.length > 0) {
        parts.push(`Не запускали бота: ${noTgList.join(", ")}`);
      }
      setStatusMsg(parts.join(" · "));
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка отправки напоминаний");
    } finally {
      setRemindingNow(false);
    }
  }

  async function addJurorsToWhitelist(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    const handles = newJurorHandles
      .split(/[\s,;]+/)
      .map(normalizeHandle)
      .filter(Boolean);

    if (handles.length === 0) return;

    const rowsToUpsert = handles.map((username) => ({
      username,
      country_id: handles.length === 1 ? newJurorCountryId || null : null,
    }));

    const { error: err } = await supabase
      .from("jury_whitelist")
      .upsert(rowsToUpsert, { onConflict: "username" });

    if (err) {
      setError(err.message);
      return;
    }

    if (handles.length === 1 && newJurorCountryId) {
      const existing = profileByUsername.get(handles[0]!);
      if (existing) {
        await supabase
          .from("profiles")
          .update({ country_id: newJurorCountryId })
          .eq("id", existing.id);
      }
    }

    setNewJurorHandles("");
    setNewJurorCountryId("");
    setStatusMsg(`Добавлено в список жюри: ${handles.map((h) => `@${h}`).join(", ")}`);
    await loadAll();
  }

  async function updateWhitelistCountry(username: string, countryId: string | null) {
    setError(null);
    await supabase
      .from("jury_whitelist")
      .update({ country_id: countryId })
      .eq("username", username);
    const existing = profileByUsername.get(username.toLowerCase());
    if (existing) {
      await supabase.from("profiles").update({ country_id: countryId }).eq("id", existing.id);
    }
    await loadAll();
  }

  async function removeFromWhitelist(username: string) {
    setError(null);
    await supabase.from("jury_whitelist").delete().eq("username", username);
    await loadAll();
  }

  async function toggleUserJuryStatus(p: UserProfile) {
    setError(null);
    const key = p.username.toLowerCase();
    if (whitelistMap.has(key)) {
      await supabase.from("jury_whitelist").delete().eq("username", key);
    } else {
      await supabase
        .from("jury_whitelist")
        .upsert({ username: key, country_id: p.country_id }, { onConflict: "username" });
    }
    await loadAll();
  }

  async function handleVideoFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingVideo(true);
    setError(null);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "mp4";
      const filePath = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("country-videos")
        .upload(filePath, file, { upsert: true, contentType: file.type || "video/mp4" });
      if (upErr) throw new Error(upErr.message);

      const { data: pub } = supabase.storage.from("country-videos").getPublicUrl(filePath);
      setForm((prev) => ({ ...prev, video_url: pub.publicUrl }));
      setStatusMsg("Видео загружено! Нажмите «Сохранить изменения» / «Добавить страну».");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки видео");
    } finally {
      setUploadingVideo(false);
      e.target.value = "";
    }
  }

  async function saveCountry(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setError(null);
    const payload = {
      name: form.name.trim(),
      flag: form.flag.trim() || null,
      flag_image_url: form.flag_image_url.trim() || null,
      artist: form.artist.trim() || null,
      song_title: form.song_title.trim() || null,
      duration: form.duration.trim() || null,
      photo_url: form.photo_url.trim() || null,
      video_url: form.video_url.trim() || null,
      position: editingId
        ? (countries.find((c) => c.id === editingId)?.position ?? countries.length + 1)
        : countries.length + 1,
    };
    const res = editingId
      ? await supabase.from("countries").update(payload).eq("id", editingId)
      : await supabase.from("countries").insert(payload);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setForm(emptyCountryForm);
    setEditingId(null);
    await loadAll();
  }

  async function moveCountry(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= countries.length) return;
    const a = countries[idx]!;
    const b = countries[target]!;
    await Promise.all([
      supabase.from("countries").update({ position: target + 1 }).eq("id", a.id),
      supabase.from("countries").update({ position: idx + 1 }).eq("id", b.id),
    ]);
    await loadAll();
  }

  async function saveManualTelevotes() {
    setError(null);
    setStatusMsg(null);
    await Promise.all(
      countries.map((c) => {
        const rawStr = manualInputs[c.id]?.trim() ?? "";
        const num = rawStr === "" ? null : Math.max(0, Math.round(Number(rawStr) || 0));
        return supabase.from("countries").update({ manual_televote: num }).eq("id", c.id);
      }),
    );
    setStatusMsg("Значения телеголосования сохранены и распределены по 50 баллов от каждой страны.");
    await loadAll();
  }

  async function clearManualTelevotes() {
    await Promise.all(
      countries.map((c) =>
        supabase.from("countries").update({ manual_televote: null }).eq("id", c.id),
      ),
    );
    setStatusMsg("Ручной ввод очищен — используются голоса зрителей с сайта.");
    await loadAll();
  }

  function handleExportExcel() {
    const countryMap = new Map(countries.map((c) => [c.id, c.name]));
    const jurors: JurorBallotExport[] = profiles
      .map((p) => {
        const wlCountry = whitelistMap.get(p.username.toLowerCase())?.country_id ?? null;
        const effectiveCountryId = wlCountry ?? p.country_id;
        return {
          username: p.username,
          countryId: effectiveCountryId,
          countryName: effectiveCountryId ? (countryMap.get(effectiveCountryId) ?? null) : null,
          votes: stageJuryVotes
            .filter((j) => j.user_id === p.id)
            .map((j) => ({ countryId: j.country_id, points: j.points })),
        };
      })
      .filter((j) => j.votes.length > 0);

    const fileName =
      currentStage === "final"
        ? "Luserfestival-Grand-Final-votes.xlsx"
        : "Luserfestival-Semi-Final-votes.xlsx";
    exportDouzePointsExcel(rows, jurors, fileName, countries);
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-12 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl">Админ-панель (@s1rok_k)</h1>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/remote"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground hover:bg-primary/90"
          >
            <Tv className="size-3.5" />
            Пульт эфира (с телефона)
          </Link>
          <Link
            to="/qualifiers"
            target="_blank"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border px-3.5 text-xs font-medium hover:bg-secondary"
          >
            Экран финалистов (ПК)
          </Link>
          <Link
            to="/scoreboard-remote"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 text-xs font-bold text-black hover:bg-amber-400"
          >
            Пульт финала
          </Link>
          <Link
            to="/scoreboard"
            target="_blank"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border px-3.5 text-xs font-medium hover:bg-secondary"
          >
            Таблица финала (ПК)
          </Link>
        </div>
      </div>
      {error && <p className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {statusMsg && (
        <p className="rounded-xl bg-primary/10 p-3 text-sm font-medium text-primary">{statusMsg}</p>
      )}

      {/* 1. Рубильники голосования и этапы */}
      <section className="glass space-y-4 rounded-2xl p-5">
        <h2 className="text-base">Управление голосованием</h2>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void patchSettings({ stage: "semi" })}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
              currentStage === "semi"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-background text-muted-foreground"
            }`}
          >
            Этап: Полуфинал (все страны)
          </button>
          <button
            type="button"
            onClick={() => void patchSettings({ stage: "final" })}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
              currentStage === "final"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-background text-muted-foreground"
            }`}
          >
            Этап: Финал (только финалисты)
          </button>
        </div>

        <div className="grid gap-3 rounded-xl border border-border bg-background/60 p-3 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-medium">Количество полуфиналов (1, 2, 3, 4…)</p>
            <input
              type="number"
              min={1}
              max={20}
              value={(settings as (AppSettings & { semi_finals_count?: number }) | null)?.semi_finals_count ?? 1}
              onChange={(e) =>
                void patchSettings({
                  semi_finals_count: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                } as Partial<AppSettings>)
              }
              className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-xs font-bold"
            />
          </div>
          <div>
            <p className="mb-1 text-xs font-medium">Сколько стран выходят из полуфинала</p>
            <input
              type="number"
              min={1}
              max={30}
              value={(settings as (AppSettings & { qualifiers_per_semi?: number }) | null)?.qualifiers_per_semi ?? 10}
              onChange={(e) =>
                void patchSettings({
                  qualifiers_per_semi: Math.max(1, Math.min(30, Number(e.target.value) || 10)),
                } as Partial<AppSettings>)
              }
              className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-xs font-bold"
            />
          </div>
        </div>

        <ToggleSwitch
          checked={settings?.voting_open ?? true}
          onChange={(v) => void patchSettings({ voting_open: v })}
          label="Телеголосование открыто"
          hint="Вкл/выкл приём голосов зрителей (6 баллов на 4 и более стран; члены жюри тоже могут голосовать добровольно)."
        />
        <ToggleSwitch
          checked={settings?.jury_voting_open ?? true}
          onChange={(v) => void patchSettings({ jury_voting_open: v })}
          label="Голосование жюри открыто"
          hint="Выключатель/включатель приёма оценок жюри (1, 2, 4, 6, 7, 8, 10, 12)."
        />
        <ToggleSwitch
          checked={settings?.show_semi_results ?? false}
          onChange={(v) => void patchSettings({ show_semi_results: v })}
          label="Показывать результаты Полуфинала"
          hint="Открывает таблицу Полуфинала на странице «Результаты»."
        />
        <ToggleSwitch
          checked={settings?.show_final_results ?? false}
          onChange={(v) => void patchSettings({ show_final_results: v })}
          label="Показывать результаты Финала"
          hint="Открывает таблицу Финала сверху на странице «Результаты»."
        />
        <ToggleSwitch
          checked={settings?.winners_visible ?? false}
          onChange={(v) => void patchSettings({ winners_visible: v })}
          label="Показать победителя"
          hint="Открывает карточку победителя на вкладке «Победитель»."
        />

        <div className="grid gap-3 pt-2 sm:grid-cols-2">
          <input
            value={winnersTitle}
            onChange={(e) => setWinnersTitle(e.target.value)}
            placeholder="Заголовок победителя"
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <input
            value={winnersSubtitle}
            onChange={(e) => setWinnersSubtitle(e.target.value)}
            placeholder="Подзаголовок (необязательно)"
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              void patchSettings({
                winners_title: winnersTitle.trim() || "Победитель Luserfestival",
                winners_subtitle: winnersSubtitle.trim() || null,
              })
            }
            className="inline-flex h-9 items-center rounded-lg border border-border px-3 text-xs font-medium hover:bg-secondary"
          >
            Сохранить текст победителя
          </button>
          <button
            type="button"
            onClick={async () => {
              const stageName = currentStage === "final" ? "Финала" : "Полуфинала";
              if (!confirm(`Удалить все голоса ${stageName}?`)) return;
              await Promise.all([
                supabase.from("tv_votes").delete().eq("stage", currentStage),
                supabase.from("jury_votes").delete().eq("stage", currentStage),
              ]);
              await loadAll();
            }}
            className="inline-flex h-9 items-center rounded-lg border border-destructive/40 px-3 text-xs font-medium text-destructive hover:bg-destructive/10"
          >
            Сбросить голоса ({currentStage === "final" ? "Финал" : "Полуфинал"})
          </button>
        </div>
      </section>

      {/* 1.5 Таймеры и уведомления Telegram */}
      <section className="glass space-y-4 rounded-2xl p-5">
        <div className="flex items-center gap-2">
          <Clock className="size-5 text-primary" />
          <h2 className="text-base">Таймеры и уведомления Telegram</h2>
        </div>

        <ToggleSwitch
          checked={settings?.notify_votes !== false}
          onChange={(v) => void patchSettings({ notify_votes: v })}
          label="Уведомления о голосах (ТВ и жюри)"
          hint="Бот будет присылать вам в личку сообщение каждый раз, когда кто-то проголосует."
        />

        <div className="space-y-3 border-t border-border pt-3">
          <p className="text-xs font-bold text-foreground">Таймер голосования (показывается сверху)</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              value={votingTimerLabel}
              onChange={(e) => setVotingTimerLabel(e.target.value)}
              placeholder="Подпись (например: До закрытия голосования)"
              className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <div className="flex gap-2">
              <input
                type="datetime-local"
                value={votingEndsInput}
                onChange={(e) => setVotingEndsInput(e.target.value)}
                className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
              />
              {votingEndsInput && (
                <button
                  type="button"
                  onClick={() => setVotingEndsInput("")}
                  className="rounded-lg border border-border px-2.5 text-xs text-muted-foreground hover:bg-secondary"
                >
                  Скрыть
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-3 border-t border-border pt-3">
          <p className="text-xs font-bold text-foreground">Таймер до Полуфинала / Финала (сверху)</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              value={eventTimerLabel}
              onChange={(e) => setEventTimerLabel(e.target.value)}
              placeholder="Подпись (например: До начала Финала)"
              className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <div className="flex gap-2">
              <input
                type="datetime-local"
                value={eventStartsInput}
                onChange={(e) => setEventStartsInput(e.target.value)}
                className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
              />
              {eventStartsInput && (
                <button
                  type="button"
                  onClick={() => setEventStartsInput("")}
                  className="rounded-lg border border-border px-2.5 text-xs text-muted-foreground hover:bg-secondary"
                >
                  Скрыть
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex items-center gap-1.5">
            <Bell className="size-4 text-primary" />
            <p className="text-xs font-bold text-foreground">
              Напоминание непроголосовавшим жюри по времени
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="datetime-local"
              value={reminderAtInput}
              onChange={(e) => setReminderAtInput(e.target.value)}
              className="h-9 flex-1 min-w-[200px] rounded-lg border border-input bg-background px-3 text-sm"
            />
            {reminderAtInput && (
              <button
                type="button"
                onClick={() => setReminderAtInput("")}
                className="rounded-lg border border-border px-2.5 text-xs text-muted-foreground hover:bg-secondary"
              >
                Очистить
              </button>
            )}
          </div>
          {settings?.reminder_sent_at && (
            <p className="text-[11px] text-muted-foreground">
              Последняя рассылка выполнена:{" "}
              {new Date(settings.reminder_sent_at).toLocaleString("ru-RU")}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => void saveTimersAndReminder()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary/90"
          >
            <Save className="size-3.5" />
            Сохранить таймеры и время напоминания
          </button>
          <button
            type="button"
            disabled={remindingNow}
            onClick={() => void triggerRemindJuryNow()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3.5 text-xs font-medium hover:bg-secondary disabled:opacity-50"
          >
            <Send className="size-3.5" />
            {remindingNow ? "Отправка…" : "Напомнить жюри прямо сейчас"}
          </button>
        </div>
      </section>

      {/* 1.7 Обязательный рекап (YouTube) перед голосованием */}
      <section className="glass space-y-4 rounded-2xl p-5">
        <div className="flex items-center gap-2">
          <Youtube className="size-5 text-primary" />
          <h2 className="text-base">Обязательный рекап (YouTube) перед голосованием</h2>
        </div>
        <p className="text-xs text-muted-foreground">
          Пользователи не смогут перемотать или ускорить видео. После просмотра до конца в базе
          сохранится отметка, и при перезаходе смотреть заново не придётся. У вас (админа) всегда
          есть кнопка «Пропустить». Оставьте поле пустым, чтобы отключить рекап для этапа.
        </p>

        <div className="space-y-3">
          <div className="space-y-2 rounded-xl border border-border bg-background/60 p-3.5">
            <p className="text-xs font-bold">Полуфинал — общая ссылка YouTube</p>
            <input
              value={semiRecapUrl}
              onChange={(e) => setSemiRecapUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=... (или пусто)"
              className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
            />
            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={recapSemiTv}
                  onChange={(e) => setRecapSemiTv(e.target.checked)}
                  className="size-4 accent-primary"
                />
                <span>Требовать для Телеголосования</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={recapSemiJury}
                  onChange={(e) => setRecapSemiJury(e.target.checked)}
                  className="size-4 accent-primary"
                />
                <span>Требовать для Жюри</span>
              </label>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-border bg-background/60 p-3.5">
            <p className="text-xs font-bold">Финал — общая ссылка YouTube</p>
            <input
              value={finalRecapUrl}
              onChange={(e) => setFinalRecapUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=... (или пусто)"
              className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
            />
            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={recapFinalTv}
                  onChange={(e) => setRecapFinalTv(e.target.checked)}
                  className="size-4 accent-primary"
                />
                <span>Требовать для Телеголосования</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={recapFinalJury}
                  onChange={(e) => setRecapFinalJury(e.target.checked)}
                  className="size-4 accent-primary"
                />
                <span>Требовать для Жюри</span>
              </label>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void saveRecapSettings()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary/90"
        >
          <Save className="size-3.5" />
          Сохранить настройки рекапа
        </button>
      </section>

      {/* 2. Белый список жюри */}
      <section className="glass rounded-2xl p-5">
        <div className="flex items-center gap-2">
          <Award className="size-5 text-primary" />
          <h2 className="text-base">Список жюри ({whitelist.length})</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Голосовать на вкладке «Жюри» могут только юзернеймы из этого списка (и админ @s1rok_k).
          Можно добавить один <code>@username</code> или вставить сразу несколько через запятую /
          пробел — даже до того, как человек зашёл на сайт.
        </p>

        <form onSubmit={(e) => void addJurorsToWhitelist(e)} className="mt-4 flex flex-wrap gap-2">
          <input
            value={newJurorHandles}
            onChange={(e) => setNewJurorHandles(e.target.value)}
            placeholder="@username (или несколько через запятую)"
            className="h-9 min-w-[220px] flex-1 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <select
            value={newJurorCountryId}
            onChange={(e) => setNewJurorCountryId(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
          >
            <option value="">Страна (необязательно)</option>
            {countries.map((c) => (
              <option key={c.id} value={c.id}>
                {c.flag ? `${c.flag} ` : ""}
                {c.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary/90"
          >
            <UserPlus className="size-3.5" />
            Добавить в жюри
          </button>
        </form>

        {whitelist.length === 0 ? (
          <p className="mt-4 text-xs text-muted-foreground">
            Список жюри пока пуст. Добавьте юзернеймы выше или нажмите «+ В жюри» у участников ниже.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-border border-t border-border">
            {whitelist.map((entry) => {
              const prof = profileByUsername.get(entry.username.toLowerCase());
              const hasVotedJury = prof
                ? stageJuryVotes.some((j) => j.user_id === prof.id)
                : false;

              return (
                <li key={entry.username} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 font-medium">@{entry.username}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      hasVotedJury
                        ? "bg-primary/15 text-primary"
                        : prof
                          ? "bg-[#229ED9]/12 text-[#229ED9]"
                          : "bg-secondary text-muted-foreground"
                    }`}
                  >
                    {hasVotedJury
                      ? "Проголосовал (50)"
                      : prof
                        ? "Зашёл на сайт"
                        : "Ещё не заходил"}
                  </span>
                  <select
                    value={entry.country_id ?? ""}
                    onChange={(e) =>
                      void updateWhitelistCountry(entry.username, e.target.value || null)
                    }
                    className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="">Без страны (@{entry.username})</option>
                    {countries.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.flag ? `${c.flag} ` : ""}
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void removeFromWhitelist(entry.username)}
                    className="p-1 text-destructive hover:opacity-80"
                    title="Убрать из жюри"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 3. Итоги, ввод ТВ и экспорт Excel */}
      <section className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base">
              Итоги ({currentStage === "final" ? "Финал" : "Полуфинал"}) и экспорт Excel
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Банк телеголосования: <strong>{pool}</strong> баллов (по 50 от каждой из{" "}
              {countries.length} участвующих стран — включая выбывшие). Можно оставить пустым (берутся голоса с сайта) или
              вписать сырые баллы ТВ вручную.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary/90"
          >
            <FileSpreadsheet className="size-4" />
            Скачать Excel для Douze Points
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">Страна</th>
                <th className="py-2 pr-2">ТВ (ручной ввод)</th>
                <th className="py-2 pr-2 text-right">Жюри</th>
                <th className="py-2 pr-2 text-right">ТВ (50×N)</th>
                <th className="py-2 text-right">Всего</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td className="py-2 pr-2 text-xs text-muted-foreground">{i + 1}</td>
                  <td className="py-2 pr-2 font-medium">
                    {r.flag ? `${r.flag} ` : ""}
                    {r.name}
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      type="number"
                      min={0}
                      placeholder={`сайт: ${stageTvVotes
                        .filter((v) => v.country_id === r.id)
                        .reduce((s, v) => s + v.amount, 0)}`}
                      value={manualInputs[r.id] ?? ""}
                      onChange={(e) =>
                        setManualInputs((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                      className="h-8 w-28 rounded-lg border border-input bg-background px-2 text-xs"
                    />
                  </td>
                  <td className="py-2 pr-2 text-right text-xs text-muted-foreground">
                    {r.juryPoints}
                  </td>
                  <td className="py-2 pr-2 text-right text-xs text-muted-foreground">
                    {r.televotePoints}
                  </td>
                  <td className="py-2 text-right font-bold text-primary">{r.totalPoints}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void saveManualTelevotes()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-secondary px-3 text-xs font-medium hover:bg-secondary/80"
          >
            <Save className="size-3.5" />
            Сохранить ручной ввод ТВ
          </button>
          <button
            type="button"
            onClick={() => void clearManualTelevotes()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium hover:bg-secondary"
          >
            <RotateCcw className="size-3.5" />
            Сбросить ручной ввод (брать с сайта)
          </button>
        </div>
      </section>

      {/* 4. Управление странами */}
      <section className="glass rounded-2xl p-5">
        <h2 className="text-base">{editingId ? "Редактировать страну" : "Добавить страну"}</h2>
        <form onSubmit={(e) => void saveCountry(e)} className="mt-4 grid gap-3 sm:grid-cols-2">
          <input
            required
            placeholder="Название страны *"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <input
            placeholder="Флаг (эмодзи, например 🇸🇪)"
            value={form.flag}
            onChange={(e) => setForm({ ...form, flag: e.target.value })}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <input
            placeholder="Артист"
            value={form.artist}
            onChange={(e) => setForm({ ...form, artist: e.target.value })}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <input
            placeholder="Название песни"
            value={form.song_title}
            onChange={(e) => setForm({ ...form, song_title: e.target.value })}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <input
            placeholder="Длительность (3:00)"
            value={form.duration}
            onChange={(e) => setForm({ ...form, duration: e.target.value })}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <input
            placeholder="URL фото артиста"
            value={form.photo_url}
            onChange={(e) => setForm({ ...form, photo_url: e.target.value })}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <input
            placeholder="Путь к флагу 3:2 (напр. /flags/sweden.png)"
            value={form.flag_image_url}
            onChange={(e) => setForm({ ...form, flag_image_url: e.target.value })}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <div className="flex items-center gap-2 sm:col-span-2">
            <input
              placeholder="URL видео-отрывка (или загрузите файл справа)"
              value={form.video_url}
              onChange={(e) => setForm({ ...form, video_url: e.target.value })}
              className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-secondary px-3 text-xs font-medium hover:bg-secondary/80">
              <Upload className="size-3.5" />
              <span>{uploadingVideo ? "Загрузка…" : "Видео"}</span>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                disabled={uploadingVideo}
                onChange={(e) => void handleVideoFileUpload(e)}
                className="hidden"
              />
            </label>
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <button
              type="submit"
              className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground"
            >
              {editingId ? "Сохранить изменения" : "Добавить страну"}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setForm(emptyCountryForm);
                }}
                className="inline-flex h-9 items-center rounded-lg border border-border px-3 text-xs"
              >
                Отмена
              </button>
            )}
          </div>
        </form>

        <ul className="mt-5 divide-y divide-border border-t border-border">
          {countries.map((c, idx) => (
            <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm">
              <span className="w-5 text-xs text-muted-foreground">{idx + 1}</span>
              <span className="text-lg">{c.flag || "🏳️"}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{c.name}</p>
                {(c.artist || c.song_title) && (
                  <p className="truncate text-xs text-muted-foreground">
                    {c.artist}
                    {c.artist && c.song_title ? " — " : ""}
                    {c.song_title}
                  </p>
                )}
              </div>
              <select
                value={(c as Country & { semi_final_number?: number }).semi_final_number ?? 1}
                onChange={async (e) => {
                  await supabase
                    .from("countries")
                    .update({ semi_final_number: Number(e.target.value) })
                    .eq("id", c.id);
                  await loadAll();
                }}
                className="h-7 rounded-lg border border-input bg-background px-1.5 text-[11px]"
              >
                {Array.from({
                  length: Math.max(
                    1,
                    (settings as (AppSettings & { semi_finals_count?: number }) | null)
                      ?.semi_finals_count ?? 1,
                  ),
                }).map((_, sIdx) => (
                  <option key={sIdx + 1} value={sIdx + 1}>
                    ПФ {sIdx + 1}
                  </option>
                ))}
                <option value={0}>Автофинал</option>
              </select>
              <button
                type="button"
                onClick={async () => {
                  await supabase
                    .from("countries")
                    .update({ in_final: c.in_final === false })
                    .eq("id", c.id);
                  await loadAll();
                }}
                className={`rounded-lg px-2 py-1 text-xs font-medium transition-colors ${
                  c.in_final !== false
                    ? "bg-primary/15 text-primary"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {c.in_final !== false ? "В финале" : "Выбыла"}
              </button>
              <button
                type="button"
                onClick={() => void moveCountry(idx, -1)}
                className="p-1 text-muted-foreground hover:text-foreground"
              >
                <ArrowUp className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => void moveCountry(idx, 1)}
                className="p-1 text-muted-foreground hover:text-foreground"
              >
                <ArrowDown className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingId(c.id);
                  setForm({
                    name: c.name,
                    flag: c.flag ?? "",
                    flag_image_url: c.flag_image_url ?? "",
                    artist: c.artist ?? "",
                    song_title: c.song_title ?? "",
                    duration: c.duration ?? "",
                    photo_url: c.photo_url ?? "",
                    video_url: c.video_url ?? "",
                  });
                }}
                className="px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                Изм.
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!confirm(`Удалить ${c.name}?`)) return;
                  await supabase.from("countries").delete().eq("id", c.id);
                  await loadAll();
                }}
                className="p-1 text-destructive hover:opacity-80"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* 5. Участники Telegram и быстрые переключатели жюри */}
      <section className="glass rounded-2xl p-5">
        <h2 className="text-base">Все вошедшие участники Telegram ({profiles.length})</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Здесь видны все, кто авторизовался через Telegram. Показаны голоса текущего этапа (
          {currentStage === "final" ? "Финал" : "Полуфинал"}).
        </p>

        <ul className="mt-4 divide-y divide-border">
          {profiles.map((p) => {
            const pTv = stageTvVotes.filter((v) => v.user_id === p.id);
            const pJury = stageJuryVotes
              .filter((j) => j.user_id === p.id)
              .sort((a, b) => b.points - a.points);
            const cMap = new Map(countries.map((c) => [c.id, c.name]));
            const inWhitelist = whitelistMap.has(p.username.toLowerCase());
            const effectiveCountryId =
              whitelistMap.get(p.username.toLowerCase())?.country_id ?? p.country_id ?? "";

            return (
              <li key={p.id} className="py-4 text-sm">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="min-w-0 flex-1 font-bold">
                    @{p.username}{" "}
                    {p.role === "admin" && (
                      <span className="ml-1 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] text-primary">
                        ADMIN
                      </span>
                    )}
                  </span>
                  {p.role !== "admin" && (
                    <button
                      type="button"
                      onClick={() => void toggleUserJuryStatus(p)}
                      className={`inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                        inWhitelist
                          ? "bg-primary/15 text-primary hover:bg-primary/25"
                          : "border border-border text-muted-foreground hover:bg-secondary hover:text-foreground"
                      }`}
                    >
                      <Award className="size-3.5" />
                      {inWhitelist ? "В жюри ✓" : "+ В жюри"}
                    </button>
                  )}
                  <select
                    value={effectiveCountryId}
                    onChange={async (e) => {
                      const nextCid = e.target.value || null;
                      await supabase
                        .from("profiles")
                        .update({ country_id: nextCid })
                        .eq("id", p.id);
                      if (inWhitelist) {
                        await supabase
                          .from("jury_whitelist")
                          .update({ country_id: nextCid })
                          .eq("username", p.username.toLowerCase());
                      }
                      await loadAll();
                    }}
                    className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="">Без страны (в Excel как @{p.username})</option>
                    {countries.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.flag ? `${c.flag} ` : ""}
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      await Promise.all([
                        supabase
                          .from("tv_votes")
                          .delete()
                          .eq("user_id", p.id)
                          .eq("stage", currentStage),
                        supabase
                          .from("jury_votes")
                          .delete()
                          .eq("user_id", p.id)
                          .eq("stage", currentStage),
                      ]);
                      await loadAll();
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Очистить голоса
                  </button>
                </div>

                {pTv.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                    <span className="text-muted-foreground">ТВ:</span>
                    {pTv.map((v) => (
                      <span key={v.country_id} className="rounded bg-secondary px-2 py-0.5">
                        {cMap.get(v.country_id)} — <strong>{v.amount}</strong>
                      </span>
                    ))}
                  </div>
                )}

                {pJury.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                    <span className="font-medium text-[#229ED9]">Жюри:</span>
                    {pJury.map((j) => (
                      <span key={j.points} className="rounded bg-[#229ED9]/10 px-2 py-0.5">
                        <strong>{j.points}</strong> — {cMap.get(j.country_id)}
                      </span>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
