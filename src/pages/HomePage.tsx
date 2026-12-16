import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Flag, Newspaper, Plus, Trash2, Trophy, Vote } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";

interface NewsPost {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  created_at: string;
}

interface SeasonWinner {
  id: string;
  season_name: string;
  country_name: string;
  flag: string | null;
  artist: string | null;
  song_title: string | null;
  photo_url: string | null;
  points: number | null;
  created_at: string;
}

export function HomePage() {
  const { isAdmin } = useAuth();
  const [news, setNews] = useState<NewsPost[]>([]);
  const [winners, setWinners] = useState<SeasonWinner[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Форма добавления новости (для админа)
  const [newsTitle, setNewsTitle] = useState("");
  const [newsBody, setNewsBody] = useState("");
  const [newsImg, setNewsImg] = useState("");

  // Форма добавления победителя сезона (для админа)
  const [wSeason, setWSeason] = useState("");
  const [wCountry, setWCountry] = useState("");
  const [wFlag, setWFlag] = useState("");
  const [wArtist, setWArtist] = useState("");
  const [wSong, setWSong] = useState("");
  const [wPhoto, setWPhoto] = useState("");
  const [wPoints, setWPoints] = useState("");

  async function loadAll() {
    setError(null);
    const [nRes, wRes] = await Promise.all([
      supabase.from("news_posts").select("*").order("created_at", { ascending: false }),
      supabase.from("season_winners").select("*").order("created_at", { ascending: false }),
    ]);
    if (nRes.error) {
      setError(`Ошибка загрузки новостей: ${nRes.error.message}`);
    } else if (nRes.data) {
      setNews(nRes.data as NewsPost[]);
    }

    if (wRes.error) {
      setError((prev) =>
        prev
          ? `${prev} · Ошибка загрузки победителей: ${wRes.error.message}`
          : `Ошибка загрузки победителей: ${wRes.error.message}`,
      );
    } else if (wRes.data) {
      setWinners(wRes.data as SeasonWinner[]);
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function addNews(e: React.FormEvent) {
    e.preventDefault();
    if (!newsTitle.trim() || !newsBody.trim()) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.from("news_posts").insert({
      title: newsTitle.trim(),
      body: newsBody.trim(),
      image_url: newsImg.trim() || null,
    });
    setBusy(false);
    if (err) {
      setError(`Не удалось добавить новость: ${err.message}`);
      return;
    }
    setNewsTitle("");
    setNewsBody("");
    setNewsImg("");
    await loadAll();
  }

  async function deleteNews(id: string) {
    if (!confirm("Удалить эту новость?")) return;
    setError(null);
    const { error: err } = await supabase.from("news_posts").delete().eq("id", id);
    if (err) {
      setError(`Не удалось удалить новость: ${err.message}`);
      return;
    }
    await loadAll();
  }

  async function addWinner(e: React.FormEvent) {
    e.preventDefault();
    if (!wSeason.trim() || !wCountry.trim()) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.from("season_winners").insert({
      season_name: wSeason.trim(),
      country_name: wCountry.trim(),
      flag: wFlag.trim() || null,
      artist: wArtist.trim() || null,
      song_title: wSong.trim() || null,
      photo_url: wPhoto.trim() || null,
      points: wPoints.trim() ? Number(wPoints) || null : null,
    });
    setBusy(false);
    if (err) {
      setError(`Не удалось добавить победителя: ${err.message}`);
      return;
    }
    setWSeason("");
    setWCountry("");
    setWFlag("");
    setWArtist("");
    setWSong("");
    setWPhoto("");
    setWPoints("");
    await loadAll();
  }

  async function deleteWinner(id: string) {
    if (!confirm("Удалить этого победителя?")) return;
    setError(null);
    const { error: err } = await supabase.from("season_winners").delete().eq("id", id);
    if (err) {
      setError(`Не удалось удалить победителя: ${err.message}`);
      return;
    }
    await loadAll();
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-12 px-4 py-10 pb-20">
      {error && (
        <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      {/* Приветственный блок и быстрые разделы */}
      <section className="glass rounded-3xl p-6 sm:p-8">
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Luserfestival</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Официальный портал конкурса: новости, список участвующих стран по полуфиналам, голосование зрителей и жюри, а также зал славы победителей.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/televote"
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground hover:bg-primary/90"
          >
            <Vote className="size-4" />
            Телеголосование
          </Link>
          <Link
            to="/countries"
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-border bg-background px-5 text-sm font-bold hover:bg-secondary"
          >
            <Flag className="size-4" />
            Участвующие страны
          </Link>
          <Link
            to="/jury"
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-border bg-background px-5 text-sm font-medium hover:bg-secondary"
          >
            Жюри
          </Link>
          <Link
            to="/results"
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-border bg-background px-5 text-sm font-medium hover:bg-secondary"
          >
            Результаты
          </Link>
        </div>
      </section>

      {/* Новостная лента */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Newspaper className="size-5 text-primary" />
          <h2 className="text-2xl font-bold">Новости конкурса</h2>
        </div>

        {isAdmin && (
          <form onSubmit={(e) => void addNews(e)} className="glass space-y-3 rounded-2xl p-4">
            <p className="text-xs font-bold text-primary">Добавить новость (Админ)</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                required
                value={newsTitle}
                onChange={(e) => setNewsTitle(e.target.value)}
                placeholder="Заголовок новости *"
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
              />
              <input
                value={newsImg}
                onChange={(e) => setNewsImg(e.target.value)}
                placeholder="URL картинки (необязательно)"
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>
            <textarea
              required
              rows={3}
              value={newsBody}
              onChange={(e) => setNewsBody(e.target.value)}
              placeholder="Текст новости *"
              className="w-full rounded-lg border border-input bg-background p-3 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50"
            >
              <Plus className="size-3.5" />
              Опубликовать новость
            </button>
          </form>
        )}

        {loading ? (
          <p className="text-sm text-muted-foreground">Загрузка новостей…</p>
        ) : news.length === 0 ? (
          <p className="text-sm text-muted-foreground">Новостей пока нет.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {news.map((item, idx) => (
              <article
                key={item.id}
                style={{ "--stagger": `${Math.min(idx, 8) * 40}ms` } as React.CSSProperties}
                className="glass animate-rise motion-card flex flex-col overflow-hidden rounded-2xl"
              >
                {item.image_url && (
                  <div className="aspect-video w-full bg-muted">
                    <img src={item.image_url} alt={item.title} className="size-full object-cover" loading="lazy" />
                  </div>
                )}
                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-bold leading-snug">{item.title}</h3>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => void deleteNews(item.id)}
                          className="p-1 text-destructive hover:opacity-80"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      )}
                    </div>
                    <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{item.body}</p>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {new Date(item.created_at).toLocaleDateString("ru-RU")}
                  </p>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Победители сезонов */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Trophy className="size-5 text-amber-400" />
          <h2 className="text-2xl font-bold">Победители сезонов</h2>
        </div>

        {isAdmin && (
          <form onSubmit={(e) => void addWinner(e)} className="glass space-y-3 rounded-2xl p-4">
            <p className="text-xs font-bold text-primary">Добавить победителя сезона (Админ)</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                required
                value={wSeason}
                onChange={(e) => setWSeason(e.target.value)}
                placeholder="Сезон (напр. Сезон 1 / 2025) *"
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
              />
              <input
                required
                value={wCountry}
                onChange={(e) => setWCountry(e.target.value)}
                placeholder="Страна *"
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
              />
              <input
                value={wFlag}
                onChange={(e) => setWFlag(e.target.value)}
                placeholder="Флаг (эмодзи, напр. 🇸🇪)"
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
              />
              <input
                value={wArtist}
                onChange={(e) => setWArtist(e.target.value)}
                placeholder="Артист"
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
              />
              <input
                value={wSong}
                onChange={(e) => setWSong(e.target.value)}
                placeholder="Песня"
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
              />
              <input
                type="number"
                value={wPoints}
                onChange={(e) => setWPoints(e.target.value)}
                placeholder="Баллы (необязательно)"
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
              />
              <input
                value={wPhoto}
                onChange={(e) => setWPhoto(e.target.value)}
                placeholder="URL фото (необязательно)"
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm sm:col-span-3"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50"
            >
              <Plus className="size-3.5" />
              Добавить победителя
            </button>
          </form>
        )}

        {!loading && winners.length === 0 ? (
          <p className="text-sm text-muted-foreground">Победители прошлых сезонов пока не добавлены.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {winners.map((w, idx) => (
              <div
                key={w.id}
                style={{ "--stagger": `${Math.min(idx, 8) * 40}ms` } as React.CSSProperties}
                className="glass animate-rise motion-card flex flex-col overflow-hidden rounded-2xl"
              >
                {w.photo_url && (
                  <div className="aspect-[4/3] w-full bg-muted">
                    <img src={w.photo_url} alt={w.country_name} className="size-full object-cover" loading="lazy" />
                  </div>
                )}
                <div className="flex flex-1 flex-col justify-between gap-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-block rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[11px] font-bold text-amber-400">
                        {w.season_name}
                      </span>
                      <h3 className="mt-1.5 text-lg font-bold">
                        {w.flag ? `${w.flag} ` : ""}
                        {w.country_name}
                      </h3>
                      {(w.artist || w.song_title) && (
                        <p className="text-xs text-muted-foreground">
                          {w.artist}
                          {w.artist && w.song_title ? " — " : ""}
                          {w.song_title}
                        </p>
                      )}
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => void deleteWinner(w.id)}
                        className="p-1 text-destructive hover:opacity-80"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                  {w.points !== null && (
                    <p className="text-xs font-bold text-primary">{w.points} баллов</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
