import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase, type Country } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { TelegramIcon } from "@/components/Icons";

export function ProfilePage() {
  const { user, username, isAdmin, isJury } = useAuth();
  const [countries, setCountries] = useState<Map<string, Country>>(new Map());
  const [tvVotes, setTvVotes] = useState<{ country_id: string; amount: number }[]>([]);
  const [juryVotes, setJuryVotes] = useState<{ country_id: string; points: number }[]>([]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const [cRes, tvRes, jRes] = await Promise.all([
        supabase.from("countries").select("*"),
        supabase.from("tv_votes").select("country_id, amount").eq("user_id", user.id),
        supabase.from("jury_votes").select("country_id, points").eq("user_id", user.id),
      ]);
      setCountries(new Map(((cRes.data as Country[]) ?? []).map((c) => [c.id, c])));
      setTvVotes((tvRes.data as { country_id: string; amount: number }[]) ?? []);
      setJuryVotes(
        ((jRes.data as { country_id: string; points: number }[]) ?? []).sort(
          (a, b) => b.points - a.points,
        ),
      );
    })();
  }, [user]);

  const usedTv = tvVotes.reduce((s, v) => s + v.amount, 0);

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-12">
      <h1 className="text-2xl">Профиль</h1>

      <div className="mt-6 rounded-2xl border border-border p-5">
        <p className="text-sm text-muted-foreground">Аккаунт Telegram</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <TelegramIcon className="size-5 text-[#229ED9]" />
          <p className="text-lg font-bold">@{username}</p>
          {isJury && !isAdmin && (
            <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-bold text-primary">
              Член жюри
            </span>
          )}
        </div>
        {isAdmin && (
          <p className="mt-2 text-sm text-primary">
            Администратор ·{" "}
            <Link to="/admin" className="underline underline-offset-4">
              Открыть админ-панель
            </Link>
          </p>
        )}
      </div>

      <div className="mt-6 rounded-2xl border border-border p-5">
        <h2 className="text-base">Ваше телеголосование</h2>
        <p className="mt-1 text-sm text-muted-foreground">Использовано: {usedTv} / 5 баллов</p>
        {tvVotes.length > 0 ? (
          <ul className="mt-4 divide-y divide-border">
            {tvVotes.map((v) => {
              const c = countries.get(v.country_id);
              return (
                <li key={v.country_id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="text-lg">{c?.flag || "🏳️"}</span>
                  <span className="flex-1">{c?.name}</span>
                  <span className="font-bold text-primary">{v.amount}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            Вы ещё не проголосовали как телезритель.{" "}
            <Link to="/" className="text-primary underline underline-offset-4">
              Перейти к телеголосованию
            </Link>
          </p>
        )}
      </div>

      {(isJury || juryVotes.length > 0) && (
        <div className="mt-6 rounded-2xl border border-border p-5">
          <h2 className="text-base">Ваш бланк жюри</h2>
          {juryVotes.length > 0 ? (
            <ul className="mt-4 divide-y divide-border">
              {juryVotes.map((j) => {
                const c = countries.get(j.country_id);
                return (
                  <li key={j.points} className="flex items-center gap-3 py-2 text-sm">
                    <span className="w-8 font-bold text-primary">{j.points}</span>
                    <span className="text-lg">{c?.flag || "🏳️"}</span>
                    <span className="flex-1">{c?.name}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              Бланк жюри пока не заполнен.{" "}
              <Link to="/jury" className="text-primary underline underline-offset-4">
                Заполнить оценки жюри
              </Link>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
