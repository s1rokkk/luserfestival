import { useEffect, useMemo, useRef, useState } from "react";
import { supabase, type BroadcastState, type Country } from "@/lib/supabase";

const DEFAULT_STATE: BroadcastState = {
  id: true,
  revealed_ids: [],
  active_country_id: null,
  animation_mode: "spotlight",
  text_case: "upper",
  bar_height: 68,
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
      className={`flex w-full max-w-[360px] items-center overflow-hidden bg-white shadow-lg transition-all duration-700 ease-out ${
        highlight
          ? "ring-4 ring-fuchsia-400/90 shadow-[0_0_32px_rgba(217,70,239,0.55)] scale-[1.03]"
          : "ring-1 ring-black/10"
      } ${dimmed ? "opacity-40" : "opacity-100"} ${
        slidingOut ? "translate-x-16 opacity-0 scale-105" : "translate-x-0"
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
      return;
    }

    const hasVideo = Boolean(state.show_video && target.video_url);

    if (state.animation_mode === "slide-out") {
      setSlidingId(target.id);
      const tSlide = window.setTimeout(() => {
        setSlidingId(null);
      }, 850);
      timerRef.current.push(tSlide);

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

  const revealedSet = useMemo(() => new Set(state.revealed_ids ?? []), [state.revealed_ids]);

  const revealedCountries = useMemo(
    () =>
      (state.revealed_ids ?? [])
        .map((id) => countryMap.get(id))
        .filter((c): c is Country => Boolean(c)),
    [state.revealed_ids, countryMap],
  );

  // Слева — те, кто ещё не прошёл (кроме момента выезда текущей плашки)
  const remainingCountries = useMemo(
    () => countries.filter((c) => !revealedSet.has(c.id) || slidingId === c.id),
    [countries, revealedSet, slidingId],
  );

  const quota = Math.max(1, state.qualifiers_quota || 10);
  const isComplete = revealedCountries.length >= quota;
  const barHeight = Math.max(44, Math.min(120, state.bar_height || 68));
  const bgColor = (state.bg_color || "#070514").trim() || "#070514";
  const bgImageUrl = (state.bg_image_url || "").trim();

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
      className="relative min-h-screen w-full cursor-none select-none overflow-hidden text-white"
    >
      {/* Лёгкое затемнение поверх фоновой картинки для читаемости заголовков */}
      {bgImageUrl && <div className="pointer-events-none absolute inset-0 bg-black/35" />}

      <div className="relative z-10 mx-auto flex min-h-screen max-w-[1520px] flex-col justify-center px-8 py-8">
        <div className="mb-6 flex items-center justify-between">
          <div className="text-xs font-bold tracking-[0.28em] text-white/85 uppercase drop-shadow">
            LUSERFESTIVAL · QUALIFIERS
          </div>
          <div className="rounded-full border border-white/25 bg-black/30 px-4 py-1 text-sm font-bold text-white backdrop-blur-sm">
            {revealedCountries.length} / {quota}
          </div>
        </div>

        {/* Слева — ещё не прошедшие / Not Qualified; Справа — Финалисты */}
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
          {/* ЛЕВАЯ КОЛОНКА: ещё не прошедшие */}
          <div className="flex flex-col items-start">
            <p
              className={`mb-4 text-sm font-bold tracking-[0.2em] uppercase drop-shadow transition-colors duration-500 ${
                isComplete ? "text-white/70" : "text-white/90"
              }`}
            >
              {isComplete ? "Not Qualified" : "Semi-Finalists"}
            </p>
            <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
              {remainingCountries.map((c) => (
                <CountryPill
                  key={c.id}
                  country={c}
                  barHeight={Math.min(barHeight, 62)}
                  textCase={state.text_case}
                  dimmed={isComplete}
                  slidingOut={slidingId === c.id}
                />
              ))}
            </div>
          </div>

          {/* ПРАВАЯ КОЛОНКА: Финалисты */}
          <div className="flex flex-col items-end">
            <p className="mb-4 w-full max-w-[740px] text-right text-sm font-bold tracking-[0.2em] text-white uppercase drop-shadow">
              Qualified for the Final
            </p>
            <div className="grid w-full max-w-[740px] grid-cols-1 justify-items-end gap-3 sm:grid-cols-2">
              {revealedCountries.map((c) => (
                <div key={c.id} className="animate-rise flex w-full justify-end">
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
      </div>

      {/* Полноэкранный оверлей анимации и видео */}
      {overlayCountry && overlayPhase !== "idle" && (
        <div
          className={`fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-xl transition-opacity duration-500 ${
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

          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/50" />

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
              <div className="mb-6 rounded-full border border-white/40 bg-black/50 px-6 py-1.5 text-sm font-bold tracking-[0.25em] text-white uppercase">
                QUALIFIED FOR THE FINAL
              </div>
            )}

            <div className="mb-6 shadow-2xl">
              <CountryFlag country={overlayCountry} heightPx={Math.max(120, barHeight * 1.8)} />
            </div>

            <div
              style={{
                borderRadius: `${Math.round((barHeight * 1.3) / 4)}px`,
                padding: `${Math.round(barHeight * 0.28)}px ${Math.round(barHeight * 0.65)}px`,
              }}
              className="bg-white shadow-2xl"
            >
              <h2
                style={{
                  fontSize: `${Math.round(barHeight * 0.8)}px`,
                  lineHeight: 1.05,
                  color: "#2B2B2B",
                }}
                className="font-bold tracking-tight"
              >
                {formatCountryName(overlayCountry.name, state.text_case)}
              </h2>
            </div>

            {(overlayCountry.artist || overlayCountry.song_title) && (
              <p className="mt-4 text-lg font-medium text-white/90 drop-shadow">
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
