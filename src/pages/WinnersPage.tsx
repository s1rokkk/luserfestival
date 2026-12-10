import { useEffect, useState } from "react";
import { Trophy } from "lucide-react";
import { supabase, type AppSettings, type Country } from "@/lib/supabase";
import { distributeTelevotePool, type RankedRow } from "@/lib/scoring";

type WinnerSummaryRow = {
  country_id: string;
  tv_raw: number;
  tv_voters: number;
  jury_points: number;
};

export function WinnersPage() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [winner, setWinner] = useState<RankedRow | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const [sRes, cRes, wRes] = await Promise.all([
        supabase.from("settings").select("*").eq("id", true).maybeSingle(),
        supabase.from("countries").select("*").order("position"),
        supabase.rpc("get_winner_summary"),
      ]);
      if (!active) return;
      const st = (sRes.data as AppSettings | null) ?? null;
      setSettings(st);
      if (st?.winners_visible) {
        const countries = (cRes.data as Country[]) ?? [];
        const summary = (wRes.data as WinnerSummaryRow[]) ?? [];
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
        const { rows } = distributeTelevotePool(countries, rawMap, juryMap);
        setWinner(rows[0] ?? null);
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

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12">
      <h1 className="text-2xl">Победитель</h1>
      {!settings?.winners_visible || !winner ? (
        <div className="glass mt-6 rounded-2xl p-6">
          <h2 className="text-base">Победитель ещё не объявлен</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Организатор откроет карточку победителя здесь после завершения голосования.
          </p>
        </div>
      ) : (
        <div className="glass animate-rise mt-6 overflow-hidden rounded-2xl">
          {winner.photo_url && (
            <div className="aspect-[16/9] w-full bg-muted">
              <img src={winner.photo_url} alt={winner.name} className="size-full object-cover" />
            </div>
          )}
          <div className="p-6">
            <div className="flex items-center gap-2 text-primary">
              <Trophy className="size-5" />
              <p className="text-sm font-bold uppercase">{settings.winners_title}</p>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <span className="text-4xl">{winner.flag || "🏆"}</span>
              <h2 className="text-3xl">{winner.name}</h2>
            </div>
            {(winner.artist || winner.song_title) && (
              <p className="mt-1 text-sm text-muted-foreground">
                {winner.artist}
                {winner.artist && winner.song_title ? " — " : ""}
                {winner.song_title}
              </p>
            )}
            {settings.winners_subtitle && <p className="mt-3 text-sm">{settings.winners_subtitle}</p>}
            <div className="mt-5 flex flex-wrap gap-6 text-sm">
              <span>
                <strong className="text-lg text-primary">{winner.totalPoints}</strong> баллов всего
              </span>
              <span className="text-muted-foreground">
                Жюри: {winner.juryPoints} · Телеголосование: {winner.televotePoints}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
