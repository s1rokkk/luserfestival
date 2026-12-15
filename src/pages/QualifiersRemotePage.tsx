import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ExternalLink,
  Film,
  Palette,
  RotateCcw,
  Sparkles,
  Tv,
  Undo2,
  Upload,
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
    id: "slide-out",
    title: "Влево → Справа",
    desc: "Плашка улетает влево за экран, затем прилетает справа в правый столбец",
  },
  {
    id: "spotlight",
    title: "Вниз → Снизу вверх",
    desc: "Плашка плавно пропадает вниз в левом столбце, затем выезжает снизу вверх в правом",
  },
  {
    id: "envelope",
    title: "Евровидение (хромакей + сетка)",
    desc: "Окно хромакея #FF00FF для ведущих, сетка стран снизу, полоса #2b2b2b и появление в правом столбце",
  },
];

export function QualifiersRemotePage() {
  const { isAdmin } = useAuth();
  const [countries, setCountries] = useState<Country[]>([]);
  const [state, setState] = useState<BroadcastState>({
    id: true,
    revealed_ids: [],
    active_country_id: null,
    animation_mode: "slide-out",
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
  const [uploadingBg, setUploadingBg] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function loadAll() {
    const [cRes, bRes] = await Promise.all([
      supabase.from("countries").select("*").order("position"),
      supabase.from("broadcast_state").select("*").eq("id", true).maybeSingle(),
    ]);
    if (cRes.data) setCountries(cRes.data as Country[]);
    if (bRes.data) {
      const loaded = bRes.data as BroadcastState;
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

  async function handleBgFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBg(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "mp4";
      const filePath = `bg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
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

  const activeAnimMode: BroadcastAnimationMode =
    state.animation_mode === "slide-out"
      ? "slide-out"
      : state.animation_mode === "envelope"
        ? "envelope"
        : "spotlight";

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl">
            <Tv className="size-6 text-primary" />
            Пульт эфира (с телефона)
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Слева — непрошедшие страны, справа — финалисты. Когда наберётся нужное число финалистов, левая колонка станет полупрозрачной с заголовком «Not Qualified».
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

      {/* Настройки фона трансляции */}
      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex items-center gap-2 text-sm font-bold">
          <Palette className="size-4 text-primary" />
          Фон экрана трансляции (цвет / картинка / GIF / MP4)
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-medium">Цвет фона (HEX-код)</p>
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
                placeholder="#070514"
                className="h-9 flex-1 rounded-lg border border-input bg-background px-3 font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <p className="mb-1 text-xs font-medium">Фон (URL или файл: GIF, MP4, PNG/JPG)</p>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={bgImageInput}
                onChange={(e) => setBgImageInput(e.target.value)}
                placeholder="/bg.mp4, /bg.gif или https://..."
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
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void pushState({
                bg_color: bgColorInput.trim() || "#070514",
                bg_image_url: bgImageInput.trim() || null,
              })
            }
            className="inline-flex h-8 items-center rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground hover:bg-primary/90"
          >
            Применить фон
          </button>
          {bgImageInput && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBgImageInput("");
                void pushState({ bg_image_url: null });
              }}
              className="inline-flex h-8 items-center rounded-lg border border-border px-3 text-xs text-muted-foreground hover:bg-secondary"
            >
              Убрать медиа-фон
            </button>
          )}
        </div>
      </section>

      {/* Настройки отображения */}
      <section className="glass space-y-4 rounded-2xl p-4">
        <div className="flex items-center gap-2 text-sm font-bold">
          <Sparkles className="size-4 text-primary" />
          Анимация и параметры плашек
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {ANIMATIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => void pushState({ animation_mode: a.id })}
              className={`rounded-xl border p-3 text-left transition-colors ${
                activeAnimMode === a.id
                  ? "border-primary bg-primary/12"
                  : "border-border bg-background hover:bg-secondary/60"
              }`}
            >
              <p className="text-xs font-bold">{a.title}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{a.desc}</p>
            </button>
          ))}
        </div>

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
              max={120}
              step={2}
              value={state.bar_height}
              onChange={(e) => void pushState({ bar_height: Number(e.target.value) })}
              className="w-full accent-primary"
            />
            <p className="text-[10px] text-muted-foreground">
              Радиус {(state.bar_height / 4).toFixed(1)}px · Шрифт {Math.round((state.bar_height * 3) / 5)}px
            </p>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium">Сколько в финал</p>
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
            <p className="mb-1.5 text-xs font-medium">Видео-отрывки</p>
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

      {/* Кнопки стран */}
      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold">
            Нажми на страну ({state.revealed_ids.length} / {state.qualifiers_quota ?? 10})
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
