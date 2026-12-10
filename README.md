# Luserfestival — Сайт голосования (Vercel + Supabase + вход через Telegram-бота)

Вход работает **напрямую через ссылку/кнопку от бота `@luserfestival_bot`** — без окна ввода телефона `oauth.telegram.org` и без системных кодов подтверждения.

## Как это работает
1. Участник нажимает на сайте кнопку **«Получить ссылку в @luserfestival_bot»** и нажимает **Start** в Telegram.
2. Бот присылает в ответ кнопку **«Войти на Luserfestival»** с криптографически подписанной ссылкой (действует 15 минут).
3. При переходе по ссылке сайт автоматически определяет `@username` и `telegram_id` пользователя и создаёт сессию.

## Быстрый запуск
1. В **Supabase → SQL Editor** выполни файл **`supabase_init.sql`** (если уже выполнял его в новом проекте — повторно не нужно).
2. Залей файлы из папки `luserfestival-site` в свой репозиторий на GitHub — Vercel пересоберёт проект.
3. Проверь в **Vercel → Settings → Environment Variables** 4 переменные:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `TELEGRAM_BOT_TOKEN`
4. Открой сайт — он автоматически настроит webhook для `@luserfestival_bot` (или нажми на экране входа ссылку «Проверить / подключить автоответ бота»).
