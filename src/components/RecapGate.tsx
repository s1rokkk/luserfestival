import { useEffect, useRef, useState } from "react";
import { FastForward, Lock, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { supabase, type AppSettings } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayer }) => void;
            onStateChange?: (event: { data: number; target: YTPlayer }) => void;
          };
        },
      ) => YTPlayer;
      PlayerState: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

type YTPlayer = {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlaybackRate: () => number;
  setPlaybackRate: (rate: number) => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  destroy: () => void;
};

export function extractYouTubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  // Если вставили сразу 11-символьный ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/|youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/,
    /[?&]v=([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = trimmed.match(re);
    if (m?.[1]) return m[1];
  }
  return null;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(tag);
    }
  });

  return ytApiPromise;
}

export function RecapGate({
  mode,
  children,
}: {
  mode: "tv" | "jury";
  children: React.ReactNode;
}) {
  const { user, isAdmin } = useAuth();
  const [checking, setChecking] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [stageLabel, setStageLabel] = useState<"Полуфинала" | "Финала">("Полуфинала");

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [saving, setSaving] = useState(false);

  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const maxWatchedRef = useRef<number>(0);
  const completedRef = useRef<boolean>(false);

  useEffect(() => {
    let active = true;

    async function checkRequirement() {
      setChecking(true);
      setUnlocked(false);
      completedRef.current = false;
      maxWatchedRef.current = 0;

      if (!user) {
        setChecking(false);
        return;
      }

      const { data: stData } = await supabase
        .from("settings")
        .select(
          "stage, semi_recap_url, final_recap_url, recap_semi_tv, recap_semi_jury, recap_final_tv, recap_final_jury",
        )
        .eq("id", true)
        .maybeSingle();

      if (!active) return;

      const st = stData as Partial<AppSettings> | null;
      const stage = st?.stage === "final" ? "final" : "semi";
      setStageLabel(stage === "final" ? "Финала" : "Полуфинала");

      const required =
        stage === "semi"
          ? mode === "tv"
            ? st?.recap_semi_tv !== false
            : st?.recap_semi_jury === true
          : mode === "tv"
            ? st?.recap_final_tv !== false
            : st?.recap_final_jury !== false;

      const rawUrl = stage === "final" ? st?.final_recap_url : st?.semi_recap_url;
      const vid = required ? extractYouTubeId(rawUrl) : null;

      if (!vid) {
        setVideoId(null);
        setUnlocked(true);
        setChecking(false);
        return;
      }

      setVideoId(vid);

      const { data: viewRow } = await supabase
        .from("recap_views")
        .select("video_id")
        .eq("user_id", user.id)
        .eq("video_id", vid)
        .maybeSingle();

      if (!active) return;

      if (viewRow) {
        setUnlocked(true);
      }
      setChecking(false);
    }

    void checkRequirement();
    return () => {
      active = false;
    };
  }, [user, mode]);

  async function markCompleted(vid: string) {
    if (completedRef.current || !user) return;
    completedRef.current = true;
    setSaving(true);
    await supabase
      .from("recap_views")
      .upsert(
        {
          user_id: user.id,
          video_id: vid,
          watched_at: new Date().toISOString(),
        },
        { onConflict: "user_id,video_id" },
      );
    setSaving(false);
    setUnlocked(true);
  }

  useEffect(() => {
    if (checking || unlocked || !videoId) return;

    let cancelled = false;
    let watchdogId: number | null = null;

    async function mountPlayer() {
      await loadYouTubeApi();
      if (cancelled || !playerHostRef.current || !window.YT?.Player) return;

      const container = document.createElement("div");
      container.className = "size-full";
      playerHostRef.current.innerHTML = "";
      playerHostRef.current.appendChild(container);

      const player = new window.YT.Player(container, {
        videoId: videoId!,
        playerVars: {
          controls: 0,
          disablekb: 1,
          rel: 0,
          modestbranding: 1,
          fs: 0,
          iv_load_policy: 3,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            const dur = e.target.getDuration();
            if (dur > 0) setDuration(dur);
          },
          onStateChange: (e) => {
            if (cancelled || !window.YT) return;
            const st = e.data;
            setIsPlaying(st === window.YT.PlayerState.PLAYING);

            if (st === window.YT.PlayerState.ENDED) {
              const dur = e.target.getDuration();
              // Защита: засчитываем только если реально досмотрел, а не прыгнул в конец
              if (dur <= 0 || maxWatchedRef.current >= dur - 2.5) {
                void markCompleted(videoId!);
              } else {
                e.target.seekTo(maxWatchedRef.current, true);
                e.target.playVideo();
              }
            }
          },
        },
      });

      playerRef.current = player;

      watchdogId = window.setInterval(() => {
        if (cancelled || !playerRef.current) return;
        try {
          const cur = playerRef.current.getCurrentTime();
          const dur = playerRef.current.getDuration();
          if (dur > 0) setDuration(dur);

          // Запрещаем ускорение видео выше 1x
          if (playerRef.current.getPlaybackRate() > 1) {
            playerRef.current.setPlaybackRate(1);
          }

          // Запрещаем перемотку вперёд
          if (cur > maxWatchedRef.current + 1.5) {
            playerRef.current.seekTo(maxWatchedRef.current, true);
            return;
          }

          if (cur > maxWatchedRef.current) {
            maxWatchedRef.current = cur;
          }
          setCurrentTime(cur);

          // Запасной триггер окончания на последних 0.8 сек
          if (dur > 5 && maxWatchedRef.current >= dur - 0.8) {
            void markCompleted(videoId!);
          }
        } catch {
          // Игнорируем, пока плеер инициализируется
        }
      }, 400);
    }

    void mountPlayer();

    return () => {
      cancelled = true;
      if (watchdogId !== null) window.clearInterval(watchdogId);
      try {
        playerRef.current?.destroy();
      } catch {
        // ignore
      }
      playerRef.current = null;
    };
  }, [checking, unlocked, videoId]);

  if (checking) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 text-center text-sm text-muted-foreground">
        Проверка просмотра рекапа…
      </div>
    );
  }

  if (unlocked) {
    return <>{children}</>;
  }

  function togglePlay() {
    if (!playerRef.current) return;
    if (isPlaying) playerRef.current.pauseVideo();
    else playerRef.current.playVideo();
  }

  function toggleMute() {
    if (!playerRef.current) return;
    if (isMuted) {
      playerRef.current.unMute();
      setIsMuted(false);
    } else {
      playerRef.current.mute();
      setIsMuted(true);
    }
  }

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-10">
      <div className="glass space-y-4 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 text-xs font-bold text-primary">
              <Lock className="size-3.5" />
              Обязательный просмотр рекапа {stageLabel}
            </div>
            <h1 className="mt-2 text-xl font-bold sm:text-2xl">
              Посмотрите рекап до конца, чтобы открыть голосование
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              Перемотка и ускорение отключены. После просмотра до конца отметка сохранится в вашем
              аккаунте, и при следующем входе смотреть заново не придётся.
            </p>
          </div>

          {/* Кнопка пропуска ТОЛЬКО для администратора */}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setUnlocked(true)}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3.5 text-xs font-bold text-primary hover:bg-primary/20"
            >
              <FastForward className="size-3.5" />
              Пропустить (админ)
            </button>
          )}
        </div>

        {/* Контейнер YouTube 16:9 с защитным слоем от кликов/перемотки */}
        <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black shadow-lg">
          <div ref={playerHostRef} className="size-full" />
          {/* Прозрачный щит поверх iframe: клик только Play/Pause, перемотать нельзя */}
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? "Пауза" : "Воспроизвести"}
            className="absolute inset-0 z-10 flex items-center justify-center bg-transparent focus:outline-none"
          >
            {!isPlaying && (
              <span className="flex size-16 items-center justify-center rounded-full bg-primary/90 text-primary-foreground shadow-2xl transition-transform hover:scale-105">
                <Play className="ml-1 size-7 fill-current" />
              </span>
            )}
          </button>
        </div>

        {/* Панель управления без перемотки */}
        <div className="space-y-2">
          <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
            <div
              style={{ width: `${progressPct}%` }}
              className="h-full rounded-full bg-primary transition-all duration-300"
            />
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={togglePlay}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 font-medium text-foreground hover:bg-secondary"
              >
                {isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                {isPlaying ? "Пауза" : "Смотреть"}
              </button>
              <button
                type="button"
                onClick={toggleMute}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-foreground hover:bg-secondary"
                title={isMuted ? "Включить звук" : "Выключить звук"}
              >
                {isMuted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
              </button>
            </div>
            <span className="font-mono font-medium tabular-nums">
              {saving
                ? "Сохраняем просмотр…"
                : `${formatTime(currentTime)} / ${duration > 0 ? formatTime(duration) : "--:--"}`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
