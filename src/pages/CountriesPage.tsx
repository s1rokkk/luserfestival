import { useEffect, useMemo, useState } from "react";
import { Flag } from "lucide-react";
import { supabase, type AppSettings, type Country } from "@/lib/supabase";

type CountryWithSemi = Country & { semi_final_number?: number | null };
type SettingsWithSemi = AppSettings & {
  semi_finals_count?: number | null;
  qualifiers_per_semi?: number | null;
};

export function CountriesPage() {
  const [countries, setCountries] = useState<CountryWithSemi[]>([]);
  const [settings, setSettings] = useState<SettingsWithSemi | null>(null);
  const [activeTab, setActiveTab] = useState<number>(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const [cRes, sRes] = await Promise.all([
        supabase.from("countries").select("*").order("position"),
        supabase.from("settings").select("*").eq("id", true).maybeSingle(),
      ]);
      if (!active) return;
      setCountries((cRes.data as CountryWithSemi[]) ?? []);
      setSettings((sRes.data as SettingsWithSemi | null) ?? null);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const semiCount = Math.max(1, settings?.semi_finals_count ?? 1);
  const qualifiersPerSemi = Math.max(1, settings?.qualifiers_per_semi ?? 10);

  const directFinalists = useMemo(
    () => countries.filter((c) => (c.semi_final_number ?? 1) === 0),
    [countries],
  );

  const filteredCountries = useMemo(() => {
    if (activeTab === 0) return directFinalists;
    return countries.filter((c) => (c.semi_final_number ?? 1) === activeTab);
  }, [countries, activeTab, directFinalists]);

  if (loading) {
    return <div className="mx-auto max-w-6xl px-4 py-12 text-sm text-muted-foreground">Загрузка…</div>;
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-10 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-bold">
            <Flag className="size-6 text-primary" />
            Участвующие страны ({countries.length})
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Полуфиналов: <strong>{semiCount}</strong> · В финал из каждого полуфинала выходят:{" "}
            <strong>{qualifiersPerSemi}</strong>
          </p>
        </div>
      </div>

      {/* Вкладки полуфиналов (1, 2, 3, 4, ...) */}
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: semiCount }).map((_, idx) => {
          const num = idx + 1;
          const count = countries.filter((c) => (c.semi_final_number ?? 1) === num).length;
          return (
            <button
              key={num}
              type="button"
              onClick={() => setActiveTab(num)}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
                activeTab === num
                  ? "bg-primary text-primary-foreground"
                  : "border border-border bg-background hover:bg-secondary"
              }`}
            >
              Полуфинал {num} ({count})
            </button>
          );
        })}

        {directFinalists.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveTab(0)}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
              activeTab === 0
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-background hover:bg-secondary"
            }`}
          >
            Автофиналисты ({directFinalists.length})
          </button>
        )}
      </div>

      {filteredCountries.length === 0 ? (
        <p className="text-sm text-muted-foreground">В этом разделе пока нет стран.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
          {filteredCountries.map((c, idx) => (
            <li
              key={c.id}
              style={{ "--stagger": `${Math.min(idx, 12) * 35}ms` } as React.CSSProperties}
              className="glass animate-rise motion-card motion-list-item flex flex-col overflow-hidden rounded-2xl"
            >
              {c.photo_url && (
                <div className="aspect-[4/3] w-full bg-muted">
                  <img src={c.photo_url} alt={c.name} className="size-full object-cover" loading="lazy" />
                </div>
              )}
              <div className="flex flex-1 flex-col gap-2 p-3 sm:p-4">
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
                    <p className="truncate text-sm font-bold">{c.name}</p>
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
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
