import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ExternalLink,
  Film,
  RotateCcw,
  Sparkles,
  Tv,
  Undo2,
} from "lucide-react";
import {
  supabase,
  type BroadcastAnimationMode,
  type BroadcastState,
  type Country,
} from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";

const ANIMATIONS: { id: BroadcastAnimationMode; title: string; desc: string }[] = [
  {
    id: "spotlight",
    title: "Написать страну на экране",
    desc: "Крупный флаг и название по центру экрана, затем плашка встаёт в сетку",
  },
  {
    id: "slide-out",
    title: "Выдвинуть плашку из списка",
    desc: "На экране весь список полуфинала — выбранная плашка выезжает в финалисты",
  },
  {
    id: "envelope",
    title: "Конверт Евровидения",
    desc: "Торжественное раскрытие с плашкой «В финал проходит» и свечением",
  },
  {
    id: "cinematic-clip",
    title: "Видео-отрывок + плашка",
    desc: "Запускает видео страны на весь экран поверх флага и названия",
  },
];

export function QualifiersRemotePage() {
  const { isAdmin } = useAuth();
  const [countries, setCountries] = useState<Country[]>([]);
  const [state, setState] = useState<BroadcastState>({
    id: true,
    revealed_ids: [],
    active_country_id: null,
    animation_mode: "spotlight",
    text_case: "upper",
    bar_height: 76,
    show_video: true,
    trigger_nonce: 0,
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function loadAll() {
    const [cRes, bRes] = await Promise.all([
      supabase.from("countries").select("*").order("position"),
      supabase.from("broadcast_state").select("*").eq("id", true).maybeSingle(),
    ]);
    if (cRes.data) setCountries(cRes.data as Country[]);
    if (bRes.data) setState((prev) => ({ ...prev, ...(bRes.data as BroadcastState) }));
    setLoading(false);
  }

  useEffect(() => {
    if (isAdmin) void loadAll();
    else setLoading(false);
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 text-sm text-muted-foreground">
        Пульт эфира доступен только администратору.
      </div>
    );
  }

  if (loading) {
    return <div className="mx-auto max-w-xl px-4 py-12 text-sm text-muted-foreground">Загрузка…</div>;
  }

  async function pushState(patch: Partial<BroadcastState>) {
    setBusy(true);
    const next = { ...state, ...patch, updated_at: new Date().toISOString() };
    setState(next);
    await supabase.from("broadcast_state").upsert(next, { onConflict: "id" });
    setBusy(false);
  }

  async function revealCountry(countryId: string) {
    const already = state.revealed_ids.includes(countryId);
    const nextIds = already ? state.revealed_ids : [...state.revealed_ids, countryId];
    await pushState({
      revealed_ids: nextIds,
      active_country_id: countryId,
      trigger_nonce: Date.now(),
    });
  }

  async function undoLast() {
    if (state.revealed_ids.length === 0) return;
    const nextIds = state.revealed_ids.slice(0, -1);
    await pushState({
      revealed_ids: nextIds,
      active_country_id: nextIds[nextIds.length - 1] ?? null,
      trigger_nonce: 0,
    });
  }

  async function resetAll() {
    if (!confirm("Очистить экран финалистов?")) return;
    await pushState({
      revealed_ids: [],
      active_country_id: null,
      trigger_nonce: 0,
    });
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl">
            <Tv className="size-6 text-primary" />
            Пульт эфира (с телефона)
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Откройте на компьютере экран эфира, а здесь нажимайте на страны — они сразу появятся на экране без курсора.
          </p>
        </div>
        <Link
          to="/qualifiers"
          target="_blank"
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary/90"
        >
          Открыть экран эфира
          <ExternalLink className="size-3.5" />
        </Link>
      </div>

      {/* Настройки отображения */}
      <section className="glass space-y-4 rounded-2xl p-4">
        <div className="flex items-center gap-2 text-sm font-bold">
          <Sparkles className="size-4 text-primary" />
          Анимация прохода
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {ANIMATIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => void pushState({ animation_mode: a.id })}
              className={`rounded-xl border p-3 text-left transition-colors ${
                state.animation_mode === a.id
                  ? "border-primary bg-primary/12"
                  : "border-border bg-background hover:bg-secondary/60"
              }`}
            >
              <p className="text-xs font-bold">{a.title}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{a.desc}</p>
            </button>
          ))}
        </div>

        <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-3">
          <div>
            <p className="mb-1.5 text-xs font-medium">Регистр названий</p>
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
              Высота плашки: <strong>{state.bar_height}px</strong>
            </p>
            <input
              type="range"
              min={52}
              max={120}
              step={4}
              value={state.bar_height}
              onChange={(e) => void pushState({ bar_height: Number(e.target.value) })}
              className="w-full accent-primary"
            />
            <p className="text-[10px] text-muted-foreground">
              Радиус: {state.bar_height / 4}px · Шрифт: {state.bar_height / 2}px
            </p>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium">Видео-отрывки</p>
            <button
              type="button"
              onClick={() => void pushState({ show_video: !state.show_video })}
              className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold ${
                state.show_video
                  ? "bg-primary/15 text-primary"
                  : "border border-border bg-background text-muted-foreground"
              }`}
            >
              <Film className="size-3.5" />
              {state.show_video ? "Включены" : "Выключены"}
            </button>
          </div>
        </div>
      </section>

      {/* Кнопки стран */}
      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold">
            Нажми на страну для показа ({state.revealed_ids.length} объявлено)
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || state.revealed_ids.length === 0}
              onClick={() => void undoLast()}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-xs hover:bg-secondary disabled:opacity-40"
            >
              <Undo2 className="size-3.5" />
              Отменить
            </button>
            <button
              type="button"
              disabled={busy || state.revealed_ids.length === 0}
              onClick={() => void resetAll()}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-destructive/40 px-2.5 text-xs text-destructive hover:bg-destructive/10 disabled:opacity-40"
            >
              <RotateCcw className="size-3.5" />
              Сбросить
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {countries.map((c) => {
            const idx = state.revealed_ids.indexOf(c.id);
            const isRevealed = idx !== -1;
            return (
              <button
                key={c.id}
                type="button"
                disabled={busy}
                onClick={() => void revealCountry(c.id)}
                className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-all active:scale-95 ${
                  isRevealed
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border bg-background hover:bg-secondary/60"
                }`}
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
                  <p className="text-[10px] text-muted-foreground">
                    {isRevealed ? `Финалист #${idx + 1}` : c.video_url ? "Есть видео" : "Нажать"}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
