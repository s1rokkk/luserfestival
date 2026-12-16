import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { LogOut, Moon, Sun } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { LuserfestivalLogo, TelegramIcon } from "@/components/Icons";

const THEME_KEY = "luserfestival-theme";

export function SiteHeader() {
  const { user, username, isAdmin, isJury, signOut } = useAuth();
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      window.localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {}
  }

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `text-sm transition-colors ${
      isActive ? "font-bold text-foreground" : "text-muted-foreground hover:text-foreground"
    }`;

  return (
    <header className="glass sticky top-0 z-20 rounded-none border-x-0 border-t-0">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3.5">
        <Link to="/" className="shrink-0">
          <LuserfestivalLogo />
        </Link>

        {user ? (
          <nav className="flex flex-1 flex-wrap items-center gap-4">
            <NavLink to="/" end className={navClass}>
              Главная
            </NavLink>
            <NavLink to="/countries" className={navClass}>
              Страны
            </NavLink>
            <NavLink to="/televote" className={navClass}>
              Телеголосование
            </NavLink>
            {isJury && (
              <NavLink to="/jury" className={navClass}>
                Жюри
              </NavLink>
            )}
            <NavLink to="/results" className={navClass}>
              Результаты
            </NavLink>
            <NavLink to="/winners" className={navClass}>
              Победитель
            </NavLink>
            <NavLink to="/profile" className={navClass}>
              Профиль
            </NavLink>
            {isAdmin && (
              <NavLink
                to="/admin"
                className={({ isActive }) =>
                  `text-sm transition-colors ${
                    isActive ? "font-bold text-primary" : "text-primary/80 hover:text-primary"
                  }`
                }
              >
                Админка
              </NavLink>
            )}
          </nav>
        ) : (
          <div className="flex-1" />
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Переключить тему"
            className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>

          {user && (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#229ED9]/12 px-3 py-1 text-xs font-medium text-[#229ED9]">
                <TelegramIcon className="size-3.5" />@{username}
              </span>
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium transition-colors hover:bg-secondary"
              >
                <LogOut className="size-3.5" />
                <span className="hidden sm:inline">Выйти</span>
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
