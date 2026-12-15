import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { supabase, type BroadcastState, type Country } from "@/lib/supabase";

const DEFAULT_STATE: BroadcastState = {
  id: true,
  revealed_ids: [],
  active_country_id: null,
  animation_mode: "slide-out",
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
  exitVariant = null,
  enterVariant = null,
  fullWidth = false,
}: {
  country: Country;
  barHeight: number;
  textCase: "upper" | "capitalize";
  dimmed?: boolean;
  exitVariant?: "left" | "down" | null;
  enterVariant?: "right" | "up" | null;
  fullWidth?: boolean;
}) {
  const radius = barHeight / 4; // строго 1/4 от высоты плашки
  const fontSize = (barHeight * 3) / 5; // строго 3/5 от высоты плашки

  const exitClass =
    exitVariant === "left"
      ? "esc-pill-exit-left"
      : exitVariant === "down"
        ? "esc-pill-exit-down"
        : "";

  const enterClass =
    enterVariant === "right"
      ? "esc-pill-enter-right"
      : enterVariant === "up"
        ? "esc-pill-enter-up"
        : "";

  return (
    <div
      style={{
        height: `${barHeight}px`,
        borderRadius: `${radius}px`,
        paddingLeft: 0,
        paddingRight: `${Math.round(barHeight * 0.34)}px`,
        gap: `${Math.round(barHeight * 0.24)}px`,
      }}
      className={`relative flex w-full ${
        fullWidth ? "" : "max-w-[260px]"
      } shrink-0 items-center overflow-hidden bg-white shadow-md ring-1 ring-black/10 transition-opacity duration-500 will-change-transform ${
        dimmed ? "opacity-40" : "opacity-100"
      } ${exitClass} ${enterClass}`}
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
      {enterVariant && <span className="esc-glint pointer-events-none absolute inset-0" />}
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
      className="flex w-full max-w-[260px] shrink-0 items-center justify-between border border-white/15 bg-white/[0.08] transition-opacity duration-300"
    >
      <span
        style={{ fontSize: `${numSize}px` }}
        className="font-bold tracking-[0.2em] text-white/30 tabular-nums"
      >
        {String(index + 1).padStart(2, "0")}
      </span>
      <span className="mx-3 h-[1px] flex-1 bg-gradient-to-r from-white/15 via-white/5 to-transparent" />
    </div>
  );
}

export function QualifiersBroadcastPage() {
  const [countries, setCountries] = useState<Country[]>([]);
  const [state, setState] = useState<BroadcastState>(DEFAULT_STATE);
  const [overlayPhase, setOverlayPhase] = useState<"idle" | "enter" | "show" | "exit">("idle");
  const [overlayCountry, setOverlayCountry] = useState<Country | null>(null);
  const [overlayNumber, setOverlayNumber] = useState<number>(1);

  // Пошаговая GPU-анимация:
  // "slide-out" -> влево / справа
  // "spotlight" -> вниз / снизу вверх
  // "envelope"  -> ТВ-сетка Евровидения с хромакеем #FF00FF + пробег #2b2b2b в правом слоте + появление снизу вверх
  const [exitingLeftId, setExitingLeftId] = useState<string | null>(null);
  const [holdingSpaceId, setHoldingSpaceId] = useState<string | null>(null);
  const [hiddenRightId, setHiddenRightId] = useState<string | null>(null);
  const [enteringRightId, setEnteringRightId] = useState<string | null>(null);
  const [sweepingSlotIndex, setSweepingSlotIndex] = useState<number | null>(null);

  const [soundUnlocked, setSoundUnlocked] = useState<boolean>(false);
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

  useLayoutEffect(() => {
    if (!state.trigger_nonce || state.trigger_nonce === lastNonceRef.current) return;
    lastNonceRef.current = state.trigger_nonce;
    clearTimers();

    const target = state.active_country_id ? countryMap.get(state.active_country_id) ?? null : null;
    if (!target) {
      setOverlayPhase("idle");
      setOverlayCountry(null);
      setExitingLeftId(null);
      setHoldingSpaceId(null);
      setHiddenRightId(null);
      setEnteringRightId(null);
      setSweepingSlotIndex(null);
      return;
    }

    const revealedIdx = (state.revealed_ids ?? []).indexOf(target.id);
    const slotIndex =
      revealedIdx >= 0 ? revealedIdx : Math.max(0, (state.revealed_ids ?? []).length - 1);
    setOverlayNumber(slotIndex + 1);

    const hasVideo = Boolean(state.show_video && target.video_url);

    // 3-й режим: ТВ-сетка Евровидения с хромакеем (#FF00FF) + пробег #2b2b2b в правом слоте
    if (state.animation_mode === "envelope") {
      setOverlayPhase("idle");
      setOverlayCountry(null);
      setEnteringRightId(null);
      setSweepingSlotIndex(null);

      // Шаг 1 (0–420 мс): страна плавно пропадает в нижней сетке, в правом столбце пока скрыта
      setExitingLeftId(target.id);
      setHoldingSpaceId(target.id);
      setHiddenRightId(target.id);

      // Шаг 1.5 (100 мс): освобождаем ячейку — остальные страны плавно сдвигаются без пустых дыр
      const tCollapseGrid = window.setTimeout(() => {
        setHoldingSpaceId(null);
      }, 100);

      // Шаг 2 (440–1020 мс): после полного исчезновения плашки запускаем пробег #2b2b2b в правом слоте
      const tStartSweep = window.setTimeout(() => {
        setExitingLeftId(null);
        setSweepingSlotIndex(slotIndex);
      }, 440);

      // Шаг 3 (940–1600 мс): прямоугольник пропадает, и плавно снизу вверх появляется страна
      const tAppearCountry = window.setTimeout(() => {
        setSweepingSlotIndex(null);
        setHiddenRightId(null);
        setEnteringRightId(target.id);
      }, 1000);

      timerRef.current.push(tCollapseGrid, tStartSweep, tAppearCountry);

      if (!hasVideo) {
        const tDone = window.setTimeout(() => {
          setEnteringRightId(null);
        }, 2100);
        timerRef.current.push(tDone);
        return;
      }

      // Шаг 4 (с 1720 мс): запускается 10-секундный видео-отрывок
      const holdDuration = 10000;
      const tOverlayStart = window.setTimeout(() => {
        setOverlayCountry(target);
        setOverlayPhase("enter");
      }, 1720);

      const tOverlayShow = window.setTimeout(() => {
        setOverlayPhase("show");
      }, 1780);

      const tOverlayExit = window.setTimeout(() => {
        setOverlayPhase("exit");
      }, 1780 + holdDuration);

      const tOverlayEnd = window.setTimeout(() => {
        setOverlayPhase("idle");
        setOverlayCountry(null);
        setEnteringRightId(null);
      }, 1780 + holdDuration + 600);

      timerRef.current.push(tOverlayStart, tOverlayShow, tOverlayExit, tOverlayEnd);
      return;
    }

    // Режимы 1 и 2 ("slide-out" и "spotlight")
    setOverlayPhase("idle");
    setOverlayCountry(null);
    setEnteringRightId(null);
    setSweepingSlotIndex(null);
    setExitingLeftId(target.id);
    setHoldingSpaceId(target.id);
    setHiddenRightId(target.id);

    const tCollapseSpace = window.setTimeout(() => {
      setHoldingSpaceId(null);
    }, 140);

    const tAppearRight = window.setTimeout(() => {
      setExitingLeftId(null);
      setHiddenRightId(null);
      setEnteringRightId(target.id);
    }, 560);

    timerRef.current.push(tCollapseSpace, tAppearRight);

    if (!hasVideo) {
      const tDone = window.setTimeout(() => {
        setEnteringRightId(null);
      }, 1700);
      timerRef.current.push(tDone);
      return;
    }

    const holdDuration = 10000;
    const tOverlayStart = window.setTimeout(() => {
      setOverlayCountry(target);
      setOverlayPhase("enter");
    }, 1280);

    const tOverlayShow = window.setTimeout(() => {
      setOverlayPhase("show");
    }, 1340);

    const tOverlayExit = window.setTimeout(() => {
      setOverlayPhase("exit");
    }, 1340 + holdDuration);

    const tOverlayEnd = window.setTimeout(() => {
      setOverlayPhase("idle");
      setOverlayCountry(null);
      setEnteringRightId(null);
    }, 1340 + holdDuration + 600);

    timerRef.current.push(tOverlayStart, tOverlayShow, tOverlayExit, tOverlayEnd);
  }, [
    state.trigger_nonce,
    state.active_country_id,
    state.animation_mode,
    state.show_video,
    state.revealed_ids,
    countryMap,
  ]);

  // Запуск видео-отрывка СТРОГО 1 раз при переходе в "enter"
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !overlayCountry?.video_url || !state.show_video || overlayPhase !== "enter") {
      return;
    }
    vid.currentTime = 0;
    vid.volume = 1;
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

  // Плавное затухание звука и остановка видео при закрытии оверлея
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || overlayPhase !== "exit") return;

    const startVol = vid.volume;
    const startTime = performance.now();
    const fadeMs = 500;
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / fadeMs);
      vid.volume = Math.max(0, startVol * (1 - progress));
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        vid.pause();
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [overlayPhase]);

  // Оптимизация 60 FPS: ставим фоновое видео на паузу, пока идёт полноэкранный отрывок
  useEffect(() => {
    const bgVid = bgVideoRef.current;
    if (!bgVid) return;
    const overlayPlaying = Boolean(
      overlayCountry && overlayPhase !== "idle" && state.show_video && overlayCountry.video_url,
    );
    if (overlayPlaying) {
      bgVid.pause();
    } else {
      void bgVid.play().catch(() => {});
    }
  }, [overlayCountry, overlayPhase, state.show_video, state.bg_image_url]);

  const revealedSet = useMemo(() => new Set(state.revealed_ids ?? []), [state.revealed_ids]);

  const revealedCountries = useMemo(
    () =>
      (state.revealed_ids ?? [])
        .filter((id) => id !== hiddenRightId)
        .map((id) => countryMap.get(id))
        .filter((c): c is Country => Boolean(c)),
    [state.revealed_ids, hiddenRightId, countryMap],
  );

  // Левый столбик (для режимов 1 и 2) и нижняя сетка (для 3-го режима) с плавным сжатием без дыр
  const leftItems = useMemo(() => {
    const visible = countries.filter((c) => !revealedSet.has(c.id) || c.id === exitingLeftId);
    let slot = 0;
    return visible.map((country, rawIdx) => {
      const isExiting = country.id === exitingLeftId;
      if (isExiting && country.id !== holdingSpaceId) {
        return { country, yIndex: rawIdx, isExiting: true };
      }
      const yIndex = slot;
      slot += 1;
      return { country, yIndex, isExiting };
    });
  }, [countries, revealedSet, exitingLeftId, holdingSpaceId]);

  const quota = Math.max(1, state.qualifiers_quota || 10);
  const isComplete = revealedCountries.length >= quota;
  const barHeight = Math.max(24, Math.min(120, state.bar_height || 44));
  const gapPx = Math.max(4, Math.round(barHeight * 0.16));
  const rowStep = barHeight + gapPx;
  const bgColor = (state.bg_color || "#070514").trim() || "#070514";
  const bgMediaUrl = (state.bg_image_url || "").trim();
  const bgIsVideo = isVideoUrl(bgMediaUrl);
  const emptySlotsCount = Math.max(0, quota - revealedCountries.length);

  const isEurovisionGridMode = state.animation_mode === "envelope";
  const isHorizontalMode = state.animation_mode === "slide-out";
  const activeExitVariant = isHorizontalMode ? "left" : "down";
  const activeEnterVariant = isHorizontalMode ? "right" : "up";

  const overlayPillHeight = Math.max(64, Math.round(barHeight * 1.35));

  return (
    <div
      style={{ backgroundColor: bgColor }}
      onClick={() => setSoundUnlocked(true)}
      className={`fixed inset-0 flex select-none items-center justify-center overflow-hidden text-white ${
        soundUnlocked ? "cursor-none" : "cursor-pointer"
      }`}
    >
      {/* Облегчённые GPU-анимации (60 FPS без тяжёлого размытия) */}
      <style>{`
        @keyframes escSweep {
          0% { transform: translate3d(-140%, 0, 0) skewX(-20deg); opacity: 0; }
          25% { opacity: 0.7; }
          100% { transform: translate3d(220%, 0, 0) skewX(-20deg); opacity: 0; }
        }
        @keyframes escPillExitLeft {
          0% { transform: translate3d(0, 0, 0); opacity: 1; }
          100% { transform: translate3d(-60vw, 0, 0); opacity: 1; }
        }
        @keyframes escPillEnterRight {
          0% { transform: translate3d(60vw, 0, 0); opacity: 1; }
          100% { transform: translate3d(0, 0, 0); opacity: 1; }
        }
        @keyframes escPillExitDown {
          0% { transform: translate3d(0, 0, 0) scale(1); opacity: 1; }
          100% { transform: translate3d(0, 72px, 0) scale(0.95); opacity: 0; }
        }
        @keyframes escPillEnterUp {
          0% { transform: translate3d(0, 44px, 0) scale(0.96); opacity: 0; }
          100% { transform: translate3d(0, 0, 0) scale(1); opacity: 1; }
        }
        @keyframes escGraySweepRight {
          0% { transform: translate3d(-105%, 0, 0); opacity: 0.95; }
          35% { transform: translate3d(0%, 0, 0); opacity: 1; }
          100% { transform: translate3d(110%, 0, 0); opacity: 0; }
        }
        .esc-glint {
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.75), transparent);
          animation: escSweep 1.05s cubic-bezier(0.22, 1, 0.36, 1) forwards;
          will-change: transform, opacity;
        }
        .esc-pill-exit-left {
          animation: escPillExitLeft 0.54s cubic-bezier(0.4, 0, 1, 1) forwards;
          will-change: transform;
        }
        .esc-pill-enter-right {
          animation: escPillEnterRight 0.64s cubic-bezier(0.16, 1, 0.3, 1) both;
          will-change: transform;
        }
        .esc-pill-exit-down {
          animation: escPillExitDown 0.38s cubic-bezier(0.4, 0, 0.2, 1) forwards;
          will-change: transform, opacity;
        }
        .esc-pill-enter-up {
          animation: escPillEnterUp 0.62s cubic-bezier(0.16, 1, 0.3, 1) both;
          will-change: transform, opacity;
        }
        .esc-gray-sweep {
          animation: escGraySweepRight 0.58s cubic-bezier(0.4, 0, 0.2, 1) forwards;
          will-change: transform, opacity;
        }
        .esc-left-slot {
          transition: transform 0.68s cubic-bezier(0.22, 1, 0.36, 1);
          will-change: transform;
        }
      `}</style>

      {/* Фон: зацикленное видео (MP4/WebM/MOV), GIF/картинка или статичная сценическая подсветка */}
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
              "radial-gradient(ellipse 45% 60% at 22% 0%, rgba(217,70,239,0.22), transparent 70%), radial-gradient(ellipse 45% 60% at 78% 0%, rgba(34,211,238,0.18), transparent 70%), radial-gradient(circle at 50% 0%, rgba(255,255,255,0.06), transparent 55%)",
          }}
        />
      )}

      {/* Закреплённая сцена строго 16:9 */}
      <div
        style={{
          width: "min(100vw, calc(100vh * 16 / 9))",
          height: "min(100vh, calc(100vw * 9 / 16))",
        }}
        className="relative z-10 flex flex-col"
      >
        {isEurovisionGridMode ? (
          /* === 3-Й РЕЖИМ: ЭКРАН ЕВРОВИДЕНИЯ (ХРОМАКЕЙ #FF00FF + ЕДИНЫЕ БЕЛЫЕ ПЛАШКИ СНИЗУ + ПРАВЫЙ СТОЛБЕЦ) === */
          (() => {
            const gridCols = 4;
            const gridGap = 8;
            const gridPillH = Math.max(28, Math.min(38, barHeight));
            const totalRows = Math.max(1, Math.ceil(countries.length / gridCols));
            const gridContainerH = totalRows * gridPillH + (totalRows - 1) * gridGap;
            const rightSlotH = Math.max(28, Math.min(46, barHeight));
            const rightSlotRadius = rightSlotH / 4;

            return (
              <div className="grid size-full grid-cols-[1fr_24%] gap-6 px-8 py-5">
                {/* ЛЕВАЯ ЧАСТЬ: единая ширина для окна хромакея (16:9) и 4 плашек под ним */}
                <div
                  style={{ containerType: "size" }}
                  className="flex min-h-0 items-center justify-center"
                >
                  <div
                    style={{
                      width: `min(100cqw, calc((100cqh - ${gridContainerH + 12}px) * 16 / 9))`,
                    }}
                    className="flex flex-col gap-3"
                  >
                    {/* Окно хромакея строго 16:9: чистая маджента #FF00FF (не встречается ни на одном флаге мира) */}
                    <div
                      style={{ backgroundColor: "#FF00FF" }}
                      className="aspect-video w-full shrink-0"
                    />

                    {/* Общий список стран внизу: ровно в ширину хромакея + плавное движение без дыр */}
                    <div
                      style={{ height: `${gridContainerH}px` }}
                      className="relative w-full shrink-0 overflow-visible"
                    >
                    {leftItems.map(({ country, yIndex, isExiting }) => {
                      const col = yIndex % gridCols;
                      const row = Math.floor(yIndex / gridCols);
                      return (
                        <div
                          key={country.id}
                          style={{
                            width: `calc((100% - ${(gridCols - 1) * gridGap}px) / ${gridCols})`,
                            height: `${gridPillH}px`,
                            transform: `translate3d(calc(${col} * (100% + ${gridGap}px)), ${row * (gridPillH + gridGap)}px, 0)`,
                            zIndex: isExiting ? 5 : 10,
                          }}
                          className="esc-left-slot absolute top-0 left-0"
                        >
                          <CountryPill
                            country={country}
                            barHeight={gridPillH}
                            textCase={state.text_case}
                            dimmed={isComplete}
                            exitVariant={isExiting ? "down" : null}
                            fullWidth
                          />
                        </div>
                      );
                    })}
                    </div>
                  </div>
                </div>

                {/* ПРАВАЯ ЧАСТЬ: заголовок + слоты финалистов (выровнены сверху, не уезжают вниз) */}
                <div className="flex min-h-0 flex-col justify-start">
                  <div className="flex shrink-0 flex-col items-center justify-center pt-1 pb-4 text-center">
                    <h2 className="text-[21px] leading-[1.12] font-extrabold tracking-[0.06em] text-[#f4d6a8] uppercase drop-shadow">
                      QUALIFIED
                      <br />
                      FOR THE
                      <br />
                      GRAND FINAL
                    </h2>
                  </div>

                  <div className="mx-auto flex min-h-0 w-full max-w-[265px] flex-col justify-start gap-2">
                    {Array.from({ length: quota }).map((_, slotIdx) => {
                      const country = revealedCountries[slotIdx] ?? null;
                      const isSweeping = sweepingSlotIndex === slotIdx;
                      const isEntering = Boolean(country && enteringRightId === country.id);

                      return (
                        <div
                          key={`esc-slot-${slotIdx}`}
                          style={{ height: `${rightSlotH}px`, borderRadius: `${rightSlotRadius}px` }}
                          className="relative w-full shrink-0 overflow-hidden border border-white/15 bg-white/[0.08]"
                        >
                          {/* Пробегающий вправо скруглённый серый прямоугольник #2b2b2b */}
                          {isSweeping && (
                            <div
                              style={{
                                backgroundColor: "#2b2b2b",
                                borderRadius: `${rightSlotRadius}px`,
                              }}
                              className="esc-gray-sweep pointer-events-none absolute inset-0 z-20"
                            />
                          )}

                          {/* Плашка прошедшей страны (появляется плавно снизу вверх) */}
                          {country && (
                            <div className="absolute inset-0 z-10">
                              <CountryPill
                                country={country}
                                barHeight={rightSlotH}
                                textCase={state.text_case}
                                enterVariant={isEntering ? "up" : null}
                                fullWidth
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })()
        ) : (
          /* === РЕЖИМЫ 1 И 2: КЛАССИЧЕСКИЕ 2 СТОЛБЦА === */
          <div className="flex size-full flex-col px-10 py-6">
            {/* Закреплённая верхняя ТВ-шапка */}
            <div className="flex shrink-0 items-center justify-between pb-4">
              <div className="flex items-center gap-3">
                <span className="inline-flex size-2.5 rounded-full bg-fuchsia-400 shadow-[0_0_12px_rgba(232,121,249,0.9)]" />
                <div className="text-xs font-bold tracking-[0.3em] text-white/95 uppercase drop-shadow">
                  LUSERFESTIVAL · QUALIFIERS
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-full border border-white/20 bg-black/55 px-4 py-1.5">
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

            {/* Заголовки колонок */}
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
              <div className="relative min-h-0 overflow-visible">
                {leftItems.map(({ country, yIndex, isExiting }) => (
                  <div
                    key={country.id}
                    style={{
                      transform: `translate3d(0, ${yIndex * rowStep}px, 0)`,
                      zIndex: isExiting ? (isHorizontalMode ? 20 : 5) : 10,
                    }}
                    className="esc-left-slot absolute top-0 left-0 w-full"
                  >
                    <CountryPill
                      country={country}
                      barHeight={barHeight}
                      textCase={state.text_case}
                      dimmed={isComplete}
                      exitVariant={isExiting ? activeExitVariant : null}
                    />
                  </div>
                ))}
              </div>

              <div
                style={{ gap: `${gapPx}px` }}
                className="flex min-h-0 flex-col items-end overflow-visible"
              >
                {revealedCountries.map((c) => (
                  <div key={c.id} className="flex w-full shrink-0 justify-end">
                    <CountryPill
                      country={c}
                      barHeight={barHeight}
                      textCase={state.text_case}
                      enterVariant={enteringRightId === c.id ? activeEnterVariant : null}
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
        )}
      </div>

      {/* Ненавязчивая подсказка до первого клика (чтобы браузер разрешил звук видео) */}
      {!soundUnlocked && (
        <div className="fixed right-5 bottom-4 z-40 rounded-full border border-white/25 bg-black/70 px-3.5 py-1.5 text-[11px] font-medium text-white/85">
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
              loop={false}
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
                : "translate-y-14 scale-95 opacity-0"
            }`}
          >
            <div className="mb-3 flex items-center gap-2.5 rounded-full border border-white/30 bg-black/75 px-5 py-1.5 text-xs font-extrabold tracking-[0.26em] text-white uppercase shadow-lg">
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
