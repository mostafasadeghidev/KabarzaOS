# Deploying KabarzaOS

Three services are involved: the **app** (Next.js), **PostgreSQL 17** and
an **S3-compatible object store** ([Silo](https://silo.pgsty.com/), a
maintained fork of MinIO — see «The bundled file store» below). All three
are defined in `docker-compose.yml`.

These happen automatically — there is no manual step for any of them:

- **Database migrations** run when the app boots. If a migration fails the
  container does not start; that is deliberate.
- **The storage bucket** is created on first use.
- **Secrets** — `SESSION_SECRET`, `CRON_SECRET`, `BACKUP_KEY` and
  `DATA_KEY` are generated on first boot and kept in the `app_data` volume
  (mode 600), so they stay stable across restarts. A fresh install also gets
  a random database password (volume `db_secret`). **No environment
  variable is required**, which is what lets GUI deployment tools work
  without any manual configuration.

---

## Option 1 — one command

```bash
git clone https://github.com/mostafasadeghidev/KabarzaOS.git && cd KabarzaOS
docker compose up -d --build
```

Then open the address. The **setup wizard** creates the owner account; it
asks for the one-time **setup code** from the container log (see
[First user](#first-user)).

Updating is the same command:

```bash
git pull && docker compose up -d --build
```

### Updating with the prebuilt image (recommended on a shared server)

Every merge into `main` is checked (TypeScript and unit tests) and built into an
image by GitHub Actions (`.github/workflows/image.yml`), published as
`ghcr.io/mostafasadeghidev/kabarzaos` with the tags `latest`, the version
(e.g. `2.40.1`) and `sha-<commit>`. Building on the server took 1.1–1.6 GB of
memory and could stop other apps on the same machine; pulling the image does not.

```bash
git pull && docker compose pull app && docker compose up -d
```

- The repository is private, so the server logs in once with a GitHub token
  that has only `read:packages`:
  `echo <token> | docker login ghcr.io -u <github-user> --password-stdin`.
- To run a specific version (for example to roll back), set
  `KABARZA_IMAGE=ghcr.io/mostafasadeghidev/kabarzaos:2.40.0` in `.env` and run
  `docker compose up -d`.
- `docker compose up -d --build` still works and builds the same image locally
  (with the type check) when the registry is not reachable.

`install.sh` wraps this and adds three conveniences: it generates a unique
database password instead of using the built-in default, picks a free host
port if 3000 is taken, and waits until the app reports healthy before
printing the URL.

```bash
bash install.sh                    # asks for the domain
bash install.sh team.example.com   # or pass it directly
```

**TLS:** the app port is published on `127.0.0.1` only (since the
2026-12 hardening; it used to be all interfaces). Put a reverse proxy
(Caddy, nginx) on the same host in front for HTTPS. Only if the app must be
reachable without any proxy, set `BIND=0.0.0.0` — then it is plain HTTP on
the internet, bypassing the proxy. Deployment tools whose proxy runs in
another container (Coolify, Dokploy) reach the app over the Docker network
and do not need the host port at all; on Coolify use
`docker-compose.coolify.yml`, which publishes no port.

**Port:** defaults to 3000. Override with `APP_PORT`.

---

## Option 2 — Coolify

1. **+ New → Application → Docker Compose**, point it at this repository.
   Set **Docker Compose Location** to `/docker-compose.coolify.yml`.
   That file is `docker-compose.yml` without `build`, so the server always
   pulls the ready image from ghcr.io and never builds. Building Next.js
   needs several GB of memory and can take down other services on a small
   server. **Redeploy** pulls the newest image; set
   `KABARZA_IMAGE=ghcr.io/mostafasadeghidev/kabarzaos:<version>` to pin a
   version or roll back.
2. Under **Environment**, set `APP_URL=https://your-domain` — that is all.
   (Without it the app still starts, but logs a warning at boot and links in
   notifications, emails and Telegram point to the wrong address.)
3. Assign the domain **to the `app` service with the container port**:
   `https://your-domain:3000`. TLS is automatic. The compose file publishes
   **no host port** — Coolify's proxy (Traefik) reaches the container over
   the `coolify` Docker network. A domain without `:3000` would send the
   proxy to port 80 of the container, where nothing listens.
4. Leave `TRUSTED_PROXY_HOPS` unset (= `1`, Traefik alone). If Cloudflare
   (orange cloud) sits in front of Coolify, set `TRUSTED_PROXY_HOPS=2` —
   see «Proxies and the visitor's address» below.
5. Open it → setup wizard.

**Manual setup:** copy `.env.example` to `.env` next to `docker-compose.yml`
and edit it. The app reads both `.env` and `.env.prod` (the file
`install.sh` writes); if both exist, `.env.prod` wins. Run
`docker compose up -d` after every change — a restart alone does not
reload the file.

**Do not set secrets by hand.** `SESSION_SECRET`, `CRON_SECRET`,
`BACKUP_KEY` and `DATA_KEY` are generated by the container and stored in
the `app_data` volume. The database and object store have no published
ports.

Any variable you do set takes precedence over the generated one.

⚠️ **Do not delete the `app_data` volume.** It holds two different kinds of
secret:

- `SESSION_SECRET` signs session cookies. Changing it signs everyone out —
  nothing else, **once stored secrets have been resealed** (below).
- `DATA_KEY` encrypts the secrets stored in the database (SMTP password,
  Turnstile key, users' AI keys, service-account passwords, mailbox and
  cloud credentials, bot tokens…). **Losing it means every stored secret has
  to be entered again.** Backups carry it (see «Backups»).

⚠️ Until you run the one-time reseal (`node scripts/kbz-backup.mjs reseal`,
see «Security hardening 2026-12»), secrets saved before that version are
still sealed with the key derived from `SESSION_SECRET` (or `AI_KEY_SECRET`)
— so changing `SESSION_SECRET` before the reseal *does* make them
unreadable. Earlier versions of this document said «no data is lost» — that
was wrong for stored secrets.

The `cron` service is part of the compose file and ticks every five
minutes on its own. If you deploy from the Dockerfile instead, add a
scheduled task:

```bash
curl -fsS -H "x-cron-secret: $CRON_SECRET" http://localhost:3000/api/cron/tick
```

Without the tick, reminders, meeting notifications, abandoned-timer
alerts, the daily digest and automatic cleanup never run. Its health is
visible under Settings → System (last tick, plus a staleness warning).

---

## Environment variables

Everything required is generated. This table is for manual setups.

| Variable | Required | Notes |
|---|---|---|
| `SETUP_CODE` | — | One-time code the setup wizard and restore-before-setup ask for. Empty = generated, printed in the log and kept in `app_data/setup_code` |
| `APP_URL` | recommended | Public address; used in notification, invitation and password-reset links |
| `SESSION_SECRET` | — | Generated on first boot, kept in `app_data`. Signs sessions only |
| `DATA_KEY` | — | Generated on first boot, kept in `app_data`. Encrypts secrets stored in the database (format `v2:<keyId>:…`). Never change it by hand — stored secrets would need re-entering |
| `AI_KEY_SECRET` | — | Legacy. Only *reads* secrets sealed before `DATA_KEY` existed (default: `SESSION_SECRET`) |
| `CRON_SECRET` | — | Same; the app copies it into the `cron_secret` volume, the only thing the `cron` service can see |
| `DB_PASSWORD` | — | Empty = generated: random on a fresh install, the old internal default for a database created before 2026-12 (volume `db_secret`). Changing it after the first boot does not work — Postgres fixes the password at initdb |
| `DB_APP_USER` | — | Opt-in. Name of a limited database role (e.g. `kabarza_app`) the app's queries run as; see «Security hardening 2026-12» |
| `DB_APP_PASSWORD` | — | That role's password; generated in `app_data` when empty |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | — | Internal defaults; the store has no published port |
| `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` | — | The bundled MinIO's login; empty = the `S3_*` keys |
| `APP_PORT` | — | Host port, default `3000` |
| `BIND` | — | `docker-compose.yml` only. Bind address, default `127.0.0.1`; `0.0.0.0` only without a proxy. The Coolify file publishes no port |
| `DATABASE_URL` | — | Only outside compose; built automatically inside |
| `S3_ENDPOINT` | — | Empty = the bundled MinIO; set it to use an external S3-compatible store |
| `S3_BUCKET` / `S3_REGION` | — | Default `kabarza` / `us-east-1` |
| `APP_TIMEZONE` | — | Default `Asia/Tehran` |
| `DEFAULT_LOCALE` | — | Default `fa` |
| `SMTP_HOST/PORT/USER/PASSWORD/FROM` | — | Without these, email notifications stay silently off |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_BOT_USERNAME` | — | Without these, the Telegram channel is hidden |
| `TRUSTED_PROXY_HOPS` | — | Number of your own proxies in front of the app, default `1`. See below |

### Proxies and the visitor's address (`TRUSTED_PROXY_HOPS`)

Sign-in limits, the activity log and session records need the visitor's
real IP. Each proxy appends the address it received the request from to
`X-Forwarded-For`; the **start** of that header is whatever the visitor sent
and cannot be trusted. So the app counts from the **end**: it takes the
entry `TRUSTED_PROXY_HOPS` places from the end.

| In front of the app | `TRUSTED_PROXY_HOPS` |
|---|---|
| Traefik alone (Coolify), Caddy alone, nginx alone | `1` (default — leave unset) |
| Cloudflare (proxied, orange cloud) → Traefik / Caddy / nginx | `2` |
| Cloudflare → a load balancer → Traefik | `3` |

Too small a number makes every visitor look like your proxy (one user's
failed sign-ins lock out everybody); too large lets a visitor choose their
own address by sending a fake header. Never expose the app port directly
(`BIND=0.0.0.0`) while this is above `0`.

### `APP_URL`

The public address, with `https://` and without a trailing slash, e.g.
`https://team.example.com`. It is used for links in notifications, emails,
password resets and Telegram, the Telegram webhook and the MCP/OAuth
issuer. It is not required to start, but in production the app logs
`[config] ⚠️ APP_URL is not set` (or «not https») at every boot until it
is set.

---

## First user

Open the address and the wizard asks for the **setup code**, name, surname,
email, username and password, then signs you in. After that the route is
closed permanently. For scripted installs see `POST /api/setup` in
[`ACCOUNTS.md`](ACCOUNTS.md) (it uses the `x-setup-secret` header instead of
the setup code).

**The setup code.** While the system has no users, the app generates a
random one-time code the first time the wizard is opened and prints it to
the container log:

```bash
docker compose logs app | grep "setup code"
# [setup] setup code: ABCD-EFGH-JKMN-PQRS-TUVW  (also in /app/data/setup_code)
```

It is also stored in the `app_data` volume as `setup_code`
(`docker compose exec app cat /app/data/setup_code`). In Coolify or
Portainer, read it from the app's log view. The code is printed again after
every restart until it is used, and it is deleted once the owner is created
or a restore completes. Set `SETUP_CODE` in the environment to choose it
yourself (for example in automated deployments). Dashes, spaces and case do
not matter.

Without the code, whoever reached the address first could claim ownership
or replace the database with their own backup; now only someone who can
read the server's log or volume can. In development (`NODE_ENV` other than
`production`) no code is generated and the wizard does not ask for one,
unless you set `SETUP_CODE` or create the file yourself.

---

## Operations

- **Backups:** see «Backups» below — one encrypted file with the database,
  every stored file and the internal secrets, sent to any number of
  destinations.
- **Logs:** `docker compose logs -f app`
- **Health:** `GET /login` must return 200 — that is what the healthcheck
  measures.
- **Database and object store publish no ports**; they are reachable only
  from the compose network. The MinIO console is closed as well, since the
  bucket is created automatically. To reach it temporarily, stop the
  running store first — two MinIO processes must not share one data volume:
  ```bash
  docker compose stop storage
  docker compose run --rm -p 127.0.0.1:9001:9001 storage
  docker compose start storage   # after closing the temporary one
  ```
- **Language and calendar** are per-user; nothing is needed server-side.

## Switching the file store

Files live in an S3-compatible store — the bundled MinIO by default. Any
S3-compatible service (Amazon S3, Cloudflare R2, ArvanCloud, Liara…) can
replace it without code changes.

1. Create a **private** bucket at the new store and note its endpoint,
   access key, secret key, bucket name and region.
2. Back up the database and the `storage_data` volume.
3. In `.env`, copy the current `S3_ACCESS_KEY` / `S3_SECRET_KEY` into
   `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`, so the old MinIO keeps its
   login.
4. Copy the files across (for example with `rclone copy`, then
   `rclone check` until it reports no differences). The old MinIO is only
   read, never changed.
5. Set `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET` and
   `S3_REGION` to the new store and run `docker compose up -d`.
6. Check Settings → System: the private-files card must say «protected»,
   and an existing attachment must open.

To go back, restore the previous `S3_*` values and run
`docker compose up -d` again — the old files are still in MinIO.

## The bundled file store

MinIO stopped maintaining its free edition and removed the `minio/minio`
image from Docker Hub on 11 September 2026, so a fresh install that still
asks for it fails while pulling images. The bundled store is now
`pgsty/silo`, a maintained fork that keeps MinIO's S3 API, its `MINIO_*`
variables, its `mc` client and its on-disk data format. Everything in this
guide that says «MinIO» applies to it unchanged.

The image is pinned to a release tag rather than `latest`, so the file
store is only upgraded on purpose.

**Upgrading an install that still runs `minio/minio`:** no data is moved.

1. Back up the database and the `storage_data` volume.
2. `git pull`, then `docker compose up -d`. Only the `storage` container is
   recreated on the new image, reading the same volume with the same login.
3. Check Settings → System: the private-files card must say «protected»,
   and an existing attachment must open.

Until you upgrade, do not run `docker image prune -a` or
`docker system prune -a` on such a server: the old image is no longer
downloadable, and without it the file store cannot start.

## Company email

KabarzaOS can create, link and close staff mailboxes on your own
[Stalwart](https://stalwart.email) mail server. It talks to Stalwart's
JMAP API with a **restricted API key**, never the admin password.

1. In Stalwart's panel, on the admin account, create an API key:
   - Permissions, mode *Replace*: `authenticate`, `sysAccountGet`,
     `sysAccountQuery`, `sysAccountCreate`, `sysAccountUpdate`,
     `sysAccountPasswordUpdate`, `sysDomainGet`, `sysDomainQuery`.
     Leave out `sysAccountDestroy`: deleting a mailbox stays a manual job.
   - Allowed IPs: the address KabarzaOS connects from (below).
2. Set the variables and redeploy:

   | Setup | `STALWART_URL` | Allowed IPs on the key |
   |---|---|---|
   | Same server, app joined to Stalwart's Docker network | `http://stalwart:8080` | that network's subnet |
   | Separate servers, or not on the network | Stalwart's panel address (`https://…`) | the app server's public IP |

   `STALWART_API_KEY` holds the key. Enter both under **Environment** in
   Coolify; never commit them.
3. Settings → Company email: set the domain, then **Test connection**.

To join Stalwart's network on the same server with Coolify, set
`STALWART_NETWORK` to the name of Stalwart's Docker network (in Coolify,
the Stalwart resource's ID) and redeploy. `docker-compose.coolify.yml`
attaches the app to that network; left empty, it attaches to the
`coolify` network that every Coolify server has, so nothing changes.
Over the public address, Stalwart sees the Docker gateway instead of the
app, so a key limited to the network's subnet is refused.

Every URL is built from `STALWART_URL`, so switching between the two
setups only changes that variable.

The key needs every permission an ordinary user account has, on top of
the eight above: Stalwart refuses to let a key change an account that
holds permissions the key itself lacks.

**Inbox in the app.** Each employee connects their mailbox once with
their email password; the app uses it only to get a separate read-only
app password (read mail, attachments, mark as read) and discards it.
New mailboxes created from the app are connected automatically. Set
"Allowed IPs for reading mailboxes" in Settings → Company email to the
network the app reaches Stalwart from (for example `10.0.4.0/24`), so
those app passwords work from nowhere else. Until it is set, connecting
mailboxes stays off: an app password with no IP limit would also work
over IMAP from the internet.

## Backups

Settings → Backups (owner only). A backup is **one encrypted file**
(`kabarzaos-YYYY-MM-DD-HHMMSS.kbzbak`) holding everything needed to bring
the system back on another server:

- the database (`pg_dump`, custom format),
- every object in the file store,
- the internal secrets (`session_secret`, `cron_secret`, `backup_key`,
  `data_key`) — so nobody is signed out after a move and stored passwords
  and keys still open,
- the server's settings (`APP_URL`, SMTP, Telegram…) for reference.

The file is encrypted with a **backup passphrase** you choose
(AES-256-GCM, key derived with scrypt) before it leaves the server; the
destination only ever sees ciphertext. Keep the passphrase somewhere
outside this server — without it no backup can be opened, and there is no
recovery.

**Schedule:** daily at a chosen hour (system time zone), triggered by the
`cron` service. The last few backups also stay on the server (volume
`backups`) for quick download; downloading one asks for the owner's
password again and is recorded in the activity log.

**Destinations** — any number, each with its own folder; old backups are
pruned per destination (default: 7 daily, 4 weekly, 3 monthly). Only files
named like our backups are ever deleted.

| Type | For | You need |
|---|---|---|
| S3 | Amazon S3, Hetzner Object Storage, ArvanCloud, Liara, Cloudflare R2, Backblaze, Wasabi | endpoint (not for AWS), bucket, access key, secret key |
| SFTP | Hetzner Storage Box (port 23), any server | host, port, user, password |
| WebDAV | Nextcloud, ownCloud | URL, user, app password |
| Google Drive / Dropbox | | the JSON printed by `rclone authorize "drive"` (or `"dropbox"`) run on your own computer |
| rclone (advanced) | OneDrive, pCloud, Mega, Box and the other rclone backends | the output of `rclone config show NAME` from your own computer |

Credentials are stored sealed with `BACKUP_KEY` (generated on first boot in
the `app_data` volume) and are never sent back to the browser. Transfers
use [rclone](https://rclone.org) v1.75.1, pinned and checksum-verified in
the image.

**From the command line:**

```bash
./scripts/backup.sh
```

**Restore — on this server or a new one:**

1. New server: install Docker, `git clone` this repository, put your `.env`
   next to `docker-compose.yml` (at least `APP_URL`).
2. Copy the `.kbzbak` file to the server and run:
   ```bash
   ./scripts/restore.sh /path/to/kabarzaos-YYYY-MM-DD-HHMMSS.kbzbak
   ```
   It stops the app, asks for the backup passphrase, shows what the backup
   contains, waits for `yes`, restores the database, the files and the
   secrets, and starts everything again.
3. Point the domain at the new server. Settings → System must show the
   private-files card as «protected».

**Restore without a terminal (Coolify, Portainer…):** deploy as usual and
open the address. Under the setup form, choose «Restore from a backup
file», enter the setup code from the container log (see
[First user](#first-user)), pick the `.kbzbak` file and enter its
passphrase. The wizard
uploads it in chunks (it works behind proxies with a request-size limit),
shows what the backup contains, and restores after you confirm. The app
then restarts itself — this needs the compose file's
`restart: unless-stopped`; without it, start the app again by hand — and
you sign in with the previous accounts. This option exists only while
the system has no users, the same rule as the setup form; whoever starts
an upload holds it until they finish or leave it idle for ten minutes.

**What a restore does to the database:** the app's schemas are replaced
entirely and the backup is loaded in a single transaction, so a failure
leaves the database as it was. A backup from an older version is fine —
migrations bring it up to date on the next start. A backup from a newer
version than the app is refused; update the app first.

For unattended use, pass the passphrase as `KBZ_PASSPHRASE` and add
`--yes`. To only look inside a backup:
`docker compose run --rm -v "$PWD/file.kbzbak:/b.kbzbak:ro" -v "$PWD/out:/out" app node scripts/kbz-backup.mjs decrypt /b.kbzbak /out` (the contents land in `./out`).

---

## Security hardening 2026-12 — what changed and the server steps

Everything below **works without any manual step**: an existing deployment
updated to this version keeps running. The steps make the hardening
complete; do them in order, each one is optional and reversible unless
noted.

**What changed automatically**

- `docker-compose.coolify.yml` publishes **no host port** for the app (the
  proxy reaches it over the Docker network); `docker-compose.yml` binds it to
  `127.0.0.1` by default.
- The `cron` container is pinned (`curlimages/curl:<version>@sha256:…`) and
  mounts only the new `cron_secret` volume — no longer `app_data` with all
  secrets.
- `postgres` and the Node base image are pinned to exact versions + digests;
  GitHub Actions are pinned to commit SHAs.
- New `DATA_KEY` (in `app_data`) encrypts stored secrets; old seals are still
  read; every secret saved again is sealed with the new key.
- A fresh install without `DB_PASSWORD` gets a random database password. An
  existing database keeps the old internal one (Postgres cannot change it at
  boot).
- Security headers: HSTS, `Permissions-Policy`, a **report-only** CSP, no
  `X-Powered-By`.

**Server steps (Coolify)**

1. **Domain with port.** In the `app` service's domain field, make sure it
   reads `https://your-domain:3000`. (If it already worked through the
   proxy, it already does.) After the redeploy, check that
   `http://<server-ip>:3000` no longer answers from outside.
2. **`APP_URL`.** Make sure `APP_URL=https://your-domain` is set under
   Environment; otherwise the boot log shows a warning.
3. **`TRUSTED_PROXY_HOPS`.** `1` (unset) with Traefik alone; `2` if Cloudflare
   proxies the domain.
4. **Redeploy** and check the logs: `[secrets] DATA_KEY ساخته شد`,
   `[migrate] up to date`, and the `cron` service turning healthy within
   ~10 minutes (Settings → System shows the last tick). If cron stays
   unhealthy, see «Troubleshooting» below.
5. **Take a backup now** (Settings → Backups → Back up now) — it carries the
   new `data_key`. Store the passphrase outside the server.
6. **Reseal stored secrets** — once you are sure you will not roll back to
   an image older than this version (older images cannot read the new
   format; after a rollback the stored SMTP password, AI keys etc. would have
   to be entered again):
   ```bash
   docker compose exec app node scripts/kbz-backup.mjs reseal
   ```
   (Coolify: the app container's terminal, same command without
   `docker compose exec app`.) It prints how many secrets were resealed;
   anything it could not open is left untouched. Run it again after
   restoring an old backup. From then on, changing `SESSION_SECRET` only
   signs everyone out.
7. **Optional — limited database role.** Set `DB_APP_USER=kabarza_app` under
   Environment and redeploy. At boot, after migrations, the app creates the
   role (`LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE`, data-only rights on
   the `public` schema), tests it, and runs its queries as that role; the log
   says `[db-role] app queries run as the limited role "kabarza_app"`.
   Migrations, backup and restore keep using the owner (`DATABASE_URL`). If
   anything fails the log says why and the app simply keeps using the owner
   connection. To undo: remove `DB_APP_USER` and redeploy.
   *Stage 2 (not done yet):* move migrations and backups out of the app
   process so the owner password is no longer in its environment.
8. **Optional — database password of an existing install.** The old
   internal default stays until you change it. Only with a fresh backup at
   hand:
   ```bash
   NEW=$(openssl rand -hex 24)
   docker compose exec db psql -U kabarza -c "ALTER USER kabarza PASSWORD '$NEW'"
   ```
   then set `DB_PASSWORD=$NEW` (Coolify: Environment) and redeploy. If
   `DB_PASSWORD` is already set in your environment, nothing changes.
9. **Object store password.** The bundled store still falls back to a fixed
   internal password when `S3_SECRET_KEY` is empty (it is not reachable from
   outside the compose network). `install.sh` generates one; on Coolify set
   `S3_SECRET_KEY` (and `MINIO_ROOT_PASSWORD` to the **old** value first if
   the store already holds files — see «The bundled file store»).
10. **CSP.** The full policy is report-only for now. Open the app with the
    browser console and look for `Content-Security-Policy-Report-Only`
    violations; when there are none for a while, it can be switched to
    enforcing in `next.config.ts`.

**Same steps without Coolify (`docker-compose.yml`)**: steps 2–8 are the same
with `.env` instead of the panel. Step 1: if you relied on reaching
`http://<server>:3000` directly, either put Caddy/nginx in front (it reaches
`127.0.0.1:3000`) or set `BIND=0.0.0.0`.

**Troubleshooting**

- *cron unhealthy, «403» in the app log:* the `cron_secret` volume could not
  be written (the log shows `نوشتنِ رازِ زمان‌بند … نشد`). Set `CRON_SECRET`
  (32+ chars) in the environment — both services then read it from there.
- *App cannot connect to the database on a fresh install:* check that the
  `db_secret` volume exists and is mounted in both `db` and `app`; or set
  `DB_PASSWORD` explicitly before the first boot.
- *Updating the pinned images:* change the tag and digest of all three
  `FROM` lines in `Dockerfile` (Node), and of `postgres` / `curlimages/curl`
  in **both** compose files (the test `src/app/coolify-compose.test.ts`
  keeps them equal). Get a digest with
  `docker buildx imagetools inspect node:22-bookworm-slim`.
