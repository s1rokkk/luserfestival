-- ============================================================================
-- LUSERFESTIVAL: Полная настройка нового проекта Supabase (1 клик)
-- Откройте Supabase -> SQL Editor -> New Query, вставьте весь файл и нажмите Run.
-- ============================================================================

-- 1. Профили пользователей Telegram (админ строго @s1rok_k)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  telegram_id bigint UNIQUE,
  username text NOT NULL UNIQUE,
  first_name text,
  photo_url text,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  country_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Страны-участницы
CREATE TABLE IF NOT EXISTS public.countries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  flag text,
  flag_image_url text,
  photo_url text,
  song_title text,
  artist text,
  duration text,
  position integer NOT NULL DEFAULT 0,
  manual_televote integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_country_id_fkey;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_country_id_fkey
  FOREIGN KEY (country_id) REFERENCES public.countries(id) ON DELETE SET NULL;

-- 3. Белый список жюри (можно добавлять @username заранее, до входа на сайт)
CREATE TABLE IF NOT EXISTS public.jury_whitelist (
  username text PRIMARY KEY,
  country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.normalize_jury_whitelist_username()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.username := lower(regexp_replace(trim(NEW.username), '^@+', ''));
  IF NEW.username = '' THEN
    RAISE EXCEPTION 'Укажите корректный @username';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_jury_whitelist ON public.jury_whitelist;
CREATE TRIGGER trg_normalize_jury_whitelist
  BEFORE INSERT OR UPDATE ON public.jury_whitelist
  FOR EACH ROW EXECUTE FUNCTION public.normalize_jury_whitelist_username();

-- 4. Глобальные настройки (рубильники ТВ и жюри, показ результатов и победителя)
CREATE TABLE IF NOT EXISTS public.settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  voting_open boolean NOT NULL DEFAULT true,
  jury_voting_open boolean NOT NULL DEFAULT true,
  show_results boolean NOT NULL DEFAULT false,
  winners_visible boolean NOT NULL DEFAULT false,
  winners_title text NOT NULL DEFAULT 'Победитель Luserfestival',
  winners_subtitle text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- 5. Голоса телеголосования (5 баллов на ровно 3 страны от зрителя — доступно всем, включая жюри добровольно)
CREATE TABLE IF NOT EXISTS public.tv_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  country_id uuid NOT NULL REFERENCES public.countries(id) ON DELETE CASCADE,
  amount integer NOT NULL CHECK (amount >= 1 AND amount <= 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, country_id)
);

-- 6. Голоса жюри (шкала 1, 2, 4, 6, 7, 8, 10, 12 = 50 баллов — только для белого списка жюри)
CREATE TABLE IF NOT EXISTS public.jury_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  country_id uuid NOT NULL REFERENCES public.countries(id) ON DELETE CASCADE,
  points integer NOT NULL CHECK (points IN (1, 2, 4, 6, 7, 8, 10, 12)),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, country_id),
  UNIQUE (user_id, points)
);

-- 7. Права на таблицы и включение Row Level Security (RLS)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.countries TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.jury_whitelist TO authenticated;
GRANT SELECT, UPDATE ON public.settings TO authenticated;
GRANT SELECT, DELETE ON public.tv_votes TO authenticated;
GRANT SELECT, DELETE ON public.jury_votes TO authenticated;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jury_whitelist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tv_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jury_votes ENABLE ROW LEVEL SECURITY;

-- 8. Функции проверки прав: администратор (ТОЛЬКО @s1rok_k) и член жюри
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
      AND lower(username) = 's1rok_k'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_jury_member()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND (
        (p.role = 'admin' AND lower(p.username) = 's1rok_k')
        OR EXISTS (
          SELECT 1
          FROM public.jury_whitelist jw
          WHERE lower(jw.username) = lower(p.username)
        )
      )
  );
$$;

-- Триггер: автоматически выдавать роль admin только s1rok_k
CREATE OR REPLACE FUNCTION public.enforce_admin_username()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.username := lower(regexp_replace(trim(NEW.username), '^@+', ''));
  IF NEW.username = 's1rok_k' THEN
    NEW.role := 'admin';
  ELSE
    NEW.role := 'user';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_admin_username ON public.profiles;
CREATE TRIGGER trg_enforce_admin_username
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_admin_username();

-- 9. RLS-политики доступа
DROP POLICY IF EXISTS "profiles_read" ON public.profiles;
CREATE POLICY "profiles_read" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "profiles_admin_update" ON public.profiles;
CREATE POLICY "profiles_admin_update" ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "profiles_admin_delete" ON public.profiles;
CREATE POLICY "profiles_admin_delete" ON public.profiles
  FOR DELETE TO authenticated
  USING (public.is_admin() AND id <> auth.uid());

DROP POLICY IF EXISTS "countries_read" ON public.countries;
CREATE POLICY "countries_read" ON public.countries
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "countries_admin_write" ON public.countries;
CREATE POLICY "countries_admin_write" ON public.countries
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "jury_whitelist_read" ON public.jury_whitelist;
CREATE POLICY "jury_whitelist_read" ON public.jury_whitelist
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR lower(username) = (SELECT lower(p.username) FROM public.profiles p WHERE p.id = auth.uid())
  );

DROP POLICY IF EXISTS "jury_whitelist_admin_write" ON public.jury_whitelist;
CREATE POLICY "jury_whitelist_admin_write" ON public.jury_whitelist
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "settings_read" ON public.settings;
CREATE POLICY "settings_read" ON public.settings
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "settings_admin_update" ON public.settings;
CREATE POLICY "settings_admin_update" ON public.settings
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "tv_votes_read" ON public.tv_votes;
CREATE POLICY "tv_votes_read" ON public.tv_votes
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "tv_votes_admin_delete" ON public.tv_votes;
CREATE POLICY "tv_votes_admin_delete" ON public.tv_votes
  FOR DELETE TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "jury_votes_read" ON public.jury_votes;
CREATE POLICY "jury_votes_read" ON public.jury_votes
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "jury_votes_admin_delete" ON public.jury_votes;
CREATE POLICY "jury_votes_admin_delete" ON public.jury_votes
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- 10. Серверная RPC-функция: отправка голосов телеголосования (5 баллов на ровно 3 страны)
CREATE OR REPLACE FUNCTION public.submit_tv_votes(p_votes jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_open boolean;
  v_count int;
  v_total int;
  v_valid_countries int;
  v_item jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Необходимо войти через Telegram';
  END IF;

  SELECT voting_open INTO v_open FROM public.settings WHERE id = true;
  IF NOT COALESCE(v_open, false) THEN
    RAISE EXCEPTION 'Телеголосование сейчас закрыто';
  END IF;

  IF p_votes IS NULL OR jsonb_typeof(p_votes) <> 'array' THEN
    RAISE EXCEPTION 'Некорректный формат голосов';
  END IF;

  SELECT count(DISTINCT (elem->>'countryId')::uuid),
         COALESCE(sum((elem->>'amount')::int), 0)
    INTO v_count, v_total
  FROM jsonb_array_elements(p_votes) AS elem
  WHERE (elem->>'amount')::int > 0;

  IF v_count <> 3 OR jsonb_array_length(p_votes) <> 3 THEN
    RAISE EXCEPTION 'Выберите ровно 3 разные страны';
  END IF;

  IF v_total <> 5 THEN
    RAISE EXCEPTION 'Необходимо распределить ровно 5 баллов';
  END IF;

  SELECT count(*) INTO v_valid_countries
  FROM public.countries
  WHERE id IN (
    SELECT (elem->>'countryId')::uuid FROM jsonb_array_elements(p_votes) AS elem
  );

  IF v_valid_countries <> 3 THEN
    RAISE EXCEPTION 'Одна из выбранных стран не найдена';
  END IF;

  DELETE FROM public.tv_votes WHERE user_id = v_uid;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_votes) LOOP
    INSERT INTO public.tv_votes(user_id, country_id, amount)
    VALUES (v_uid, (v_item->>'countryId')::uuid, (v_item->>'amount')::int);
  END LOOP;
END;
$$;

-- 11. Серверная RPC-функция: отправка голосов жюри (12, 10, 8, 7, 6, 4, 2, 1) — только из белого списка
CREATE OR REPLACE FUNCTION public.submit_jury_votes(p_votes jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_open boolean;
  v_own_country uuid;
  v_distinct_countries int;
  v_valid_countries int;
  v_points_arr int[];
  v_item jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Необходимо войти через Telegram';
  END IF;

  IF NOT public.is_jury_member() THEN
    RAISE EXCEPTION 'У вас нет доступа к голосованию жюри. Вы можете проголосовать в телеголосовании.';
  END IF;

  SELECT jury_voting_open INTO v_open FROM public.settings WHERE id = true;
  IF NOT COALESCE(v_open, false) THEN
    RAISE EXCEPTION 'Голосование жюри сейчас закрыто организатором';
  END IF;

  IF p_votes IS NULL OR jsonb_typeof(p_votes) <> 'array' OR jsonb_array_length(p_votes) <> 8 THEN
    RAISE EXCEPTION 'Необходимо распределить все 8 оценок: 12, 10, 8, 7, 6, 4, 2, 1';
  END IF;

  SELECT array_agg((elem->>'points')::int ORDER BY (elem->>'points')::int)
    INTO v_points_arr
  FROM jsonb_array_elements(p_votes) AS elem;

  IF v_points_arr <> ARRAY[1, 2, 4, 6, 7, 8, 10, 12] THEN
    RAISE EXCEPTION 'Шкала жюри должна быть строго 1, 2, 4, 6, 7, 8, 10, 12';
  END IF;

  SELECT count(DISTINCT (elem->>'countryId')::uuid)
    INTO v_distinct_countries
  FROM jsonb_array_elements(p_votes) AS elem;

  IF v_distinct_countries <> 8 THEN
    RAISE EXCEPTION 'Нельзя выставить баллы одной и той же стране дважды';
  END IF;

  SELECT COALESCE(jw.country_id, p.country_id)
    INTO v_own_country
  FROM public.profiles p
  LEFT JOIN public.jury_whitelist jw ON lower(jw.username) = lower(p.username)
  WHERE p.id = v_uid;

  IF v_own_country IS NOT NULL AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_votes) AS elem
    WHERE (elem->>'countryId')::uuid = v_own_country
  ) THEN
    RAISE EXCEPTION 'Нельзя голосовать за свою страну';
  END IF;

  SELECT count(*) INTO v_valid_countries
  FROM public.countries
  WHERE id IN (
    SELECT (elem->>'countryId')::uuid FROM jsonb_array_elements(p_votes) AS elem
  );

  IF v_valid_countries <> 8 THEN
    RAISE EXCEPTION 'Выбрана несуществующая страна';
  END IF;

  DELETE FROM public.jury_votes WHERE user_id = v_uid;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_votes) LOOP
    INSERT INTO public.jury_votes(user_id, country_id, points)
    VALUES (v_uid, (v_item->>'countryId')::uuid, (v_item->>'points')::int);
  END LOOP;
END;
$$;

-- 12. Список проголосовавших членов жюри (без раскрытия оценок обычным юзерам)
CREATE OR REPLACE FUNCTION public.get_jury_voters()
RETURNS TABLE (
  user_id uuid,
  username text,
  country_name text,
  country_flag text,
  submitted_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id AS user_id,
    p.username,
    c.name AS country_name,
    c.flag AS country_flag,
    count(j.id) AS submitted_count
  FROM public.profiles p
  JOIN public.jury_votes j ON j.user_id = p.id
  LEFT JOIN public.jury_whitelist jw ON lower(jw.username) = lower(p.username)
  LEFT JOIN public.countries c ON c.id = COALESCE(jw.country_id, p.country_id)
  GROUP BY p.id, p.username, c.name, c.flag
  ORDER BY p.created_at;
$$;

-- 13. Сводка результатов (доступна админу всегда, остальным — только если show_results = true)
CREATE OR REPLACE FUNCTION public.get_results_summary()
RETURNS TABLE (
  country_id uuid,
  tv_raw bigint,
  tv_voters bigint,
  jury_points bigint,
  total_participants bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_show boolean;
  v_participants bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Необходимо войти через Telegram';
  END IF;

  SELECT show_results INTO v_show FROM public.settings WHERE id = true;
  IF NOT public.is_admin() AND NOT COALESCE(v_show, false) THEN
    RAISE EXCEPTION 'Результаты пока скрыты организатором';
  END IF;

  SELECT count(DISTINCT uid) INTO v_participants
  FROM (
    SELECT user_id AS uid FROM public.tv_votes
    UNION
    SELECT user_id AS uid FROM public.jury_votes
  ) u;

  RETURN QUERY
  SELECT
    c.id AS country_id,
    COALESCE((SELECT sum(tv.amount) FROM public.tv_votes tv WHERE tv.country_id = c.id), 0) AS tv_raw,
    COALESCE((SELECT count(DISTINCT tv.user_id) FROM public.tv_votes tv WHERE tv.country_id = c.id), 0) AS tv_voters,
    COALESCE((SELECT sum(jv.points) FROM public.jury_votes jv WHERE jv.country_id = c.id), 0) AS jury_points,
    COALESCE(v_participants, 0) AS total_participants
  FROM public.countries c
  ORDER BY c.position, c.name;
END;
$$;

-- 14. Сводка для вкладки «Победитель» (если winners_visible = true)
CREATE OR REPLACE FUNCTION public.get_winner_summary()
RETURNS TABLE (
  country_id uuid,
  tv_raw bigint,
  tv_voters bigint,
  jury_points bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_visible boolean;
BEGIN
  SELECT winners_visible INTO v_visible FROM public.settings WHERE id = true;
  IF NOT COALESCE(v_visible, false) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    c.id AS country_id,
    COALESCE((SELECT sum(tv.amount) FROM public.tv_votes tv WHERE tv.country_id = c.id), 0) AS tv_raw,
    COALESCE((SELECT count(DISTINCT tv.user_id) FROM public.tv_votes tv WHERE tv.country_id = c.id), 0) AS tv_voters,
    COALESCE((SELECT sum(jv.points) FROM public.jury_votes jv WHERE jv.country_id = c.id), 0) AS jury_points
  FROM public.countries c
  ORDER BY c.position, c.name;
END;
$$;

-- 15. Права на вызов RPC
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_jury_member() TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_tv_votes(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_jury_votes(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_jury_voters() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_results_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_winner_summary() TO authenticated;

-- 16. Стартовый список стран из Luserfestival Grand Final (можно менять и удалять в Админке)
INSERT INTO public.countries (name, flag, position) VALUES
  ('Georgia', '🇬🇪', 1),
  ('Belarus', '🇧🇾', 2),
  ('Montenegro', '🇲🇪', 3),
  ('Portugal', '🇵🇹', 4),
  ('Russia', '🇷🇺', 5),
  ('Ukraine', '🇺🇦', 6),
  ('Guadeloupe', '🇬🇵', 7),
  ('Norway', '🇳🇴', 8),
  ('United States', '🇺🇸', 9),
  ('Kotostan', '🐾', 10),
  ('Czechia', '🇨🇿', 11),
  ('Sweden', '🇸🇪', 12),
  ('Serbia', '🇷🇸', 13),
  ('Switzerland', '🇨🇭', 14),
  ('Poland', '🇵🇱', 15),
  ('Suriname', '🇸🇷', 16),
  ('Latvia', '🇱🇻', 17)
ON CONFLICT (name) DO NOTHING;
