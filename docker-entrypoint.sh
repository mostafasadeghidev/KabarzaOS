#!/bin/sh
# رازها را اگر داده نشده باشند، بارِ اول خودمان می‌سازیم و در والیوم
# نگه می‌داریم.
#
# ⚠️ چرا اینجا و نه در compose: SESSION_SECRET باید هم **تصادفی** باشد و هم
# **بینِ راه‌اندازی‌ها ثابت**. پیش‌فرضِ ثابت در compose یعنی کلیدِ امضای
# نشست قابلِ حدس است (جعلِ نشست)؛ و ساختنش در هر بوت یعنی همه هر بار
# بیرون می‌افتند. فایلِ روی والیوم هر دو شرط را با هم دارد.
#
# ⚠️ متغیرِ محیطی همیشه اولویت دارد: اگر کاربر خودش ست کرده، دست نمی‌زنیم.
set -e

DIR="${SECRET_DIR:-/app/data}"
mkdir -p "$DIR"

random_hex() {
  # ۶۴ نویسهٔ هگز. بدونِ وابستگی به openssl که در ایمیجِ slim نیست.
  LC_ALL=C tr -dc 'a-f0-9' < /dev/urandom | head -c 64
}

ensure_secret() {
  name="$1"; file="$DIR/$2"
  eval "current=\${$name:-}"
  # کوتاه‌تر از ۳۲ هم یعنی «نداریم» — همان آستانه‌ای که خودِ اپ می‌سنجد.
  if [ -z "$current" ] || [ "${#current}" -lt 32 ]; then
    if [ ! -s "$file" ]; then
      random_hex > "$file"
      chmod 600 "$file"
      echo "[secrets] $name ساخته شد → $file"
    fi
    export "$name=$(cat "$file")"
  fi
}

ensure_secret SESSION_SECRET session_secret
ensure_secret CRON_SECRET   cron_secret
# کلیدِ مهروموم‌کردنِ رازهای پشتیبان‌گیری (رمزِ فایل و رمزهای مقصدها) — src/server/backup/config.ts
ensure_secret BACKUP_KEY    backup_key
# کلیدِ رازهای ذخیره‌شده در دیتابیس (رمزِ SMTP، کلیدِ AI، رمزِ حساب‌ها، …) — src/server/ai/secret-box.ts.
# ⚠️ جدا از SESSION_SECRET: عوض‌کردنِ رازِ نشست دیگر رازهای ذخیره‌شده را از کار نمی‌اندازد.
# مُهرهای قدیم (از SESSION_SECRET) همچنان خوانده می‌شوند.
ensure_secret DATA_KEY      data_key
# رمزِ نقشِ کم‌اختیارِ دیتابیس (src/server/db-role.ts) — فقط وقتی به کار می‌رود که DB_APP_USER تنظیم باشد.
ensure_secret DB_APP_PASSWORD db_app_password

# ── رازِ زمان‌بند برای کانتینرِ cron ────────────────────────────────────
# ⚠️ cron فقط همین یک فایل را می‌بیند (والیومِ جدای cron_secret)، نه کلِ app_data با
# SESSION_SECRET و DATA_KEY. هر بار نوشته می‌شود تا با رازِ مؤثرِ اپ (env یا فایل) یکی بماند.
# ⚠️ شکستش اپ را نمی‌خواباند (set -e): بدترین حالت، cron از CRON_SECRET ِ env می‌خواند.
CRON_DIR="${CRON_SECRET_DIR:-/app/cron}"
if [ -d "$CRON_DIR" ] && [ -w "$CRON_DIR" ]; then
  (umask 077 && printf '%s' "$CRON_SECRET" > "$CRON_DIR/cron_secret.tmp" && mv -f "$CRON_DIR/cron_secret.tmp" "$CRON_DIR/cron_secret")     || echo "[secrets] ⚠️ نوشتنِ رازِ زمان‌بند در $CRON_DIR نشد"
fi

# ── رمزِ دیتابیسِ داخلی ────────────────────────────────────────────────
# ⚠️ بی DB_PASSWORD، کانتینرِ db رمز را خودش ساخته (نصبِ تازه: تصادفی؛ دیتابیسِ موجود:
# همان پیش‌فرضِ قدیم) و در والیومِ db_secret گذاشته است. DATABASE_URL ِ compose با
# پیش‌فرضِ قدیم ساخته شده، پس فقط وقتی به دیتابیسِ داخلی اشاره دارد بازنویسی می‌شود.
DB_SECRET_FILE="${DB_SECRET_FILE:-/app/dbsecret/db_password}"
if [ -z "${DB_PASSWORD:-}" ] && [ -s "$DB_SECRET_FILE" ] && [ -r "$DB_SECRET_FILE" ]; then
  case "${DATABASE_URL:-}" in
    postgres://kabarza:*@kabarzaos-db:5432/kabarza)
      export DATABASE_URL="postgres://kabarza:$(cat "$DB_SECRET_FILE")@kabarzaos-db:5432/kabarza" ;;
  esac
fi

exec "$@"
