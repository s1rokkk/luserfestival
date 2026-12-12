import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Palette,
  RotateCcw,
  Sparkles,
  Trophy,
} from "lucide-react";
import {
  supabase,
  type Country,
  type JuryWhitelistEntry,
  type ScoreboardState,
  type ScoreboardStyle,
  type UserProfile,
} from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";

type JuryVoteRow = {
  user_id: string;
  country_id: string;
  points: number;
  stage?: "semi" | "final";
};

const STYLES: { id: ScoreboardStyle; label: string; desc: string }[] = [
  { id: "esc2016", label: "ESC 2016 (Stockholm)", desc: "Неоново-синий стиль и классический 12" },
  { id: "esc2018", label: "ESC 2018 (Lisbon)", desc: "Океанский бирюзовый с разворотом карточки" },
  { id: "esc2021", label: "ESC 2021 (Rotterdam)", desc: "Оранжево-розовый неон + видео на весь экран" },
  { id: "esc2023", label: "ESC 2023 (Liverpool)", desc: "Сине-жёлто-розовый градиент DOUZE POINTS" },
  { id: "esc2025", label: "ESC 2025 (Basel)", desc: "Контрастный минимализм с ярким акцентом" },
];

export function ScoreboardRemotePage() {
  const { isAdmin } = useAuth();
  const [countries, setCountries] = useState<Country[]>([]);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [whitelist, setWhitelist] = useState<JuryWhitelistEntry[]>([]);
  const [juryVotes, setJuryVotes] = useState<JuryVoteRow[]>([]);
  const [state, setState] = useState<ScoreboardState>({
    id: true,
    stage: "final",
    phase: "idle",
    jury_index: 0,
    televote_revealed_count: 0,
    style: "esc2023",
    text_case: "upper",
    bar_height: 44,
    show_video: true,
    bg_color: "#070514",
    bg_image_url: "",
    qualifiers_quota: 10,
    trigger_nonce: 0,
  });
  const [bgColorInput, setBgColorInput] = useState("#070514");
  const [bgImageInput, setBgImageInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function loadAll() {
    const [cRes, pRes, wRes, jRes, sRes] = await Promise.all([
      supabase.from("countries").select("*").order("position"),
      supabase.from("profiles").select("*").order("created_at"),
      supabase.from("jury_whitelist").select("*").order("created_at"),
      supabase.from("jury_votes").select("user_id, country_id, points, stage"),
      supabase.from("scoreboard_state").select("*").eq("id", true).maybeSingle(),
    ]);
    if (cRes.data) setCountries(cRes.data as Country[]);
    if (pRes.data) setProfiles(pRes.data as UserProfile[]);
    if (wRes.data) setWhitelist(wRes.data as JuryWhitelistEntry[]);
    if (jRes.data) setJuryVotes(jRes.data as JuryVoteRow[]);
    if (sRes.data) {
      const loaded = sRes.data as ScoreboardState;
      setState((prev) => ({ ...prev, ...loaded }));
      setBgColorInput(loaded.bg_color || "#070514");
      setBgImageInput(loaded.bg_image_url || "");
    }
    setLoading(false);
  }

  useEffect(() => {
    if (isAdmin) void loadAll();
    else setLoading(false);
  }, [isAdmin]);

  const stageCountries = useMemo(
    () =>
      state.stage === "final"
        ? countries.filter((c) => c.in_final !== false)
        : countries,
    [countries, state.stage],
  );

  const jurorsCount = useMemo(() => {
    const stageVotes = juryVotes.filter((j) => (j.stage ?? "semi") === state.stage);
    const ids = new Set(stageVotes.map((j) => j.user_id));
    return profiles.filter((p) => ids.has(p.id)).length;
  }, [profiles, juryVotes, state.stage]);

  const currentJurorName = useMemo(() => {
    const stageVotes = juryVotes.filter((j) => (j.stage ?? "semi") === state.stage);
    const ids = new Set(stageVotes.map((j) => j.user_id));
    const list = profiles.filter((p) => ids.has(p.id));
    const p = list[state.jury_index];
    if (!p) return null;
    const wl = whitelist.find((w) => w.username.toLowerCase() === p.username.toLowerCase());
    const cid = wl?.country_id ?? p.country_id;
    const c = countries.find((x) => x.id === cid);
    return c ? c.name : `@${p.username}`;
  }, [profiles, whitelist, countries, juryVotes, state.stage, state.jury_index]);

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 text-sm text-muted-foreground">
        Пульт табло доступен только администратору.
      </div>
    );
  }

  if (loading) {
    return <div className="mx-auto max-w-xl px-4 py-12 text-sm text-muted-foreground">Загрузка…</div>;
  }

  async function pushState(patch: Partial<ScoreboardState>) {
    setBusy(true);
    const next = { ...state, ...patch, updated_at: new Date().toISOString() };
    setState(next);
    await supabase.from("scoreboard_state").upsert(next, { onConflict: "id" });
    setBusy(false);
  }

  async function nextStep() {
    if (state.stage === "semi") {
      if (state.phase === "idle") {
        await pushState({ phase: "televote", televote_revealed_count: 1, trigger_nonce: Date.now() });
        return;
      }
      if (state.phase === "televote") {
        if (state.televote_revealed_count < stageCountries.length) {
          await pushState({
            televote_revealed_count: state.televote_revealed_count + 1,
            trigger_nonce: Date.now(),
          });
        } else {
          await pushState({ phase: "done", trigger_nonce: Date.now() });
        }
      }
      return;
    }

    // ФИНАЛ: Жюри (1-10 -> 12) -> Телеголосование (+321 снизу вверх) -> Done
    if (state.phase === "idle") {
      if (jurorsCount > 0) {
        await pushState({ phase: "jury_1_10", jury_index: 0, trigger_nonce: Date.now() });
      } else {
        await pushState({ phase: "televote", televote_revealed_count: 1, trigger_nonce: Date.now() });
      }
      return;
    }

    if (state.phase === "jury_1_10") {
      await pushState({ phase: "jury_12", trigger_nonce: Date.now() });
      return;
    }

    if (state.phase === "jury_12") {
      if (state.jury_index + 1 < jurorsCount) {
        await pushState({
          phase: "jury_1_10",
          jury_index: state.jury_index + 1,
          trigger_nonce: Date.now(),
        });
      } else {
        await pushState({
          phase: "televote",
          televote_revealed_count: 1,
          trigger_nonce: Date.now(),
        });
      }
      return;
    }

    if (state.phase === "televote") {
      if (state.televote_revealed_count < stageCountries.length) {
        await pushState({
          televote_revealed_count: state.televote_revealed_count + 1,
          trigger_nonce: Date.now(),
        });
      } else {
        await pushState({ phase: "done", trigger_nonce: Date.now() });
      }
    }
  }

  async function prevStep() {
    if (state.phase === "idle") return;

    if (state.stage === "semi") {
      if (state.phase === "done") {
        await pushState({ phase: "televote", televote_revealed_count: stageCountries.length, trigger_nonce: 0 });
      } else if (state.televote_revealed_count > 1) {
        await pushState({ televote_revealed_count: state.televote_revealed_count - 1, trigger_nonce: 0 });
      } else {
        await pushState({ phase: "idle", televote_revealed_count: 0, trigger_nonce: 0 });
      }
      return;
    }

    if (state.phase === "done") {
      await pushState({ phase: "televote", televote_revealed_count: stageCountries.length, trigger_nonce: 0 });
    } else if (state.phase === "televote") {
      if (state.televote_revealed_count > 1) {
        await pushState({ televote_revealed_count: state.televote_revealed_count - 1, trigger_nonce: 0 });
      } else if (jurorsCount > 0) {
        await pushState({ phase: "jury_12", jury_index: jurorsCount - 1, televote_revealed_count: 0, trigger_nonce: 0 });
      } else {
        await pushState({ phase: "idle", televote_revealed_count: 0, trigger_nonce: 0 });
      }
    } else if (state.phase === "jury_12") {
      await pushState({ phase: "jury_1_10", trigger_nonce: 0 });
    } else if (state.phase === "jury_1_10") {
      if (state.jury_index > 0) {
        await pushState({ phase: "jury_12", jury_index: state.jury_index - 1, trigger_nonce: 0 });
      } else {
        await pushState({ phase: "idle", jury_index: 0, trigger_nonce: 0 });
      }
    }
  }

  async function resetBoard() {
    if (!confirm("Сбросить табло на начало?")) return;
    await pushState({
      phase: "idle",
      jury_index: 0,
      televote_revealed_count: 0,
      trigger_nonce: 0,
    });
  }

  const nextButtonLabel =
    state.phase === "done"
      ? "Табло завершено"
      : state.stage === "semi"
        ? state.phase === "idle"
          ? "Начать объявление ТВ (Полуфинал)"
          : state.televote_revealed_count < stageCountries.length
            ? `Объявить ТВ (${state.televote_revealed_count + 1} / ${stageCountries.length})`
            : "Показать итог и букву Q"
        : state.phase === "idle"
          ? jurorsCount > 0
            ? `Жюри 1/${jurorsCount}: Показать 1–10`
            : "Начать телеголосование"
          : state.phase === "jury_1_10"
            ? `Жюри ${state.jury_index + 1}/${jurorsCount} (${currentJurorName}): 12 БАЛЛОВ!`
            : state.phase === "jury_12"
              ? state.jury_index + 1 < jurorsCount
                ? `Следующее жюри (${state.jury_index + 2}/${jurorsCount}): 1–10`
                : "Перейти к телеголосованию (+баллы)"
              : state.televote_revealed_count < stageCountries.length
                ? `ТВ: следующая страна (${state.televote_revealed_count + 1}/${stageCountries.length})`
                : "Завершить табло (Победитель)";

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl">
            <Trophy className="size-6 text-primary" />
            Пульт табло (Douze Points)
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Голоса жюри и ТВ подхватываются автоматически из базы. В Финале ТВ отображается как +баллы и остаётся на экране до конца; в Полуфинале прошедшим странам ставится буква Q.
          </p>
        </div>
        <Link
          to="/scoreboard"
          target="_blank"
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary/90"
        >
          Открыть табло (ПК)
          <ExternalLink className="size-3.5" />
        </Link>
      </div>

      {/* Главное управление шагами */}
      <section className="glass space-y-4 rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void pushState({
                stage: "final",
                phase: "idle",
                jury_index: 0,
                televote_revealed_count: 0,
                trigger_nonce: 0,
              })
            }
            className={`flex-1 rounded-xl py-2 text-xs font-bold ${
              state.stage === "final"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-background text-muted-foreground"
            }`}
          >
            Финал (Жюри + ТВ)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void pushState({
                stage: "semi",
                phase: "idle",
                jury_index: 0,
                televote_revealed_count: 0,
                trigger_nonce: 0,
              })
            }
            className={`flex-1 rounded-xl py-2 text-xs font-bold ${
              state.stage === "semi"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-background text-muted-foreground"
            }`}
          >
            Полуфинал (ТВ + буква Q)
          </button>
        </div>

        <button
          type="button"
          disabled={busy || state.phase === "done"}
          onClick={() => void nextStep()}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-sm font-extrabold text-primary-foreground shadow-lg transition-transform active:scale-[0.98] disabled:opacity-45"
        >
          <span>{nextButtonLabel}</span>
          <ChevronRight className="size-5" />
        </button>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy || state.phase === "idle"}
            onClick={() => void prevStep()}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-border bg-background text-xs font-medium hover:bg-secondary disabled:opacity-40"
          >
            <ChevronLeft className="size-4" />
            Шаг назад
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void resetBoard()}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-destructive/40 px-4 text-xs font-medium text-destructive hover:bg-destructive/10"
          >
            <RotateCcw className="size-3.5" />
            Сбросить
          </button>
        </div>
      </section>

      {/* Выбор стиля 12 баллов (Евровидение 2016–2025) */}
      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex items-center gap-2 text-sm font-bold">
          <Sparkles className="size-4 text-primary" />
          Стиль таблицы и анимации 12 баллов
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {STYLES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => void pushState({ style: s.id })}
              className={`rounded-xl border p-3 text-left transition-colors ${
                state.style === s.id
                  ? "border-primary bg-primary/12"
                  : "border-border bg-background hover:bg-secondary/60"
              }`}
            >
              <p className="text-xs font-bold">{s.label}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{s.desc}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Фон и параметры плашек */}
      <section className="glass space-y-4 rounded-2xl p-4">
        <div className="flex items-center gap-2 text-sm font-bold">
          <Palette className="size-4 text-primary" />
          Фон и размеры плашек
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-medium">Цвет фона (HEX)</p>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(bgColorInput) ? bgColorInput : "#070514"}
                onChange={(e) => setBgColorInput(e.target.value)}
                className="h-9 w-11 cursor-pointer rounded-lg border border-input bg-background p-0.5"
              />
              <input
                type="text"
                value={bgColorInput}
                onChange={(e) => setBgColorInput(e.target.value)}
                className="h-9 flex-1 rounded-lg border border-input bg-background px-3 font-mono text-xs"
              />
            </div>
          </div>
          <div>
            <p className="mb-1 text-xs font-medium">Картинка фона (URL)</p>
            <input
              type="text"
              value={bgImageInput}
              onChange={(e) => setBgImageInput(e.target.value)}
              placeholder="https://..."
              className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void pushState({
              bg_color: bgColorInput.trim() || "#070514",
              bg_image_url: bgImageInput.trim() || null,
            })
          }
          className="inline-flex h-8 items-center rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground"
        >
          Применить фон
        </button>

        <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-4">
          <div>
            <p className="mb-1.5 text-xs font-medium">Регистр</p>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => void pushState({ text_case: "upper" })}
                className={`flex-1 rounded-lg py-1.5 text-xs font-bold ${
                  state.text_case === "upper"
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-background"
                }`}
              >
                SWEDEN
              </button>
              <button
                type="button"
                onClick={() => void pushState({ text_case: "capitalize" })}
                className={`flex-1 rounded-lg py-1.5 text-xs font-bold ${
                  state.text_case === "capitalize"
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-background"
                }`}
              >
                Sweden
              </button>
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium">
              Высота: <strong>{state.bar_height}px</strong>
            </p>
            <input
              type="range"
              min={24}
              max={80}
              step={2}
              value={state.bar_height}
              onChange={(e) => void pushState({ bar_height: Number(e.target.value) })}
              className="w-full accent-primary"
            />
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium">Квота Q (ПФ)</p>
            <input
              type="number"
              min={1}
              max={30}
              value={state.qualifiers_quota ?? 10}
              onChange={(e) =>
                void pushState({
                  qualifiers_quota: Math.max(1, Math.min(30, Number(e.target.value) || 10)),
                })
              }
              className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-xs font-bold"
            />
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium">Видео 12</p>
            <button
              type="button"
              onClick={() => void pushState({ show_video: !state.show_video })}
              className={`inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-xs font-bold ${
                state.show_video
                  ? "bg-primary/15 text-primary"
                  : "border border-border bg-background text-muted-foreground"
              }`}
            >
              <Film className="size-3.5" />
              {state.show_video ? "Вкл" : "Выкл"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
