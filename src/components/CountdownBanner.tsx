import { useEffect, useState } from "react";
import { CalendarClock, Clock } from "lucide-react";
import { supabase, type AppSettings } from "@/lib/supabase";

function formatRemaining(targetIso: string, nowMs: number): { text: string; expired: boolean } {
  const diff = new Date(targetIso).getTime() - nowMs;
  if (Number.isNaN(diff)) return { text: "", expired: true };
  if (diff <= 0) return { text: "00:00:00", expired: true };

  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  const pad = (n: number) => String(n).padStart(2, "0");
  const timePart = `${pad(hours)}ч ${pad(mins)}м ${pad(secs)}с`;
  return {
    text: days > 0 ? `${days}д ${timePart}` : timePart,
    expired: false,
  };
}

export function CountdownBanner() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let active = true;

    async function fetchSettings() {
      const { data } = await supabase
        .from("settings")
        .select(
          "voting_ends_at, voting_timer_label, event_starts_at, event_timer_label, stage",
        )
        .eq("id", true)
        .maybeSingle();
      if (active && data) {
        setSettings(data as AppSettings);
      }
    }

    void fetchSettings();
    const refreshId = window.setInterval(() => void fetchSettings(), 60_000);
    const tickId = window.setInterval(() => setNowMs(Date.now()), 1_000);

    return () => {
      active = false;
      window.clearInterval(refreshId);
      window.clearInterval(tickId);
    };
  }, []);

  const hasVotingTimer = Boolean(settings?.voting_ends_at);
  const hasEventTimer = Boolean(settings?.event_starts_at);

  if (!hasVotingTimer && !hasEventTimer) return null;

  const voting = settings?.voting_ends_at
    ? formatRemaining(settings.voting_ends_at, nowMs)
    : null;
  const event = settings?.event_starts_at
    ? formatRemaining(settings.event_starts_at, nowMs)
    : null;

  const defaultEventLabel =
    settings?.stage === "final" ? "До начала Финала" : "До начала Полуфинала";

  return (
    <div className="border-b border-border/60 bg-background/70 backdrop-blur-md">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-3 px-4 py-2.5">
        {voting && (
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3.5 py-1 text-xs">
            <Clock className="size-3.5 shrink-0 text-primary" />
            <span className="text-muted-foreground">
              {settings?.voting_timer_label?.trim() || "До закрытия голосования"}:
            </span>
            <strong className="font-mono font-bold text-primary">
              {voting.expired ? "Время вышло" : voting.text}
            </strong>
          </div>
        )}

        {event && (
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary/70 px-3.5 py-1 text-xs">
            <CalendarClock className="size-3.5 shrink-0 text-foreground" />
            <span className="text-muted-foreground">
              {settings?.event_timer_label?.trim() || defaultEventLabel}:
            </span>
            <strong className="font-mono font-bold text-foreground">
              {event.expired ? "Началось!" : event.text}
            </strong>
          </div>
        )}
      </div>
    </div>
  );
}
