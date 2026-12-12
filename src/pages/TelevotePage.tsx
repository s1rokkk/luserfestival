import { useEffect, useMemo, useState } from "react";
import { Lock, Minus, Plus } from "lucide-react";
import { supabase, type AppSettings, type Country } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";

const TOTAL_VOTES = 5;
const MAX_COUNTRIES = 3;

export function TelevotePage() {
  const { user } = useAuth();
  const [countries, setCountries] = useState<Country[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [ballot, setBallot] = useState<Record<string, number>>({});
  const [hasVoted, setHasVoted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      const [cRes, sRes] = await Promise.all([
        supabase.from("countries").select("*").order("position"),
        supabase.from("settings").select("*").eq("id", true).maybeSingle(),
      ]);
      if (!active) return;
      const loadedSettings = (sRes.data as AppSettings | null) ?? null;
      const currentStage = loadedSettings?.stage ?? "semi";
      const vRes = await supabase
        .from("tv_votes")
        .select("country_id, amount")
        .eq("user_id", user.id)
        .eq("stage", currentStage);
      if (!active) return;

      const allCountries = (cRes.data as Country[]) ?? [];
      setCountries(
        currentStage === "final"
          ? allCountries.filter((c) => c.in_final !== false)
          : allCountries,
      );
      setSettings(loadedSettings);
      const saved = (vRes.data ?? []) as { country_id: string; amount: number }[];
      setHasVoted(saved.length > 0);
      setBallot(Object.fromEntries(saved.map((v) => [v.country_id, v.amount])));
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [user]);

  const used = useMemo(() => Object.values(ballot).reduce((s, n) => s + n, 0), [ballot]);
  const selected = useMemo(() => Object.values(ballot).filter((n) => n > 0).length, [ballot]);
  const votingOpen = settings?.voting_open !== false;
  const stageLabel = settings?.stage === "final" ? "Финал" : "Полуфинал";
  const canSubmit = used === TOTAL_VOTES && selected === MAX_COUNTRIES && votingOpen;

  function change(id: string, delta: number) {
    setMessage(null);
    setError(null);
    setBallot((prev) => {
      const next = { ...prev };
      const current = next[id] ?? 0;
      const value = current + delta;
      if (value <= 0) {
        delete next[id];
        return next;
      }
      const others = Object.entries(next).filter(([k]) => k !== id);
      if (current === 0 && others.length >= MAX_COUNTRIES) return prev;
      const totalOthers = others.reduce((s, [, n]) => s + n, 0);
      if (totalOthers + value > TOTAL_VOTES) return prev;
      next[id] = value;
      return next;
    });
  }

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const payload = Object.entries(ballot).map(([countryId, amount]) => ({ countryId, amount }));
    const { error: rpcErr } = await supabase.rpc("submit_tv_votes", { p_votes: payload });
    setBusy(false);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setHasVoted(true);
    setMessage("Ваши голоса телеголосования сохранены!");

    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (token) {
      void fetch("/api/notify-vote", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ type: "tv" }),
      }).catch(() => {});
    }
  }

  if (loading) {
    return <div className="mx-auto max-w-6xl px-4 py-12 text-sm text-muted-foreground">Загрузка…</div>;
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl">Телеголосование</h1>
        <span className="rounded-full bg-primary/15 px-3 py-1 text-xs font-bold text-primary">
          {stageLabel}
        </span>
      </div>
      <p className="mt-2 max-w-xl text-sm text-muted-foreground">
        У вас 5 баллов. Распределите их ровно между 3 разными странами — итоговый банк телеголосования делится по странам (50 баллов от каждой страны).
      </p>

      {!votingOpen && (
        <div className="mt-6 flex items-center gap-3 rounded-2xl border border-border bg-muted p-4 text-sm text-muted-foreground">
          <Lock className="size-4 shrink-0" />
          <span>Телеголосование сейчас закрыто организатором.</span>
        </div>
      )}

      <div className="glass sticky top-18 z-10 mt-6 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-2xl px-4 py-3 text-sm">
        <span>
          Баллов использовано:{" "}
          <strong className="font-bold text-primary">
            {used} / {TOTAL_VOTES}
          </strong>
        </span>
        <span>
          Стран выбрано:{" "}
          <strong className="font-bold">
            {selected} / {MAX_COUNTRIES}
          </strong>
        </span>
      </div>

      <ul className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
        {countries.map((c) => {
          const amount = ballot[c.id] ?? 0;
          const disableAdd = !votingOpen || used >= TOTAL_VOTES;
          return (
            <li
              key={c.id}
              className={`glass animate-rise flex flex-col overflow-hidden rounded-2xl transition-all ${
                amount > 0 ? "ring-2 ring-primary" : ""
              }`}
            >
              {c.photo_url && (
                <div className="aspect-[4/3] w-full bg-muted">
                  <img
                    src={c.photo_url}
                    alt={c.name}
                    className="size-full object-cover"
                    loading="lazy"
                  />
                </div>
              )}
              <div className="flex flex-1 flex-col justify-between gap-3 p-3 sm:p-4">
                <div className="flex items-start gap-2">
                  {c.flag_image_url ? (
                    <img
                      src={c.flag_image_url}
                      alt=""
                      className="mt-0.5 h-5 w-7 shrink-0 rounded-sm border border-border object-cover"
                    />
                  ) : (
                    <span className="shrink-0 text-xl leading-none">{c.flag || "🏳️"}</span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{c.name}</p>
                    {(c.artist || c.song_title) && (
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {c.artist}
                        {c.artist && c.song_title ? " — " : ""}
                        {c.song_title}
                        {c.duration ? ` · ${c.duration}` : ""}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                  <button
                    type="button"
                    disabled={amount === 0 || !votingOpen}
                    onClick={() => change(c.id, -1)}
                    className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-background transition-colors hover:bg-secondary disabled:opacity-40"
                  >
                    <Minus className="size-4" />
                  </button>
                  <span
                    className={`text-sm font-bold ${
                      amount > 0 ? "text-primary" : "text-muted-foreground"
                    }`}
                  >
                    {amount}
                  </span>
                  <button
                    type="button"
                    disabled={disableAdd}
                    onClick={() => change(c.id, 1)}
                    className={`inline-flex size-8 items-center justify-center rounded-lg transition-colors disabled:opacity-40 ${
                      amount > 0
                        ? "bg-primary text-primary-foreground hover:bg-primary/90"
                        : "border border-border bg-background hover:bg-secondary"
                    }`}
                  >
                    <Plus className="size-4" />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {error && <p className="mt-4 text-sm text-destructive">{error}</p>}
      {message && <p className="mt-4 text-sm font-medium text-primary">{message}</p>}

      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button
          type="button"
          disabled={!canSubmit || busy}
          onClick={() => void submit()}
          className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-45"
        >
          {busy ? "Сохранение…" : hasVoted ? "Обновить голоса" : "Отправить голоса"}
        </button>
        {!canSubmit && votingOpen && (
          <p className="text-xs text-muted-foreground">
            Распределите все 5 баллов ровно между 3 странами.
          </p>
        )}
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import { Lock, Minus, Plus } from "lucide-react";
import { supabase, type AppSettings, type Country } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";

const TOTAL_VOTES = 5;
const MAX_COUNTRIES = 3;

export function TelevotePage() {
  const { user } = useAuth();
  const [countries, setCountries] = useState<Country[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [ballot, setBallot] = useState<Record<string, number>>({});
  const [hasVoted, setHasVoted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      const [cRes, sRes] = await Promise.all([
        supabase.from("countries").select("*").order("position"),
        supabase.from("settings").select("*").eq("id", true).maybeSingle(),
      ]);
      if (!active) return;
      const loadedSettings = (sRes.data as AppSettings | null) ?? null;
      const currentStage = loadedSettings?.stage ?? "semi";
      const vRes = await supabase
        .from("tv_votes")
        .select("country_id, amount")
        .eq("user_id", user.id)
        .eq("stage", currentStage);
      if (!active) return;

      const allCountries = (cRes.data as Country[]) ?? [];
      setCountries(
        currentStage === "final"
          ? allCountries.filter((c) => c.in_final !== false)
          : allCountries,
      );
      setSettings(loadedSettings);
      const saved = (vRes.data ?? []) as { country_id: string; amount: number }[];
      setHasVoted(saved.length > 0);
      setBallot(Object.fromEntries(saved.map((v) => [v.country_id, v.amount])));
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [user]);

  const used = useMemo(() => Object.values(ballot).reduce((s, n) => s + n, 0), [ballot]);
  const selected = useMemo(() => Object.values(ballot).filter((n) => n > 0).length, [ballot]);
  const votingOpen = settings?.voting_open !== false;
  const stageLabel = settings?.stage === "final" ? "Финал" : "Полуфинал";
  const canSubmit = used === TOTAL_VOTES && selected === MAX_COUNTRIES && votingOpen;

  function change(id: string, delta: number) {
    setMessage(null);
    setError(null);
    setBallot((prev) => {
      const next = { ...prev };
      const current = next[id] ?? 0;
      const value = current + delta;
      if (value <= 0) {
        delete next[id];
        return next;
      }
      const others = Object.entries(next).filter(([k]) => k !== id);
      if (current === 0 && others.length >= MAX_COUNTRIES) return prev;
      const totalOthers = others.reduce((s, [, n]) => s + n, 0);
      if (totalOthers + value > TOTAL_VOTES) return prev;
      next[id] = value;
      return next;
    });
  }

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const payload = Object.entries(ballot).map(([countryId, amount]) => ({ countryId, amount }));
    const { error: rpcErr } = await supabase.rpc("submit_tv_votes", { p_votes: payload });
    setBusy(false);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setHasVoted(true);
    setMessage("Ваши голоса телеголосования сохранены!");

    // Уведомляем админа в Telegram (в фоне)
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (token) {
      void fetch("/api/notify-vote", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ type: "tv" }),
      }).catch(() => {});
    }
  }

  if (loading) {
    return <div className="mx-auto max-w-3xl px-4 py-12 text-sm text-muted-foreground">Загрузка…</div>;
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl">Телеголосование</h1>
        <span className="rounded-full bg-primary/15 px-3 py-1 text-xs font-bold text-primary">
          {stageLabel}
        </span>
      </div>
      <p className="mt-2 max-w-xl text-sm text-muted-foreground">
        У вас 5 баллов. Распределите их ровно между 3 разными странами — итоговый банк телеголосования делится по странам (50 баллов от каждой страны).
      </p>

      {!votingOpen && (
        <div className="mt-6 flex items-center gap-3 rounded-2xl border border-border bg-muted p-4 text-sm text-muted-foreground">
          <Lock className="size-4 shrink-0" />
          <span>Телеголосование сейчас закрыто организатором.</span>
        </div>
      )}

      <div className="glass sticky top-18 z-10 mt-6 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-2xl px-4 py-3 text-sm">
        <span>
          Баллов использовано:{" "}
          <strong className="font-bold text-primary">
            {used} / {TOTAL_VOTES}
          </strong>
        </span>
        <span>
          Стран выбрано:{" "}
          <strong className="font-bold">
            {selected} / {MAX_COUNTRIES}
          </strong>
        </span>
      </div>

      <ul className="mt-6 grid gap-4 sm:grid-cols-2">
        {countries.map((c) => {
          const amount = ballot[c.id] ?? 0;
          const disableAdd = !votingOpen || used >= TOTAL_VOTES;
          return (
            <li
              key={c.id}
              className={`glass animate-rise overflow-hidden rounded-2xl transition-all ${
                amount > 0 ? "ring-2 ring-primary" : ""
              }`}
            >
              {c.photo_url && (
                <div className="aspect-[4/3] w-full bg-muted">
                  <img
                    src={c.photo_url}
                    alt={c.name}
                    className="size-full object-cover"
                    loading="lazy"
                  />
                </div>
              )}
              <div className="flex items-center gap-3 p-4">
                {c.flag_image_url ? (
                  <img
                    src={c.flag_image_url}
                    alt=""
                    className="h-6 w-9 shrink-0 rounded-sm border border-border object-cover"
                  />
                ) : (
                  <span className="text-2xl">{c.flag || "🏳️"}</span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{c.name}</p>
                  {(c.artist || c.song_title) && (
                    <p className="truncate text-xs text-muted-foreground">
                      {c.artist}
                      {c.artist && c.song_title ? " — " : ""}
                      {c.song_title}
                      {c.duration ? ` · ${c.duration}` : ""}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={amount === 0 || !votingOpen}
                    onClick={() => change(c.id, -1)}
                    className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-background transition-colors hover:bg-secondary disabled:opacity-40"
                  >
                    <Minus className="size-4" />
                  </button>
                  <span
                    className={`w-5 text-center text-sm font-bold ${
                      amount > 0 ? "text-primary" : "text-muted-foreground"
                    }`}
                  >
                    {amount}
                  </span>
                  <button
                    type="button"
                    disabled={disableAdd}
                    onClick={() => change(c.id, 1)}
                    className={`inline-flex size-8 items-center justify-center rounded-lg transition-colors disabled:opacity-40 ${
                      amount > 0
                        ? "bg-primary text-primary-foreground hover:bg-primary/90"
                        : "border border-border bg-background hover:bg-secondary"
                    }`}
                  >
                    <Plus className="size-4" />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {error && <p className="mt-4 text-sm text-destructive">{error}</p>}
      {message && <p className="mt-4 text-sm font-medium text-primary">{message}</p>}

      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button
          type="button"
          disabled={!canSubmit || busy}
          onClick={() => void submit()}
          className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-45"
        >
          {busy ? "Сохранение…" : hasVoted ? "Обновить голоса" : "Отправить голоса"}
        </button>
        {!canSubmit && votingOpen && (
          <p className="text-xs text-muted-foreground">
            Распределите все 5 баллов ровно между 3 странами.
          </p>
        )}
      </div>
    </div>
  );
}
