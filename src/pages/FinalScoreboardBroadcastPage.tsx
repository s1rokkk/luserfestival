import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { supabase, type Country } from "@/lib/supabase";

export type DouzeAnimationMode = "gold-flash" | "gray-sweep" | "slide-pop";

export interface FinalScoreboardState {
  id: boolean;
  scores: Record<string, number>;
  last_deltas: Record<string, number>;
  columns_count: number;
  bar_height: number;
  text_case: "upper" | "capitalize";
  show_video: boolean;
  bg_color: string;
  bg_image_url: string | null;
  voting_label: string | null;
  douze_delay_sec: number;
  douze_animation: DouzeAnimationMode;
  douze_country_id: string | null;
  trigger_nonce: number;
  updated_at?: string;
}

const DEFAULT_STATE: FinalScoreboardState = {
  id: true,
  scores: {},
  last_deltas: {},
  columns_count: 2,
  bar_height: 40,
  text_case: "upper",
  show_video: true,
  bg_color: "#070514",
  bg_image_url: null,
  voting_label: "GRAND FINAL · JURY VOTE",
  douze_delay_sec: 0,
  douze_animation: "gold-flash",
  douze_country_id: null,
  trigger_nonce: 0,
};

function formatCountryName(name: string, mode: "upper" | "capitalize"): string {
  const clean = name.trim();
  if (!clean) return "";
  if (mode === "upper") return clean.toUpperCase();
  return clean
    .toLowerCase()
    .replace(/(^|[\s-])([a-zа-яё])/gi, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

function isVideoUrl(url: string): boolean {
  if (!url) return false;
  const clean = url.split("?")[0]?.split("#")[0]?.toLowerCase() ?? "";
  return (
    clean.endsWith(".mp4") ||
    clean.endsWith(".webm") ||
    clean.endsWith(".mov") ||
    clean.endsWith(".m4v") ||
    clean.endsWith(".ogg")
  );
}

export function FinalScoreboardBroadcastPage() {
  const [countries, setCountries] = useState<Country[]>([]);
  const [state, setState] = useState<FinalScoreboardState>(DEFAULT_STATE);
  const [soundUnlocked, setSoundUnlocked] = useState(false);

  // Анимация 12 баллов и видео-отрывка
  const [activeDouzeId, setActiveDouzeId] = useState<string | null>(null);
  const [douzePhase, setDouzePhase] = useState<"idle" | "animate" | "video-enter" | "video-show" | "video-exit">("idle");
  const [douzeCountry, setDouzeCountry] = useState<Country | null>(null);

  const lastNonceRef = useRef<number>(0);
  const timerRef = useRef<number[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);

  function clearTimers() {
    for (const t of timerRef.current) window.clearTimeout(t);
    timerRef.current = [];
  }

  useEffect(() => {
    let active = true;

    async function init() {
      const [cRes, sRes] = await Promise.all([
        supabase.from("countries").select("*").order("position"),
        supabase.from("final_scoreboard_state").select("*").eq("id", true).maybeSingle(),
      ]);
      if (!active) return;
      if (cRes.data) {
        const all = cRes.data as Country[];
        setCountries(all.filter((c) => c.in_final !== false));
      }
      if (sRes.data) {
        const loaded = sRes.data as FinalScoreboardState;
        lastNonceRef.current = loaded.trigger_nonce ?? 0;
        setState({ ...DEFAULT_STATE, ...loaded });
      }
    }

    void init();

    const channel = supabase
      .channel("final_scoreboard_live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "final_scoreboard_state" },
        (payload) => {
          const next = payload.new as FinalScoreboardState | undefined;
          if (next) setState((prev) => ({ ...prev, ...next }));
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "countries" },
        async () => {
          const { data } = await supabase.from("countries").select("*").order("position");
          if (active && data) {
            setCountries((data as Country[]).filter((c) => c.in_final !== false));
          }
        },
      )
      .subscribe();

    const pollId = window.setInterval(async () => {
      const { data } = await supabase
        .from("final_scoreboard_state")
        .select("*")
        .eq("id", true)
        .maybeSingle();
      if (active && data) {
        setState((prev) => {
          const next = data as FinalScoreboardState;
          if (prev.updated_at && prev.updated_at === next.updated_at) return prev;
          return { ...prev, ...next };
        });
      }
    }, 2500);

    return () => {
      active = false;
      clearTimers();
      window.clearInterval(pollId);
      void supabase.removeChannel(channel);
    };
  }, []);

  const countryMap = useMemo(() => new Map(countries.map((c) => [c.id, c])), [countries]);

  // Триггер 12 баллов с настраиваемой задержкой (douze_delay_sec) и последующим видео страны
  useLayoutEffect(() => {
    if (!state.trigger_nonce || state.trigger_nonce === lastNonceRef.current) return;
    lastNonceRef.current = state.trigger_nonce;
    clearTimers();

    const target = state.douze_country_id ? countryMap.get(state.douze_country_id) ?? null : null;
    if (!target) {
      setActiveDouzeId(null);
      setDouzePhase("idle");
      setDouzeCountry(null);
      return;
    }

    const delayMs = Math.max(0, Math.round((state.douze_delay_sec ?? 0) * 1000));
    const hasVideo = Boolean(state.show_video && target.video_url);

    setActiveDouzeId(null);
    setDouzePhase("idle");
    setDouzeCountry(null);

    // 1. После заданной секунды (delayMs) запускается анимация 12 баллов на плашке
    const tStartDouze = window.setTimeout(() => {
      setActiveDouzeId(target.id);
      setDouzePhase("animate");
    }, delayMs);
    timerRef.current.push(tStartDouze);

    if (!hasVideo) {
      const tEndAnim = window.setTimeout(() => {
        setActiveDouzeId(null);
        setDouzePhase("idle");
      }, delayMs + 2600);
      timerRef.current.push(tEndAnim);
      return;
    }

    // 2. После анимации 12 баллов (1350 мс) запускается полноэкранное видео страны
    const videoStartMs = delayMs + 1350;
    const holdDuration = 10000;

    const tVidEnter = window.setTimeout(() => {
      setDouzeCountry(target);
      setDouzePhase("video-enter");
    }, videoStartMs);

    const tVidShow = window.setTimeout(() => {
      setDouzePhase("video-show");
    }, videoStartMs + 60);

    const tVidExit = window.setTimeout(() => {
      setDouzePhase("video-exit");
    }, videoStartMs + 60 + holdDuration);

    const tVidEnd = window.setTimeout(() => {
      setDouzePhase("idle");
      setDouzeCountry(null);
      setActiveDouzeId(null);
    }, videoStartMs + 60 + holdDuration + 600);

    timerRef.current.push(tVidEnter, tVidShow, tVidExit, tVidEnd);
  }, [state.trigger_nonce, state.douze_country_id, state.douze_delay_sec, state.show_video, countryMap]);

  // Запуск видео строго 1 раз при входе
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !douzeCountry?.video_url || douzePhase !== "video-enter") return;
    vid.currentTime = 0;
    vid.volume = 1;
    vid.muted = false;
    const p = vid.play();
    if (p !== undefined) {
      p.catch(() => {
        if (!videoRef.current) return;
        videoRef.current.muted = true;
        void videoRef.current.play().catch(() => {});
      });
    }
  }, [douzeCountry, douzePhase]);

  // Плавное затухание звука при закрытии видео
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || douzePhase !== "video-exit") return;
    const startVol = vid.volume;
    const startTime = performance.now();
    const fadeMs = 500;
    let rafId = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / fadeMs);
      vid.volume = Math.max(0, startVol * (1 - progress));
      if (progress < 1) rafId = window.requestAnimationFrame(tick);
      else vid.pause();
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [douzePhase]);

  // Пауза фонового видео во время отрывка (60 FPS на MacBook Pro 2015)
  useEffect(() => {
    const bgVid = bgVideoRef.current;
    if (!bgVid) return;
    const playingOverlay = douzePhase === "video-enter" || douzePhase === "video-show" || douzePhase === "video-exit";
    if (playingOverlay) bgVid.pause();
    else void bgVid.play().catch(() => {});
  }, [douzePhase, state.bg_image_url]);

  // Сортировка стран по очкам (убывание, при равенстве — по исходному порядку)
  const rankedOrder = useMemo(() => {
    return [...countries].sort((a, b) => {
      const sa = state.scores?.[a.id] ?? 0;
      const sb = state.scores?.[b.id] ?? 0;
      if (sb !== sa) return sb - sa;
      return (a.position ?? 0) - (b.position ?? 0);
    });
  }, [countries, state.scores]);

  const rankById = useMemo(() => {
    const map = new Map<string, number>();
    rankedOrder.forEach((c, idx) => map.set(c.id, idx));
    return map;
  }, [rankedOrder]);

  const cols = Math.max(1, Math.min(3, state.columns_count || 2));
  const rowsPerCol = Math.max(1, Math.ceil(countries.length / cols));
  const barHeight = Math.max(24, Math.min(72, state.bar_height || 40));
  const gapY = Math.max(5, Math.round(barHeight * 0.16));
  const gapX = 24;
  const rowStep = barHeight + gapY;
  const radius = barHeight / 4;
  const fontSize = Math.round((barHeight * 3) / 5);

  const bgColor = (state.bg_color || "#070514").trim() || "#070514";
  const bgMediaUrl = (state.bg_image_url || "").trim();
  const bgIsVideo = isVideoUrl(bgMediaUrl);

  return (
    <div
      style={{ backgroundColor: bgColor }}
      onClick={() => setSoundUnlocked(true)}
      className={`fixed inset-0 flex select-none items-center justify-center overflow-hidden text-white ${
        soundUnlocked ? "cursor-none" : "cursor-pointer"
      }`}
    >
      <style>{`
        @keyframes sbGoldFlash {
          0% { transform: scale(1); box-shadow: 0 0 0 rgba(250,204,21,0); }
          30% { transform: scale(1.045); box-shadow: 0 0 28px rgba(250,204,21,0.95); }
          100% { transform: scale(1); box-shadow: 0 0 12px rgba(250,204,21,0.45); }
        }
        @keyframes sbGraySweep {
          0% { transform: translate3d(-105%, 0, 0); opacity: 0.95; }
          40% { transform: translate3d(0%, 0, 0); opacity: 1; }
          100% { transform: translate3d(110%, 0, 0); opacity: 0; }
        }
        @keyframes sbSlidePop {
          0% { transform: translate3d(28px, 0, 0) scale(0.8); opacity: 0; }
          60% { transform: translate3d(-4px, 0, 0) scale(1.12); opacity: 1; }
          100% { transform: translate3d(0, 0, 0) scale(1); opacity: 1; }
        }
        .sb-row {
          transition: transform 0.65s cubic-bezier(0.22, 1, 0.36, 1);
          will-change: transform;
        }
        .sb-douze-gold {
          animation: sbGoldFlash 0.9s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .sb-douze-sweep {
          animation: sbGraySweep 0.65s cubic-bezier(0.4, 0, 0.2, 1) forwards;
          will-change: transform, opacity;
        }
        .sb-douze-pop {
          animation: sbSlidePop 0.55s cubic-bezier(0.16, 1, 0.3, 1) forwards;
          will-change: transform, opacity;
        }
      `}</style>

      {/* Фон (видео / GIF / картинка / градиент) */}
      {bgMediaUrl ? (
        <>
          {bgIsVideo ? (
            <video
              ref={bgVideoRef}
              key={bgMediaUrl}
              src={bgMediaUrl}
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              className="pointer-events-none absolute inset-0 size-full object-cover"
            />
          ) : (
            <img
              src={bgMediaUrl}
              alt=""
              className="pointer-events-none absolute inset-0 size-full object-cover"
            />
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-black/20 to-black/50" />
        </>
      ) : (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 45% 60% at 22% 0%, rgba(217,70,239,0.22), transparent 70%), radial-gradient(ellipse 45% 60% at 78% 0%, rgba(34,211,238,0.18), transparent 70%)",
          }}
        />
      )}

      {/* Сцена 16:9 */}
      <div
        style={{
          width: "min(100vw, calc(100vh * 16 / 9))",
          height: "min(100vh, calc(100vw * 9 / 16))",
        }}
        className="relative z-10 flex flex-col px-10 py-6"
      >
        {/* Верхняя шапка */}
        <div className="flex shrink-0 items-center justify-between pb-5">
          <div className="flex items-center gap-3">
            <span className="inline-flex size-2.5 rounded-full bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.9)]" />
            <span className="text-xs font-extrabold tracking-[0.28em] text-white/95 uppercase">
              LUSERFESTIVAL · GRAND FINAL
            </span>
          </div>

          {state.voting_label && (
            <div className="rounded-full border border-white/20 bg-black/55 px-4 py-1.5 text-xs font-extrabold tracking-[0.2em] text-amber-300 uppercase">
              {state.voting_label}
            </div>
          )}
        </div>

        {/* Таблица с плавным GPU-перестроением (1, 2 или 3 колонки) */}
        <div className="relative min-h-0 flex-1">
          {countries.map((c) => {
            const rank = rankById.get(c.id) ?? 0;
            const col = Math.floor(rank / rowsPerCol);
            const row = rank % rowsPerCol;
            const score = state.scores?.[c.id] ?? 0;
            const delta = state.last_deltas?.[c.id] ?? 0;
            const isDouzeNow = activeDouzeId === c.id && douzePhase === "animate";
            const flagW = Math.round((barHeight * 3) / 2);

            return (
              <div
                key={c.id}
                style={{
                  width: `calc((100% - ${(cols - 1) * gapX}px) / ${cols})`,
                  height: `${barHeight}px`,
                  transform: `translate3d(calc(${col} * (100% + ${gapX}px)), ${row * rowStep}px, 0)`,
                  zIndex: isDouzeNow ? 30 : 10,
                }}
                className="sb-row absolute top-0 left-0"
              >
                <div
                  style={{
                    height: `${barHeight}px`,
                    borderRadius: `${radius}px`,
                  }}
                  className={`relative flex w-full items-center overflow-hidden bg-white shadow-md ring-1 ring-black/10 ${
                    isDouzeNow && state.douze_animation === "gold-flash"
                      ? "sb-douze-gold ring-2 ring-amber-400"
                      : ""
                  }`}
                >
                  {/* Полоса #2b2b2b при режиме gray-sweep */}
                  {isDouzeNow && state.douze_animation === "gray-sweep" && (
                    <div
                      style={{ backgroundColor: "#2b2b2b", borderRadius: `${radius}px` }}
                      className="sb-douze-sweep pointer-events-none absolute inset-0 z-20"
                    />
                  )}

                  {/* Флаг 3:2 */}
                  {c.flag_image_url ? (
                    <img
                      src={c.flag_image_url}
                      alt={c.name}
                      style={{
                        width: flagW,
                        height: barHeight,
                        borderRadius: `${radius}px 0 0 ${radius}px`,
                      }}
                      className="shrink-0 object-cover"
                    />
                  ) : (
                    <div
                      style={{ width: flagW, height: barHeight, fontSize: Math.round(barHeight * 0.6) }}
                      className="flex shrink-0 items-center justify-center bg-black/10"
                    >
                      {c.flag || "🏳️"}
                    </div>
                  )}

                  {/* Название страны */}
                  <span
                    style={{
                      fontSize: `${fontSize}px`,
                      lineHeight: 1,
                      color: "#2B2B2B",
                      paddingLeft: `${Math.round(barHeight * 0.28)}px`,
                    }}
                    className="min-w-0 flex-1 truncate font-bold tracking-tight"
                  >
                    {formatCountryName(c.name, state.text_case)}
                  </span>

                  {/* Бейдж последних добавленных баллов (+12 / +10 / ...) */}
                  {delta > 0 && (
                    <span
                      style={{
                        height: `${Math.round(barHeight * 0.72)}px`,
                        fontSize: `${Math.max(12, Math.round(barHeight * 0.42))}px`,
                      }}
                      className={`mr-1.5 inline-flex shrink-0 items-center justify-center rounded-md px-2 font-extrabold tabular-nums ${
                        delta === 12
                          ? "bg-amber-400 text-black shadow-sm"
                          : "bg-fuchsia-600 text-white"
                      } ${isDouzeNow && state.douze_animation === "slide-pop" ? "sb-douze-pop" : ""}`}
                    >
                      {delta === 12 ? "12" : `+${delta}`}
                    </span>
                  )}

                  {/* Итоговый счёт справа */}
                  <div
                    style={{
                      minWidth: `${Math.max(46, Math.round(barHeight * 1.35))}px`,
                      height: `${barHeight}px`,
                      fontSize: `${Math.round(barHeight * 0.56)}px`,
                      backgroundColor: rank === 0 && score > 0 ? "#f59e0b" : "#1f1f2e",
                      color: rank === 0 && score > 0 ? "#111111" : "#ffffff",
                    }}
                    className="flex shrink-0 items-center justify-center px-2.5 font-extrabold tabular-nums"
                  >
                    {score}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Подсказка для звука */}
      {!soundUnlocked && (
        <div className="fixed right-5 bottom-4 z-40 rounded-full border border-white/25 bg-black/70 px-3.5 py-1.5 text-[11px] font-medium text-white/85">
          Кликните в любом месте экрана, чтобы включить звук видео и скрыть курсор
        </div>
      )}

      {/* Полноэкранное видео страны, получившей 12 баллов */}
      {douzeCountry && (douzePhase === "video-enter" || douzePhase === "video-show" || douzePhase === "video-exit") && (
        <div
          className={`fixed inset-0 z-50 flex items-end justify-center bg-black/85 pb-10 transition-opacity duration-500 ${
            douzePhase === "video-show" ? "opacity-100" : "opacity-0"
          }`}
        >
          {state.show_video && douzeCountry.video_url && (
            <video
              ref={videoRef}
              key={douzeCountry.video_url}
              src={douzeCountry.video_url}
              autoPlay
              playsInline
              loop={false}
              preload="auto"
              className="absolute inset-0 size-full object-cover"
            />
          )}

          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />

          <div
            className={`relative z-10 flex flex-col items-center px-6 text-center transition-all duration-700 ease-out ${
              douzePhase === "video-show"
                ? "translate-y-0 scale-100 opacity-100"
                : "translate-y-14 scale-95 opacity-0"
            }`}
          >
            <div className="mb-3 flex items-center gap-2.5 rounded-full border border-amber-300/60 bg-black/75 px-6 py-1.5 text-xs font-extrabold tracking-[0.28em] text-amber-300 uppercase shadow-lg">
              <span>★</span>
              <span>12 POINTS · DOUZE POINTS</span>
              <span>★</span>
            </div>

            <h2
              style={{ fontSize: "clamp(48px, 7vw, 88px)", lineHeight: 1.05 }}
              className="font-extrabold tracking-tight text-white drop-shadow-[0_6px_28px_rgba(0,0,0,0.9)]"
            >
              {formatCountryName(douzeCountry.name, state.text_case)}
            </h2>
          </div>
        </div>
      )}
    </div>
  );
}
