import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) as string | undefined;

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : createClient("https://placeholder.supabase.co", "placeholder-key", {
      auth: { persistSession: false, autoRefreshToken: false },
    });

export type Country = {
  id: string;
  name: string;
  flag: string | null;
  flag_image_url: string | null;
  photo_url: string | null;
  video_url?: string | null;
  song_title: string | null;
  artist: string | null;
  duration: string | null;
  position: number;
  manual_televote: number | null;
  in_final?: boolean;
};

export type AppSettings = {
  id: boolean;
  voting_open: boolean;
  jury_voting_open: boolean;
  show_results: boolean;
  show_semi_results?: boolean;
  show_final_results?: boolean;
  stage?: "semi" | "final";
  winners_visible: boolean;
  winners_title: string;
  winners_subtitle: string | null;
  voting_ends_at?: string | null;
  voting_timer_label?: string | null;
  event_starts_at?: string | null;
  event_timer_label?: string | null;
  reminder_at?: string | null;
  reminder_sent_at?: string | null;
  notify_votes?: boolean;
  semi_recap_url?: string | null;
  final_recap_url?: string | null;
  recap_semi_tv?: boolean;
  recap_semi_jury?: boolean;
  recap_final_tv?: boolean;
  recap_final_jury?: boolean;
};

export type BroadcastAnimationMode =
  | "spotlight"
  | "slide-out"
  | "envelope"
  | "cinematic-clip";

export type BroadcastState = {
  id: boolean;
  revealed_ids: string[];
  active_country_id: string | null;
  animation_mode: BroadcastAnimationMode;
  text_case: "upper" | "capitalize";
  bar_height: number;
  show_video: boolean;
  bg_color?: string | null;
  bg_image_url?: string | null;
  qualifiers_quota?: number;
  trigger_nonce: number;
  updated_at?: string;
};

export type ScoreboardStyle =
  | "esc2016"
  | "esc2018"
  | "esc2021"
  | "esc2023"
  | "esc2025";

export type ScoreboardState = {
  id: boolean;
  stage: "semi" | "final";
  phase: "idle" | "jury_1_10" | "jury_12" | "televote" | "done";
  jury_index: number;
  televote_revealed_count: number;
  style: ScoreboardStyle;
  text_case: "upper" | "capitalize";
  bar_height: number;
  show_video: boolean;
  bg_color?: string | null;
  bg_image_url?: string | null;
  qualifiers_quota?: number;
  trigger_nonce: number;
  updated_at?: string;
};

export type UserProfile = {
  id: string;
  telegram_id: number | null;
  username: string;
  first_name: string | null;
  photo_url: string | null;
  role: "admin" | "user";
  country_id: string | null;
  created_at: string;
};

export type JuryWhitelistEntry = {
  username: string;
  country_id: string | null;
  created_at: string;
};
