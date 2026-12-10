import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import {
  isSupabaseConfigured,
  supabase,
  type JuryWhitelistEntry,
  type UserProfile,
} from "@/lib/supabase";

type AuthContextValue = {
  loading: boolean;
  user: User | null;
  profile: UserProfile | null;
  username: string | null;
  isAdmin: boolean;
  isJury: boolean;
  juryCountryId: string | null;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue>({
  loading: true,
  user: null,
  profile: null,
  username: null,
  isAdmin: false,
  isJury: false,
  juryCountryId: null,
  refreshProfile: async () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [whitelistEntry, setWhitelistEntry] = useState<JuryWhitelistEntry | null>(null);

  async function loadProfile(u: User | null) {
    if (!u || !isSupabaseConfigured) {
      setUser(null);
      setProfile(null);
      setWhitelistEntry(null);
      setLoading(false);
      return;
    }
    setUser(u);
    const { data } = await supabase.from("profiles").select("*").eq("id", u.id).maybeSingle();
    const prof = (data as UserProfile | null) ?? null;
    setProfile(prof);

    const uname = (prof?.username ?? (u.user_metadata?.username as string | undefined) ?? "")
      .trim()
      .replace(/^@+/, "")
      .toLowerCase();

    if (uname) {
      const { data: jw } = await supabase
        .from("jury_whitelist")
        .select("*")
        .eq("username", uname)
        .maybeSingle();
      setWhitelistEntry((jw as JuryWhitelistEntry | null) ?? null);
    } else {
      setWhitelistEntry(null);
    }

    setLoading(false);
  }

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      void loadProfile(data.session?.user ?? null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      void loadProfile(session?.user ?? null);
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  async function refreshProfile() {
    const { data } = await supabase.auth.getUser();
    await loadProfile(data.user ?? null);
  }

  async function signOut() {
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
    setWhitelistEntry(null);
  }

  const username =
    profile?.username ?? (user?.user_metadata?.username as string | undefined) ?? null;
  const isAdmin =
    Boolean(profile?.role === "admin") && (username ?? "").toLowerCase() === "s1rok_k";
  const isJury = isAdmin || Boolean(whitelistEntry);
  const juryCountryId = whitelistEntry?.country_id ?? profile?.country_id ?? null;

  return (
    <AuthContext.Provider
      value={{
        loading,
        user,
        profile,
        username,
        isAdmin,
        isJury,
        juryCountryId,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
