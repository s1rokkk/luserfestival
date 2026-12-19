import { useEffect, useState } from "react";
import { supabase, type AppSettings, type Country } from "@/lib/supabase";
import { distributeTelevotePool, type RankedRow } from "@/lib/scoring";

type SummaryRow = {
  country_id: string;
  tv_raw: number;
  tv_voters: number;
  jury_points: number;
  total_participants: number;
};

type StageBlock = {
  rows: RankedRow[];
  pool: number;
  participants: number;
};

function buildBlock(
  countries: Country[],
  summary: SummaryRow[],
  votingCountriesCount?: number,
): StageBlock {
  const rawMap = new Map<string, { raw: number; voters: number }>();
  const juryMap = new Map<string, number>();

  for (const s of summary) {
    const c = countries.find((x) => x.id === s.country_id);
    const effectiveTv =
      c?.manual_televote !== null && c?.manual_televote !== undefined
        ? c.manual_televote
        : Number(s.tv_raw);
    rawMap.set(s.country_id, { raw: effectiveTv, voters: Number(s.tv_voters) });
    juryMap.set(s.country_id, Number(s.jury_points));
  }

  const calc = distributeTelevotePool(countries, rawMap, juryMap, votingCountriesCount);
  return {
    rows: calc.rows,
    pool: calc.pool,
    participants: Number(summary[0]?.total_participants ?? 0),
  };
}

export function ResultsPage() {
  const [finalBlock, setFinalBlock] = useState<StageBlock | null>(null);
  const [semiBlock, setSemiBlock] = useState<StageBlock | null>(null);
  const [finalistIds, setFinalistIds] = useState<Set<string>>(new Set());
  const [hasEliminated, setHasEliminated] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const [cRes, sRes, finalRes, semiRes] = await Promise.all([
        supabase.from("countries").select("*").order("position"),
        supabase.from("settings").select("*").eq("id", true).maybeSingle(),
        supabase.rpc("get_stage_results_summary", { p_stage: "final" }),
        supabase.rpc("get_stage_results_summary", { p_stage: "semi" }),
      ]);
      if (!active) return;

      const countries = (cRes.data as Country[]) ?? [];
      const settings = (sRes.data as AppSettings | null) ?? null;
      const finalists = countries.filter((c) => c.in_final !== false);
      setFinalistIds(new Set(finalists.map((c) => c.id)));
      setHasEliminated(countries.some((c) => c.in_final === false));

      if (!finalRes.error && finalRes.data && (settings?.stage === "final" || settings?.show_final_results)) {
        setFinalBlock(buildBlock(finalists, finalRes.data as SummaryRow[], countries.length));
      }

      if (!semiRes.error && semiRes.data) {
        setSemiBlock(buildBlock(countries, semiRes.data as SummaryRow[], countries.length));
      }

      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return <div className="mx-auto max-w-3xl px-4 py-12 text-sm text-muted-foreground">Загрузка…</div>;
  }

  const hidden = !finalBlock && !semiBlock;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-10 px-4 py-12">
      <h1 className="text-2xl">Результаты</h1>

      {hidden ? (
        <div className="glass rounded-2xl p-6">
          <h2 className="text-base">Результаты скрыты</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Организатор пока не открыл таблицу результатов.
          </p>
        </div>
      ) : (
        <>
          {finalBlock && (
            <section>
              <h2 className="text-xl font-bold">Финал</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Участников: {finalBlock.participants} · Банк телеголосования: {finalBlock.pool} баллов
              </p>
              <ol className="glass mt-4 divide-y divide-border rounded-2xl px-4">
                {finalBlock.rows.map((row, idx) => (
                  <li key={row.id} className="flex items-center gap-4 py-3">
                    <span className="w-6 text-sm text-muted-foreground">{idx + 1}</span>
                    <span className="text-xl">{row.flag || "🏳️"}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{row.name}</p>
                      {(row.artist || row.song_title) && (
                        <p className="truncate text-xs text-muted-foreground">
                          {row.artist}
                          {row.artist && row.song_title ? " — " : ""}
                          {row.song_title}
                        </p>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="text-base font-bold text-primary">{row.totalPoints} pts</p>
                      <p className="text-xs text-muted-foreground">
                        Жюри: {row.juryPoints} · ТВ: {row.televotePoints}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {semiBlock && (
            <section>
              <h2 className="text-xl font-bold">Полуфинал</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Участников: {semiBlock.participants} · Банк телеголосования: {semiBlock.pool} баллов
              </p>
              <ol className="glass mt-4 divide-y divide-border rounded-2xl px-4">
                {semiBlock.rows.map((row, idx) => {
                  const qualified = finalistIds.has(row.id);
                  return (
                    <li key={row.id} className="flex items-center gap-4 py-3">
                      <span className="w-6 text-sm text-muted-foreground">{idx + 1}</span>
                      <span className="text-xl">{row.flag || "🏳️"}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-medium">{row.name}</p>
                          {hasEliminated && (
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                qualified
                                  ? "bg-primary/15 text-primary"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              {qualified ? "Финал" : "Выбыла"}
                            </span>
                          )}
                        </div>
                        {(row.artist || row.song_title) && (
                          <p className="truncate text-xs text-muted-foreground">
                            {row.artist}
                            {row.artist && row.song_title ? " — " : ""}
                            {row.song_title}
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="text-base font-bold text-primary">{row.totalPoints} pts</p>
                        <p className="text-xs text-muted-foreground">
                          Жюри: {row.juryPoints} · ТВ: {row.televotePoints}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
        </>
      )}
    </div>
  );
}
