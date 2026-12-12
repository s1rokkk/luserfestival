import { useEffect, useMemo, useRef, useState } from "react";
import {
  supabase,
  type Country,
  type JuryWhitelistEntry,
  type ScoreboardState,
  type ScoreboardStyle,
  type UserProfile,
} from "@/lib/supabase";
import { distributeTelevotePool } from "@/lib/scoring";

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

type JurorGroup = {
  userId: string;
  label: string;
  flagUrl: string | null;
  flagEmoji: string | null;
  votes: { countryId: string; points: number }[];
  douzeCountryId: string | null;
};

const DEFAULT_STATE: ScoreboardState = {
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
  bg_image_url: null,
  qualifiers_quota: 10,
  trigger_nonce: 0,
};

const STYLE_THEMES: Record<
  ScoreboardStyle,
  {
    badgeBg: string;
    badgeText: string;
    tvBg: string;
    qBg: string;
    douzeRing: string;
    overlayGradient: string;
    douzeTitle: string;
    yearLabel: string;
  }
> = {
  esc2016: {
    badgeBg: "linear-gradient(135deg, #1d4ed8, #38bdf8)",
    badgeText: "#ffffff",
    tvBg: "#0284c7",
    qBg: "#2563eb",
    douzeRing: "0 0 28px rgba(56, 189, 248, 0.85)",
    overlayGradient: "from-blue-950/90 via-sky-900/35 to-transparent",
    douzeTitle: "12 POINTS",
    yearLabel: "2016",
  },
  esc2018: {
    badgeBg: "linear-gradient(135deg, #0d9488, #2dd4bf)",
    badgeText: "#042f2e",
    tvBg: "#0f766e",
    qBg: "#0d9488",
    douzeRing: "0 0 28px rgba(45, 212, 191, 0.85)",
    overlayGradient: "from-teal-950/90 via-cyan-900/35 to-transparent",
    douzeTitle: "DOUZE POINTS",
    yearLabel: "2018",
  },
  esc2021: {
    badgeBg: "linear-gradient(135deg, #f97316, #ec4899)",
    badgeText: "#ffffff",
    tvBg: "#db2777",
    qBg: "#ea580c",
    douzeRing: "0 0 30px rgba(236, 72, 153, 0.85)",
    overlayGradient: "from-fuchsia-950/90 via-orange-900/30 to-transparent",
    douzeTitle: "12 POINTS",
    yearLabel: "2021",
  },
  esc2023: {
    badgeBg: "linear-gradient(135deg, #2563eb, #eab308, #ec4899)",
    badgeText: "#ffffff",
    tvBg: "#ec4899",
    qBg: "#eab308",
    douzeRing: "0 0 32px rgba(234, 179, 8, 0.85)",
    overlayGradient: "from-indigo-950/90 via-pink-900/30 to-transparent",
    douzeTitle: "DOUZE POINTS · 12",
    yearLabel: "2023",
  },
  esc2025: {
    badgeBg: "linear-gradient(135deg, #e11d48, #9333ea)",
    badgeText: "#ffffff",
    tvBg: "#9333ea",
    qBg: "#e11d48",
    douzeRing: "0 0 26px rgba(225, 29, 72, 0.9)",
    overlayGradient: "from-neutral-950/95 via-rose-950/35 to-transparent",
    douzeTitle: "12 POINTS",
    yearLabel: "2025",
  },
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
}: {
  country: Country;
  heightPx: number;
}) {
  const flagH = heightPx;
  const flagW = Math.round((flagH * 3) / 2); // строго 3:2
  const leftRadius = heightPx / 4; // строго 1/4 слева, 0 справа
  const borderRadius = `${leftRadius}px 0px 0px ${leftRadius}px`;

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

export function ScoreboardBroadcastPage() {
  const [countries, setCountries] = useState<Country[]>([]);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [whitelist, setWhitelist] = useState<JuryWhitelistEntry[]>([]);
  const [tvVotes, setTvVotes] = useState<TvVoteRow[]>([]);
  const [juryVotes, setJuryVotes] = useState<JuryVoteRow[]>([]);
  const [state, setState] = useState<ScoreboardState>(DEFAULT_STATE);

  const [douzeOverlay, setDouzeOverlay] = useState<{
    country: Country;
    jurorLabel: string;
    phase: "enter" | "show" | "exit";
  } | null>(null);

  const lastNonceRef = useRef<number>(0);
  const timersRef = useRef<number[]>([]);

  function clearTimers() {
    for (const t of timersRef.current) window.clearTimeout(t);
    timersRef.current = [];
  }

  useEffect(() => {
    let active = true;

    async function loadData() {
      const [cRes, pRes, wRes, tvRes, jRes, sRes] = await Promise.all([
        supabase.from("countries").select("*").order("position"),
        supabase.from("profiles").select("*").order("created_at"),
        supabase.from("jury_whitelist").select("*").order("created_at"),
        supabase.from("tv_votes").select("user_id, country_id, amount, stage"),
        supabase.from("jury_votes").select("user_id, country_id, points, stage"),
        supabase.from("scoreboard_state").select("*").eq("id", true).maybeSingle(),
      ]);
      if (!active) return;
      if (cRes.data) setCountries(cRes.data as Country[]);
      if (pRes.data) setProfiles(pRes.data as UserProfile[]);
      if (wRes.data) setWhitelist(wRes.data as JuryWhitelistEntry[]);
      if (tvRes.data) setTvVotes(tvRes.data as TvVoteRow[]);
      if (jRes.data) setJuryVotes(jRes.data as JuryVoteRow[]);
      if (sRes.data) {
        const loaded = sRes.data as ScoreboardState;
        lastNonceRef.current = loaded.trigger_nonce ?? 0;
        setState({ ...DEFAULT_STATE, ...loaded });
      }
    }

    void loadData();

    const channel = supabase
      .channel("scoreboard_state_live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "scoreboard_state" },
        (payload) => {
          const next = payload.new as ScoreboardState | undefined;
          if (next) setState((prev) => ({ ...prev, ...next }));
        },
      )
      .subscribe();

    const pollId = window.setInterval(async () => {
      const { data } = await supabase
        .from("scoreboard_state")
        .select("*")
        .eq("id", true)
        .maybeSingle();
      if (active && data) {
        setState((prev) => {
          const next = data as ScoreboardState;
          if (
            prev.trigger_nonce === next.trigger_nonce &&
            prev.phase === next.phase &&
            prev.jury_index === next.jury_index &&
            prev.televote_revealed_count === next.televote_revealed_count &&
            prev.stage === next.stage &&
            prev.style === next.style &&
            prev.bar_height === next.bar_height &&
            prev.text_case === next.text_case &&
            prev.bg_color === next.bg_color &&
            prev.bg_image_url === next.bg_image_url &&
            prev.qualifiers_quota === next.qualifiers_quota &&
            prev.show_video === next.show_video
          ) {
            return prev;
          }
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

  const stageCountries = useMemo(
    () =>
      state.stage === "final"
        ? countries.filter((c) => c.in_final !== false)
        : countries,
    [countries, state.stage],
  );

  const countryMap = useMemo(
    () => new Map(countries.map((c) => [c.id, c])),
    [countries],
  );

  const stageTvVotes = useMemo(
    () => tvVotes.filter((v) => (v.stage ?? "semi") === state.stage),
    [tvVotes, state.stage],
  );

  const stageJuryVotes = useMemo(
    () => juryVotes.filter((j) => (j.stage ?? "semi") === state.stage),
    [juryVotes, state.stage],
  );

  // Расчёт ТВ-баллов (автоматически подхватывает голоса с сайта + manual_televote)
  const televoteByCountry = useMemo(() => {
    const rawMap = new Map<string, { raw: number; voters: number }>();
    for (const c of stageCountries) {
      const siteVotes = stageTvVotes.filter((v) => v.country_id === c.id);
      const siteSum = siteVotes.reduce((s, v) => s + v.amount, 0);
      const effectiveRaw =
        c.manual_televote !== null && c.manual_televote !== undefined
          ? c.manual_televote
          : siteSum;
      rawMap.set(c.id, { raw: effectiveRaw, voters: siteVotes.length });
    }
    const { rows } = distributeTelevotePool(stageCountries, rawMap, new Map());
    return new Map(rows.map((r) => [r.id, r.televotePoints]));
  }, [stageCountries, stageTvVotes]);

  // Список членов жюри с их голосами (для Финала)
  const jurors = useMemo<JurorGroup[]>(() => {
    const wlMap = new Map(whitelist.map((w) => [w.username.toLowerCase(), w]));
    return profiles
      .map((p) => {
        const votes = stageJuryVotes
          .filter((j) => j.user_id === p.id)
          .map((j) => ({ countryId: j.country_id, points: j.points }));
        if (votes.length === 0) return null;

        const cid = wlMap.get(p.username.toLowerCase())?.country_id ?? p.country_id;
        const c = cid ? countryMap.get(cid) : null;
        const douze = votes.find((v) => v.points === 12)?.countryId ?? null;

        return {
          userId: p.id,
          label: c ? c.name : `@${p.username}`,
          flagUrl: c?.flag_image_url ?? null,
          flagEmoji: c?.flag ?? null,
          votes,
          douzeCountryId: douze,
        };
      })
      .filter((x): x is JurorGroup => Boolean(x));
  }, [profiles, whitelist, stageJuryVotes, countryMap]);

  // Итоговые баллы жюри по всем жюри (нужны для порядка объявления ТВ снизу вверх)
  const fullJuryTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of stageCountries) map.set(c.id, 0);
    for (const j of jurors) {
      for (const v of j.votes) {
        map.set(v.countryId, (map.get(v.countryId) ?? 0) + v.points);
      }
    }
    return map;
  }, [stageCountries, jurors]);

  // Порядок объявления ТВ (снизу вверх: от последнего места по жюри к первому)
  const televoteOrderIds = useMemo(() => {
    return [...stageCountries]
      .sort((a, b) => {
        const diff = (fullJuryTotals.get(a.id) ?? 0) - (fullJuryTotals.get(b.id) ?? 0);
        if (diff !== 0) return diff;
        return b.position - a.position;
      })
      .map((c) => c.id);
  }, [stageCountries, fullJuryTotals]);

  // Запуск анимации 12 баллов (Douze Points) при переходе в phase === "jury_12"
  useEffect(() => {
    if (!state.trigger_nonce || state.trigger_nonce === lastNonceRef.current) return;
    lastNonceRef.current = state.trigger_nonce;
    clearTimers();

    if (state.stage !== "final" || state.phase !== "jury_12") {
      setDouzeOverlay(null);
      return;
    }

    const activeJuror = jurors[state.jury_index];
    if (!activeJuror || !activeJuror.douzeCountryId) return;
    const target = countryMap.get(activeJuror.douzeCountryId);
    if (!target) return;

    setDouzeOverlay({
      country: target,
      jurorLabel: activeJuror.label,
      phase: "enter",
    });

    const hasVideo = Boolean(state.show_video && target.video_url);
    const holdMs = hasVideo ? 4800 : 2600;

    const t1 = window.setTimeout(() => {
      setDouzeOverlay((prev) => (prev ? { ...prev, phase: "show" } : null));
    }, 50);
    const t2 = window.setTimeout(() => {
      setDouzeOverlay((prev) => (prev ? { ...prev, phase: "exit" } : null));
    }, holdMs);
    const t3 = window.setTimeout(() => {
      setDouzeOverlay(null);
    }, holdMs + 550);

    timersRef.current.push(t1, t2, t3);
  }, [state.trigger_nonce, state.stage, state.phase, state.jury_index, state.show_video, jurors, countryMap]);

  // Расчёт текущих видимых баллов и бейджей для каждой страны
  const boardRows = useMemo(() => {
    const juryMap = new Map<string, number>();
    const currentJuryAward = new Map<string, number>();
    const revealedTvMap = new Map<string, number>();

    for (const c of stageCountries) juryMap.set(c.id, 0);

    if (state.stage === "final") {
      const completedJurors =
        state.phase === "idle"
          ? 0
          : state.phase === "televote" || state.phase === "done"
            ? jurors.length
            : state.jury_index;

      for (let i = 0; i < Math.min(completedJurors, jurors.length); i++) {
        for (const v of jurors[i]!.votes) {
          juryMap.set(v.countryId, (juryMap.get(v.countryId) ?? 0) + v.points);
        }
      }

      if (
        (state.phase === "jury_1_10" || state.phase === "jury_12") &&
        jurors[state.jury_index]
      ) {
        const cur = jurors[state.jury_index]!;
        for (const v of cur.votes) {
          if (state.phase === "jury_1_10" && v.points === 12) continue;
          juryMap.set(v.countryId, (juryMap.get(v.countryId) ?? 0) + v.points);
          currentJuryAward.set(v.countryId, v.points);
        }
      }

      // Телеголосование: +321 остаётся на экране до конца!
      if (state.phase === "televote" || state.phase === "done") {
        const count =
          state.phase === "done"
            ? televoteOrderIds.length
            : Math.min(state.televote_revealed_count, televoteOrderIds.length);
        for (let i = 0; i < count; i++) {
          const cid = televoteOrderIds[i]!;
          revealedTvMap.set(cid, televoteByCountry.get(cid) ?? 0);
        }
      }
    } else {
      // ПОЛУФИНАЛ: автоматически подхватываются голоса от ТВ
      const count =
        state.phase === "done"
          ? televoteOrderIds.length
          : state.phase === "televote"
            ? Math.min(state.televote_revealed_count, televoteOrderIds.length)
            : 0;
      for (let i = 0; i < count; i++) {
        const cid = televoteOrderIds[i]!;
        revealedTvMap.set(cid, televoteByCountry.get(cid) ?? 0);
      }
    }

    const lastRevealedTvId =
      state.phase === "televote" && state.televote_revealed_count > 0
        ? televoteOrderIds[state.televote_revealed_count - 1] ?? null
        : null;

    const list = stageCountries.map((c) => {
      const jPts = juryMap.get(c.id) ?? 0;
      const tvPts = revealedTvMap.has(c.id) ? revealedTvMap.get(c.id)! : null;
      const total = jPts + (tvPts ?? 0);
      return {
        country: c,
        total,
        juryAward: currentJuryAward.get(c.id) ?? null,
        tvAward: tvPts, // сохраняется до конца!
        isLatestTv: c.id === lastRevealedTvId,
      };
    });

    list.sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      return a.country.position - b.country.position;
    });

    return list;
  }, [
    stageCountries,
    state.stage,
    state.phase,
    state.jury_index,
    state.televote_revealed_count,
    jurors,
    televoteOrderIds,
    televoteByCountry,
  ]);

  const theme = STYLE_THEMES[state.style] ?? STYLE_THEMES.esc2023;
  const quota = Math.max(1, state.qualifiers_quota || 10);
  const barHeight = Math.max(24, Math.min(84, state.bar_height || 44));
  const gapPx = Math.max(4, Math.round(barHeight * 0.16));
  const bgColor = (state.bg_color || "#070514").trim() || "#070514";
  const bgImageUrl = (state.bg_image_url || "").trim();

  const half = Math.ceil(boardRows.length / 2);
  const leftCol = boardRows.slice(0, half);
  const rightCol = boardRows.slice(half);

  const activeJuror =
    state.stage === "final" &&
    (state.phase === "jury_1_10" || state.phase === "jury_12")
      ? jurors[state.jury_index] ?? null
      : null;

  const headerStatus =
    state.stage === "semi"
      ? state.phase === "done"
        ? "SEMI-FINAL · FINAL RESULTS"
        : "SEMI-FINAL · TELEVOTE"
      : state.phase === "idle"
        ? "GRAND FINAL · READY"
        : state.phase === "jury_1_10" || state.phase === "jury_12"
          ? `JURY ${state.jury_index + 1} / ${jurors.length} · ${activeJuror?.label ?? ""}`
          : state.phase === "televote"
            ? `TELEVOTE · ${state.televote_revealed_count} / ${stageCountries.length}`
            : "GRAND FINAL · WINNER";

  function renderRow(item: (typeof boardRows)[number], rank: number) {
    const radius = barHeight / 4;
    const fontSize = (barHeight * 3) / 5;
    const isDouze = item.juryAward === 12;
    const isQualifiedSemi =
      state.stage === "semi" &&
      (state.phase === "done" || state.televote_revealed_count >= stageCountries.length) &&
      rank <= quota &&
      item.total > 0;

    return (
      <div
        key={item.country.id}
        style={{
          height: `${barHeight}px`,
          borderRadius: `${radius}px`,
          paddingRight: `${Math.round(barHeight * 0.22)}px`,
          gap: `${Math.round(barHeight * 0.2)}px`,
          boxShadow: isDouze
            ? theme.douzeRing
            : item.isLatestTv
              ? "0 0 22px rgba(255,255,255,0.6)"
              : undefined,
        }}
        className="flex w-full shrink-0 items-center overflow-hidden bg-white shadow-md ring-1 ring-black/10 transition-all duration-500"
      >
        <CountryFlag country={item.country} heightPx={barHeight} />

        {/* Место */}
        <span
          style={{ fontSize: `${Math.round(fontSize * 0.65)}px`, color: "#6b7280" }}
          className="w-6 shrink-0 text-center font-bold tabular-nums"
        >
          {rank}
        </span>

        {/* Название страны */}
        <span
          style={{
            fontSize: `${fontSize}px`,
            lineHeight: 1,
            color: "#2B2B2B",
          }}
          className="min-w-0 flex-1 truncate font-bold tracking-tight"
        >
          {formatCountryName(item.country.name, state.text_case)}
        </span>

        {/* Буква Q в полуфинале для прошедших по баллам */}
        {isQualifiedSemi && (
          <span
            style={{
              backgroundColor: theme.qBg,
              height: `${Math.round(barHeight * 0.68)}px`,
              minWidth: `${Math.round(barHeight * 0.68)}px`,
              borderRadius: `${Math.max(4, Math.round(radius * 0.7))}px`,
              fontSize: `${Math.round(fontSize * 0.72)}px`,
            }}
            className="flex shrink-0 items-center justify-center px-1.5 font-extrabold text-white shadow-sm"
          >
            Q
          </span>
        )}

        {/* Текущий балл жюри (1..10 или 12) */}
        {item.juryAward !== null && (
          <span
            style={{
              background: isDouze ? theme.badgeBg : "#111827",
              color: isDouze ? theme.badgeText : "#ffffff",
              height: `${Math.round(barHeight * 0.68)}px`,
              minWidth: `${Math.round(barHeight * 0.78)}px`,
              borderRadius: `${Math.max(4, Math.round(radius * 0.7))}px`,
              fontSize: `${Math.round(fontSize * 0.7)}px`,
            }}
            className={`flex shrink-0 items-center justify-center px-1.5 font-extrabold tabular-nums ${
              isDouze ? "scale-110" : ""
            }`}
          >
            {item.juryAward}
          </span>
        )}

        {/* Голоса от телезрителей (+321) — остаются на экране до конца! */}
        {item.tvAward !== null && (
          <span
            style={{
              backgroundColor: theme.tvBg,
              height: `${Math.round(barHeight * 0.68)}px`,
              borderRadius: `${Math.max(4, Math.round(radius * 0.7))}px`,
              fontSize: `${Math.round(fontSize * 0.68)}px`,
            }}
            className={`flex shrink-0 items-center justify-center px-2 font-extrabold text-white tabular-nums transition-transform duration-300 ${
              item.isLatestTv ? "scale-110" : "scale-100"
            }`}
          >
            +{item.tvAward}
          </span>
        )}

        {/* Итоговый счёт */}
        <span
          style={{
            fontSize: `${Math.round(fontSize * 0.85)}px`,
            color: "#2B2B2B",
          }}
          className="min-w-[2.4ch] shrink-0 text-right font-extrabold tabular-nums"
        >
          {item.total}
        </span>
      </div>
    );
  }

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
      className="fixed inset-0 flex cursor-none select-none items-center justify-center overflow-hidden text-white"
    >
      {bgImageUrl && <div className="pointer-events-none absolute inset-0 bg-black/35" />}

      {/* Закреплённая сцена 16:9 */}
      <div
        style={{
          width: "min(100vw, calc(100vh * 16 / 9))",
          height: "min(100vh, calc(100vw * 9 / 16))",
        }}
        className="relative z-10 flex flex-col px-10 py-6"
      >
        {/* Верхняя закреплённая шапка */}
        <div className="flex shrink-0 items-center justify-between pb-4">
          <div className="flex items-center gap-3">
            <span className="text-xs font-bold tracking-[0.28em] text-white/90 uppercase drop-shadow">
              LUSERFESTIVAL · SCOREBOARD
            </span>
            <span className="rounded-full border border-white/25 bg-black/35 px-2.5 py-0.5 text-[10px] font-bold tracking-widest text-white/85">
              ESC {theme.yearLabel}
            </span>
          </div>
          <div className="rounded-full border border-white/25 bg-black/35 px-4 py-1 text-xs font-bold tracking-[0.14em] text-white uppercase backdrop-blur-sm">
            {headerStatus}
          </div>
        </div>

        {/* Две колонки таблицы */}
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-8">
          <div style={{ gap: `${gapPx}px` }} className="flex min-h-0 flex-col overflow-hidden">
            {leftCol.map((item, idx) => renderRow(item, idx + 1))}
          </div>
          <div style={{ gap: `${gapPx}px` }} className="flex min-h-0 flex-col overflow-hidden">
            {rightCol.map((item, idx) => renderRow(item, half + idx + 1))}
          </div>
        </div>
      </div>

      {/* Оверлей 12 баллов (Douze Points) в стиле выбранного года Евровидения */}
      {douzeOverlay && (
        <div
          className={`fixed inset-0 z-50 flex items-end justify-center bg-black/80 pb-10 transition-opacity duration-500 ${
            douzeOverlay.phase === "show" ? "opacity-100" : "opacity-0"
          }`}
        >
          {state.show_video && douzeOverlay.country.video_url && (
            <video
              key={douzeOverlay.country.video_url}
              src={douzeOverlay.country.video_url}
              autoPlay
              playsInline
              className="absolute inset-0 size-full object-cover"
            />
          )}

          <div
            className={`pointer-events-none absolute inset-0 bg-gradient-to-t ${theme.overlayGradient}`}
          />

          <div
            className={`relative z-10 flex flex-col items-center px-6 text-center transition-all duration-700 ease-out ${
              douzeOverlay.phase === "show"
                ? "translate-y-0 scale-100 opacity-100"
                : state.style === "esc2018"
                  ? "scale-75 -rotate-2 opacity-0"
                  : state.style === "esc2025"
                    ? "translate-y-6 scale-105 opacity-0"
                    : "translate-y-12 scale-95 opacity-0"
            }`}
          >
            <div
              style={{ background: theme.badgeBg, color: theme.badgeText }}
              className="mb-3 rounded-full px-6 py-1.5 text-sm font-extrabold tracking-[0.26em] uppercase shadow-2xl"
            >
              {theme.douzeTitle} · FROM {douzeOverlay.jurorLabel.toUpperCase()}
            </div>

            <div
              style={{
                height: `${Math.max(68, Math.round(barHeight * 1.45))}px`,
                borderRadius: `${Math.max(68, Math.round(barHeight * 1.45)) / 4}px`,
                paddingRight: `${Math.round(Math.max(68, barHeight * 1.45) * 0.42)}px`,
                gap: `${Math.round(Math.max(68, barHeight * 1.45) * 0.26)}px`,
                boxShadow: theme.douzeRing,
              }}
              className="flex items-center overflow-hidden bg-white"
            >
              <CountryFlag
                country={douzeOverlay.country}
                heightPx={Math.max(68, Math.round(barHeight * 1.45))}
              />
              <h2
                style={{
                  fontSize: `${Math.round((Math.max(68, Math.round(barHeight * 1.45)) * 3) / 5)}px`,
                  lineHeight: 1,
                  color: "#2B2B2B",
                }}
                className="font-bold tracking-tight"
              >
                {formatCountryName(douzeOverlay.country.name, state.text_case)}
              </h2>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
