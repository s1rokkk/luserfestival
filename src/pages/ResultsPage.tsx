import { useEffect, useState } from "react";
import { supabase, type Country } from "@/lib/supabase";
import { distributeTelevotePool, type RankedRow } from "@/lib/scoring";

type SummaryRow = {
  country_id: string;
  tv_raw: number;
  tv_voters: number;
  jury_points: number;
  total_participants: number;
};

export function ResultsPage() {
  const [rows, setRows] = useState<RankedRow[]>([]);
  const [pool, setPool] = useState(0);
  const [participants, setParticipants] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const [cRes, rRes] = await Promise.all([
        supabase.from("countries").select("*").order("position"),
        supabase.rpc("get_results_summary"),
      ]);
      if (!active) return;
      if (rRes.error) {
        setHidden(true);
        setLoading(false);
        return;
      }
      const countries = (cRes.data as Country[]) ?? [];
      const summary = (rRes.data as SummaryRow[]) ?? [];
      const rawMap = new Map<string, { raw: number; voters: number }>();
      const juryMap = new Map<string, number>();

      for (const s of summary) {
        const c = countries.find((x) => x.id === s.country_id);
        const effectiveTv = c?.manual_televote !== null && c?.manual_televote !== undefined
          ? c.manual_televote
          : Number(s.tv_raw);
        rawMap.set(s.country_id, { raw: effectiveTv, voters: Number(s.tv_voters) });
        juryMap.set(s.country_id, Number(s.jury_points));
      }

      const calc = distributeTelevotePool(countries, rawMap, juryMap);
      setRows(calc.rows);
      setPool(calc.pool);
      setParticipants(Number(summary[0]?.total_participants ?? 0));
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return <div className="mx-auto max-w-3xl px-4 py-12 text-sm text-muted-foreground">Загрузка…</div>;
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12">
      <h1 className="text-2xl">Результаты</h1>
      {hidden ? (
        <div className="glass mt-6 rounded-2xl p-6">
          <h2 className="text-base">Результаты скрыты</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Организатор пока не открыл таблицу результатов.
          </p>
        </div>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted-foreground">
            Участников: {participants} · Банк телеголосования: {pool} баллов (по 50 на страну)
          </p>
          <ol className="glass mt-6 divide-y divide-border rounded-2xl px-4">
            {rows.map((row, idx) => (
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
        </>
      )}
    </div>
  );
}
