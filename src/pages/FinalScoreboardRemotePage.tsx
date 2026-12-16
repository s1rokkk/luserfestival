import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ExternalLink,
  Film,
  Palette,
  RotateCcw,
  Sparkles,
  Trophy,
  Undo2,
  Upload,
} from "lucide-react";
import { supabase, type Country } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import type {
  DouzeAnimationMode,
  FinalScoreboardState,
} from "@/pages/FinalScoreboardBroadcastPage";

const DOUZE_ANIMS: { id: DouzeAnimationMode; title: string; desc: string }[] = [
  {
    id: "gold-flash",
    title: "Золотая вспышка",
    desc: "Плашка страны загорается золотом и мягко увеличивается",
  },
  {
    id: "gray-sweep",
    title: "Полоса #2b2b2b",
    desc: "Скруглённый серый прямоугольник пробегает вправо, как в полуфинале",
  },
  {
    id: "slide-pop",
    title: "Выезд + блик",
    desc: "Золотой бейдж «12» вылетает справа с упругим эффектом",
  },
];

const JURY_POINTS = [1, 2, 3, 4, 5, 6, 7, 8, 10];

export function FinalScoreboardRemotePage() {
  const { isAdmin } = useAuth();
  const [countries, setCountries] = useState<Country[]>([]);
  const [state, setState] = useState<FinalScoreboardState>({
    id: true,
    scores: {},
    last_deltas: {},
    columns_count: 2,
    bar_height: 40,
    text_case: "upper",
    show_video: true,
    bg_color: "#070514",
    bg_image_url: "",
    voting_label: "GRAND FINAL · JURY VOTE",
    douze_delay_sec: 0,
    douze_animation: "gold-flash",
    douze_country_id: null,
    trigger_nonce: 0,
  });
  const [history, setHistory] = useState<Record<string, number>[]>([]);
  const [selectedPoints, setSelectedPoints] = useState<number>(12);
  const [customPoints, setCustomPoints] = useState<string>("");
  const [bgColorInput, setBgColorInput] = useState("#070514");
  const [bgImageInput, setBgImageInput] = useState("");
  const [votingLabelInput, setVotingLabelInput] = useState("GRAND FINAL · JURY VOTE");
  const [uploadingBg, setUploadingBg] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    (async () => {
      const [cRes, sRes] = await Promise.all([
        supabase.from("countries").select("*").order("position"),
        supabase.from("final_scoreboard_state").select("*").eq("id", true).maybeSingle(),
      ]);
      if (cRes.data) {
        setCountries((cRes.data as Country[]).filter((c) => c.in_final !== false));
      }
      if (sRes.data) {
        const loaded = sRes.data as FinalScoreboardState;
        setState((prev) => ({ ...prev, ...loaded }));
        setBgColorInput(loaded.bg_color || "#070514");
        setBgImageInput(loaded.bg_image_url || "");
        setVotingLabelInput(loaded.voting_label || "");
      }
      setLoading(false);
    })();
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 text-sm text-muted-foreground">
        Пульт таблицы финала доступен только администратору.
      </div>
    );
  }

  if (loading) {
    return <div className="mx-auto max-w-xl px-4 py-12 text-sm text-muted-foreground">Загрузка…</div>;
  }

  async function pushState(patch: Partial<FinalScoreboardState>) {
    setBusy(true);
    const next: FinalScoreboardState = {
      ...state,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    setState(next);
    await supabase.from("final_scoreboard_state").upsert(next, { onConflict: "id" });
    setBusy(false);
  }

  async function handleBgFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBg(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "mp4";
      const filePath = `sb-bg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("country-videos")
        .upload(filePath, file, { upsert: true, contentType: file.type || "application/octet-stream" });
      if (upErr) throw new Error(upErr.message);

      const { data: pub } = supabase.storage.from("country-videos").getPublicUrl(filePath);
      setBgImageInput(pub.publicUrl);
      await pushState({ bg_image_url: pub.publicUrl });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Ошибка загрузки фона");
    } finally {
      setUploadingBg(false);
      e.target.value = "";
    }
  }

  async function awardPoints(countryId: string) {
    const pts = customPoints.trim() !== "" ? Math.max(0, Math.round(Number(customPoints) || 0)) : selectedPoints;
    if (pts <= 0) return;

    setHistory((prev) => [...prev.slice(-20), { ...(state.scores ?? {}) }]);
    const nextScores = { ...(state.scores ?? {}) };
    nextScores[countryId] = (nextScores[countryId] ?? 0) + pts;

    const isDouze = pts === 12;
    await pushState({
      scores: nextScores,
      last_deltas: { [countryId]: pts },
      ...(isDouze
        ? { douze_country_id: countryId, trigger_nonce: Date.now() }
        : { douze_country_id: null }),
    });
    if (customPoints.trim() !== "") setCustomPoints("");
  }

  async function undoLast() {
    if (history.length === 0) return;
    const prevScores = history[history.length - 1]!;
    setHistory((h) => h.slice(0, -1));
    await pushState({
      scores: prevScores,
      last_deltas: {},
      douze_country_id: null,
      trigger_nonce: 0,
    });
  }

  async function resetScores() {
    if (!confirm("Обнулить все баллы в таблице финала?")) return;
    setHistory([]);
    await pushState({
      scores: {},
      last_deltas: {},
      douze_country_id: null,
      trigger_nonce: 0,
    });
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl">
            <Trophy className="size-6 text-primary" />
            Пульт таблицы финала
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Управление финальной таблицей, задержкой появления 12 баллов и видео-отрывками.
          </p>
        </div>
        <Link
          to="/scoreboard"
          target="_blank"
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary/90"
        >
          Открыть таблицу финала
          <ExternalLink className="size-3.5" />
        </Link>
      </div>

      {/* Фон */}
      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex items-center gap-2 text-sm font-bold">
          <Palette className="size-4 text-primary" />
          Фон и подпись оглашения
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
            <p className="mb-1 text-xs font-medium">Фон (GIF / MP4 / картинка)</p>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={bgImageInput}
                onChange={(e) => setBgImageInput(e.target.value)}
                placeholder="/bg.mp4 или https://..."
                className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-xs"
              />
              <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-border bg-secondary px-2.5 text-xs font-medium hover:bg-secondary/80">
                <Upload className="size-3.5" />
                <span>{uploadingBg ? "…" : "Файл"}</span>
                <input
                  type="file"
                  accept="image/*,video/mp4,video/webm,video/quicktime"
                  disabled={uploadingBg}
                  onChange={(e) => void handleBgFileUpload(e)}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={votingLabelInput}
            onChange={(e) => setVotingLabelInput(e.target.value)}
            placeholder="Подпись справа сверху (напр. VOTING: SWEDEN)"
            className="h-9 min-w-[200px] flex-1 rounded-lg border border-input bg-background px-3 text-xs"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void pushState({
                bg_color: bgColorInput.trim() || "#070514",
                bg_image_url: bgImageInput.trim() || null,
                voting_label: votingLabelInput.trim() || null,
              })
            }
            className="inline-flex h-9 items-center rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground hover:bg-primary/90"
          >
            Применить
          </button>
        </div>
      </section>

      {/* Настройки таблицы и 12 баллов */}
      <section className="glass space-y-4 rounded-2xl p-4">
        <div className="flex items-center gap-2 text-sm font-bold">
          <Sparkles className="size-4 text-primary" />
          Настройки таблицы и анимации 12 баллов
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <p className="mb-1.5 text-xs font-medium">Кол-во колонок</p>
            <div className="flex gap-1.5">
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => void pushState({ columns_count: n })}
                  className={`flex-1 rounded-lg py-1.5 text-xs font-bold ${
                    state.columns_count === n
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-background"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium">
              Высота плашек: <strong>{state.bar_height}px</strong>
            </p>
            <input
              type="range"
              min={24}
              max={72}
              step={2}
              value={state.bar_height}
              onChange={(e) => void pushState({ bar_height: Number(e.target.value) })}
              className="w-full accent-primary"
            />
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium">12 баллов после (сек. видео)</p>
            <input
              type="number"
              min={0}
              max={60}
              step={0.5}
              value={state.douze_delay_sec}
              onChange={(e) =>
                void pushState({
                  douze_delay_sec: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="h-8 w-full rounded-lg border border-input bg-background px-2.5 text-xs font-bold"
            />
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          {DOUZE_ANIMS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => void pushState({ douze_animation: a.id })}
              className={`rounded-xl border p-3 text-left transition-colors ${
                state.douze_animation === a.id
                  ? "border-primary bg-primary/12"
                  : "border-border bg-background hover:bg-secondary/60"
              }`}
            >
              <p className="text-xs font-bold">{a.title}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{a.desc}</p>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
          <button
            type="button"
            onClick={() => void pushState({ show_video: !state.show_video })}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-bold ${
              state.show_video
                ? "bg-primary/15 text-primary"
                : "border border-border bg-background text-muted-foreground"
            }`}
          >
            <Film className="size-3.5" />
            Видео страны после 12 баллов: {state.show_video ? "Вкл" : "Выкл"}
          </button>

          <button
            type="button"
            onClick={() =>
              void pushState({
                text_case: state.text_case === "upper" ? "capitalize" : "upper",
              })
            }
            className="inline-flex h-8 items-center rounded-lg border border-border px-3 text-xs font-medium hover:bg-secondary"
          >
            Регистр: {state.text_case === "upper" ? "SWEDEN" : "Sweden"}
          </button>
        </div>
      </section>

      {/* Оглашение баллов */}
      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold">Выбери баллы и нажми на страну</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || history.length === 0}
              onClick={() => void undoLast()}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-xs hover:bg-secondary disabled:opacity-40"
            >
              <Undo2 className="size-3.5" />
              Отменить
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void resetScores()}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-destructive/40 px-2.5 text-xs text-destructive hover:bg-destructive/10 disabled:opacity-40"
            >
              <RotateCcw className="size-3.5" />
              Сбросить
            </button>
          </div>
        </div>

        {/* Выбор номинала баллов */}
        <div className="flex flex-wrap items-center gap-1.5">
          {JURY_POINTS.map((pt) => (
            <button
              key={pt}
              type="button"
              onClick={() => {
                setSelectedPoints(pt);
                setCustomPoints("");
              }}
              className={`h-9 min-w-[38px] rounded-lg px-2.5 text-xs font-bold ${
                customPoints === "" && selectedPoints === pt
                  ? "bg-primary text-primary-foreground"
                  : "border border-border bg-background hover:bg-secondary"
              }`}
            >
              +{pt}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setSelectedPoints(12);
              setCustomPoints("");
            }}
            className={`h-9 rounded-lg px-3.5 text-xs font-extrabold ${
              customPoints === "" && selectedPoints === 12
                ? "bg-amber-400 text-black shadow"
                : "border border-amber-400/60 bg-amber-400/15 text-amber-400 hover:bg-amber-400/25"
            }`}
          >
            ★ 12 БАЛЛОВ
          </button>
          <input
            type="number"
            min={1}
            placeholder="Свой (ТВ)…"
            value={customPoints}
            onChange={(e) => setCustomPoints(e.target.value)}
            className="h-9 w-24 rounded-lg border border-input bg-background px-2.5 text-xs"
          />
        </div>

        {/* Кнопки стран */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {countries.map((c) => {
            const score = state.scores?.[c.id] ?? 0;
            return (
              <button
                key={c.id}
                type="button"
                disabled={busy}
                onClick={() => void awardPoints(c.id)}
                className="flex items-center gap-2.5 rounded-xl border border-border bg-background p-2.5 text-left transition-all hover:bg-secondary/60 active:scale-95"
              >
                {c.flag_image_url ? (
                  <img
                    src={c.flag_image_url}
                    alt=""
                    className="h-5 w-[30px] shrink-0 rounded-[3px] object-cover"
                  />
                ) : (
                  <span className="text-lg">{c.flag || "🏳️"}</span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold">{c.name}</p>
                  <p className="text-[11px] font-bold text-primary tabular-nums">{score} б.</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
