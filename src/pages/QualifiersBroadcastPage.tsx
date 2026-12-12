import { useEffect, useMemo, useRef, useState } from "react";
import { supabase, type BroadcastState, type Country } from "@/lib/supabase";

const DEFAULT_STATE: BroadcastState = {
  id: true,
  revealed_ids: [],
  active_country_id: null,
  animation_mode: "spotlight",
  text_case: "upper",
  bar_height: 76,
  show_video: true,
  trigger_nonce: 0,
};

function formatCountryName(name: string, mode: "upper" | "capitalize"): string {
  const clean = name.trim();
  if (!clean) return "";
  if (mode === "upper") return clean.toUpperCase();
  // Title Case для английских названий из нескольких слов (United Kingdom, San Marino и т.д.)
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
        className="shrink-0 object-cover shadow-md"
      />
    );
  }

  return (
    <div
      style={{ width: flagW, height: flagH, borderRadius, fontSize: Math.round(flagH * 0.6) }}
      className="flex shrink-0 items-center justify-center bg-white/10"
    >
      {country.flag || "🏳️"}
    </div>
  );
}

function CountryPill({
  country,
  barHeight,
  textCase,
  highlight = false,
  dimmed = false,
  slidingOut = false,
}: {
  country: Country;
  barHeight: number;
  textCase: "upper" | "capitalize";
  highlight?: boolean;
  dimmed?: boolean;
  slidingOut?: boolean;
}) {
  const radius = barHeight / 4; // строго 1/4 от высоты плашки
  const fontSize = barHeight / 2; // строго 1/2 от высоты плашки

  return (
    <div
      style={{
        height: `${barHeight}px`,
        borderRadius: `${radius}px`,
        paddingLeft: 0,
        paddingRight: `${Math.round(barHeight * 0.32)}px`,
        gap: `${Math.round(barHeight * 0.24)}px`,
      }}
      className={`flex items-center overflow-hidden border transition-all duration-700 ease-out ${
        highlight
          ? "border-fuchsia-400/90 bg-gradient-to-r from-fuchsia-600/90 via-purple-600/90 to-indigo-600/90 shadow-[0_0_35px_rgba(217,70,239,0.55)] scale-[1.02]"
          : "border-white/15 bg-white/10 backdrop-blur-md"
      } ${dimmed ? "opacity-30 scale-95" : "opacity-100"} ${
        slidingOut ? "translate-x-16 opacity-0 scale-105" : "translate-x-0"
      }`}
    >
      <CountryFlag country={country} heightPx={barHeight} flushLeft />
      <span
        style={{
          fontSize: `${fontSize}px`,
          lineHeight: 1,
        }}
        className="truncate font-bold tracking-tight text-white drop-shadow-sm"
      >
        {formatCountryName(country.name, textCase)}
      </span>
    </div>
  );
}

export function QualifiersBroadcastPage() {
  const [countries, setCountries] = useState<Country[]>([]);
  const [state, setState] = useState<BroadcastState>(DEFAULT_STATE);
  const [overlayPhase, setOverlayPhase] = useState<"idle" | "enter" | "show" | "exit">("idle");
  const [overlayCountry, setOverlayCountry] = useState<Country | null>(null);
  const [slidingId, setSlidingId] = useState<string | null>(null);
  const lastNonceRef = useRef<number>(0);
  const timerRef = useRef<number[]>([]);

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
            prev.show_video === next.show_video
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

  // Запуск анимации и видео (работает во всех 4 режимах)
  useEffect(() => {
    if (!state.trigger_nonce || state.trigger_nonce === lastNonceRef.current) return;
    lastNonceRef.current = state.trigger_nonce;
    clearTimers();

    const target = state.active_country_id ? countryMap.get(state.active_country_id) ?? null : null;
    if (!target) {
      setOverlayPhase("idle");
      setOverlayCountry(null);
      setSlidingId(null);
      return;
    }

    const hasVideo = Boolean(state.show_video && target.video_url);

    if (state.animation_mode === "slide-out") {
      setSlidingId(target.id);
      const tSlide = window.setTimeout(() => {
        setSlidingId(null);
      }, 850);
      timerRef.current.push(tSlide);

      // Если у страны есть видео — сразу после выдвижения плашки показываем видео-отрывок
      if (hasVideo) {
        const tStart = window.setTimeout(() => {
          setOverlayCountry(target);
          setOverlayPhase("enter");
        }, 700);
        const tShow = window.setTimeout(() => setOverlayPhase("show"), 760);
        const tExit = window.setTimeout(() => setOverlayPhase("exit"), 5900);
        const tEnd = window.setTimeout(() => {
          setOverlayPhase("idle");
          setOverlayCountry(null);
        }, 6550);
        timerRef.current.push(tStart, tShow, tExit, tEnd);
      }
      return;
    }

    // Для spotlight, envelope и cinematic-clip
    setOverlayCountry(target);
    setOverlayPhase("enter");

    const holdDuration = hasVideo ? 5200 : 2800;

    const t1 = window.setTimeout(() => setOverlayPhase("show"), 60);
    const t2 = window.setTimeout(() => setOverlayPhase("exit"), holdDuration);
    const t3 = window.setTimeout(() => {
      setOverlayPhase("idle");
      setOverlayCountry(null);
    }, holdDuration + 650);

    timerRef.current.push(t1, t2, t3);
  }, [state.trigger_nonce, state.active_country_id, state.animation_mode, state.show_video, countryMap]);

  const revealedCountries = useMemo(
    () =>
      (state.revealed_ids ?? [])
        .map((id) => countryMap.get(id))
        .filter((c): c is Country => Boolean(c)),
    [state.revealed_ids, countryMap],
  );

  const revealedSet = useMemo(() => new Set(state.revealed_ids ?? []), [state.revealed_ids]);
  const barHeight = Math.max(44, Math.min(140, state.bar_height || 76));
  const isSlideMode = state.animation_mode === "slide-out";

  return (
    <div className="relative min-h-screen w-full cursor-none select-none overflow-hidden bg-[#070514] text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(168,85,247,0.28),_transparent_60%),radial-gradient(ellipse_at_bottom_right,_rgba(59,130,246,0.22),_transparent_55%)]" />

      <div className="relative z-10 mx-auto flex min-h-screen max-w-[1600px] flex-col justify-center px-8 py-8">
        <div className="mb-6 flex items-center justify-between">
          <div className="text-xs font-bold tracking-[0.28em] text-fuchsia-300/80 uppercase">
            LUSERFESTIVAL · QUALIFIERS
          </div>
          <div className="rounded-full border border-white/15 bg-white/5 px-4 py-1 text-sm font-bold text-white/80">
            {revealedCountries.length} / 10
          </div>
        </div>

        {isSlideMode ? (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <div className="space-y-2.5">
              <p className="mb-3 text-xs font-bold tracking-[0.2em] text-white/50 uppercase">
                Semi-Finalists
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {countries.map((c) => {
                  const isQualified = revealedSet.has(c.id);
                  const isSliding = slidingId === c.id;
                  return (
                    <CountryPill
                      key={c.id}
                      country={c}
                      barHeight={Math.min(barHeight, 64)}
                      textCase={state.text_case}
                      dimmed={isQualified && !isSliding}
                      slidingOut={isSliding}
                    />
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <p className="mb-3 text-xs font-bold tracking-[0.2em] text-fuchsia-300 uppercase">
                Qualified for the Final
              </p>
              <div className="space-y-3">
                {revealedCountries.map((c) => (
                  <div key={c.id} className="animate-rise">
                    <CountryPill
                      country={c}
                      barHeight={barHeight}
                      textCase={state.text_case}
                      highlight={c.id === state.active_country_id}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {revealedCountries.map((c) => (
              <div key={c.id} className="animate-rise">
                <CountryPill
                  country={c}
                  barHeight={barHeight}
                  textCase={state.text_case}
                  highlight={c.id === state.active_country_id}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Полноэкранный оверлей анимации и видео */}
      {overlayCountry && overlayPhase !== "idle" && (
        <div
          className={`fixed inset-0 z-50 flex items-center justify-center bg-[#070514]/92 backdrop-blur-xl transition-opacity duration-500 ${
            overlayPhase === "show" ? "opacity-100" : "opacity-0"
          }`}
        >
          {state.show_video && overlayCountry.video_url && (
            <video
              key={overlayCountry.video_url}
              src={overlayCountry.video_url}
              autoPlay
              playsInline
              className="absolute inset-0 size-full object-cover opacity-75"
            />
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-[#070514] via-transparent to-[#070514]/60" />

          <div
            className={`relative z-10 flex flex-col items-center px-6 text-center transition-all duration-700 ease-out ${
              overlayPhase === "show"
                ? "translate-y-0 scale-100 opacity-100"
                : state.animation_mode === "envelope"
                  ? "scale-75 rotate-2 opacity-0"
                  : "translate-y-10 scale-95 opacity-0"
            }`}
          >
            {state.animation_mode === "envelope" && (
              <div className="mb-6 rounded-full border border-fuchsia-400/50 bg-fuchsia-500/20 px-6 py-1.5 text-sm font-bold tracking-[0.25em] text-fuchsia-200 uppercase">
                QUALIFIED FOR THE FINAL
              </div>
            )}

            <div className="mb-6 shadow-2xl">
              <CountryFlag country={overlayCountry} heightPx={Math.max(120, barHeight * 1.8)} />
            </div>

            <div
              style={{
                borderRadius: `${Math.round((barHeight * 1.4) / 4)}px`,
                padding: `${Math.round(barHeight * 0.28)}px ${Math.round(barHeight * 0.65)}px`,
              }}
              className="border border-white/25 bg-black/55 backdrop-blur-md shadow-[0_0_60px_rgba(217,70,239,0.45)]"
            >
              <h2
                style={{
                  fontSize: `${Math.round(barHeight * 0.85)}px`,
                  lineHeight: 1.05,
                }}
                className="font-bold tracking-tight text-white"
              >
                {formatCountryName(overlayCountry.name, state.text_case)}
              </h2>
            </div>

            {(overlayCountry.artist || overlayCountry.song_title) && (
              <p className="mt-4 text-lg font-medium text-white/80 drop-shadow">
                {overlayCountry.artist}
                {overlayCountry.artist && overlayCountry.song_title ? " — " : ""}
                {overlayCountry.song_title}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
