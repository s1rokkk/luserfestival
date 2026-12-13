import { useEffect, useMemo, useRef, useState } from "react";
import { supabase, type BroadcastState, type Country } from "@/lib/supabase";

const DEFAULT_STATE: BroadcastState = {
  id: true,
  revealed_ids: [],
  active_country_id: null,
  animation_mode: "spotlight",
  text_case: "upper",
  bar_height: 44,
  show_video: true,
  bg_color: "#070514",
  bg_image_url: null,
  qualifiers_quota: 10,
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

function CountryFlag({
  country,
  heightPx,
  flushLeft = false,
}: {
  country: Country;
  heightPx: number;
  flushLeft?: boolean;
}) {
  const flagH = flushLeft ? heightPx : Math.max(24, Math.round(heightPx * 0.68));
  const flagW = Math.round((flagH * 3) / 2); // строго 3:2
  const leftRadius = flushLeft ? heightPx / 4 : Math.max(4, Math.round(flagH * 0.14));
  const borderRadius = flushLeft
    ? `${leftRadius}px 0px 0px ${leftRadius}px`
    : `${leftRadius}px`;

  if (country.flag_image_url) {
    return (
      <img
        src={country.flag_image_url}
        alt={country.name}
        style={{ width: flagW, height: flagH, borderRadius }}
        className="shrink-0 object-cover"
      />
    );
  }

  return (
    <div
      style={{ width: flagW, height: flagH, borderRadius, fontSize: Math.round(flagH * 0.6) }}
      className="flex shrink-0 items-center justify-center bg-black/10"
    >
      {country.flag || "🏳️"}
    </div>
  );
}

function CountryPill({
  country,
  barHeight,
  textCase,
  dimmed = false,
  slidingOut = false,
  justLanded = false,
}: {
  country: Country;
  barHeight: number;
  textCase: "upper" | "capitalize";
  dimmed?: boolean;
  slidingOut?: boolean;
  justLanded?: boolean;
}) {
  const radius = barHeight / 4; // строго 1/4 от высоты плашки
  const fontSize = (barHeight * 3) / 5; // строго 3/5 от высоты плашки

  return (
    <div
      style={{
        height: `${barHeight}px`,
        borderRadius: `${radius}px`,
        paddingLeft: 0,
        paddingRight: `${Math.round(barHeight * 0.34)}px`,
        gap: `${Math.round(barHeight * 0.24)}px`,
      }}
      className={`relative flex w-full max-w-[260px] shrink-0 items-center overflow-hidden bg-white shadow-[0_6px_20px_rgba(0,0,0,0.28)] ring-1 ring-black/10 transition-all duration-700 ease-out ${
        dimmed ? "opacity-40 grayscale-[35%]" : "opacity-100"
      } ${slidingOut ? "translate-x-20 opacity-0 scale-105" : "translate-x-0"} ${
        justLanded ? "esc-pill-enter" : ""
      }`}
    >
      <CountryFlag country={country} heightPx={barHeight} flushLeft />
      <span
        style={{
          fontSize: `${fontSize}px`,
          lineHeight: 1,
          color: "#2B2B2B",
        }}
        className="truncate font-bold tracking-tight"
      >
        {formatCountryName(country.name, textCase)}
      </span>
      {justLanded && (
        <span className="esc-glint pointer-events-none absolute inset-0" />
      )}
    </div>
  );
}

function EmptyQualifierSlot({
  index,
  barHeight,
}: {
  index: number;
  barHeight: number;
}) {
  const radius = barHeight / 4;
  const numSize = Math.max(10, Math.round(barHeight * 0.34));

  return (
    <div
      style={{
        height: `${barHeight}px`,
        borderRadius: `${radius}px`,
        paddingLeft: `${Math.round(barHeight * 0.35)}px`,
        paddingRight: `${Math.round(barHeight * 0.35)}px`,
      }}
      className="flex w-full max-w-[260px] shrink-0 items-center justify-between border border-white/15 bg-white/[0.06] backdrop-blur-sm transition-all duration-500"
    >
      <span
        style={{ fontSize: `${numSize}px` }}
        className="font-bold tracking-[0.2em] text-white/30 tabular-nums"
      >
        {String(index + 1).padStart(2, "0")}
      </span>
      <span className="h-[1px] flex-1 mx-3 bg-gradient-to-r from-white/15 via-white/5 to-transparent" />
    </div>
  );
}

export function QualifiersBroadcastPage() {
  const [countries, setCountries] = useState<Country[]>([]);
  const [state, setState] = useState<BroadcastState>(DEFAULT_STATE);
  const [overlayPhase, setOverlayPhase] = useState<"idle" | "enter" | "show" | "exit">("idle");
  const [overlayCountry, setOverlayCountry] = useState<Country | null>(null);
  const [overlayNumber, setOverlayNumber] = useState<number>(1);
  const [slidingId, setSlidingId] = useState<string | null>(null);
  const [landedId, setLandedId] = useState<string | null>(null);
  const [soundUnlocked, setSoundUnlocked] = useState<boolean>(false);
  const lastNonceRef = useRef<number>(0);
  const timerRef = useRef<number[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  function clearTimers() {
    for (const t of timerRef.current) window.clearTimeout(t);
    timerRef.current = [];
  }

  useEffect(() => {
    let active = true;

    async function init() {
      const [cRes, bRes] = await Promise.all([
        supabase.from("countries").select("*").order("position"),
        supabase.from("broadcast_state").select("*").eq("id", true).maybeSingle(),
      ]);
      if (!active) return;
      if (cRes.data) setCountries(cRes.data as Country[]);
      if (bRes.data) {
        const loaded = bRes.data as BroadcastState;
        lastNonceRef.current = loaded.trigger_nonce ?? 0;
        setState({ ...DEFAULT_STATE, ...loaded });
      }
    }

    void init();

    const channel = supabase
      .channel("broadcast_state_live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "broadcast_state" },
        (payload) => {
          const next = payload.new as BroadcastState | undefined;
          if (next) {
            setState((prev) => ({ ...prev, ...next }));
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "countries" },
        async () => {
          const { data } = await supabase.from("countries").select("*").order("position");
          if (active && data) setCountries(data as Country[]);
        },
      )
      .subscribe();

    const pollId = window.setInterval(async () => {
      const { data } = await supabase
        .from("broadcast_state")
        .select("*")
        .eq("id", true)
        .maybeSingle();
      if (active && data) {
        setState((prev) => {
          const next = data as BroadcastState;
          if (
            prev.trigger_nonce === next.trigger_nonce &&
            prev.revealed_ids.length === next.revealed_ids.length &&
            prev.animation_mode === next.animation_mode &&
            prev.text_case === next.text_case &&
            prev.bar_height === next.bar_height &&
            prev.show_video === next.show_video &&
            prev.bg_color === next.bg_color &&
            prev.bg_image_url === next.bg_image_url &&
            prev.qualifiers_quota === next.qualifiers_quota
          ) {
            return prev;
          }
          return { ...prev, ...next };
        });
      }
    }, 3000);

    return () => {
      active = false;
      clearTimers();
      window.clearInterval(pollId);
      void supabase.removeChannel(channel);
    };
  }, []);

  const countryMap = useMemo(() => new Map(countries.map((c) => [c.id, c])), [countries]);

  useEffect(() => {
    if (!state.trigger_nonce || state.trigger_nonce === lastNonceRef.current) return;
    lastNonceRef.current = state.trigger_nonce;
    clearTimers();

    const target = state.active_country_id ? countryMap.get(state.active_country_id) ?? null : null;
    if (!target) {
      setOverlayPhase("idle");
      setOverlayCountry(null);
      setSlidingId(null);
      setLandedId(null);
      return;
    }

    const idx = (state.revealed_ids ?? []).indexOf(target.id);
    setOverlayNumber(idx >= 0 ? idx + 1 : (state.revealed_ids ?? []).length);

    const hasVideo = Boolean(state.show_video && target.video_url);

    if (state.animation_mode === "slide-out") {
      setSlidingId(target.id);
      setLandedId(target.id);
      const tSlide = window.setTimeout(() => {
        setSlidingId(null);
      }, 850);
      const tLand = window.setTimeout(() => {
        setLandedId(null);
      }, 1800);
      timerRef.current.push(tSlide, tLand);

      if (hasVideo) {
        const tStart = window.setTimeout(() => {
          setOverlayCountry(target);
          setOverlayPhase("enter");
        }, 700);
        const tShow = window.setTimeout(() => setOverlayPhase("show"), 760);
        const tExit = window.setTimeout(() => setOverlayPhase("exit"), 10760);
        const tEnd = window.setTimeout(() => {
          setOverlayPhase("idle");
          setOverlayCountry(null);
        }, 11410);
        timerRef.current.push(tStart, tShow, tExit, tEnd);
      }
      return;
    }

    setOverlayCountry(target);
    setOverlayPhase("enter");
    setLandedId(target.id);

    const holdDuration = hasVideo ? 10000 : 2800;

    const t1 = window.setTimeout(() => setOverlayPhase("show"), 60);
    const t2 = window.setTimeout(() => setOverlayPhase("exit"), holdDuration);
    const t3 = window.setTimeout(() => {
      setOverlayPhase("idle");
      setOverlayCountry(null);
    }, holdDuration + 650);
    const t4 = window.setTimeout(() => {
      setLandedId(null);
    }, holdDuration + 1800);

    timerRef.current.push(t1, t2, t3, t4);
  }, [state.trigger_nonce, state.active_country_id, state.animation_mode, state.show_video, state.revealed_ids, countryMap]);

  // Гарантированный запуск видео: пробуем со звуком, если браузер блокирует — запускаем без звука
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !overlayCountry?.video_url || !state.show_video || overlayPhase === "idle") return;
    vid.currentTime = 0;
    vid.muted = false;
    const playPromise = vid.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        if (!videoRef.current) return;
        videoRef.current.muted = true;
        void videoRef.current.play().catch(() => {});
      });
    }
  }, [overlayCountry, overlayPhase, state.show_video]);

  const revealedSet = useMemo(() => new Set(state.revealed_ids ?? []), [state.revealed_ids]);

  const revealedCountries = useMemo(
    () =>
      (state.revealed_ids ?? [])
        .map((id) => countryMap.get(id))
        .filter((c): c is Country => Boolean(c)),
    [state.revealed_ids, countryMap],
  );

  const remainingCountries = useMemo(
    () => countries.filter((c) => !revealedSet.has(c.id) || slidingId === c.id),
    [countries, revealedSet, slidingId],
  );

  const quota = Math.max(1, state.qualifiers_quota || 10);
  const isComplete = revealedCountries.length >= quota;
  const barHeight = Math.max(24, Math.min(120, state.bar_height || 44));
  const gapPx = Math.max(4, Math.round(barHeight * 0.16));
  const bgColor = (state.bg_color || "#070514").trim() || "#070514";
  const bgImageUrl = (state.bg_image_url || "").trim();
  const emptySlotsCount = Math.max(0, quota - revealedCountries.length);

  const overlayPillHeight = Math.max(64, Math.round(barHeight * 1.35));

  return (
    <div
      style={{
        backgroundColor: bgColor,
        ...(bgImageUrl
          ? {
              backgroundImage: `url("${bgImageUrl}")`,
              backgroundSize: "cover",
              backgroundPosition: "center",
            }
          : {}),
      }}
      onClick={() => setSoundUnlocked(true)}
      className={`fixed inset-0 flex select-none items-center justify-center overflow-hidden text-white ${
        soundUnlocked ? "cursor-none" : "cursor-pointer"
      }`}
    >
      {/* Встроенные ключевые кадры в стиле ТВ-эфира Евровидения */}
      <style>{`
        @keyframes escSweep {
          0% { transform: translateX(-140%) skewX(-20deg); opacity: 0; }
          25% { opacity: 0.7; }
          100% { transform: translateX(220%) skewX(-20deg); opacity: 0; }
        }
        @keyframes escPillIn {
          0% { transform: translateX(36px) scale(0.96); opacity: 0; }
          100% { transform: translateX(0) scale(1); opacity: 1; }
        }
        @keyframes escBeam {
          0%, 100% { transform: rotate(-12deg) translateY(0px); opacity: 0.22; }
          50% { transform: rotate(-6deg) translateY(-12px); opacity: 0.36; }
        }
        @keyframes escBeamRight {
          0%, 100% { transform: rotate(12deg) translateY(0px); opacity: 0.2; }
          50% { transform: rotate(6deg) translateY(-10px); opacity: 0.34; }
        }
        .esc-glint {
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.75), transparent);
          animation: escSweep 1.15s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .esc-pill-enter {
          animation: escPillIn 0.65s cubic-bezier(0.16, 1, 0.3, 1) both;
        }
        .esc-beam-left {
          animation: escBeam 9s ease-in-out infinite;
        }
        .esc-beam-right {
          animation: escBeamRight 11s ease-in-out infinite;
        }
      `}</style>

      {/* Атмосферные сценические лучи Евровидения */}
      {!bgImageUrl ? (
        <>
          <div className="esc-beam-left pointer-events-none absolute -top-1/3 left-[10%] h-[130%] w-[36%] bg-gradient-to-b from-fuchsia-500/30 via-purple-500/10 to-transparent blur-3xl" />
          <div className="esc-beam-right pointer-events-none absolute -top-1/3 right-[10%] h-[130%] w-[36%] bg-gradient-to-b from-cyan-400/25 via-indigo-500/10 to-transparent blur-3xl" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(255,255,255,0.08),transparent_55%)]" />
        </>
      ) : (
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-black/20 to-black/50" />
      )}

      {/* Закреплённая сцена строго 16:9 */}
      <div
        style={{
          width: "min(100vw, calc(100vh * 16 / 9))",
          height: "min(100vh, calc(100vw * 9 / 16))",
        }}
        className="relative z-10 flex flex-col px-10 py-6"
      >
        {/* Закреплённая верхняя ТВ-шапка */}
        <div className="flex shrink-0 items-center justify-between pb-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex size-2.5 rounded-full bg-fuchsia-400 shadow-[0_0_12px_rgba(232,121,249,0.9)]" />
            <div className="text-xs font-bold tracking-[0.3em] text-white/95 uppercase drop-shadow">
              LUSERFESTIVAL · QUALIFIERS
            </div>
          </div>

          {/* Индикатор прогресса финалистов (точки + счётчик) */}
          <div className="flex items-center gap-3 rounded-full border border-white/20 bg-black/35 px-4 py-1.5 backdrop-blur-md">
            <div className="hidden items-center gap-1.5 sm:flex">
              {Array.from({ length: Math.min(quota, 15) }).map((_, i) => (
                <span
                  key={i}
                  className={`h-1.5 rounded-full transition-all duration-500 ${
                    i < revealedCountries.length
                      ? "w-4 bg-white shadow-[0_0_8px_rgba(255,255,255,0.85)]"
                      : "w-1.5 bg-white/25"
                  }`}
                />
              ))}
            </div>
            <span className="text-xs font-extrabold tracking-widest text-white tabular-nums">
              {revealedCountries.length} / {quota}
            </span>
          </div>
        </div>

        {/* Закреплённые заголовки колонок с тонкой эфирной линией */}
        <div className="grid shrink-0 grid-cols-2 gap-10 pb-3">
          <div className="flex flex-col items-start gap-1.5">
            <p
              className={`text-sm font-extrabold tracking-[0.24em] uppercase drop-shadow transition-colors duration-500 ${
                isComplete ? "text-white/65" : "text-white"
              }`}
            >
              {isComplete ? "Not Qualified" : "Semi-Finalists"}
            </p>
            <div className="h-[2px] w-24 bg-gradient-to-r from-white/70 to-transparent" />
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <p className="text-right text-sm font-extrabold tracking-[0.24em] text-white uppercase drop-shadow">
              Qualified for the Final
            </p>
            <div className="h-[2px] w-28 bg-gradient-to-l from-white/80 to-transparent" />
          </div>
        </div>

        {/* Основная область: 1 столбик слева, 1 столбик справа */}
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-10">
          {/* ЛЕВАЯ КОЛОНКА (1 столбик) */}
          <div
            style={{ gap: `${gapPx}px` }}
            className="flex min-h-0 flex-col items-start overflow-hidden"
          >
            {remainingCountries.map((c) => (
              <CountryPill
                key={c.id}
                country={c}
                barHeight={barHeight}
                textCase={state.text_case}
                dimmed={isComplete}
                slidingOut={slidingId === c.id}
              />
            ))}
          </div>

          {/* ПРАВАЯ КОЛОНКА (1 столбик: прошедшие + пустые номерные слоты Евровидения) */}
          <div
            style={{ gap: `${gapPx}px` }}
            className="flex min-h-0 flex-col items-end overflow-hidden"
          >
            {revealedCountries.map((c) => (
              <div key={c.id} className="flex w-full shrink-0 justify-end">
                <CountryPill
                  country={c}
                  barHeight={barHeight}
                  textCase={state.text_case}
                  justLanded={c.id === landedId}
                />
              </div>
            ))}

            {Array.from({ length: emptySlotsCount }).map((_, idx) => (
              <EmptyQualifierSlot
                key={`slot-${revealedCountries.length + idx}`}
                index={revealedCountries.length + idx}
                barHeight={barHeight}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Ненавязчивая подсказка до первого клика (чтобы браузер разрешил звук видео) */}
      {!soundUnlocked && (
        <div className="fixed right-5 bottom-4 z-40 rounded-full border border-white/25 bg-black/55 px-3.5 py-1.5 text-[11px] font-medium text-white/80 backdrop-blur-md">
          Кликните в любом месте экрана, чтобы включить звук видео и скрыть курсор
        </div>
      )}

      {/* Полноэкранный ТВ-оверлей прохода (нижняя треть экрана, чтобы было видно видео) */}
      {overlayCountry && overlayPhase !== "idle" && (
        <div
          className={`fixed inset-0 z-50 flex items-end justify-center bg-black/80 pb-10 transition-opacity duration-500 ${
            overlayPhase === "show" ? "opacity-100" : "opacity-0"
          }`}
        >
          {state.show_video && overlayCountry.video_url && (
            <video
              ref={videoRef}
              key={overlayCountry.video_url}
              src={overlayCountry.video_url}
              autoPlay
              playsInline
              preload="auto"
              className="absolute inset-0 size-full object-cover"
            />
          )}

          {/* Мягкий нижний градиент для контраста ТВ-плашки */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />

          {/* Эфирная нижняя треть (Lower Third) в стиле Евровидения */}
          <div
            className={`relative z-10 flex flex-col items-center px-6 text-center transition-all duration-700 ease-out ${
              overlayPhase === "show"
                ? "translate-y-0 scale-100 opacity-100"
                : state.animation_mode === "envelope"
                  ? "translate-y-10 scale-90 opacity-0"
                  : "translate-y-14 scale-95 opacity-0"
            }`}
          >
            <div className="mb-3 flex items-center gap-2.5 rounded-full border border-white/30 bg-black/60 px-5 py-1.5 text-xs font-extrabold tracking-[0.26em] text-white uppercase shadow-xl backdrop-blur-md">
              <span className="text-fuchsia-400">♥</span>
              <span>QUALIFIED FOR THE GRAND FINAL</span>
              <span className="text-white/50">·</span>
              <span className="text-white/85 tabular-nums">
                {overlayNumber} / {quota}
              </span>
            </div>

            <h2
              style={{
                fontSize: `${Math.round(Math.max(52, overlayPillHeight * 0.95))}px`,
                lineHeight: 1.05,
              }}
              className="font-extrabold tracking-tight text-white drop-shadow-[0_6px_28px_rgba(0,0,0,0.9)]"
            >
              {formatCountryName(overlayCountry.name, state.text_case)}
            </h2>
          </div>
        </div>
      )}
    </div>
  );
}
