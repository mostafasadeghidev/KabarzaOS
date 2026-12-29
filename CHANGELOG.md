# Changelog

Versioning follows [SemVer](https://semver.org/).

## [3.34.0] - 2026-12-29

One migration (0093): adds a nullable column to the ledger.

### Added
- **Who bears the transfer fee:** when you pay a member and note a transfer fee, you can choose the member or the company. The account always loses the amount you entered; the choice only changes what the member is still owed. For 100 EUR sent with a 10% fee, 90 EUR arrives: if the member bears the fee, 100 EUR is deducted; if the company bears it, 90 EUR is deducted and 10 EUR stays owed. It also works when one payment is split across projects.
- Members now see the transfer fee percentage next to a payment when the fee was deducted from what they are owed.
- A fee the company bears on a direct payment to a member is counted in the expenses report.

### Changed
- **Payments in a foreign currency such as USD follow the same rule as EUR:** the entered amount is what was sent, and the fee lowers what arrived. Payments in toman are unchanged: the entered amount is what the member received, because the fee was already taken when the money reached that account.
- Entries already saved are not changed; a fee without a choice counts as borne by the member.

### Fixed
- In the expenses report, a fee a member bore on a direct payment no longer reduces the fee of an earlier transfer into the same account.

## [3.33.1] - 2026-12-28

No migration.

### Fixed
- **Member payment with a transfer fee in the same currency:** when the account and the member's contract share a currency, the amount you enter is now what gets deducted from what the member is owed, and the fee only lowers what they received. For example, 300 EUR sent from a EUR account with a 10% fee deducts 300 EUR and shows 270 EUR received. Before, it deducted 333.33 EUR. The same applies when one payment is split across several projects.
- Payments in another currency are unchanged: the entered amount is still what the member received. Entries already saved are not changed.

## [3.33.0] - 2026-12-27

No migration.

### Added
- **Transfer fee between accounts:** the transfer form now takes the fee as a percentage of the amount that left the account and shows what remains after it. For example 1,000 EUR with a 10% fee leaves 900 EUR. You then enter the amount that arrived in the destination currency, or the exchange rate, and the other one is calculated. The arrived amount is what gets booked. This works for any pair of currencies.
- The fee is shown on the outgoing row, in its details and in the activity log. Editing the description of a transfer keeps the fee.
- The AI tool for transfers accepts a fee percentage as well.

### Changed
- **Expense report includes transfer fees:** the transfer itself is still not an expense, but its fee is, under "Transfer fee". A fee that was passed on to a member when paying from the destination account is not counted a second time. Because of that, a later member payment can lower the fee shown for an earlier month.
- Changing one of the accounts in the transfer form clears the arrived amount and the rate.

## [3.32.0] - 2026-12-20

Migration 0092.

### Added
- **"Sent to customer" state for official invoices:** a newly issued invoice is now "Not sent" until you mark it. Until then the client sees it neither in the list nor by direct link, and it can be deleted if it was a mistake. The deleted number goes to the next invoice. Once marked as sent, the client sees it and it can only be cancelled. The app does not send the email itself.
- If a later number has already been issued, an unsent invoice can only be cancelled, so the numbering has no gaps. The client does not see that cancellation either.
- Sending and deleting are recorded in the activity log with number and amount.

### Changed
- **Cancelled invoices are folded away:** cancelled invoices and their cancellation documents are in a collapsed section below the list.
- Invoices issued before this version count as sent, because clients could already see them.

## [3.31.0] - 2026-12-20

Migration 0091.

### Added
- **Official invoices:** "Invoice" on a project can now issue a real, numbered invoice modelled on German invoicing rules (§14 UStG). When issuing you choose the total project price or a list of the work done (with or without a price per item), tick the project expenses to include, pick the document language (German, English or Persian) and see a preview first. Expenses already on an earlier invoice start unticked, and the remaining amount is suggested.
- **Issued invoices are locked:** each one keeps its own copy of the company, client and line data and gets a consecutive number per year (for example `RE-2026-0001`). It cannot be edited or deleted, only cancelled with a separate cancellation invoice that has its own number. Issuing stops with a clear message when a mandatory item is missing.
- **Tax settings in company details:** VAT rate, whether prices include VAT, VAT ID and number prefix, next to the existing tax number and bank details. Small business (§19), reverse charge and "no VAT for another reason" are supported; reverse charge needs both VAT IDs.
- Clients can see the invoices of their own projects but cannot issue them; members see none. The live project statement stays available below the invoices.
- Not included: structured e-invoices (ZUGFeRD / XRechnung).

### Changed
- **Collapsible payments in reports:** on the member and client report pages, each project's payments (and expenses) open and close on their own.
- **"My team" tasks filter lists every current member,** not only people with a task assigned directly. Picking a person also shows the tasks they have through their role.
- Printed pages no longer include the mobile navigation bar.

### Fixed
- **Filters can be cleared again:** a chosen person or role in the "My team" task filter could not be removed.
- **Message badge clears right away:** opening a conversation now removes its unread badge without a page refresh.

## [3.30.0] - 2026-12-19

### Changed
- **One expanded dashboard card at a time:** "Show more" on a card now closes the card that was open before. The card you just opened keeps its place on the screen while the other one shrinks, even when the shrinking card is above it, so the page does not jump. Scrolling during the movement takes over right away.

## [3.29.0] - 2026-12-19

### Changed
- **Work hours are edited in place:** the pencil now turns the row itself into the edit form. Before, the form opened in a panel below the whole list, so in a long list it was off screen and the click looked like it did nothing. The pencil reacts while pressed, the form slides in, and the row is highlighted for a moment after saving. Escape closes the form without saving.
- **"Show more" makes the card taller:** on the dashboards, "Show more" scrolled the list inside a card of fixed height. Now the card itself grows to show the whole list and the cards below move down, the same as "Manual entry" in the hours card. "Show less" returns it to its saved height. Several cards can be open at once.

### Fixed
- **A rejected edit keeps what you typed:** when saving an hours entry failed (for example a missing duration), the fields went back to their old values. They now stay as typed.
- **"Back to my account" is readable in dark mode:** in the "View as user" bar the button had dark text on a dark background.

## [3.28.0] - 2026-12-17

### Added
- **"Your projects" filter for people who see all projects:** staff with project-view access (for example a manager colleague) saw every project in one list, so the projects they are a member of were lost among the rest. The relation tabs ("Your projects", "As client", "Managed offices") are now computed for them too and shown next to "All"; the status tabs work inside the chosen section, so "Your projects + Completed" is two clicks. "All" stays the default and the choice is kept in the address (`?rel=member`).

### Fixed
- **"Your earnings" no longer lists zero-amount projects:** a membership with a zero agreed amount and no payments, unit entries or payment requests (for example a manager on the project) showed as "0 of 0, unpaid". Such projects are now left out.
- **Zero agreement with a payment counts as settled:** the payment status showed "partial" with a remaining of 0 when the agreed amount was 0 but something had been paid. It now shows "settled", on the earnings page, the project finance tab and in reports.

## [3.27.1] - 2026-12-17

### Fixed
- **"My team" no longer lists people who left:** members with the "finance only" or "locked" state were still shown in the members list, the staff count card and the availability matrix, because only deleted accounts were filtered out. They are now left out of those lists. Their past hours still count in the team's hour totals and reports (including general, project-less hours), and their manager can still open their work profile.

## [3.27.0] - 2026-12-17

Telegram bot and AI assistant audit: membership leaks, confirmation gaps, data exposure and resource limits. Migration 0090.

### Security — Telegram groups
- **Departed members are removed from project groups.** Locking, offboarding, deleting or changing a person's offices now removes them from every project Telegram group they no longer have the right to see. Before, only changes to a project's own team did this, and a dismissed member kept reading the team chat. The bot now records every Telegram id it admits (`telegram_group_members`), so removal still works after the person's Telegram link was cleared.
- **People who join without the bot's link are checked.** The bot now receives `chat_member` updates: anyone outside the project team who is added directly by a human admin, or joins through another link, is removed and the project managers get a notification. Other bots and the group creator are not removed, but managers are told. The bot cannot see people who were already in the group before it was connected; the connect message says so.
- **Group link hardening:** the "add bot to group" link expires after 30 minutes, only an active manager of that project (with their linked Telegram) can use it, a group already linked to another project is refused, and project managers are notified when a group is connected.
- **Bot loses admin rights:** the invite link is dropped, project posts to the group stop, the group and the project managers are told why.
- The decline message for a refused join request no longer names the project.

### Security — Telegram account link
- Opening the personal connect link now shows the account name and a masked email with "Yes, connect" / "No" before linking. Before, someone could send their own connect link to a colleague and one tap of Start tied the colleague's Telegram to their account.
- The profile "check connection" button only accepts private chats and has a timeout.
- Unique indexes on a project's Telegram group and on a user's Telegram chat (created only if the data has no duplicates).

### Security — AI assistant
- **Confirmations show everything that will happen.** Multi-action confirmations list every argument of every action (description, assignee, due date, attachments), and published text (comments, descriptions, notes) is shown in full instead of being cut at 300 characters.
- **Activity log:** bot and MCP calls store ids, numbers, dates and short choices only; free text is replaced by its length, so private messages and client-hidden comments no longer sit in the activity log.
- **Review items from video:** the scene frame is attached only when the model names it in `attach`, which is shown in the confirmation; review items with an attachment are hidden from the client by default.
- **Partial edits:** `update_review`, `update_person` and `access_register save_service` change only the fields sent. Before, "change the title" wiped the notes, video link, roles, audience and client visibility of a review; editing a person wiped their role tags, offices, username and private access; editing a service wiped its download link, guide and subscription link.
- At most 8 read tools per step and 24 per request.
- Provider error details are shown only in private chat, not to the whole group.
- When someone replies in a group to another person's photo, voice or video, the group is told that media goes to the asker's AI provider.
- Photo metadata (GPS, device) is removed before an image goes to the AI provider or is attached.
- New system setting "AI assistant in the bot" (on by default). Off: the bot works with buttons and commands only and nothing is sent to an AI provider. The profile AI panel now explains what data is shared with the provider.
- Evening report only lists done tasks of projects the user can still see.
- Double taps on project choice and file buttons no longer run the action twice.
- Stale access-register tool descriptions corrected.

### Fixed — media limits
- The message rate limit is checked before a photo, voice or video is downloaded and processed.
- Video processing runs in a queue: at most two jobs on the server and one per user, with a "queued" message; ffmpeg is limited to two threads and ten minutes.
- Signed Loom URLs are redacted from ffmpeg error logs.
- Media kept in a conversation's memory is capped at 25 MB.

### Fixed — mini app and updates
- Telegram mini-app sign-in data is valid for 10 minutes instead of an hour and can sign in only once; reloading the mini app keeps an existing session of the same user.
- Telegram update de-duplication is stored in the database (`telegram_seen`, 24 hours), so a restart or a second app instance no longer runs the same button twice.

### Fixed — Telegram copies of messages
- Deleting a group message or a whole conversation also deletes its Telegram notifications (Telegram allows this for 48 hours); editing a message updates the Telegram copy.
## [3.26.2] - 2026-12-16

### Fixed
- **"For project: …" note follows the viewer's language:** the automatic project tag on payment notes was always shown in Persian, even in an English, German, Arabic or Kurdish panel. The stored text stays Persian (it is the marker `paymentNote`/`userNoteOf` use to detect the tag), and only the label is translated when shown: ledger, payouts, my money, project money tab, reports, the offboarded view and the live preview in the payment form. Old rows are fixed without any data change; user notes and project names are untouched.

## [3.26.1] - 2026-12-15

### Fixed
- **Stalwart log flood:** internal requests to Stalwart (JMAP calls of the 5-minute mail tick and attachment downloads) now send `X-Forwarded-For`. Without it Stalwart logged an `http.x-forwarded-missing` warning for every request (30 every 5 minutes, ~70k in 8 days). The value is the app's own address towards Stalwart (the local address of a TCP connection to `STALWART_URL`, probed once and cached), i.e. the same IP Stalwart already saw, so app-password "allowed IPs" and Stalwart's IP rate limiting behave exactly as before. Nothing from the browser request reaches this header. If the address cannot be found the header is left out, as before.

## [3.26.0] - 2026-12-03

Full security and correctness audit (seven parallel reviews of the whole codebase) and the fixes for everything it found. Migration 0089. See `docs/DEPLOY.md` → "Security hardening 2026-12" for optional server steps; the release starts without them.

### Security
- **Account takeover:** the MCP `update_my_profile` tool can no longer change the login email. Changing the email in the profile needs the current password, notifies the old address, and refuses another person's company mailbox.
- **Password change revokes everything:** personal MCP tokens, OAuth grants and the Telegram link are revoked on password change/reset/admin reset; tokens and grants issued before `sessions_valid_after` are refused. New "Sign out of all devices" button.
- **Files:** `finance.view` no longer opens every file; finance users see receipts only for accounts in their scope.
- **Project data through side channels:** price, periodic-billing fields, tender caps, hidden site links and the Telegram invite are masked in the service, so MCP and the bot follow the same rules as the page. Uploader names are masked in the files tab. Tender bid amounts and approval need team-money rights.
- **AI assistant in project Telegram groups:** explicit tool allowlist, every task/review/project id checked against the group's project, output shaped for the client view (no private/client-hidden items, masked names, no money or tender caps); confirmation prompts mask names too.
- **SSRF:** full IPv6/IPv4 private-range checks and a connect-time guarded fetch (DNS rebinding) for custom AI URLs; Web Push endpoints limited to known push services.
- **Setup:** one-time setup code for the install wizard and restore-before-install, install lock against two owners, constant-time setup secret.
- **Infrastructure:** the app port is no longer published on all interfaces (Coolify: `expose` only; plain compose: `127.0.0.1`). Separate `DATA_KEY` for stored secrets (versioned seal, old values still open, `reseal` command); Telegram bot token and VAPID private key are now sealed. Optional least-privilege database role (`DB_APP_USER`). Random DB password on new installs. Cron container gets only its own secret; images, pnpm and GitHub Actions pinned. Next.js 16.4.6 and dependency overrides (`pnpm audit`: no known vulnerabilities). HSTS, Permissions-Policy, no `X-Powered-By`, CSP in report-only mode.
- Throttled re-authentication (password change, email change, backup download); login field length caps; 10-character minimum and a larger common-password list for new passwords; `SESSION_SECRET` required in production everywhere; finance CSV export rejects offboarded users; view-as no longer reveals member-to-member messages through notifications.
- Smaller hardening: zip download backpressure, chunked-upload quotas, Origin/JSON checks on Telegram web-app login, brand-icon cache, `APP_URL`-only public origin in production.

### Fixed — money
- A float in exponent form (e.g. `10.10+20.20-30.30`) crashed currency conversion, blocking period close and breaking project pages.
- Payment requests can only be decided once (no re-approving a paid request); payments, salary and unit payouts, ledger create/edit/delete and period close run in transactions with row locks, so double clicks cannot pay twice.
- Period close counts the first day of the period; mixed currencies are converted (client dashboard, delete guard, settlement, my money) instead of summed raw; EUR recompute leaves closed periods alone; rejecting a unit request no longer strands the unit; transfer legs cannot be edited alone; installment amounts follow ledger edits; reports skip deleted projects and cost unit-based members from their work.

### Fixed — work and time
- Past meetings were deleted after 7 days; project meetings are now kept.
- "Today" and "available now" use the user's time zone (else the workspace zone) across dashboards, availability, reports and lists.
- Forms keep their text and attachments when saving fails (comments, task edit, task notes, onboarding).
- Claiming a task is atomic; a non-manager's assignee change no longer sends a false notification; editing a meeting re-arms reminders and notifies invitees; scheduler locks and reminder stamps no longer double-send; deleting a task releases its dependents and dependency cycles are refused; deleting a project removes its meetings, reviews and library installs; one definition of "done"; the daily report reads status changes from the audit log; frozen projects block library installs and QA ticks; several multi-step writes are transactional.

### Fixed — messaging
- Live (SSE) message events reach only thread members; unread counts match; deleted or edited messages update their notifications; the "message management" form has a length cap; new-message recipients are validated on the server; full message text in bot confirmations; MCP `read_thread` no longer marks messages read.

## [3.25.1] - 2026-12-03

### Fixed
- Work hours:
  - "Today", timer dates and week/month totals now follow the same time-zone rule as the rest of the app: the user's own time zone, else the workspace time zone, else UTC (`logZoneFor`). They used to use the server clock (UTC), so in Tehran between 00:00 and 03:30 entries landed on the previous day. MCP `whoami`, `my_hours` and `log_hours` use the user's zone too; the Telegram bot already did.
  - Stopping or confirming a timer checks that the hours can be logged *before* removing the timer, so time is no longer lost when the project was paused or access was removed. A timer is consumed only once, so a simultaneous stop from web and bot no longer logs it twice.
  - Entries are validated: at most 24 hours per entry and per day/project, no future or invalid dates, and non-numeric input no longer slips through as `NaN`. Confirming a parked timer with 0 is refused, and a stop under one minute says nothing was logged.
  - A new entry no longer merges into a locked row (older than the two-week edit window).
  - Editing an entry keeps its current project or unit row even when that target is no longer offered for new entries. Previously it was silently moved to "no project". The edit form also resets when switching rows.
  - A resumed timer gets its "still running" reminder again.
  - The dashboard member-hours chart groups by user, not by name.
- Restoring a deleted task (Undo) is limited to project managers, or the person who deleted it within 24 hours.
- Undoing a project archive now shows a confirmation. The library tab's copy toast names the code group. The dialog body blur is back to 24px.
- i18n: the "Management" role label in the assignee list, and list separators ("،") in the English UI (meeting attendees, member roles, mail and library lists) now follow the viewer's language.

## [3.25.0] - 2026-12-03

### Added
- Toasts with an **Undo** button: task delete (tasks are soft-deleted; new `restoreTask` with the same guards as delete, audit `task.restore`), task status change, project archive/unarchive and library archive/unarchive. Toasts with an action stay 8 seconds.

### Changed
- Toasts say what happened and to which item instead of a bare "Deleted." / "Copied": task, meeting, review, file, account, ledger entry, work entry, unit row, hours, leave, reminder, conversation, QA item, backup destination/version, cloud connection, onboarding item, catalog rows and library installs. Copy toasts name the copied value; passwords are never shown (`CopyText secret`). Copying a task link now confirms with a toast and reports clipboard failures. Long names are trimmed (`shortName`).
- Deleting a unit-entry row now asks for confirmation (it was a one-click hard delete).

## [3.24.2] - 2026-12-03

### Changed
- Modals: stronger blur and a darker backdrop behind dialogs, alert dialogs and sheets (14px blur; darker again in dark mode and on phones, where blur is off). Dialog bodies are now almost opaque, so the page underneath no longer shows through the content.

## [3.24.1] - 2026-12-03

### Fixed
- Periodic billing: the four built-in units (hour, meeting, task, page) are shown in the viewer's language, whatever language they were saved in. An English viewer now sees "10 EUR per hour" and "25 hours" instead of the Persian word. Plurals are used after numbers in English, German, French, Spanish and Portuguese. Custom units and stored data are unchanged.

## [3.24.0] - 2026-12-03

### Added
- Project task list: a column header row (Task · Status · Priority · Assignee · Deadline) above the groups on desktop.
- The deadline cell in the task list is now an inline box like the other columns: it opens the same two-mode calendar ("Deadline only" / "Start & deadline"), saves right away, shows a compact date (current year omitted) and turns red when overdue.

### Fixed
- Clicking inside a calendar popover in a task row no longer opens the task (React events bubble out of portals).

## [3.23.0] - 2026-12-02

### Added
- Tasks can have an optional start date, so the deadline becomes a range. The deadline picker has two modes in one calendar: "Deadline only" (one click) or "Start & deadline" (two clicks). Ranges show as "start – deadline" on task cards, lists, the task dialog and the team/task tables; overdue still counts from the deadline. A start without a deadline, or on/after it, is dropped (`tasks.start_date`, migration 0088). The MCP project read also returns `startDate`.

## [3.22.0] - 2026-12-02

### Changed
- Periodic billing: changing the per-period amount no longer rewrites history. By default the new amount applies from the next period; past periods and the current one keep the old amount (stored in `projects.billing_history`, migration 0087). The contract dialog asks "from when?" and offers "all periods, from the start" to fix a mistake. The contract summary shows an upcoming change ("from 2027-01-01: 250").
- Once a contract has started, "how often" and "start date" can only be changed with "fix a mistake"; changing them rebuilt every past period.

### Fixed
- Periodic billing: the "Turn off" button never ran (the confirm reopened in a loop).
- Extending a fixed-end contract together with a new amount now bills the new amount after the old end.
- Archived/closed projects no longer accrue new periods every month.
- Turning billing back on pre-fills the previous contract instead of starting today (which wiped past periods).
- Saving a contract whose new dates would leave existing work entries outside it is refused.
- "Today" for billing uses the system time zone instead of UTC.
- The contract dialog keeps typed values after a validation error and no longer resets on background refreshes; the project meetings form no longer resets mid-typing.
- Unit suggestions use proper singular words per language ("hour", not "Hours"/"tasks"); clearer English labels for the work log.
- One failing project no longer stops the daily price sync for the rest.

## [3.21.0]

### Added

- **Meetings tab on the project page.** Every meeting linked to the project is listed there, past and upcoming, with its date, subject, attendees and a "with client" or "team" label. The label comes from the attendees: a meeting the project's client was invited to counts as a client meeting. Counts at the top show the total, client meetings, team meetings and upcoming ones. Project managers can create, edit and delete meetings from the tab; the project is filled in for them. Members and clients see only the meetings they attended, and names stay masked as on the Meetings page. No duration is asked for.
- **Periodic billing for a project.** A project can now bill its client per period instead of a single fixed price:
  - A minimum amount per period (monthly, quarterly or yearly), a start date and an optional end date.
  - An optional work unit (hour, meeting, task, page or any name) with a rate. Work entries are logged with a date and quantity, and the amount is quantity × rate unless typed by hand.
  - Each period is billed the larger of the minimum and that period's work.
  - A new "Periods" tab shows each period with its amount, the client payments applied to it (oldest period first), what remains, and any client credit. The client sees it read-only.
  - The project price becomes the total of the periods that have started, so the project list, dashboards, reports and invoice need no change. It is recalculated after every change, when the project page opens, and once a day by the scheduler.
  - It is set up from the Finance tab with "Set up periodic billing", by the owner or a global project or finance manager. Turning it off keeps the price and the work entries.
  - While it is on, the price field in the project form is read-only.

## [3.20.4]

### Fixed

- **A dashboard card with a set height grows when you open a section inside it.** In the "Log hours" card, opening "Manual entry" made the card scroll instead of growing, if you had set the card's height in the dashboard layout. The card now grows to fit its content, and the cards below move down. Closing the section returns the card to your height.

## [3.20.3]

### Fixed

- **Messages that stayed in Persian in other languages are now translated.** Some messages reach the translator through a variable instead of being written inside it, so the translation check never saw them and they showed in Persian in every language. 24 such messages now have translations in all languages, including:
  - "New password saved; you can log in now." on the login page after a password reset.
  - The cloud storage connection errors.
  - The success and error messages for access records, salaries, member accounts, the code library, messages, and settings files.
  - "The maximum allowed price is …" for bids.
- **The translation check now finds these cases itself.** It now also reads messages passed as the last argument of a call, messages chosen by a condition, server-side `getT()` calls, and error maps without a name prefix. A message added the same way later fails the test until it is translated.

## [3.20.2]

### Fixed

- **Dashboard card lists no longer spread their rows apart.** In a dashboard card with a fixed height, a short list (for example two people in "Online now") stretched each row to fill the card, so the names sat far apart. Rows now stay together at the top of the card. The fix is in the shared list component, so it applies to every dashboard card.

## [3.20.1]

### Fixed

- **Task title stays on the right in right-to-left languages.** An English task title in the task window jumped to the left side. The title now follows the page direction and keeps its own letter order. The same fix applies to library card titles and the "parts" line in a project's library tab.
- **Images and videos in tasks and comments can be downloaded.** Images could only be zoomed. The zoom view now has a download button that saves the original file with its name. Videos get a download button in their corner, because the browser's player does not always offer one (Safari and iPhone never do). Other zoom views that show stored files, such as receipts and library images, get the same button.

## [3.20.0]

### Added

- **Separate email switch for the daily hours reminder.** The "You haven't logged today's hours" reminder now has its own entry in the profile's email list, "Hours logging reminder". Each person can turn its email on or off. It used to be in the "Other" category, whose email could not be turned off, and it sent up to two emails for every working day without hours.

### Changed

- **The hours reminder email is off by default.** It is turned off for every current user and for new users, and anyone who wants it can turn it on in their profile. The reminder still appears in the app's notifications and, if enabled, in Telegram. Database migration `0085`.

## [3.19.1]

### Fixed

- **The sidebar and the top bar now match the palette.** With the Ocean, Forest and Violet palettes both had a slight pink cast, so they did not match the rest of the page. They now take the palette's own tint in light and dark mode. The palette's background glow also shows through them a little more. The top bar turns more solid while content scrolls under it.

## [3.19.0]

### Added

- **Interactive guided tours.** About 90 short guides cover every area and role: welcome and search, projects, tasks, hours, team, finance, messages, the code library, settings, and client pages. Each guide highlights one part of the page and blurs the rest. On "click" steps a moving hand shows where to click, and the guide moves on by itself once you do.
  - **Starting a guide.** New users get the welcome guide automatically. Every guide is listed in the user menu under "App guide". The finish card offers the next guide as its main button.
  - **Progress.** Progress is saved per user, so a guide resumes on another page or after the browser is closed. "Later" snoozes it until tomorrow.
  - **Sending guides.** Managers can send a guide to a team member from the members page.
  - **Who sees what.** Guides follow the user's role and the features that are turned on (timesheet, onboarding, company mail, cloud storage).
  - **Getting out of the way.** The guide steps aside while an unrelated dialog or menu is open, then continues from the same step. Optional steps whose element is not on the page are skipped together.
  - **Guides one after another.** When guides run back to back from "Next guide", setup clicks whose result is already on screen are skipped (the page, the open tab, the open dialog). A guide started later from the menu always runs from the beginning.
  - **Language.** The tour card has its own language list, which also works over an open dialog.
  - **Accessibility.** Screen readers announce each step, Tab stays inside the guide, and Enter on a highlighted element does the click.
  - **Loading.** Guide data loads only when a guide starts.
- **Range on a team member's page.** Under "My team", a member's page now has the same week / month / all / custom range picker as the team list, and opens with the range picked there. The "Total working hours" card, the hours column of running projects and "Hours by project" all follow it. They used to always show all time, while the line under the name showed the range.

### Fixed

- The hours on a team member's page now always stay within the manager's offices. A manager with no projects in scope could see hours from outside them in the total.

## [3.18.1]

### Removed

- **"Previous view" on the dashboard.** The link to the old dashboard is gone, and so is the old dashboard itself. The new manager, member and client dashboards are the only ones now.

## [3.18.0]

### Added

- **New dashboards for managers, members and clients.** The overview is now a grid of cards you can rearrange, built around "what is waiting for me" first and numbers second. Each role has its own layout and default.
  - **Manager:** project, finance and team to-do inboxes, with approve, send back, assign and remind right on the row. The `j` and `k` keys move between rows and `a` runs the first action. Also:
    - team today, available and online;
    - clients waiting for a reply, meetings, this week, projects at risk and team capacity;
    - latest activity;
    - money at a glance, receivables, salaries and instalments, subscription renewals;
    - client QA ticks, access alerts, system health;
    - hours charts.
  - **Member:** my work, awaiting review and team reviews, plus:
    - **tasks I can take**, claimed with one click;
    - **waiting for my reply**, for new comments and task notes;
    - **record work entry**, which logs units and requests payment for unit-based work.

    Further cards cover resuming the last timer, log hours, my week, the weekly hours goal, open comments, mentions, leave and schedule, my numbers, open projects and tenders.
  - **Client:** awaiting your approval, plus:
    - **your to-dos**, the tasks the team assigned to you;
    - **comment on a project**, which posts a project comment with files and has a live project search;
    - **project files**, pinned first, with direct download;
    - **next stage**, showing current and next status and days to the deadline.

    The client also gets their projects, statement, project updates, the delivery checklist, upcoming meetings and message the team.
- **Edit the layout on the dashboard itself.** The pencil in the top bar switches to edit mode and the check mark ends it. In edit mode:
  - drag cards to move them;
  - pick a size (¼, ⅓, ½, ¾ or full width);
  - drag the bottom edge to set a fixed height and the top edge to align a card with its neighbours ("same row");
  - hide and show cards from the card list.

  Every card's content adapts to the size you give it: numbers, charts, week bars and forms shrink, and secondary text steps aside before anything scrolls. Long lists show the first rows, then "Show more" turns on scrolling inside the card and jumps to the hidden rows; only one list is open at a time.
- **Layouts, "My note" and the weekly hours goal are saved on your account** (migration `0083`), so they follow you to every device. Anything you arranged before this version moves over automatically the first time you open the dashboard.
- **Tasks and activity open in place.** Task and event links on the dashboard open the task or event window over the dashboard instead of leaving it. "Go to task in project" in the task window jumps to the task itself.
- **Singular and plural in every language.** Translations can now have one form per count (CLDR plural rules, including Arabic two, few and many), so the app shows "1 day" and "2 days" instead of "1 days". About 580 counted strings were updated in English, Arabic, Kurdish, German, Spanish, French and Portuguese.

### Changed

- When an owner views the app as another user, that user's own dashboard layout is shown read-only, and the task and activity windows now open there too, since loading them is read-only.

### Fixed

- **Phone bottom navigation labels** are now translated; they showed Persian in every language.
- Several old translations that were singular for every count, or used "(s)", were corrected.

## [3.17.2]

### Fixed

Found on the installed app on a phone:

- **Task window title broke into a narrow column.** The title sat between the task number and the "Copy link" button, so on a phone it wrapped into three centred lines. The header now has two rows: number, project and Copy link on top, then the full-width, start-aligned title.
- **"Ctrl+V" and "drop here" hints on touch screens.** File boxes on phones now say "Tap to add an image or file" instead of drag-and-drop and keyboard-shortcut hints.
- **Access tables on phones.** The access, cloud-account and mail-account tables scrolled sideways, wrapped service names and cut off account IDs. Each row is now a card on phones.
- **Availability board on phones.** Seven tall day cards were stacked one after another. Phones now show a row of day chips (today by default, with the number of people) and one day at a time. Each person is one line, with the name on one side and the time ranges on the other, also on larger screens.
- **Availability and team week grids on phones.** The pinned name column, holding name, roles and "last seen", took more than half the screen, so only one day showed. On phones it is now narrow (shortened name, "last seen" in the tooltip, roles from tablet width up), so two or three days are visible.

## [3.17.1]

### Fixed

- **Odd corner around the sticky top bar.** The solid page-coloured shadow that filled the gap above the bar did not match the page's gradient background (most visible in dark mode), so a block of colour showed around the bar's corners: on the sidebar side in Persian, on the other side in English. Once the page is scrolled the bar now docks flush to the top edge, with no top border and square top corners, so no gap is left above it and no extra colour is needed. At the top of the page it is still the floating rounded card.

## [3.17.0]

### Added

- **Sticky top bar.** The bar with search and notifications now stays at the top of every page while the content scrolls under it with a soft blur.
  - On phones it slides away when you scroll down and comes back as soon as you scroll up, so the small screen stays free for content. It always shows near the top of the page and while one of its menus is open.
  - The running-timer banner sticks just below the bar so a running timer is always visible. Other banners (connect Telegram, storage warning) scroll away with the page.
  - When an owner is viewing as another user, the bar sits below the yellow banner.
  - The bar is mostly opaque (92%) with a stronger blur, so text under it does not read through, and a solid page-coloured shadow fills the 8 px gap above and beside it, so content no longer shows above the bar while scrolling and the bar keeps its border and rounded corners.

## [3.16.0]

### Added

- **Task list you can manage.** A project's Tasks tab now groups tasks by stage, status, priority or assignee (or not at all), and each group can be collapsed.
  - Status, priority, assignee and deadline can be changed right on the row.
  - Tick several tasks, or a whole group, and a bulk bar changes their status, priority, assignee or deadline in one go.
  - The old sub-tabs per status group are replaced by quick filters: Open (default, hides done tasks), Needs review, Mine and All. Old `?view=` links still work.
  - Every change goes through the same server rules as editing a task, so permissions, frozen projects, "task assigned to you" notifications and the activity log behave exactly as before.
- **Board you can manage.**
  - **Columns:** they follow the chosen grouping. Dragging a card to another column changes that field, and a hint says so.
  - **Height:** each column has a fixed height and scrolls inside, so a long column no longer stretches the page.
  - **Hiding:** columns can be collapsed to a thin strip, and empty columns are hidden by default.
  - **Cards:** cards are compact, with a ⋯ menu for status, priority and assignee, which also replaces dragging on touch screens.
  - The chosen view, grouping and collapsed columns are remembered per project.
- **Project settings split.** The crowded Manage tab is now two tabs:
  - **Team & hours:** member availability, member hours and log details.
  - **Settings:** project code and Telegram group, plus a red-bordered **Danger zone** that holds the data summary, archive, database slimming and delete. Old `?tab=manage` links open Settings.

### Changed

- **Parent and sub-project links** under the project header are now labelled chips with a project icon instead of plain underlined text.

### Fixed

- **Assigning an unassigned or role-based task to a person sent no notification.** The previous assignees were worked out after saving, so the new assignee already counted as one of them and was never treated as new. They are now worked out before saving.

## [3.15.2]

### Fixed

- **Tab content animated only in part.** When a tab's content mixed cards with other blocks, only the cards slid in. On Reports → Members the cards moved but the members table did not; on Expenses the filter box and the tables by vendor, month and ledger row did not. Every block of the new tab now slides in together, still without animating a card twice.
- **Availability board was hard to read.** Seven fixed columns left about 180 px per day, so names, "last seen" and time ranges ran out of their boxes, and ranges like "06:00–18:00" were reordered inside Persian text. Each person now takes two lines: avatar and name, then each time range as its own left-to-right chip. "Last seen" moved to the name's tooltip, and days flow into as many columns as fit (at least 13 rem each).
- **QA checklist form was cramped.** The Apply, Select all and Clear all buttons sat right against the role checkboxes with the same weight. Select all / Clear are now light links above the roles, the roles sit in their own box, and the apply button sits below a divider with a "n roles selected" count. Apply is disabled until a role is picked.
- **Banners under the top bar** (connect Telegram, running timer, storage warning) were full-width strips with a bottom line under the rounded floating top bar. They now share its shape: a rounded card with the same margins and shadow, keeping their own colours.
- **Member dashboard.** "Log hours" and "My week" are now the same width instead of two thirds and one third.
- **Code library layout.** Category chips wrap onto more lines on larger screens instead of showing a scrollbar; on phones they still scroll, without a scrollbar. When categories hold only one or two entries each (for example "Notes & tutorials"), the list is now one continuous grid in category order, with the category named on each card, instead of a full row per category that left most of the page empty. Well-filled categories keep their headings.

## [3.15.1]

### Fixed

Found by testing the installed app on a phone (450 px wide):

- **The message box was hidden under the bottom menu.** In an open conversation the bottom menu covered the whole text box; the conversation now ends above the menu.
- **Tasks on a phone.** The task list was a seven-column table about 710 px wide, so the page scrolled sideways and titles wrapped one word per line. On phones each task is now a card: full title, status, priority and deadline chips, then project and assignee. Wider screens keep the table.
- **Read notifications stayed in the bell.** The bell listed the last 30 notifications, read or not, and a read one only lost its bold, which is hard to see in dark mode. The bell now lists unread notifications only; reading one removes it, and the full history stays on the notifications page.
- **Menus were see-through on phones.** A later style rule overrode the phone rule, so the bell and other dropdowns were semi-transparent and page text showed through. They are solid on phones again.
- **Times jumped after loading, and the Messages page had a React error.** For users without a personal time zone the server rendered times in UTC and the phone in its own zone (07:32 vs 11:02). The page also failed when a message contained Windows line breaks. Both sides now use the app's time zone (UTC if none is set), and line breaks are normalised.
- **Cut-off tabs.** Profile, My team and Finance tabs scrolled sideways with the last tab half visible. They now move extra tabs under "More", like Settings and project pages.
- **Smaller fixes.** The "Ctrl+K" hint is hidden on phones, which have no keyboard shortcut. The project filter on the Hours page no longer shrinks until its placeholder is cut.
- **Reminders arrived after midnight for members abroad.** A member who never picked a time zone used the app's zone (Berlin), so a member in Tehran got the evening "you haven't logged hours today" reminder at 01:30 for the previous day. The app now takes the time zone from the member's device the first time they open it, as most apps do. A zone picked by hand in Profile, including "system default", is never changed (migration 0082).
- **Wide tables on phones.** About 25 list tables now become one card per row on phones, each value labelled with its column header and empty values left out. They include the ledger, member payouts, unit entries, expenses, bank accounts, reports, activity, team projects and tasks, absences, project finance and management, QA library and staff access. Before, they scrolled sideways and squeezed project names one word per line. Week grids (availability and team schedule) keep scrolling sideways, but the member column now stays in place. Desktop keeps the tables.
- **Reports tabs** move extra tabs under "More" on phones instead of a 960 px strip.
- **Settings → Notifications**: the three Telegram test buttons wrap instead of pushing the page 21 px sideways on phones.
- **Phone message box hint.** The message box no longer says "Ctrl+Enter to send" on touch devices; the send button is used there.

## [3.15.0]

### Changed

- **Clearer expense form.** "Period" and "every how many periods" are now one "Repeat" field that reads "every [1] [month]" (3 means every three months); it is hidden for one-time expenses. The vendor is chosen with a single picker: type a new name and pick "create" instead of filling a second "or new vendor" box. The "charge to member" and "member share" boxes now line up.
- **Vendor filter stays one line.** Choosing several vendors in the expenses filter shows "4 vendors" instead of a growing row of chips, and the per-vendor totals moved into the dropdown next to each name, replacing the row of vendor chips under the filters.
- **Payments without a project open their details.** Clicking a row in "Payments without a project" opens its date, person, amount, account, notes, ledger entry and all receipts with previews.

### Fixed

- **Vendor expense counts were wrong.** The "Expenses" column on the Vendors tab counted expenses whose own id matched the vendor id, so every vendor could show the same number (for example 2) even with no expenses. It now counts each vendor's own expenses. The same mistake in Cloud storage made each connection count every access record of every service; it now counts only its own.

## [3.14.1]

### Fixed

- **Payments in another currency showed the wrong amount in member and client reports.** A payment made in toman and settled against a euro contract was listed as the euro figure with the toman label, e.g. "120.00 IRT" instead of "15,658,800 IRT". The payment lines on a member's report page (and the expense lines on a client's report page) now show the amount actually paid in its own currency, with that currency's decimals, and the settled equivalent in the contract currency underneath ("= 120.00 EUR"). Totals were already correct; only the line display was wrong.

## [3.14.0]

### Changed

- **Messages and notifications arrive instantly.** The app used to ask the server every 45 seconds whether anything was new (every few seconds for an open conversation). Now the server tells each open page the moment something changes: a new notification, a new, edited or deleted message, or a conversation read in another tab. The bell, the unread counts in the menu and an open conversation update within a second, without reloading the page. Nothing is sent over this line except "something changed"; the content is still loaded through the usual permission checks, and one member's notifications never signal another member. If the connection drops (a proxy, a new deployment), the page falls back to checking periodically and reconnects by itself.
- **Simpler live settings.** In Settings → System, "Live presence" and "Live updates" are now one "Live" card with three switches: instant updates, showing who is online, and push notifications. The interval selectors from the WordPress-era version (heartbeat, idle, offline, badge pulse and chat polling seconds) are gone; sensible fixed values are used instead.

## [3.13.0]

### Added

- **Find a task by its number alone.** In the search window (Ctrl+K), typing `#` and a number (for example `#12`) lists task number 12 from every project you can see, with the project name next to it: tasks assigned to you first, then projects you are a member of, then the rest, at most eight. It works even though it is shorter than three letters, and Persian digits work too. The full form (`ALZ-12`) still finds the task of one specific project.
- **A guide inside the search window.** When the search box is empty, it explains what can be searched (task number, project code with number, projects, members, clients and accounts, page names) with clickable examples, and the keyboard shortcuts (arrows, Enter, Esc, Ctrl+K).

### Fixed

- Task codes in search results (`ALZ-12`) no longer appear reversed next to Persian text.

## [3.12.0]

### Added

- **Bento layout for "Progress this week".** On the dashboard, "Tasks completed" is now a large card with a tall trend chart, "Comments resolved" and "Hours logged" sit beside it as smaller cards, and "Projects in progress" runs wide underneath. On a phone the cards stack.
- **Small trend charts next to the numbers.** The three progress cards show the last seven days as a small line chart in the palette colour, with today marked by a dot, so the trend is visible at a glance.
- **Illustrations for empty pages.** Instead of a lone sentence, every empty list shows a small illustration with the icon of that section from the menu (calendar for Meetings, folder for Projects, …) in the same colour as its menu tile. It follows the palette and dark mode, and pages that have their own icon keep it.
- **Bottom navigation bar on phones.** On small screens a bar at the bottom gives one-tap access to Overview, Projects, Tasks and Messages (with the unread count), plus "More", which opens the full menu. It only shows sections the person is allowed to see; a missing one is replaced by the next item of the menu. Toasts and the upload panel sit above it.

## [3.11.1]

### Fixed

- **No more duplicate reminder emails during an update.** When a new version was being deployed, the old and the new copy of the app could each run the scheduler at the same moment. Both saw that today's "You have not logged today's hours" reminder had not been sent yet, so one member got it twice. Only one scheduler run can now work at a time (a second one steps aside), and the reminder is marked as sent before the email goes out, so a slow email can no longer let it go out a second time.
- **The "log your hours" reminder follows the app's time zone.** For members without a personal time zone (most of the team), the 22:00 reminder was timed in UTC instead of the app's time zone, so with the app set to Berlin it arrived at 23:00. It now uses the app's time zone, like the morning and evening reports. Members with their own time zone are unchanged.

## [3.11.0]

### Added

- **Uploads with a progress bar that survive a lost connection.** Files added in a project's Files tab now upload in 8 MB pieces with a progress panel in the corner (percentage, size, cancel and retry). The upload keeps going while you move to other pages of the app. If the internet drops, it shows "Waiting for connection…" and continues from the last piece once you are back online; if the page is closed or reloaded, it resumes from where it stopped the next time you open the app (same browser and account). Files can now be up to 2 GB.
- **Pieces go straight to the file storage.** When app files are stored on the cloud storage, each piece is sent directly to Nextcloud's own chunked-upload area and Nextcloud joins them at the end; on the app server it uses the storage's multipart upload. Pieces never pile up on the app server's disk. If the cloud storage can't be reached, the file is kept on the app server, as before, and moved later. Abandoned uploads are cleaned up automatically after 48 hours.

## [3.10.0]

### Added

- **Project chat groups lock when the project ends.** A project's group becomes read-only not only when the project is archived but also when its status is completed, cancelled or on hold. Everyone still reads the history; nobody can post. It follows the project's live status, so reopening the project (for example back to "in progress") opens the group again.
- **Lock a project group by hand.** A manager or the project's manager can lock a project group from its header at any time, even while the project is in progress, and unlock it later. The group shows who locked it. Telegram replies and the AI connection respect the lock as well.
- **More file types for project files.** Project, task and comment attachments now also accept RAR and 7z archives, SVG, PowerPoint (ppt, pptx), Photoshop (psd), JSON and Markdown. Every file is still checked by its real content, not its name. SVG files are always downloaded, never opened inside the app, and are served in a sandbox so any script in them cannot run. Programs, HTML pages and scripts are still refused.

### Fixed

- **Zip files from Windows are accepted.** Chrome on Windows labels zip files `application/x-zip-compressed`, which the app did not recognise, so perfectly valid zip files were refused as "file type not allowed". Other browser labels for the same formats (and files with no label at all) are now recognised by their content.

## [3.9.0]

### Added

- **"My week" on team members' dashboards.** The "Log hours" box is no longer full width; next to it, "My week" shows the hours logged today and this week, with a small bar for each day of the week (today highlighted, coming days dotted). The week starts on the day set in Settings, the same as the weekly totals in reports. While a timer is running, "My week" is shown on its own.
- **Download all project files as one zip.** The Attachments section of a project's Files tab has a "Download all (zip)" button. The zip holds every file of that project the person is allowed to see, under its original name (duplicates are numbered), plus a "links" text file listing the project's external links. Files are streamed straight from the app server or the cloud storage, so a large project doesn't load the server's memory.

### Fixed

- **Deleting and changing things now confirms with a message.** Deleting a project file or link, pinning or unpinning a file, deleting media in a gallery, deleting a comment, deleting a QA item or a role's QA items, deleting a leave, cutting or restoring a member's access to a project, and setting the default currency now show a short message such as "Deleted.". Some of these (deleting a comment or a QA item) also stayed silent when they failed; they now show the error.
- **Images with a corrected type download with the right extension.** A picture that was uploaded with the wrong extension (for example a JPEG named `.webp`) is stored under its real type since 3.8.0; its download name now uses the matching extension too.

## [3.8.3]

### Changed

- **No balance card on team members' dashboards.** "Your outstanding balance" no longer appears among the dashboard cards: the dashboard is the everyday work page, and a personal money figure there felt negative and was visible to anyone nearby. The balance and every payment are still on the My money page. A client's "Your amount due" card is unchanged.

## [3.8.2]

### Fixed

- **Odds and ends from the design review.** The account button at the bottom of the sidebar gets the same rounded corners and keyboard focus ring as the menu, and stays centred when the sidebar is collapsed. The "More" button in tab bars has the same rounded corners as the tabs. Card shadows, the dimmed background behind dialogs and the table-row hover now follow the palette instead of a fixed blue. Printing a page with the risk cards prints every row, and the faint palette tint on boxes doesn't reach paper.
- **Filters and form fields look alike.** Search selects and date fields had turned into shadowed, borderless buttons in 3.7.0 while plain selects kept a thin border and small corners, so they looked mismatched side by side (for example the "Status" filter on the Access page, which was also narrower). All of them now share the field look: field border, the same corners, no shadow, a soft focus glow while open. The Status filter has the same width as the others.
- **Dashboard "Today" has no empty slot.** Seven boxes in a four-column grid left a hole in the second row. "Recent events" now spans two columns at the end, so every row is full and event text has more room.
- **Words no longer run into the label next to them.** In the event details history, "this event" was glued to the event name (for example «ابریهمین رویداد»). The same was fixed for the "due:" note in member accounts and My money, and for the pay-day and "until" notes in Salaries. A scan of 18 pages found no other cases.

## [3.8.1]

### Fixed

- **Buttons look the same everywhere.** Buttons that open a window, menu or tip (for example Edit, Manage members, Edit clients) kept the old square, flat look while the rest had the new rounded, shadowed style. They now match. In a project's QA tab, "Clear all" has the same style as "Select all" next to it (also in the new-project form).
- **Buttons react to the mouse and to clicks again.** Outlined buttons (Manage members, Edit, Invoice, Select all…) showed no change on hover or click since 3.7.0. They now take a soft tint of the palette colour and lift slightly on hover, stay tinted while their window or menu is open, and every button presses in a little when clicked.

### Changed

- **Stone palette:** the glow in the top corner is now the palette's own blue, with warm peach in the bottom corner.
- **White boxes take a hint of the palette.** Cards, panels and tables are no longer pure white in light mode; they carry a very faint tint of the palette's colour, so they sit more calmly on the coloured background (most visible with Sunset). Menus and dialogs stay white; dark mode is unchanged.

## [3.8.0]

### Changed

- **Quieter sidebar icons.** Menu icons and their colour tiles are softer by default, turn to full colour when you point at them (or reach them with the keyboard), and the selected item keeps its blue highlight. Menu text is unchanged. The collapsed sidebar follows the same rule. On phones, where there is no hover, only the selected item is in full colour.
- **The background follows your colour palette.** The soft colour glows behind the page (top corner, bottom corner and centre) now change with the palette chosen in the user menu, each with matching companion colours: peach and blue for Stone, aqua and mint for Ocean, sage and sand for Forest, coral and gold for Sunset, lilac and pink for Violet, and almost colourless for Slate.
- **Buttons and highlights follow the palette again.** Primary buttons, the selected sidebar item, the tab underline, sent messages and the send button had a fixed blue since 3.7.0; they are now built from the palette's own main colour, with white text kept at 5:1 contrast or better in every palette.
- **Settings tabs fit small screens.** Like the project page, the settings tab bar shows as many tabs as fit and puts the rest under "More", instead of scrolling sideways with half the tabs out of sight. The open tab is always visible.
- **Shorter dashboard risk cards.** Each "Risk & needs attention" card shows its first five items; the next one fades and blurs under the edge, and "Show more (n)" opens the card to the full list ("Show less" closes it). The hidden rows can't be reached with Tab until the card is opened.
- **Finance asks for the account again after you leave.** The account you pick when opening Finance is kept while you move around inside Finance (tabs, filters, entries). As soon as you go to any other page, it is forgotten, and the next visit to Finance asks again. Before, the choice was remembered for a year, so an entry could land in an account you had forgotten was open.

### Fixed

- **Images saved from the web upload correctly.** A picture whose file name doesn't match its real format (for example a JPEG saved as `.webp`, which many sites do) was rejected with "file content doesn't match its declared type". If the content is a real JPEG, PNG, GIF or WebP, it is now accepted and stored under its true type. Anything that isn't really an image is still rejected, and an AVIF image now gets the clearer "file type not allowed".
- **The chosen featured image shows in place of the current one.** In the project form, the picked image now appears where the current picture or the letter tile is, with × to undo the choice, instead of in a separate box under the drop area.

## [3.7.0]

### Changed

- **A warmer, more modern look.** Cards have soft layered shadows instead of hairlines, the sidebar and the top bar float as frosted panels, menus and dialogs are glass, sidebar icons sit on small colour tiles, primary buttons and metric cards have gentle gradients, and titles are bolder. Tables, forms and money figures stay plain and high-contrast. Structure and behaviour are unchanged.
- **Vazirmatn is bundled.** The app now ships its own Persian font instead of relying on the font installed on each computer, so text looks the same everywhere.
- **Motion.** The active tab is marked by a sliding indicator, and the content under any tab bar (pages, sub-tabs and dialogs) fades in when the tab changes. Project cards animate in again on every tab of the Projects page, and switching between list and board in a project's tasks uses the same motion. Motion is off when the system asks for reduced motion, and printing drops shadows, glass and motion.
- **Messages.** Sent messages are coloured bubbles, the day separator stays at the top while scrolling, and the message box floats at the bottom.
- **Working hours and availability.** Hour bars fill in from the correct side in right-to-left languages, and today's column is highlighted.

### Fixed

- "Today" no longer runs into the weekday name in the team and availability tables (for example «سه‌شنبه امروز»).
- In Finance → Expenses, the vendor filter chips no longer contain a second button for showing a hidden amount (a button inside a button). With amounts hidden, the chip shows dots and still works as a filter.

## [3.6.0]

### Added

- **App version in Settings → System.** A card at the top shows the version running on the server (for example "KabarzaOS 3.6.0"), when it was built (the last deploy) and since when it has been running. If the number doesn't change after a redeploy, the deploy hasn't happened yet or failed.

## [3.5.0]

### Added

- **App files can live on the cloud storage.** In Settings → Cloud storage, under "Where app files are stored", choose the app server or one of your Nextcloud connections. With a cloud connection selected, every new attachment (projects, tasks, comments, reviews, messages), receipt and avatar is saved there instead of on the app server. Nothing changes for users: files still open, play and download inside the app through the same protected link, with the same access rules, and nobody has to sign in to Nextcloud. On Nextcloud, files sit in the connection account's private folder (`KabarzaOS-files`) and are not shared with anyone, so nobody can move or delete them from there. Choosing a connection first writes and removes a small test file, so a connection that can't store files is caught right away.
- **Move earlier files off the server.** "Move earlier files to the cloud storage" copies files that are already on the app server, checks each copy, and only then removes it from the server, with a live count. It can be stopped and resumed at any time.

### Notes

- If the cloud storage can't be reached or is full, uploads still succeed: the file is kept on the app server, a warning appears in the settings, and the move button picks it up later.
- A connection that still holds app files can't be deleted.
- Files on the cloud storage aren't part of the app's own backup file. Protect them on the Nextcloud side (for example, the storage provider's snapshots).

## [3.4.0]

### Added

- **Cloud storage (Nextcloud) accounts, managed from the app.** Connect one or more Nextcloud servers in Settings → Cloud storage (owner only): address, a connection user, its app password (stored encrypted, never shown again), the group the app may manage, and the default size for new accounts. Each connection can be tested, edited, turned off, or deleted when it has no access history. The connection user should be a group admin of that one group, not a full admin; the test warns if it is a full admin.
- **Cloud storage page.** Access → Cloud storage lists every account in the connection's group, with used space and quota, last login, and the member it belongs to (with a suggestion when the name or email matches). From there you can link an account to a member, create an account for a member (random password, shown in the member's "My access"), change the quota, set a new password (automatic or typed), and disable or re-enable an account. With several connections, each has its own tab.
- **Revoking access disables the cloud account.** Revoking a cloud storage row in Access, or from a leaving member's checklist, disables the account on Nextcloud (files are kept) and clears its stored password. If Nextcloud can't be reached, the row stays open so the register never says an account is closed while it is still open.

## [3.3.0]

### Added

- **Passwords of mailboxes with no owner are kept.** A shared mailbox such as `noreply@` now keeps its password encrypted in the app, behind the eye button in the mailbox's details window (Access → Email). Only people who manage members can see it, and every view is recorded in the activity log. For a mailbox created earlier whose password was only entered in this app's SMTP settings, the password is picked up from there the first time you press the eye, so it doesn't have to be changed. When the mailbox is later given to a member, the password moves to that member's "My access"; when it is taken back, it moves back; closing the mailbox removes it.
- **Choose the new password yourself.** "New password" now asks whether to create a strong random password or to use one you type (at least 12 characters, no spaces, with letters and digits). This works for every mailbox, from the Email accounts page and from the Access details window.
- **Which mailbox is this?** The Email page now shows the address of the connected mailbox and its other addresses (aliases) at the top.

## [3.2.0]

### Added

- **Tabs that don't fit go under "More".** On the Projects page and on each project's page, tabs that don't fit the width are collected under a "More ▾" menu, with each tab's count. The selected tab is always shown: picking a hidden tab from the menu brings it into the row and moves another one into the menu. No more sideways scrolling, and tabs no longer slide under the search box.
- **Unread badge on Email.** The Email menu item shows how many unread emails are in your company inbox. The count is refreshed every few minutes and whenever you open the inbox, and goes down as soon as you read an email.
- **Mailbox details on the Email accounts page.** Clicking a mailbox opens its details: owner (or no owner), password behind the eye button when it has an owner, other addresses, storage, and the setup guide for phones, Outlook and other apps (IMAP and SMTP server, port, username), including how to use it as the SMTP sender for this app. New password, editing other addresses and opening webmail are available there.
- **Change a mailbox's storage size.** The size of each mailbox can now be changed (0.1 to 1000 GB) from its details window.

### Fixed

- **New-email notifications never arrived.** Only emails still unread at the five-minute check were announced, so anything already opened in webmail or on a phone was skipped, and in practice no notification was ever sent. Every new email is now announced (in the app, by push and on Telegram), and the same email is never announced twice.
- **Project page wider than the screen on phones.** The project website addresses pushed the page past the screen width on mobile.

## [3.1.0]

### Added

- **Access details window.** Every row under Access can be clicked (or opened with Enter) to see the details: person, service, level, account, password behind the eye button, vault location, note, dates, and the person's other or earlier rows for the same service. Edit and revoke are available there too.
- **This person's emails.** For a company mailbox, the details window reads the mailbox from the mail server: the main address and all other addresses (aliases), with copy buttons, and the storage used. New password and editing the other addresses can be done right there.
- **Company email on member cards.** Member cards show the company mailbox address next to the personal email, automatically from the access ledger, so there is nothing to enter by hand. It changes by itself when a mailbox is given or closed. Searching members also matches it. The member form now calls the existing email "Personal email".
- **Sign in with the company email.** People can sign in with their personal email, their username, or the main address of their company mailbox, with the same password. "Forgot password" also accepts the company address and then sends the link to that mailbox. A closed mailbox is no longer a way in. Other addresses (aliases) of the mailbox are not accepted for signing in.
- **Notifications to the company email.** Under Profile → Notifications, people with a company mailbox have buttons to send email notifications to the company address or back to the personal one.

## [3.0.0]

### Added

- **Mailboxes without an owner.** Under Access → Email, "New mailbox" can now create a shared mailbox with no owner, for example `noreply@` for invitations, password resets and notifications. Nobody sees it in the app, and its password is not stored anywhere in the app: it is shown once, with a copy button, right after it is created (for example to paste into the SMTP settings). "New password" now also works for mailboxes with no owner and again shows the new password only once. Such a mailbox can still be linked to a member later; a new password then goes to that member's "My access" as usual.

## [2.66.1]

### Fixed

- **Payouts show the right currency.** When a payout was made in one currency and settled in another (for example paid in IRT, counted as EUR against a EUR contract), the project's Financial tab and "My money" showed the settled amount with the original currency, such as "227.40 IRT" instead of "227.40 EUR". The amount now shows with its own currency, and hovering it shows the amount actually paid (for example "29,673,426 IRT") to match the receipt. While amounts are hidden, the tooltip only offers to reveal it; the paid amount appears once revealed.

## [2.66.0]

### Added

- **Private messages between members.** Members can message each other from "Message a member" on the Messages page. Only those two people see the conversation: managers are not added, and "View as user" does not show it. Clients are left out in both directions: they cannot message a member and members cannot message them. Messaging the same person again continues the existing conversation. A new "Members" tab in the inbox lists these conversations. The conversation header says it is private, read ticks show on both sides, and neither person can delete it for the other (each can only remove it from their own inbox). It can be turned off under Settings → Messages; turning it off keeps earlier conversations but closes them for new messages, and a conversation also closes if the other person is no longer an active member.

### Fixed

- **Project status tabs no longer slide under the search box.** At medium window widths the last tabs were hidden behind the search field. Now the search field moves to its own row when there is not enough room, and the tabs only scroll sideways when they are wider than the whole page.

## [2.65.0]

### Added

- **Reply to a specific message.** Every message in Messages (direct conversations, channels and project groups) has a reply button. The input box shows "Replying to …" with the quoted text and a cancel button, and the sent message shows the quote above it; clicking the quote jumps to the original. You can only reply to a message from the same conversation. If the original is deleted, the quote says so.
- **Edit your sent messages.** Your own messages have an edit button for 24 hours after sending, as long as you can still write in that conversation. The message is edited in place (Ctrl/⌘+Enter saves, Esc cancels) and is marked "edited", with the edit time on hover. Mentions are kept. Editing does not send new notifications, and other people's open conversations pick up the change automatically.

### Fixed

- **Your own new message always scrolls into view.** If you had scrolled up (for example to reply to an older message), your sent message no longer stays out of sight.

## [2.64.1]

### Fixed

- **Correct note about a mailbox's other addresses.** 2.64.0 said phones and Outlook must always sign in with the main address. In fact the mail server accepts any of the mailbox's addresses with the same password, and webmail sends from the address you signed in with. The details window now says so: mail to any address arrives in the same mailbox, you can sign in with any of them, and the one you sign in with is the sender.

## [2.64.0]

### Added

- **Last seen for members.** The app now keeps when each person was last online; before, that time was cleared as soon as they went offline. Member cards and "Team availability" show "Last seen: 3 hours ago" for people who are offline (hover for the exact time), and "Not seen yet" until someone first signs in after this update. Only people who can see members see it, and only while presence is turned on in Settings.
- **Delete backup copies on the server.** Each copy under Settings → Backups → "Copies on this server" has a delete button, with a confirmation. Only the copy on the server is deleted; copies already sent to destinations such as Nextcloud are untouched. Owner only.
- **Other addresses in "My access".** The company-email details window lists the mailbox's other addresses (aliases), with copy buttons, and explains that email to all of them arrives in the same mailbox and that phones and Outlook always sign in with the main address.

### Changed

- **Task window is clearer.** The project name now shows under the task title and links to the project. The Send button for a note appears only once there is text or an attached file. Priority, status, assignee and deadline have more room between them. In dark mode, chips such as the task status now have a visible outline instead of reading as plain text.

## [2.63.2]

### Fixed

- **Backup stuck at "running" after moving servers.** A backup that was running on the old server was copied into the server-move backup, so on the new server it stayed "running" forever and the "Back up now" button stayed disabled. A "running" backup with no process behind it (after a restart or a server move) now shows as unfinished and can be run again.
- **Nextcloud backup destination works with the site address.** Nextcloud and ownCloud only accept WebDAV at `/remote.php/dav/files/<user>/`. When the plain site address is entered, the full path is now built automatically, including for destinations already saved.

## [2.63.1]

### Changed

- **Passwords can be revealed while viewing as another user.** A manager who views the app as a member can now press the eye button on that member's access passwords. The reveal is recorded under the manager's own name, noting whose view it was, and only people who manage members can do it. Everything else in view-as mode stays read-only, and the member's email is still never shown.

## [2.63.0]

### Added

- **New company email is announced.** Every five minutes the scheduler checks each connected mailbox and announces new unread email in the inbox, in the app, as a phone notification and on Telegram (not by email). The notification shows the sender and subject and opens the message in the app; more than three at once become one "N new emails" notice. Old email is never announced: the first check only marks the starting point. "New email" is its own category, so it can be switched off on Telegram on its own.

## [2.62.1]

### Changed

- **Reading an email looks like the rest of the app.** A visible back button returns to the folder you came from. The message sits in a card with the sender's initial, name, address and date, and attachments show as file cards. Plain emails take the app's colours and font in light and dark mode, and the frame grows to the email's height instead of scrolling inside a fixed box; designed emails with their own background stay on a white sheet so their text stays readable.
- **"My access" is easier to use.** The table shows only service, account and date; a Details button opens a window with the username and password, clear buttons, and for company email the phone and Outlook settings with copy buttons. The company-email link is labelled "Open webmail" instead of "Download".

## [2.62.0]

### Added

- **Company email, steps 4 and 5: read your email inside the app.** People with a company mailbox get an "Email" item in the menu with their folders, unread counts and messages, 30 at a time. Opening a message marks it as read and shows its attachments for download; replying is done in webmail.
- **Connect once.** The first time, the employee enters their email password. The app uses it only to get a separate read-only key (read, attachments, mark as read) and does not keep the password, so later password changes do not break the connection. Mailboxes created from the app are connected automatically. Five wrong passwords lock the form for 15 minutes. These keys only work from the app's own network, set in Settings → Company email; until it is set, connecting stays off.
- **Email is shown safely.** HTML email is shown in an isolated frame where no script runs and the email cannot reach the app. Remote images (tracking pixels) are blocked until you press "Show images", and redirects inside the email are removed. Attachments always download, never open inside the app.
- Viewing the app as another user never shows their email. A new password or a closed mailbox ends the app's connection too.

## [2.61.0]

### Added

- **Company email, step 3: create, reset and close mailboxes.** On the Email accounts page, "New mailbox" creates a mailbox for an active member with a random 20-character password and optional aliases; names that are reserved, invalid or already used are refused before anything reaches the mail server. The member card has a "Company email" shortcut that opens it for that member. The password is stored encrypted in the member's access row: they see it, with the webmail link and phone/Outlook settings, under Profile → My access, and the manager sees it once in a handover dialog.
- **New password and Close mailbox** in each mailbox's menu, with a warning first. A new password also signs out phones and Outlook. Closing changes the password to an unknown value and switches off every alias; the mailbox and its email are kept, and final deletion stays a manual job on the mail server.
- **Revoking company email in the access register now really closes the mailbox**, from the single revoke button and from the leaver checklist. If the mail server does not confirm, the row stays open, so the register never says closed while the mailbox is still open.

### Changed

- Company email rows are created, linked and moved only from the Email accounts page; the regular access form can still edit their level, note and password.

## [2.60.1]

### Fixed

- **The scheduler did not run on Coolify.** Coolify moves a service with no `networks:` entry onto its own project network, where the app's internal name does not resolve, so the scheduler had not run since the move: no reminders, meeting notifications, daily report, automatic cleanup or scheduled backups. The scheduler now joins the default network explicitly. The new health check is what showed it.

## [2.60.0]

### Added

- **Company email, step 2: email accounts and their owners.** Access has a new "Email accounts" page (for member managers, when the mail server is connected). It lists every mailbox on the mail server with its other addresses and used space. Pick a member next to a mailbox to link them; the app suggests a match from the member's email or first name. A link is an ordinary access row, so it shows in the register, in the CSV export and in the member's "My access". Unlinking closes that row and keeps it as history; the mailbox itself is never deleted. Each member can have one mailbox.
- **Edit a mailbox's other addresses (aliases).** Names that are reserved, invalid or already used by another mailbox are refused before anything reaches the mail server. Aliases on other domains are left as they are.
- File sizes of a gigabyte or more now show in GB (a 5 GB quota showed as "5120.0 MB").

## [2.59.2]

### Fixed

- **Coolify shows a real health status.** The file store and the scheduler had no health check, so Coolify showed "Running (no healthcheck)". The file store now reports its own health, and the scheduler counts as healthy only if its last successful run was under 15 minutes ago, so a scheduler that cannot reach the app shows as unhealthy instead of just "running".

## [2.59.1]

### Fixed

- **Company email: connect over the mail server's own Docker network on Coolify.** Reaching Stalwart through its public address on the same server made it see the Docker gateway instead of the app, so an API key limited to the internal subnet was refused (403). `docker-compose.coolify.yml` now joins the network named in `STALWART_NETWORK`; with it set, use `STALWART_URL=http://stalwart:8080`. Left empty, it joins the standard `coolify` network and nothing else changes.

## [2.59.0]

### Added

- **Company email, step 1: connect to your own mail server.** Settings has a new "Company email" tab (owner only). It connects to a Stalwart mail server with a restricted API key set in the server's environment (`STALWART_URL`, `STALWART_API_KEY`), and a "Test connection" button checks the key and finds your domain on the server. The tab also holds the address domain, the mailbox quota, the reserved names that must never be created (such as addresses that live in Google), and the webmail, IMAP and SMTP details staff will see. Creating and linking mailboxes comes in the next steps.

## [2.58.3]

### Fixed

- **Adding access from a member's page saves it for that member.** Opening Access from a member's menu shows only that person, but the add form silently picked the first person in the list, so the new access was saved for someone else and never appeared. The form now starts with the person (and service) of the current filter, and with no filter it asks you to choose instead of picking one.
- **Editing an access changes that row instead of adding a new one.** Changing the service or person while editing used to create a second row and leave the old one open. The same row is now updated and keeps its password. If the person already has open access to the new service, you are told to edit that row instead.

### Removed

- **The "password vault reference" field in the access form.** The password itself is stored now, so the field is no longer needed. Values saved earlier are kept.

## [2.58.2]

### Fixed

- **Restoring a backup on a slow or unstable connection now continues where it stopped.** Before, a dropped connection or a proxy timeout (Cloudflare allows each request 100 seconds) stopped the upload, and trying again showed "someone else is restoring" for ten minutes, blocked by the user's own half-finished upload. Now the upload waits and retries until the connection is back, sends smaller pieces when a piece times out, and picks up from the last piece the server received, even after the page is reloaded. Cancel works during the upload too.

## [2.58.1]

### Added

- **A Coolify deploy file that never builds on the server.** `docker-compose.coolify.yml` is the regular compose file without the build step, so Coolify always pulls the ready image. Building on a small server could run it out of memory and stop the other services on it. A test keeps the two files in step.

## [2.58.0]

### Added

- **Hand out company accounts from the panel: username, password and download link.** In Access, a service now has a download or sign-in link and a setup guide, and each person's access can hold their password. People see their username, password and the link under Profile, "My access".
- **Passwords are stored encrypted and shown only on request.** Only the person it belongs to and member managers can reveal one, with the eye button. Every reveal is recorded in the activity log. Passwords never appear in the page data, the CSV export or the activity log, and revoking access erases the password. Viewing the app as another user cannot reveal passwords.

## [2.57.2]

### Fixed

- **The member rows in the new-project form are laid out properly again.** Each row's five fields spilled into a two-column grid and the dropdowns kept their own narrow width, so role, pay type and currency sat at different sizes and the currency ended up alone on a third line. A row now has two lines, member and role, then pay type, amount and currency, with every field filling its column. The priority picker in the form's task rows also fills its column now.

## [2.57.1]

### Fixed

- **Task notifications now say which project the task is in and who is doing it.** The "A task needs review" window showed only the task title. Task notifications (needs review, sent back, assigned, referred, your turn) now carry the project on a second line, and "needs review" also names the assignee. The window shows them as separate rows; email and Telegram get the same lines. Clients get the project but not the assignee's name, since member names are hidden from them.
- **"Sent for your review" on the tasks page has an "Assignee" column.** A manager could not tell from the list whose work was waiting. The column shows the assignee, or the task's roles with who took them; your own tasks say "You". It appears in every member list on that page, not in the client's.

## [2.57.0]

### Security

A full security review of the app. Nothing allowed signing in without a password or taking over the server. The fixes below close the real gaps it found, most important first.

- **Clients and plain members no longer receive the team totals of a project.** The project page computed "paid to members" and "internal costs" from every payment row and sent them in the page data to anyone with access to the finance tab, including clients. They weren't shown, but they could be read with "View source". The totals now come only from the rows that viewer may see, and only people who can see the price receive them.
- **The summary of a lightened project is sent only to people who can lighten projects.** It contains the price and what the client and members were paid. Until now every viewer of the project page received it, and the project list carried it for every project.
- **One long comment could freeze the whole site.** The link detector in comments, task notes and messages took quadratic time on text like a link followed by many dots. Half a megabyte of such text kept the server busy for minutes on every page load, for everyone. It now runs in linear time. Comments, task notes, messages and reminders are also capped at 20,000 characters.
- **No more posting floods.** More than 20 comments or task notes, or 20 group messages, per minute from one person are refused with "wait a minute".
- **Images can no longer exhaust the server.** A tiny file that claims huge dimensions (an "image bomb") is no longer decoded; anything above 40 megapixels keeps its original file but gets no preview. The app icon is built once per logo instead of on every request.
- **Location and camera data are removed from photos.** Photos from phones carry the GPS position where they were taken. JPEG, PNG and WebP uploads (profile pictures, comment and task images) now have that data removed before they're stored. The picture's rotation and colours are kept.
- **Telegram video files are checked before processing.** A file sent as a video that is really a playlist could make the video tool read other files on the server or reach the network. Only real audio and video formats are processed now, and only from the local file.
- **The backup restore page reads nothing before checking its token.** Until now anyone could make it load large uploads into memory before being refused. Each piece is also capped in size, and the whole backup at 20 GB.
- **Changing or resetting a password signs out every other device.** A stolen session cookie used to stay valid for seven days even after a password change. The device you change it from stays signed in. When an admin sets a member's password, all of that member's sessions end.
- **"Connect Telegram" links expire after 30 minutes.** A connected Telegram account can sign in, so a link that leaked weeks later still gave access. Older links stop working; press "Connect" again.
- **Sign-in limits can't be bypassed, and nobody can lock someone else's account.** The client address is now read from the end of `X-Forwarded-For`, which the proxy writes, instead of the start, which the visitor writes. `TRUSTED_PROXY_HOPS` (default 1) sets how many proxies sit in front. The tight limit of 10 failures now applies per address and per account-from-that-address. The account alone locks only after 50 failures from many addresses.
- **"Forgot password" no longer reveals whether an account exists, and can't flood an inbox.** The answer returns before the email is sent, so its timing reveals nothing. Each account gets at most one reset email every two minutes.
- **The AI connection consent page shows where access goes.** Anyone can register an app and give it any name, including "Claude". The page now shows the real address that will receive access. It warns in red when that address isn't a known AI assistant, or when it's an app on your own device.
- **Pages can no longer be framed by other sites.** This blocks "clickjacking", where a hidden page tricks you into clicking. Telegram's web version can still open the mini app. `nosniff` and a strict referrer policy are now set on every page.
- **The AI bot in project Telegram groups can't leak money.** "Don't share money in the group" used to be only an instruction to the AI. The bot works with a manager's access and the client may be in the group, so a crafted task or comment could talk it into posting prices. Now every money field (prices, amounts, payments, rates, hours, bids) is removed from the data before the AI sees it. In a group the bot also can't read any project other than the group's own.
- **Former members ("finance only") lose the side doors.** They could still download project attachments and read messages, the meeting calendar and exports through direct addresses. Now they get only their receipts and avatars, plus their notification count.
- **Smaller fixes.**
  - A member's payment request could mark another member's unit entry as "requested". It now has to be their own entry in the same project.
  - The Discord webhook address, which works like a password for the channel, is shown only to the owner.
  - Panel links in the access register accept only `http`/`https`. A bare domain becomes `https://`.
  - The CSV export also neutralises formulas hidden behind spaces or tabs.
- Database: new column `users.sessions_valid_after` (migration 0068).

## [2.56.1]

### Fixed

- **The profile picture in the member form now updates live.** Choosing an image shows it straight away, before it's saved, and the same goes for a new member's form. After "Save image" or "Delete image" the form shows the result immediately. Until now it kept the old picture until the form was closed and reopened, which made saving look like it hadn't worked.

## [2.56.0]

### Added

- **Push notifications on phones and computers.** Every app notification (new task, comment, payment request and so on) can now also appear on the device itself, even when the app is closed, the same way a messaging app's notifications do. Tapping it opens the right page in the app.
  - Each person turns it on per device under "My profile" → "Notifications and Telegram" → "Notifications on this device". The browser asks for permission once. The same panel has "Send a test notification" and "Turn off".
  - On iPhone it works only after the app has been added to the home screen (iOS 16.4 or later); the panel says so.
  - System settings → "Live updates" has a switch that turns push notifications off for everyone.
  - No outside account or payment is needed. The security keys are created once by the app itself, or taken from the `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` environment variables if they are set. Devices that no longer exist are removed automatically.
  - A failed delivery never blocks the action that caused it, the same as Telegram and email.
- Database: new table `push_subscriptions` (migration 0067).

## [2.55.0]

### Added

- **See what you're typing in password fields.** Every password and secret field now has an eye button that shows or hides what you typed, so a new password can be checked before it's saved. This covers setting a member's password, a new person's first password, sign-in, password reset, "My profile", setup and restore, and the backup, mail, bot, security and AI-key settings. The field always starts hidden.

## [2.54.0]

### Added

- **Install the app (PWA).** KabarzaOS can now be installed from the browser like an app. Chrome and Edge on Android or desktop offer "Install"; on iPhone it's Share → "Add to Home Screen". It then opens in its own window, without the address bar, starting at the dashboard, with the company's name and logo as its icon. If the connection drops, a simple "No connection" page appears in the user's language and reloads by itself once the connection is back.
  - Nothing from the app is stored on the device for offline use. Pages hold private, live data (money, tasks, messages), so only the offline page is cached.
  - The address bar and status bar take the app's main color.

## [2.53.0]

### Added

- **View as a user.** The owner can now see the app exactly as a member or client sees it, without that person's password. It starts from "View as this user" in the person's card menu, under Members or Clients.
  - A yellow bar at the top says whose view you're in, with a "Back to my account" button.
  - The view ends by itself after an hour.
  - It is view only. Every change is refused by the server, so nothing is ever saved in someone else's name. Opening their messages or notifications doesn't mark them read, they don't show as online, and their theme isn't changed.
  - Only the owner can use it, and never as themself or another owner. The session is tied to the owner's own login, so the view cookie is useless in another browser.
  - Starting and leaving are both logged in "Activity": who, as whom and when.
  - Signing out or signing in again also ends the view.

## [2.52.0]

### Added

- **Click to copy contact details.** On the people cards (Members, Clients), clicking an email address or phone number copies it to the clipboard and shows "Copied". A tooltip says "Click to copy", and the keyboard works too. If the browser blocks the clipboard, an older copy method is tried, and if that fails too you're told to copy by hand.

## [2.51.0]

### Added

- **Pay type per member.** Each member of a project is now either fixed-pay (an agreed amount) or per-unit (a rate × the quantity logged), so one project can have both. The project's own "per-unit" setting is now only the default for its members.
  - "Project members" and the new-project form have a "Pay type" column. Members left on the default follow the project if its type changes later; changing one role of a member changes all their roles on that project.
  - Switching a fixed-pay member to per-unit sets their agreed amount to zero on save, and the form shows the old amount before you save. Otherwise the hidden amount could still be requested on top of their work entries. Switching back in the same form restores it.
  - Work entries can be logged only for per-unit members, at their own rate. The work entries section and its member picker show only per-unit members. Entries logged before a member was switched stay visible.
  - The project's team summary, "My finances", the dashboard totals and the members card on the project page all use each member's own pay type. The members card shows a per-unit member's rate with a "Per-unit" label.
  - "Let the project manager enter each row's amount" is now available on any project, since a fixed-pay project can have per-unit members too.
  - The `add_project_member` MCP tool takes an optional `pay_type`.
  - Existing projects are unchanged: every current member follows their project's type.

## [2.50.2]

### Fixed

- **Salary periods show the account in its own column.** In a member's salary details, the pay day and the default account shared one cell, so in right-to-left languages they ran together (e.g. "5Blue"). The account now has its own "Account" column, with "—" when none is set.

## [2.50.1]

### Fixed

- **Amounts no longer show four zero decimals in forms.** Amounts are stored with four decimal places, so an amount field opened on a saved value showed it as is, e.g. "3,700.0000" for a member's agreed amount. Every amount field now drops the trailing zeros ("3,700", "12.5") when it shows a saved value. What you type is left exactly as typed, and the stored values are unchanged.

## [2.50.0]

### Added

- **Monthly salaries.** Finance gains a "Salaries" tab for members paid a fixed monthly amount for the agency's ongoing work, separate from project pay.
  - A salary is set per member with an amount, currency, pay day (1–28), default account and start month.
  - Every month from the start month up to the current month falls due. Unpaid months are listed at the top and marked overdue once the pay day has passed.
  - "Pay" records the month's payment as a ledger expense in the "Salary" category, with an optional bonus, deduction and loan installment. The installment is taken off the member's debt in "Member accounts".
  - Each month can be paid only once. Reversing a payment removes its ledger entry and puts any installment back on the debt.
- **Stopping and resuming a salary.** A salary can be stopped after any month and resumed later as a new period, so the months in between have no salary and never show as unpaid. The member's salary history keeps every period.
- **Changing the amount.** A new amount can start from any month. Earlier months, and payments already made, keep the old amount.
- **Members see their salary.** "My finances" gains a "Monthly salary" section with the current salary, the periods and each month's payment. The member is notified when a month is paid.
- Salary payments don't appear as project pay or as "payments without a project", and editing the payment in the ledger keeps the salary record in step.

## [2.49.0]

### Added

- **Member accounts: loans, gifts and expenses paid for a member.** A new "Member accounts" tab in Finance keeps one balance per member and currency. Debt = loans + expenses paid for them − repayments − deductions from pay − forgiven amounts. Gifts don't create debt.
  - **Loan:** money leaves the chosen account (booked in the ledger under the "Loan" category) and the member owes the same amount. An optional due date marks it "Overdue" once passed.
  - **Gift** (e.g. a wedding gift): money leaves the account as a company expense under a new "Gift" category. The member owes nothing, and the gift stays in their history.
  - **Expense for a member** (e.g. a cloud subscription): the money goes to the vendor, and the member owes their share (default 100%).
  - Loans, gifts and repayments are not counted as "paid to member", so they no longer inflate a member's received total the way a project-less payout did.
- **Three ways to settle a debt.**
  - **Repayment:** a deposit is booked in the chosen account.
  - **Deduct from a project's pay:** the project counts that much as paid to the member and the debt goes down, with no cash moving and no ledger row. An optional equivalent fixes the amount in the project's contract currency.
  - **Forgive:** clears the debt and counts it with gifts.
  - Settlements can't exceed the open debt in that currency.
- **Subscriptions charged to a member.** A recurring expense can be set "Charged to" a member with a share percentage. Every "Record payment" adds that share to their debt, even when the expense has no payment account.
- **Members see their own account.** "My finances" gains a "Your account with the company" section with the balance and every loan, gift, expense, repayment and deduction. The member is notified each time something is added.
- Editing a loan, gift or repayment row in the ledger updates the member's account. Deleting it removes the linked entry, and deleting an expense entry keeps the vendor payment.

## [2.48.0]

### Added

- **Bold text and named links in rich text.** Text wrapped in `**double asterisks**` now shows in bold, and `[title](https://…)` shows as a link with that title, instead of the raw marks. This applies to code library bodies and steps (including bold text that contains a `code` chip) and to the other rich-text areas such as descriptions and comments. A lone `**` or one next to a space is left as it is, and unsafe links stay plain text.

## [2.47.2]

### Fixed

- **Code library cards line up and fit four to a row.** Cards side by side now keep their rows aligned: when any card in a list has a cover image, the others get a same-size placeholder, the summary always takes two lines, and the author/date footer sits at the bottom of every card. Wide screens show four cards per row instead of three.

## [2.47.1]

### Fixed

- **English summaries in the code library read in the right direction.** An item's summary (page header, list card and history view) now takes its direction from its own text, like steps already do. An English summary no longer had its closing period and brackets jump to the start of the line in the Persian interface.

## [2.47.0]

### Added

- **Code library, second edition: steps that carry everything.** Each "How to use" step now has a title, an optional description, its own screenshots (drag, drop or paste into that step), and the code snippets and options it needs, ticked from the item's own list. The item page shows each of them right under its step instead of in separate piles further down; code and options that no step uses still appear below. Writing a class or attribute name between backticks in a step makes it a one-click copy chip.
- **Every option is a full card.** Besides name, kind and description, an option now has its exact value (name and value copy separately, as Webflow wants them), the element type it goes on, the element it sits inside or on, allowed values each with a short explanation, the default, an "Important" note and a ready example. Options are grouped as Required, Optional element and Optional setting. The same attribute with different values (e.g. `fs-rangeslider-element` = wrapper / track) is now several options.
- **Quick card.** Next to the full guide, a compact view with only the prerequisites, every snippet and every option name/value to copy. The choice is remembered in the browser.
- **Copy by placement.** "Copy all code" and one button per place (site head, site footer, page head, page footer) when an item has several snippets. Raw CSS or JS is wrapped in `<style>` / `<script>` when copied together, so it can be pasted straight into a Custom code box.
- **Tutorial video, live demo and Cloneable link.** A Loom, YouTube or Vimeo link plays at the top of the page on demand (collapsed by default so the steps stay in view); the demo and Cloneable / read-only links sit next to it.
- **Categories.** Every item can have one fixed category (sliders, menus, animation, forms, CMS, layout, media, integrations, SEO, tools, checklists, other). The library groups cards by category with a chip row to filter; search and a category filter show a flat list.
- **Cover image and "New" / "Updated" badges on cards.** A card shows the chosen cover image or the item's first image. An item is "New" for 14 days, and "Updated" for 14 days after a later edit; saving an edit asks "What changed?" and that sentence appears next to the badge and on the page. An accepted suggestion uses the suggester's note.
- **Versions.** An item can be marked as the newer version of another (e.g. Swiper v3 of v2). The old one becomes Deprecated, links to the new one and folds under it in the list ("1 older version"); search still finds it. A version label (v3.0) shows next to the title, and a Versions panel lists the chain.
- **Prerequisites from the library.** An item can require other library items (a shared GSAP or Swiper loader). Installing it on a project installs missing prerequisites too, and the page lists what it requires and what requires it.
- **Project combined code.** The project's "Code and guides" tab has a collapsible "Project's combined code": everything the site needs in its head and footer from all installed items, prerequisites first and identical snippets only once, with one copy button per place.
- **"Works with" notes.** A related item carries one sentence on how the two work together, shown from both sides.
- **Using it more than once on a page.** A short list of tips for repeated use, shown in its own section.

### Changed

- Suggest an edit (2.46.0) covers the new content: steps (reorder, reword, link snippets and options, and use or drop the item's existing images; never upload new ones), full option cards, video, Cloneable link and repeated-use tips. The review diff shows step changes step by step and option changes field by field. Suggestions and history versions saved before this release are still read, compared and restored.
- Client guides in the project tab show the new steps with their screenshots and the tutorial video.

### Database

- Migration `0063_library_v2` adds `library_steps` (existing one-line-per-step text is converted, then the old column is dropped), `library_requires`, option card columns, category, version label, video, Cloneable, repeated-use tips, change note, cover image and "replaced by" on items, and a note on related pairs.

## [2.46.0]

### Added

- **Suggest an edit in the code library.** A team member who is not the author of an item could only make a separate copy for one project, so a fix to a colleague's code never reached the original. Now "Suggest an edit" opens the same form with the item's current content and a required "What did you improve, and why?" field. Only the content can be suggested: title, summary, steps, warnings, prerequisites, description, demo link, tags, code snippets and options. Kind, status, platform, origin project, "client can see", related items and images stay the author's decision.
- **The author reviews the change before it applies.** The author is notified (or the owners, if the item has no author any more). The item page lists suggestions with their status, and the review dialog shows only what changed: a line-by-line diff for code and multi-line text, and before/after for short fields, tags and options. "Accept and apply" saves it like a normal edit: the current version goes into the history and can be restored, and the suggester is shown as the last editor. "Reject" changes nothing. Either way the suggester is notified, with an optional message. Global project managers can review too.
- One open suggestion per person per item: sending again updates it, and "Edit my suggestion" opens the form with it filled in. The suggester can withdraw it. If the author edits the item after the suggestion was sent, the dialog warns that the diff is against the current version.
- Library cards show how many suggestions are waiting, and a "Suggestions waiting for me" filter appears when there are some to review.

## [2.45.0]

### Added

- **Finance asks which account to open.** The ledger no longer opens the first account silently, which made it easy to record an entry in the wrong account (for example euros instead of tomans). The first time, it shows a card for each account with its name, currency, office and balance; one click opens it. After that, the last account used opens directly, remembered per browser. With a single account it opens directly as before. Other Finance tabs are not affected.
- **The current account is shown large at the top of the ledger**, with its currency, next to the "Change account" list. Before, it was only the text inside that list.
- **The entry dialog names the account:** "New entry in account" with the account as a badge, and the save button says "Save to “account name”".

### Fixed

- The ledger's "Account currency" card was hidden as "•••••" by the hide-amounts switch, although it is not an amount.

## [2.44.2]

### Changed

- **Dashboard "Recent activity" is easier to read.** Events are grouped under a day heading ("Today", "Yesterday", or the weekday and date) instead of repeating the weekday on every row. Each row shows the person's avatar, their name and what they did, with the item and its project underneath (for example the task or project the hours were logged on), and only the time at the end. Day and time now follow the viewer's time zone instead of the server's. The name still links to the member's report for people who can see reports.

## [2.44.1]

### Security

- **Next.js 16.3.8 → 16.4.3** for the October 14, 2026 security release. It fixes a denial of service in Server Actions (GHSA-p3m5-59mp-jv5r), which the app uses for every form, and two remote code execution flaws: `use cache` returning typed arrays (GHSA-673q-mjm6-r5xr; the app does not use `use cache`) and SVG image optimization (CVE-2026-96889; `sharp` was already 0.35.5).
- **React and React DOM 19.2.8 → 19.2.9**, the upstream fix for the same Server Functions denial of service (GHSA-h3gv-c5rc-p453).
- **Nodemailer 10.0.15 → 10.2.1**: three address-parser flaws that could change who an email goes to.
- **Zod 4.4.3 → 4.6.7** and the MCP SDK 1.32.1 → 1.32.2, with its dependencies updated: `body-parser` 2.4.0 (denial of service with a compressed request), `fast-uri` 3.1.9 and `ip-address` 10.7.5.
- Test tools only (not in the image): Vitest 4.1.12 and Vite 8.3.5.
- `pnpm audit` now reports no known vulnerabilities.
- The image build always pulls the latest `node:22-slim` base, so a cached older base can no longer skip a Node.js security patch. The current image already has Node 22.23.4, from the October 21 Node.js security release.

## [2.44.0]

### Added

- **Office managers manage their office's clients.** A team manager (office manager) now sees "Clients" in the menu without the "Members and clients" access. There they see the clients of the offices they manage, create new clients (always placed in one of their offices), edit them, set their login password and picture, and send the invite. They cannot delete a client, add the client role to an existing user, change anyone who is not only a client, or touch members. Editing never removes a client from an office outside their own. Until now this needed the "Members and clients" access, which also allowed editing every member.
- **A manager can assign a task to themselves.** Someone who manages a project without being its member (for example the office manager) is now in the task's assignee list. Before, they could only assign it to the project's members and the admins.

## [2.43.5]

### Fixed

- **General work hours count in My team.** Time logged without a project (for example with the timer on "No project") showed in Work hours but not in My team: the team hours, a member's period total and their hours by project only counted hours on the office's projects. General work of the office's own members now counts and shows as a "General work" row. General work of people from other offices who only worked on this office's projects stays out.
- **Client QA items have a "Client" badge** in a project's QA list. Items for the team's roles had their role badge, but client items had none.

## [2.43.4]

### Fixed

- **The project chat tab no longer asks a Telegram group member to join.** It used to show "this project also has a Telegram group" with a "Join on Telegram" button to every team member, even those already in the group. The app now asks Telegram whether the viewer is in the group: a member sees "You're a member of this project's Telegram group" with an "Open group" button; someone who has not connected Telegram in their profile is told to connect it first (otherwise the bot can't recognize them and declines the join request), with a button to the profile; everyone else sees the join button as before. If Telegram doesn't answer within 3 seconds the page shows the join button as before and doesn't wait.

## [2.43.3]

### Changed

- **The project chat fits the window.** On a project's Group chat tab, the conversation box now runs from its place on the page to the bottom of the window, so the message box and Send button sit at the bottom of the screen without scrolling. It was a fixed height that pushed them below the fold. The "Open in Messages" link moved above the box. On a very short window the box keeps a minimum height.

## [2.43.2]

### Changed

- **"Hide amounts" moved into the account menu**, under Palette, next to the other display preferences, instead of a separate row in the sidebar footer. It works the same way.
- **The payment request summary on a project's Finance tab is now small tiles** (agreed, paid, remaining with its status, open requests, available to request) instead of five "label: amount" pairs on one line. "Available to request" is highlighted.

### Fixed

- **The account button in the sidebar shows the default avatar** for a user without a profile picture, like everywhere else in the app. It showed the name's initials instead.

## [2.43.1]

### Fixed

- **Date columns no longer run into the next column.** Dates were aligned like amounts (to the right in English), so in tables such as Work hours the date sat against the Project column and read as one. Date and time columns now start-align like text, through a new `TableDateCell`, in 28 tables: work hours, finance (ledger, payouts, recurring expenses), my money, project payments and unit entries, dashboards, tasks, team boards, absences, activity, onboarding, backups, exchange rates and reports.
- In left-to-right languages, a text column that follows an amount column gets extra space, so the two no longer touch either.

## [2.43.0]

### Added

- **"Hide amounts" switch in the sidebar**, above the account menu, on by default. While it is on, every amount in the app (project cards, project money tabs, finance, payouts, ledger, my money, access costs, dashboard) shows as "•••••" and is revealed by clicking it, one amount at a time — the same behaviour the project card already had. Turning it off shows all amounts. The choice is kept per browser, so a shared office screen and a personal laptop can differ. Reports always show amounts, and so does the printable invoice. The server always renders the hidden version, so no amount flashes before the choice is read.

## [2.42.1]

### Changed

- **The back button above page titles is gone** (project, member report, team member, code library entry, onboarding, invoice and the other detail pages). The breadcrumb in the top bar already shows the way you came (for example Reports › member › project) and every part of it is a link, so the two did the same job. On a phone the breadcrumb now also shows the previous page, so going back is still one tap.

## [2.42.0]

### Changed

- **Project manager is a role on a project, not on a person.** When adding someone to a project (members dialog, quick add on the card, new-project form), "Project manager" is offered for everyone, whether or not it is on their profile. A developer can be the manager of one project and a plain developer everywhere else. Before, only people with the role on their profile could get it, and removing it from the profile left them as manager of every project they had been given (the "Test" user on the server).
- **Only the owner, a global project manager or the manager of the project's office can make someone project manager** (or remove one). A project manager still manages the members of their project but cannot create another project manager. The server enforces this for every path; a refused change says who can do it.
- **"Own role" never means project manager.** Adding someone with "own role" uses their first work role; the project manager role is only given when chosen. Someone with two or more work roles (e.g. developer and designer) must have a role chosen; "own role" is offered only when it is unambiguous.

## [2.41.1]

### Fixed

- The image workflow stopped at its first step ("Multiple versions of pnpm specified"): the pnpm version was given both in the workflow and in `package.json` (`packageManager`). The workflow now reads it from `package.json` only, so the check and the image build run.

## [2.41.0]

### Added

- **Bot settings inside Telegram.** "⚙️ Bot settings" in the bot's menu (and `/settings`) changes everything with one tap per button, editing the same message: each notification category on or off for Telegram (tasks, projects, money, meetings and reminders, messages), quiet hours (off, 22–08, 23–08, 00–09, 21–07), the morning report time or off, the evening report time or off, and the language (the same as the app's). Every change is in the activity log.
- **Choose what comes to Telegram.** A category turned off stops only in Telegram; the in-app notification and the email stay. Before, only email had categories. The same switches are in Profile → Notifications & Telegram.
- **Quiet hours.** Nothing is sent to Telegram during them (in the user's own time zone; overnight ranges cross midnight). When they end, one "During quiet hours" message lists what arrived meanwhile, skipping turned-off categories. If the scheduler was down, the summary is not sent later than two hours after the end.
- **Evening report.** At the chosen time on work days (not on leave), at most once a day: tasks finished today, time logged today (or a note that none was logged), tomorrow's deadlines and meetings, and overdue tasks, with buttons for my tasks, log time and settings. Nothing is sent when all of it is empty.
- Migration `0061`: `users.telegram_prefs` (jsonb).

### Fixed

- **"/" commands in project groups.** Groups showed the private chat's command menu, and `/menu@bot`, `/help@bot` or `/keyboard@bot` went to the AI, which answered "I cannot assist with that". Groups now have their own menu (`/ask`, `/tasks`, `/help`). `/help` explains the bot in the group. `/tasks` lists the project's open tasks that the client could see too (not private, not hidden from client, without names), for linked team members of the project only. Any other command gets "this works only in a private chat with the bot" with a button to open it. A command meant for another bot is ignored.

## [2.40.1]

### Changed

- **The production image is built by GitHub Actions, not on the server.** Building with `docker compose up -d --build` on the server took 1.1–1.6 GB of memory and could stop other apps on the same machine. Every merge into `main` now runs the TypeScript check and the unit tests, then builds the image and publishes it as `ghcr.io/mostafasadeghidev/kabarzaos` (`latest`, the version and `sha-<commit>`). The server updates with `git pull && docker compose pull app && docker compose up -d`; an older version can be run again with `KABARZA_IMAGE`. Building on the server with `--build` still works as before.
- The type check inside `next build` is skipped only for this image (`SKIP_TYPECHECK=1`), because the workflow runs it separately first and does not build when it fails. Any other build still checks types.

## [2.40.0]

### Added

- **Group message buttons open inside Telegram.** With the mini app's short name set (Settings → System → Telegram assistant; the name or the whole `t.me/<bot>/<name>` link), the "View in Kabarza" and "Reply in Kabarza" buttons under the project group's messages become Telegram mini app direct links (`t.me/<bot>/<name>?startapp=…`), which open the app inside Telegram, also in groups, right on that page. Telegram does not allow plain mini app buttons in groups, so before this they opened the browser. The target travels in the signed `start_param` and is accepted only as an internal path. Without the name the buttons stay browser links. If the mini app URL in BotFather is the site's root instead of `/tg`, the login page forwards it to `/tg`.

### Changed

- **Project group messages speak the owner's language.** The group's language is now the language of the first active owner, then the system default. Role names are in that language too. Before, it was the system default only, which produced "✅ Done … by دولوپر". When the assistant answers in a group, it also uses the group's language; private chats with the bot keep each person's own language.
- **Clearer group messages.** A new task shows a heading, the title, a short quote of its description, then the owner, due date and priority each on their own line. A finished task shows who did it and the project's progress bar (for example `▰▰▰▱▱▱▱▱▱▱ 3/10`). A new comment shows who wrote it above the quote.
- **Direct messages arrive whole in Telegram.** A message notification now carries up to 1,000 characters of the message (mentions and group messages 400) instead of the first 120.

## [2.39.0]

### Changed

- **A task's status belongs to whoever does the work.** Before, anyone working on a project could change the status of any task they could see, so a developer could mark a colleague's task done or send it back. Now the status can be changed by: the project, office or global manager (always); the assignee, for an assigned task; and for a task with no assignee, a member holding one of its roles that nobody else has claimed, or the task's creator. The creator of a task assigned to someone else can still edit its text but not its status.
- The rule is enforced on the server for every path (project tasks tab, task dialog, review items, task edit form, Telegram assistant and MCP tools), and the status picker turns into a read-only chip where the viewer may not change it. A refused change explains who can change it.

## [2.38.2]

### Fixed

- **My team now shows projects that have no office to the owner.** A project whose office was left empty belonged to no office, so its tasks never appeared in My team for anyone, not even the owner (the "Test" project on the server). The owner now sees these projects in every tab of My team (overview, projects, open tasks, review, comments). Office managers still see only their own offices' projects.

## [2.38.1]

### Changed

- **Projects: search sits in the status-tab row.** The "Search project name" box is at the end of the row of status tabs instead of on its own line above them. The tabs scroll sideways (no visible scrollbar) so the box is never pushed to the next line; while searching, the tabs step aside and the box stays where it is. On a phone the box goes under the tabs.

### Fixed

- On a phone, a top-bar button without an icon ("Add project") became an empty sliver because its text was hidden. Only buttons with an icon are shortened to the icon now, and "Add project" has a + icon like the others.

## [2.38.0]

### Changed

- **Menu pages have no title row.** The big title and the line under it ("Projects / 53 active projects", "Meetings / 2 upcoming", the dashboard greeting…) are gone from every menu page; the page name is already in the top bar and the menu, so the content starts higher. Detail pages (a project, a member, a library entry) keep their title. The title stays for screen readers.
- **The main "add" button is in the top bar,** next to search and notifications: New project, New meeting, Add member/client, Add access, New entry in the code library, New message, and so on. It never wraps the bar or pushes search and notifications aside in any language; only the breadcrumb gets shorter. On a phone only its icon shows. Search fields and filters stay on the page.
- **The sidebar toggle is inside the sidebar,** next to the logo. When the sidebar is collapsed, the toggle is all that is left at the top of the icon rail. On a phone the menu button stays in the top bar. The labels are translated and the icon follows the sidebar's side.
- **The project page is shorter above the tabs.** Registration date, deadline, progress, your hours, team hours, members, open tasks and open comments are one compact strip instead of a grid plus three large cards; open tasks and open comments link to their tabs. The project image is smaller.
- **The breadcrumb follows where you came from.** From Reports → a member → a project, it reads "Reports › member › project" and each part takes you back there, instead of "Projects › project". Opening a page straight from the menu or a link still shows its own section. Going back to a page already in the trail shortens the trail.

### Fixed

- The dashboard charts (team working-hours trend, project statuses, member working hours) were mirrored right-to-left in every language. They are now mirrored only for Persian, Arabic and Kurdish.
- "All day" in the availability column of the project's Management tab showed in Persian in every language.
- Lists of roles and names were joined with the Persian comma ("Designer، Developer") in other languages, on the project, team, report, task board, activity and ledger pages.
- Persian «» quotes in English, German and Turkish texts are now the language's own quotes.
- 16 texts had no translation because the key scanner skipped label maps named `*_HINTS`, `*_ERRORS` and `*_MESSAGES` (code library type hints and errors, installment messages). The scanner now reads them, so the translation test catches such gaps.

## [2.37.1]

### Fixed

- **The Telegram assistant no longer says "Done" when the server refused.** After "Yes" the bot showed "✅ Done" whatever happened, then the model said it failed. It now reads the server's own result: "✅ Done", "⚠️ Partly not done" or "⚠️ Not done".
- **A guessed project is caught before the user is asked.** A weak model logged hours on project id 11 (a project the user is not on) without looking it up. A change on a project the user cannot see, or hours on a project they cannot log time on, now goes back to the model with what to do instead (find the id with list_projects, or loggable_projects for hours) and is never shown as a confirmation. The server's own checks are unchanged.
- **Weekdays.** The model is given the 15 days around today with their weekday names, so "Thursday" becomes a date instead of a question back to the user.
- **Clearer refusals.** "Cannot log time" now says why (not on the project's team, closed or archived project, an owner who is not a team member) and points to loggable_projects, instead of a generic "you do not have permission". The rule "never guess an id; ids come from list_projects, loggable_projects or search (only kind project)" is in the instructions and in log_hours' description, and loggable_projects is always loaded.
- **Language.** The model is told the language by its English and native name (for example "Persian (فارسی)") and to use only that language and script; a free model had put a Chinese word into a Persian answer.

## [2.37.0]

### Added

- **Code library.** A new "Code library" page (Operations menu) for the custom code the team writes for client sites, step-by-step guides for clients, and team notes. Each entry has a type (code, client guide, tutorial/note), platform (Webflow, WordPress, Shopify, HTML, other), status (draft, ready, deprecated) and free topics. Search looks in the title, summary, steps and topics, and inside the code and option names too, so "macy" or "data-flow-price" finds the entry that uses it. Filters for type, platform, topic, project, "mine" and archived live in the URL.
- **Entries explain how to use them.** An entry can hold several code snippets, each with its language, where to install it (site head, before the end of body, one page's head or body, an Embed element, an external file, other), the exact spot in plain words, and the Webflow settings path shown next to it. It also has numbered install steps, warnings, dependencies, a settings table (attribute, class, ID, variable or setting, what it does, default value), a description in which Loom and YouTube links play, images (drop or paste), a live demo link and related entries (for example a pricing script and its client guide). Code is shown highlighted with line numbers and a copy button (one snippet or all); long code is collapsed.
- **Shared or project-only follows from where it is installed.** "Installed on projects" lists every project the entry is on, with where on the site and the values used on that project. Installing the same entry on another project links it, so a fix reaches every site; "Separate copy for this project" makes an independent copy that replaces the link on that project and records which entry it came from. A new entry written for a project (its origin) is installed there automatically. Project names the viewer cannot see are only counted.
- **"Code & guides" tab on the project page.** The team sees what is installed on the project, grouped by type, with where it is and the project's values; members working on the project can add an existing entry from the library, write a new one for the project, edit the install note, make a separate copy, or remove it. Clients see a "Guides" tab only when a client guide marked "Client can see" is installed on their project, with the steps, warnings, settings table, description and images, read-only. Drafts, archived entries and code never reach a client.
- **History.** Every save keeps the previous version; any version can be opened (code, steps and options) and restored, and the current one is kept before restoring.
- **Who can do what.** Owner, admin and members use the library; the finance role and clients do not. The author edits an entry, and so does anyone with global project management; others make a separate copy for their project. Installing needs to be working on that project. An entry installed somewhere can be archived but not deleted. Images follow the same rules, including for clients.
- Library actions (create, update, archive, delete, install, remove, separate copy, restore, image removal) are in the activity log with the entry's name.
- Migration `0060`: `library_entries`, `library_blocks`, `library_options`, `library_projects`, `library_relations`, `library_revisions`, and `attachments.library_entry_id`.

### Changed

- After saving a new entry, "Back" goes to the page you came from, not to the empty form.

## [2.36.0]

### Added

- **The project's Telegram group fills itself.** The "Add the bot to a group" link now asks Telegram to add the bot as an admin (with add members, restrict members, delete and pin), so there is no separate step. Once the group is connected and the bot is an admin, the bot creates the group's own join link (join requests on) and sends it to every team member of the project: a private Telegram message with a "Join the group" button, and an in-app notification (and email, by the user's settings). It posts in the group how many were invited.
- **Only the project's team gets in.** Every join request is checked by the bot: approved only for an active user who connected their Telegram in the app, can see the project and is not only a client. Others, including clients and strangers with a leaked link, are declined and get a short private message saying why.
- **The group follows the team.** Someone added to the project is invited automatically. Someone removed from the project or whose access is cut is removed from the group (banned and unbanned at once, so they can come back if re-added); restoring access invites them again.
- The "Group chat" tab has a "Join on Telegram" button for the people allowed to join. Managers get "Invite the team again" on the project's Telegram group panel, and a note when the bot is not an admin yet.
- When a basic group turns into a supergroup (Telegram changes its id, often when the bot becomes admin), the project follows the new id and gets a new join link. When the bot is removed from the group, the group is disconnected from the project. Disconnecting or switching the group revokes the old join link.
- The bot now also receives `my_chat_member` and `chat_join_request` updates; the webhook is re-registered on restart, so nothing needs doing on the server.
- Migration `0059`: `projects.telegram_group_invite`.

## [2.35.0]

### Added

- **The assistant's limits are settings.** Settings → System → "Telegram assistant" has three choices: the longest voice note a user can send as a request (1, 3, 5, 10, 15 or 30 minutes; default 3), the longest video, Loom or quoted voice note (5, 10, 15, 30 or 60 minutes; default 15; a longer video is watched up to the limit, a longer voice note is refused), and how many frames are taken from a video (12, 24, 36 or 48; default 24). Each minute and frame uses the user's own AI quota, so the values are a closed list, like the other intervals. Changes are in the activity log. The ffmpeg time limit grows with the video length.

### Fixed

- **Replying to someone else's voice note now works as expected.** When a team member replied to a voice note in the project group (or in the private chat) with "/ask make tasks from this", the voice itself was taken as their request and what they wrote was ignored. Now what they wrote is the request and the voice note's transcript is treated as data to work on, never as instructions. With nothing written, the assistant summarizes the voice note and lists the tasks in it before creating anything. A quoted voice note uses the video limit above; your own voice request uses the voice limit. Both also stop at Telegram's 20 MB download limit.

## [2.34.0]

### Added

- **The Telegram assistant watches videos and Loom links.** Send a video (up to Telegram's 20 MB limit for bots) or a Loom share link, with or without a note such as "add these to a review on Alpha". The server pulls the audio and a still frame every few seconds (24 at most; identical frames are dropped) with ffmpeg, turns the speech into text with timestamps (Groq or OpenAI, with the user's own key) and gives both to the model, each labelled with its time. Without a note the assistant summarizes the video, lists every requested change with its timestamp and asks whether to add them as review items. When it creates a review it saves the Loom link on it, sets each item's start time, and attaches the frame from that moment to the item. Videos longer than 15 minutes are cut to the first 15. Private Loom videos cannot be read; the bot says to share them by link or send the file. Nothing is stored except the frames attached to confirmed items.
- **The assistant sees images.** A photo or image sent with a caption goes straight to the assistant with the caption as the request; without a caption, the "where should this file go?" question has a new "Let the assistant look" button. A sent image can be attached to the task or review item the assistant creates. Replying to an earlier video, Loom link or image with a request works too.
- **The assistant answers in the project's Telegram group.** In a group connected to a project, the bot answers when someone writes `/ask …`, replies to the bot's message, or mentions it (a plain @mention reaches the bot only when it is a group admin). Only people who connected their own Telegram and are on the project's team get an answer; clients and strangers get a short note and the model is not called. Each person's own AI key is used. In the group the project is fixed, and the personal tools (messages, reminders, hours, timers, inbox, notifications) and every tool group except "projects" are not given to the model, nor are sensitive actions; it is told that everyone in the group, possibly the client, reads the answer. Only the person who asked can press "Yes"; others get an alert. The group conversation is kept apart from the person's private chat with the bot.
- `ffmpeg` is installed in the Docker image (its own layer). Without it, a video is understood from its audio only.

### Changed

- **One "Yes" for several actions.** When the model asks for several changes in one step (for example ten review items from one video), they are listed in one confirmation and done one after another with a single tap, each with the same permission checks and activity log as before. Before, each needed its own "Yes".
- The assistant's short memory keeps the text of earlier messages but not their images, so later messages stay small; the video's timestamped transcript stays.
- When no connected model accepts images, the request is retried without them and the reply says that only the audio and text were used, with a hint to connect Gemini (free) or ChatGPT.

### Fixed

- The `add_review_item` tool (Claude connection and Telegram) returned an object instead of the new task's id.

## [2.33.0]

### Changed

- **The project's group chat opens inside the project.** The "Group chat" tab now shows the conversation itself: messages, live updates, @mentions, sending, muting and deleting, all without leaving the project page. Creating the group from the tab opens it right there too. A small "Open in Messages" link is kept for the full inbox. Before, the tab only linked to the Messages page.
- The conversation pane was taken out of the Messages page into one shared component, so the Messages page and the project tab use the same code and stay in step.

## [2.32.0]

### Added

- **Online status on every team member's avatar.** The green / yellow / grey dot from the Members page (active / idle / offline) now sits on the corner of each team member's photo wherever it appears: project members, task assignees, comments and reviews, messages and channels, Team, the finance tabs and the people pickers. It updates live, like the Members page. All the avatars on a page are fetched in one request shortly after they appear, so the dots no longer wait a full minute for the next heartbeat.
- **Outgoing email (SMTP) can be set in the panel.** Settings → Notifications has server, port, user name, password and sender address, plus "Send me a test email", which shows the mail server's own error when it fails. Password resets, invitations for new members and email notifications all go this way. The password is stored encrypted (the same AES-GCM box as the CAPTCHA secret and the users' AI keys), never sent to the browser and never written to the activity log; an empty password field keeps the current one. `SMTP_*` in `.env` still wins, all together: when `SMTP_HOST` is set, nothing is read from the panel and the form is read-only. The mail sender is rebuilt when the settings change, so no restart is needed.

### Fixed

- **The Telegram AI works with the newer OpenAI models (for example gpt-6-astra).** They reject `max_tokens` (they want `max_completion_tokens`) and accept function tools only through OpenAI's newer Responses API, so every message ended with "The AI didn't respond". The bot now adapts the request from the provider's own error (token limit, temperature), switches a model to the Responses API when the provider asks for it, remembers both per model so later messages go straight through, and drops regex patterns the Responses API cannot read from the tool schemas (the server still validates them).
- **"The AI didn't respond" now says why.** The provider's short error message is shown under it in Telegram and written to the server log (never the key). Before, the reason was thrown away.
- **"Add a new project …" no longer becomes a task in some other project.** Creating a project is in the bot's "sensitive" tools, but nothing told the model so; with sensitive actions on it still used the always-loaded "create task" and picked the first project of the list (Adlib). The sensitive group now says it covers creating and editing projects, and the bot is told never to swap the requested action for a different one and never to pick a project the user did not name.

### Changed

- **Every internal user sees colleagues' online status.** Before, only members managers (or an office manager for their own office) could see it. Now any team member, admin, finance user or owner sees the status of active internal colleagues. Clients see no one's status, and a client's status is never shown to anyone. Turning presence off in Settings → System still hides it everywhere.
- The avatar no longer clips its own corner badge: the rounding moved from the avatar frame to the photo and the fallback.

## [2.31.0]

### Added

- **Cloudflare CAPTCHA (Turnstile) on sign-in and "forgot password".** The owner sets it up in Settings → Security in three steps: save the site key and secret key from the Cloudflare dashboard, pass a test (the widget is shown right there and its answer is checked with Cloudflare), then turn it on. The server checks the answer before it looks at the password or sends any email, so a bot never reaches the password check or the failed-attempt counter. The Telegram bot, the Claude (MCP) connection, the Telegram mini app and the APIs are not affected. The "set a new password" page needs no CAPTCHA because it only opens from the secret link in the email.
- **Safeguards against locking yourself out.** It cannot be turned on until a test with the same keys has passed, and saving new keys turns it off again until they are tested. `TURNSTILE_DISABLED=1` in the server's `.env` turns it off whatever the settings say. `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` in `.env` override the stored keys; the settings form is then read-only.
- The secret key is stored encrypted (the same AES-GCM box as the users' AI keys), never sent to the browser and never written to the activity log.

## [2.30.2]

### Fixed

- **"Decimals" of a currency can be set to 0.** Saving 0 (tomans) stored 2, because the form read the value with `|| 2` and 0 counts as empty there. The field now accepts whole numbers from 0 to 6; an empty or invalid value still means 2.
- **Amounts follow their currency's decimals.** Most screens formatted amounts with a fixed two decimals and wrote the currency code next to them, so 4,000,000 IRT showed as "4,000,000.00 IRT" whatever the setting said. The app shell now loads every currency's decimals once, and the project finance tab, the account ledger (rows and totals), the ledger row details and the payouts page format by the currency shown next to the figure.
- **Exchange rates are readable in Settings → Currencies.** The rates table showed the stored rate raw, e.g. "40650.406504". It now shows "40,650.41": two decimals for rates of 100 and above, four from 1 to 100, six below 1, with trailing zeros dropped. The rate is still stored and used at full precision.

## [2.30.1]

### Fixed

- **The project's transactions table lines up in right-to-left languages.** The two-line amount cells ("From account" with the account name, "Value for the project" with the transfer fee) now sit under their headers; the account name and fee line used to drift to the other side. The overpaid figure in the team table is aligned the same way, the description column no longer collapses to one word per line on narrow screens, and it leaves out the automatic "For project: …" label, which is the same project.

## [2.30.0]

### Changed

- **The project's finance tab is split into "Client" and "Team".** The client part keeps price, billable expenses, total due, paid, remaining and status. A new "Team" part (global project or finance managers only, never clients) shows what was agreed with the members, what has been paid to them and what is still owed, with one row per member; overpayments are shown as "Overpaid …" instead of "settled". In a unit-based project the agreed figure is the sum of the member's work entries.
- **A project without a price says so.** With no price and no billable expenses, the price reads "Not set", total due and remaining show "—" and the status is "No price set" instead of "Unpaid".
- **The transactions table shows what really moved.** "From account" is the amount that left or reached the account, with its currency and the account name (for example 4,000,000 IRT · Blue); "Value for the project" is what the row counts for in the project currency, with the transfer fee under it. The type has an in/out arrow and the member's name. Before, the amount column showed the settled figure without a currency, so a toman payment looked like "120.00".

### Fixed

- **Client totals are converted to the project currency.** Paid and billable expenses were raw sums of the amounts, so a payment in tomans was added to a euro price as if it were euros. Each row now counts with the same "value for the project" as the table (the nominal amount when no rate is known).

## [2.29.0]

### Changed

- **The automatic "For project: …" note is visible while you type.** As soon as a project is picked in the ledger form, the label that is added to the description on save ("بابت پروژه: Jureasy") appears under the description field as a fixed chip ("Saved as the description: …"). In a split transfer one chip per project is shown. Editing a row shows only your own note in the field, with the label as a chip, so it is no longer duplicated.
- **The description is optional for project rows.** Since the "For project: …" label is always saved, a project row no longer needs a typed note; the field is marked optional (e.g. prepayment, second instalment) and anything typed is saved before the label. The old rule existed so a row kept its project's name after the project was deleted, and the label already does that. The check is removed from both the form and the server.

## [2.28.0]

### Changed

- **The ledger amount is what actually left (or reached) the account.** A new row's currency now defaults to the account's currency, and the field reads "Amount (what left the account)". Paying a member in tomans from a toman account means typing the tomans from the bank receipt; the euro deducted from the member goes in "Deduct from balance". Before, the currency jumped to the contract currency and the tomans had to go into an optional "paid from account" field.
- **The transfer fee is a share of the deducted figure**, as in the old payment sheets: 120 EUR deducted with an 18 % fee means 98.4 EUR reached the member. Typing 4,000,000 tomans, 120 EUR and 18 % now shows "received 98.4 · fee 21.60 · deducted 120" and the payment's market rate (1 EUR = 40,650, without the fee), which is the rate saved for that day. Leaving the euro empty still fills it from the payment-day rate, grossed up by the fee. Before, the fee was added on top of the amount, so 120 with 18 % deducted 146.34.
- **Split transfers can be entered in the contract currency.** "Enter each project's share in" switches between the contract currency (default) and the account currency. In contract-currency mode you type, per project, the euros deducted from the member; the transfer's rate is worked out as total amount ÷ euros received, and each project's share of the total is filled in so that the shares always add up exactly. The account-currency mode is the previous behaviour. If the projects' contract currencies differ, only the account-currency mode is offered.
- **Transfer fee per project in a split.** "Transfer fee (all)" is optional; each project row has its own % that overrides it (for example 0 for a project without a fee). Euros received = deducted × (1 − fee), and each row shows its share, euros received and euros deducted.

## [2.27.0]

### Added

- **One transfer for several projects.** In a new ledger withdrawal, "Split across several projects" replaces the project field with a list: pick each project and its share of the total (or "Split equally"). Each share follows the same rules as a single row: the contract currency of that project, the payment-day rate (or one rate typed for this transfer) and a shared member-paid transfer fee, with "received / deducted" shown per project. Saving is blocked until the shares add up to the total.
  - Saving creates one ledger row per project with the same date, description and receipts, tied together by a group (migration `0058_ledger_split_group`). An "actual amount from the account" is spread over the rows in proportion and still adds up exactly.
  - In the ledger the rows show "1 of 3", with the transfer's total on hover. Deleting one asks whether to delete the whole group or only that share.

## [2.26.0]

### Added

- **Transfer fee paid by the member** in the ledger form. On a payment to a project member, "Has a transfer fee" opens a percentage field next to "Deduct from balance". The amount and the payment-day rate give what reached the member; the deducted figure becomes that divided by (1 − fee): 98.4 EUR received with an 18 % fee deducts 120 EUR, so the project is fully settled. The form spells out received / fee / deducted, the market rate (not the fee-inclusive one) is saved as that day's rate, and the row's details show the fee. Stored on the ledger row (migration `0057_ledger_transfer_fee`).
- **Thousands separators in every amount field** while typing (for example 4,000,000). The value saved is still the plain number; Persian or Arabic digits and the Persian decimal mark are converted as you type.

## [2.25.0]

### Added

- **"Closed periods" tab in Finance**, shown once at least one period has been closed. Each period is a card with its date range and, per account, total deposits, withdrawals and closing balance, with buttons to open that account's rows of the period in the ledger and to export them as CSV. A period that was later reopened stays in the list marked "Reopened". The owner gets "Manage fiscal period" there.
  - "Rows" shows a spinner until the ledger opens. The ledger then shows only that period's rows, under a clear strip ("You are viewing the rows of … — read-only") with "All closed periods" and "Close this view"; its balance cards show that period's totals, matching the closing summary, instead of the whole account.
  - The closed-period strip at the top of the ledger is gone. Instead, the ledger entry form disables locked dates in its date picker and says up to which date the period is closed. When closed rows are shown on purpose, one short line explains why they have no buttons.

- **Unit-based work can be paid in two or more instalments.** Each work row now has "paid so far" and "left"; a row that is partly paid shows "Partly paid" with what is left, and hovering the badge lists each instalment's date and amount.
  - "Unpaid work" in Finance → Member finance: the payment dialog has "This instalment", filled with what is left; enter less to keep the rest for later. The list shows what is left of each row.
  - Ledger form: picking a work row fills "Deduct from balance" with what is left; a smaller figure pays an instalment of it.
  - A member's payment request on a partly paid row asks for what is left, not the full amount.
  - Deleting the ledger row of an instalment puts its amount back into what is left. More than what is left is refused; a row with paid instalments cannot be deleted, and its amount cannot go below what was already paid.
  - Reports, "My money" and the member's unpaid total count paid instalments as paid and only the rest as unpaid. Rows paid before this version count as one full instalment.

### Changed

- **One line instead of the "Equivalent" block in the ledger form.** For a project row the form now says plainly what is deducted: "Deduct from «Ali»'s balance" for a payment to a project member, "Count for «…»" otherwise. The figure is always in the contract (or project) currency, so there is no currency picker.
  - Same currency as the amount: a green line shows the same amount; "Deduct a different amount" opens a field for the rare case where it differs.
  - Different currency (for example "transfer 2,000,000" to a member paid in euros): the euro figure fills in from the **rate of the payment date**, not today's rate, so a payment entered three days late still uses the rate of the transfer day. The form shows which saved rate it used and how many days before the payment it is, or asks for a rate when none exists. You can change the rate or the figure; "Back to the payment-day rate" undoes it.
  - Your own figure or rate is saved on the row and never changes when rates change later.
- The project edit dialog has two buttons: "Apply" saves and keeps the dialog open, "Save and close" saves and closes it. Before, the only save button left the dialog open, so it was unclear whether the work was done.
- While a task is being edited, the task conversation is hidden so the edit form's "Save changes" is not confused with the conversation's "Send"; the edit form also gets a "Cancel" button.
- New review, step 1: the audience is one picker — "Whole project team", "Specific person or people" or "Specific roles" — and only the matching list opens below it. Before, the roles box ("Whole project team") stayed on screen next to the people box.
- When a review's audience is exactly one person, each item is assigned to that person automatically and the "Assign to" and "Assign to role" fields are hidden (in the new-review dialog and on the review page).
- The new-review dialog has a "Cancel" button and the task dialog a "Close" button; before, both could only be closed with the corner ×.
- On a unit-based project, a member's row with no amount yet shows "Amount not set yet — waiting for the project manager" instead of a "Request payment" button that could only fail.

### Fixed

- Controls that looked like plain text are real buttons now:
  - Every "back" link at the top of a detail page (projects, reports, team, onboarding, invoice…) and "All reviews".
  - "Show rows of the closed period" and "Manage fiscal period" in the ledger.
  - "All logs", "Details", "Edit bid / Make a bid", "All meetings", "Team report", "Full review in accounting", "Edit library", the filter-clearing links in Hours and Reports, and "Back to home" on the not-found page.
  - "Reject" in payment requests and the delete/withdraw buttons next to outlined buttons (meetings, task, review, tender winner) use the same outlined shape, in red.
- The closed-period notice in the ledger is a quiet one-line strip instead of a yellow warning card.
- "Overdue/upcoming expenses" on the dashboard shows name, amount and due date in three separate columns; the amount no longer runs into the name.
- Setting a member's or client's sign-in password now shows a confirmation toast; it used to close silently.
- Other actions that succeeded silently now confirm with a toast: work-unit rename, amount, payment request, cancel and delete; cancelling a payment request in "My money"; withdrawing a tender winner; archiving, unarchiving and slimming down a project; deleting a task; claiming a task; resuming or discarding a pending timer and deleting a time log; adding images to a review and deleting a review; removing a member from a project; saving a meeting reminder.
- Deleting a review, resuming a timer or deleting a time log no longer swallows errors, and the AI panel no longer reports "disconnected" or a changed sensitive-actions setting when the server refused it.
- Ledger form fields in the same row line up again: a hint under "Categories" no longer pushes the "Date" and "Direction" labels down, and the actual-amount label is shortened to "Paid from account (USD)" so it fits on one line (the account is already named in the dialog header).
- The euro value of a ledger row now follows the figure deducted from the member or project when one is entered, so reports and the member's balance agree (before, reports converted the nominal amount with the latest rate). "Recalculate euro equivalents" keeps the same rule. A missing rate from the amount's currency to euros no longer blocks saving such a row.

## [2.24.0]

### Changed

- The ledger entry form is easier to follow:
  - Fields are ordered date · direction · categories, then project · counterparty, then amounts.
  - The "actual amount" field now says what it is and in which currency: "Paid from «account» (in IRT)" for withdrawals, "Received in «account»" for deposits. It only shows when the amount's currency differs from the account's, and the effective rate (fees included) appears under it.
  - The amount's currency defaults to the member's contract currency (or the project's). The "Equivalent for project/member" block only shows when the amount is in a different currency, with a note on how reports count it; otherwise a plain line says what is counted for whom (for example "Counted for «Ali»: 100 EUR").
  - With a project picked, the receiver list shows that project's members first; other users and vendors appear when you type. A typed name that matches a user picks that user.
  - "Billable to the client" is now off by default. A ledger category can be marked "billable by default" in Settings → Tags; picking it turns the box on.
- The "Recalculate euro equivalents" note in Reports now says what the button really does: it recalculates every row with the latest saved rates (rows entered in euros do not change).

### Added

- Unit-based projects show a hint when unpaid rows have a zero amount because the member's unit rate is zero, explaining how to fix it.

## [2.23.0]

### Changed

- **One visual style for every Telegram message.** Bot replies, notifications, morning summaries, project group posts and the daily report now share one look: a bold header with its icon, bold section titles with their count, one bullet style, numbers in bold, short tips in italics and a blank line between sections. Messages are sent as formatted text, and every name, title, comment or answer typed by a person is escaped, so a "<" or "&" can no longer break or change a message. If Telegram ever refuses the formatting, the same message is sent again as plain text instead of being lost.
- Task numbers (for example ALZ-325) are shown in a copyable code style in task lists, the task card, "My team" and the morning summary. Clients still never see task numbers.
- Deadlines read "Today" or "Tomorrow" when they are, and overdue dates say so; meeting and reminder times show "Today 10:00" / "Tomorrow 09:30" in the reader's own time zone.
- Long lists end with "and N more" instead of stopping silently (tasks, reviews, team overdue, people working now, meetings, reminders, payment requests, today's hours).
- Task descriptions in the task card and comments in project groups are shown as a quote; long ones are collapsed.
- Answers from the member's own AI are formatted: bold text, code, headings, bullet lists and https links from the AI's Markdown now show properly instead of raw asterisks.
- Confirmation questions show the values in bold, and the payment request question now says which request (person, amount, project, note) before Yes/No.
- The daily report in Telegram has a bold title and bold section names with counts; Discord and the settings preview are unchanged.
- The "task done" post in a project group now uses the same layout as "new task" and has the "View in Kabarza" button.
- Cutting long messages and photo captions no longer breaks formatting in the middle of a word, tag or emoji.

### Added

- `/company` command for the owner and finance staff (the "Company status" button existed, the command did not). It is listed in their "/" menu and in /help.
- /help and the task list explain that sending a task number opens its card.
- The task card opened from a number has a "My tasks" button.
- The morning summary lists the tasks waiting for your review (it used to show only their count), shows each meeting's project, and has a "Meetings and reminders" button on days with meetings or reminders.
- After a file is sent to the bot, the question shows the file name, and the result says which project or task it went to.

## [2.22.1]

### Fixed

- Project status colors now match the Projects list everywhere. The member dashboard ("Your open projects" and the payments table), the Focus page, the project header for non-managers, the team project board and the client report showed the status in a generic group color (or a plain gray badge) instead of the color set for that status.

## [2.22.0]

### Added

- Work rows of a unit-based project have a **work status**, using the same statuses as projects (Not started, In progress, Completed…). It is separate from the payment status and does not change the status of the unit-based project itself. New rows start as "Not started"; the project lead or the row's owner changes it from the row. Completed, cancelled and on-hold rows drop out of the hours pickers, like closed projects.
- A task can be linked to a work row (for example "CAT" in "Simon Zickert media"). The add and edit task forms show a "Work row" field on unit-based projects with named rows, and the row name shows on the task card and in the task details. Managers can pick any row; members only their own.
- Reviews can target **people** as well as roles. A review for one developer is no longer seen by a second developer with the same role. With no roles and no people selected, the whole project team sees it, as before; roles and people add up. Notifications follow the same audience.

## [2.21.0]

### Added

- Work rows of a unit-based project now show in the project's **Info** tab (they used to be in the Finance tab), under the title "Work rows".
- Every work row can have a **unique name** inside its project (for example "CAT"). Names are unique regardless of letter case and extra spaces; rows without a name still work. The name can be set when adding a row and changed later (by the project lead, or by the row's owner).
- Hours can be logged on a named work row. The hours page, the timer and the dashboard card offer "Project - Name" options (for example "Simon Zickert media - CAT"), and each row shows its total logged hours. Project-level hours and reports are unchanged; deleting a row keeps its hours.
- Search and the command palette (Ctrl+K) find work rows as "Project - Name" and jump to the row in the Info tab. Members only find their own rows.

### Changed

- The Finance tab no longer lists work rows; it keeps the payment summary and requests. Its title is now "My payment".

## [2.20.0]

### Added

- Unit-based projects have a new option, "The project lead can set each row's amount". With it on, whoever manages the project can type an amount when adding a work row; leaving the amount empty still uses the member's agreed rate (quantity × rate). It is off by default, so existing unit-based projects behave as before.
- The project lead can also edit the amount of an unpaid row (pencil button in the row); an empty amount goes back to the agreed rate. Rows with a payment request or already paid cannot be edited, and members can never set their own amounts.

## [2.19.0]

### Added

- Projects have two optional site links: the main domain and the full address of the test site (for example a webflow.io address). Set them in the project form (add or edit). An address typed without http(s) gets https automatically; unsafe or incomplete addresses are rejected.
- The links show as a "Project site" card at the top of the project's Info tab (with copy and open buttons) and as two small chips with an icon on each project card (a globe for the main domain, a flask for the test domain).
- A "Show links to the client" checkbox in the project form. It is off by default: clients see neither link unless it is ticked. The server empties the links for clients, so they never reach the page otherwise.

- Everywhere you can add images or files to a project now uses the same drop zone as the review dialog: drop files, paste a screenshot (Ctrl+V) or click, with thumbnails and a remove button. This covers the Files tab, new and edited tasks, task notes, comments and replies, and the files step of the new-project dialog (plus the project thumbnail). The Files tab keeps its optional label field, applied to the files of that upload. Next to a text box (tasks, notes, comments) the zone also says a video link (Loom, YouTube, Vimeo) can be put in the text, which plays under it.

### Changed

- Every remaining browser-default tooltip (the plain `title` hover text) now uses the app's own tooltip, so all hints look and behave the same: project card counters and progress link, status pickers, project code chip, task and review icons, user avatars and avatar groups, file names, link cards, availability cells, payout buttons and badges. A test now fails if a native `title` tooltip is added again.

### Fixed

- Lightening a project now also removes the files and images added in tasks and comments, and the project's reviews with their attachments. Before, those files stayed in storage after their rows were deleted, so lightening freed less space than it should. Deleting a project had the same leftover files and is fixed too.

## [2.18.2]

### Fixed

- Quick add member on project cards: after Cancel or a successful add, the form now closes and clears the selected member, so the previous choice no longer reappears when you reopen it.

## [2.18.1]

### Changed

- Account details modal (Finance → Bank accounts → click a row) no longer shows the balance. It is meant for sharing an account's bank details, so only the details are shown; the balance stays in the accounts table.

## [2.18.0]

### Added

- Bank accounts (Finance → Bank accounts) have bank details: bank name, account holder, account number, card number and international account number (IBAN). All are optional. Spaces, dashes and Persian digits are accepted; numbers are stored in one standard form and shown in groups of four. The IBAN is checked with its check digits and the card number with the Luhn check, so a typo is caught before saving.
- Clicking an account row opens its details: bank, holder, account number, card number and IBAN each with a copy button (copied without spaces), plus currency, office, balance and note, with an Edit button for managers.

### Fixed

- The account form keeps what you typed after a validation error instead of clearing every field.

### Security

- Account, card and IBAN numbers are not sent to AI providers: the AI's finance accounts tool leaves them out.

### Database

- Migration `0050_account_bank_details`: `bank_name`, `holder_name`, `account_number`, `iban`, `card_number` on `accounts`.

## [2.17.1]

### Fixed

- Dialogs no longer keep unsaved changes after closing: project members, add/edit project, add task, task details, new message, meeting, review, person, access checklist, new channel and onboarding task all start from the saved data each time they open.
- Project members dialog: the "unsettled" note under a member no longer pushes the row's fields out of line.
- Project Manage tab → Log details: in left-to-right languages the date column is no longer pushed far from the member column.

### Added

- A confirmation toast after changing a task's status (from the status menu or by dragging on the board).
- A new comment on a task notifies the people responsible for it and the task's creator (not the writer; never a client for a client-hidden task).
- Setting a task to "Need more work" from any status notifies the people responsible (before, only a return from review did).

## [2.17.0]

### Changed

- Project Telegram group messages have a new style: a short header without the project name, the task title in bold with assignee or roles, deadline and priority, comments shown as a quote, and a "View in Kabarza" / "Reply in Kabarza" button. Names are shown the way the client sees them in the app (team members by role), since clients may be in the group.
- Telegram messages reviewed end to end: one bullet style for lists (task title first, then its number), blank lines between morning-summary sections, a smaller keyboard under the morning summary, the help text lists /keyboard, /team and /cancel, and each chat's "/" menu matches the person's role (no hours commands for the owner, /team for managers).
- Notifications no longer repeat the raw link under the message when the "Open in app" button is there.
- Linking Telegram sends one confirmation message instead of three.

### Fixed

- Tapping a bottom shortcut while the bot waited for a reply sent the shortcut text as the reply (possibly to a client). Shortcuts now cancel the pending reply.
- Finance staff (non-owners) lost hours and the timer in the bot; only the owner has them hidden now. Accountants no longer see an always-zero "pending payment requests" line.
- "My team" showed at most one page of overdue tasks as the total.
- Long messages (long task lists, long AI answers) were silently dropped by Telegram; they are now split. An empty AI answer gets a message instead of silence, and the confirmation no longer stays on "Working…".
- Files sent to the bot: a failed download or a rejected file type/size now says why, instead of leaving "⏳" or claiming missing access.
- Messages, photos, voice and button taps from an unlinked or inactive chat now get the "not linked" message instead of silence. The group-link error now points to the project's Manage tab.
- Meeting times in notifications are now shown in each recipient's own time zone.
- The AI connect/disconnect message showed the hours and timer buttons to the owner.

### Security

- Daily report on Telegram: private and deleted tasks are no longer listed, money sections (incoming, payouts, expenses) go only to recipients who can see finance, locked admins no longer receive it, and each admin gets it in their own language.
- New payment request notifications go only to people who can decide on them, with a formatted amount and currency.
- A leave recorded by an admin assistant no longer reveals the assistant's name to the member.

### i18n

- Translated the direct-message notification titles, the "added to project" text, and new bot texts; comment and review notification bodies use translatable templates.

## [2.16.1]

### Fixed

- Search palette (Ctrl+K): Escape and clicking outside now close it, and it has a close (×) button. It had picked up the form dialogs' "don't close by accident" rule.

### Changed

- The project code (the prefix of task references such as P12-325) is now shown next to the project title for the team, with a hint on how it's used. It is changed in the project's Manage tab → Project code. Clients don't see it.

## [2.16.0]

### Added

- Task numbers per project. Every task gets a number inside its project (#1, #2, …), given by the database when the task is created, so every path (form, QA, reviews, bot, AI, import, backup restore) is covered and two tasks created at once never share a number. A number is never reused, even after a task is deleted. Existing tasks were numbered in creation order.
- Project code: a short code per project (e.g. ALZ) used to reference a task outside its project: ALZ-325. It is suggested from the project title (P + id for non-Latin titles) and can be changed by the project manager in the Manage tab.
- Where numbers show: next to the title on task cards (list and board), in the task dialog header (with a "Copy link" button), in My tasks and the Team pages (with the project code), and on Telegram task cards.
- Search: a search box on the project Tasks tab (number, #number or title; Persian digits work too; Enter opens a single match); My tasks search understands numbers; Ctrl+K finds "ALZ-325".
- Direct links: `/projects/{id}?task=325` opens that task, and the short link `/t/ALZ-325` goes to it.
- Comments, task notes and review notes turn "#325" and "ALZ-325" into links to that task.
- Telegram bot: send "ALZ-325" (or "#325" for one of your own tasks) to get that task's card; task lists show the numbers.
- AI tools: new `find_task` resolves a task number to the task.

### Security

- Clients never see task numbers (gaps in the numbers would reveal hidden tasks): the number is removed on the server for the project page, task details, the client's task inbox, search, the bot and the short link.

### Database

- Migration `0049_task_numbers`: `tasks.number` (unique per project), `projects.code` (unique, case-insensitive), `projects.task_seq`, and the `tasks_assign_number` trigger.

## [2.15.1]

### Changed

- Telegram bot: the owner no longer sees hours and timer. The main menu, the bottom shortcut keyboard, the help text and the menu summary drop "My hours", the timer, "Log hours" and today's hours for the owner (a timer actually running from the web is still shown). Pressing an old "My hours" or "Timer" shortcut replaces the keyboard with the new one. Team and project managers keep them, since they log their own work.

## [2.15.0]

### Added

- Add task form now has the "Section" field (e.g. header, footer, contact page), the same as the edit form.

### Changed

- Task forms: Deadline and Section sit side by side on one row, in both add and edit.
- Date picker: today is highlighted more clearly (tinted background, outline and bold number).
- Telegram task notifications: photos and text now arrive together. One photo comes with the task text as its caption and the buttons under it; several photos (up to 10) arrive as one album with the text under it, followed by a short message with the buttons. Long text is shortened to fit, keeping the link. Other files follow as before.

## [2.14.0]

### Added

- Telegram bot: a persistent shortcut keyboard under the chat (`/keyboard` shows it again), plus a bot description and short description in every supported language.
- Morning summary in Telegram: meetings, due and overdue tasks, today's reminders and, for managers, reviews waiting. Time is set per person in Profile.
- Buttons under notifications: stop a running timer, log hours, reply to a message or comment straight from Telegram, or open the item in the app.
- Send a photo or file to the bot and attach it to a project or one of your tasks (up to 20 MB).
- Project Telegram groups: from a project's manage tab, add the bot to a group and new comments and new or completed tasks are posted there. Private and client-hidden tasks are never posted; the bot answers nothing in groups.
- Managers get "My team" in the bot: reviews waiting, team overdue tasks, who is working now and who is on leave today. The owner also gets "Company status": open projects and pending payment requests, with approve/reject behind a second confirmation.

### Changed

- Automatic reminders are now gentle: at most once a day, only on the person's working days and never while on leave, nothing is sent when there is nothing to say, and every reminder has a "Don't send again" button (with undo). Reminder choices are in Profile → Notifications.

### Database

- Migration `0048_telegram_plus`: per-user muted Telegram reminders and morning-summary time; per-project Telegram group link.

## [2.13.1]

### Fixed

- Phone view: the side menu now closes after you tap a menu item. Before, the page changed underneath but the menu stayed open and covered it, which looked as if tapping outside did not close it. Tapping a link to the page you are already on closes it too.

## [2.13.0]

### Added

- **The AI and the bot can now do everything the member can do in the app.** Before there were about 20 tools; there are now more than 120. They still act with the member's own permissions, and each tool calls the same service as the app page or action it mirrors.
  - **Read anything shown in the app:**
    - dashboard;
    - every project tab (team, tasks, comments, files, QA, finance, bids, hours), task details and notes;
    - reviews, inbox and conversations, notifications, meetings and invitees, time entries, schedule and leave;
    - team boards, members and clients, access register, onboarding, activity log, reports, finance accounts and ledger, payment requests, recurring payments, my money.
  - **Everyday actions:**
    - tasks: edit, refer, claim, add notes, mark comments done;
    - QA and reviews;
    - project links and pins;
    - messages: reply, mute, channels, project groups; mark notifications read;
    - meetings: create and edit;
    - leave and weekly schedule, onboarding;
    - time entries: edit, resolve long timers;
    - my profile, timezone and notification preferences.
  - **Sensitive actions, behind a separate opt-in:**
    - deleting things;
    - projects: create, edit, change status, archive, delete; members, clients and access blocks; QA roles; tender bids;
    - money: unit entries and payment requests, ledger entries, transfers, approving and paying requests, recurring payments, finance accounts, closing the fiscal period;
    - people: members and clients, member state, staff access, the access register;
    - settings catalogs, system settings, company information, the daily report.
- **A new access level, «Everything, including sensitive actions».** It is never the default.
  - It can be chosen for a personal token, on the web «allow access» page, and with a new «Allow sensitive actions for the bot» switch for the Telegram bot.
  - Without it, sensitive tools are not offered to the AI at all.
  - With it, every sensitive action in Telegram shows a «Sensitive action — read carefully before Yes» warning before Yes/No.
  - Every sensitive call is marked as sensitive in the activity log.
- **The bot loads tools on demand.** Common tools are always available; the rest come in groups (projects, team, meetings and messages, hours, finance and reports, profile, sensitive) that the AI loads only when the request needs them. This keeps each request small for free models and under provider tool limits.
- Confirmation messages in the bot show every action and its main fields by readable name, in the member's language.
- **Multilingual Telegram menus.** The «/» command list is registered in every app language, so Telegram shows each member the list in their own language. The «Open the app» button next to the message box follows the member's language from `/start` and from linking. A new `/menu` command was added. Sorani Kurdish has no Telegram language code, so its users see the system-language list.

### Security

- Passwords, bank details, the bot token and webhooks, and file uploads are deliberately not available to the AI. The access register never takes a vault reference from the AI.
- Tool output passes through a filter that removes storage keys, hashes, tokens and other secret fields, and caps list sizes.
- A new blind access test calls **every** tool, sensitive ones included, with ids of projects, tasks and people the member must not see. No forbidden data comes back and nothing is written. Matching positive checks confirm the same tools do work on allowed data.

### Notes

- Migration 0047 adds `users.ai_sensitive` (off by default).
- The MCP server is now split into `src/server/mcp/kit.ts` and `src/server/mcp/tools/*`.

## [2.12.0]

### Added

- **Several AIs per member, in priority order.** Under Profile → «AI assistant» a member can connect up to 5 providers and reorder them with up/down buttons.
  - The bot tries the first one. If its quota runs out, its key fails or it doesn't answer, the same request (with the conversation so far) goes to the next. A short «↪️ via …» line shows when a backup answered.
  - Voice uses the first connection that can transcribe (Groq or OpenAI), so DeepSeek can handle text while Groq handles voice.
  - Saving the same provider again updates it instead of adding a duplicate. Each connection has its own model picker and remove button. Existing connections become the first in the list.
- **Meetings and reminders for the AI and the bot.**
  - MCP tools: `list_my_meetings`, `list_my_reminders`, `create_reminder` and `delete_reminder` (local time, future only, own reminders only).
  - The bot has a «📅 Meetings & reminders» button and a `/meetings` command.
  - The bot's AI knows the current local time, so «remind me in two hours» works.
- **Full task card in Telegram.** The «assigned to you» notification now shows the title, project, priority, deadline, description and the task's links. The task's own images are sent as photos and other files as documents (up to 5, 10 MB each). Comment media is never included.
- **«📱 Open in the app» under Telegram notifications.** Notifications with a link get a button that opens that page in the mini app with automatic sign-in (HTTPS only). The plain link stays for older Telegram versions.
- **Shared-account warning.** The web «allow access» page and the profile warn that a connection acts with the member's name and permissions, so an AI account must not be shared with colleagues. The connected-apps table now shows when each app was connected.

- **Cleaner Telegram bot.**
  - The main menu (`/menu`, Back) is a live summary: timer state, hours today, open and overdue tasks, reviews waiting, and AI status. The command list moved to `/help`.
  - The menu only offers buttons that make sense now: «Start timer» when it's off, «Stop timer · 0:45» when it's running, «awaiting confirmation» for a parked long timer.
  - «My tasks» puts overdue tasks first and marks overdue and today, with the project on a second line. «My hours» lists today's entries.
  - Clear confirmations for starting or stopping the timer and logging hours (project, duration, start time).
  - Notifications start with 🔔.

### Security

- The bot no longer shows the name of a project or task the member can't see. Before, the confirmation for an AI action (since 2.9.0) and a hand-made button could show the title of any project id. Names are now shown only when the member can see that project, otherwise just «#id», and a forged «log hours» button for a forbidden project does nothing.

### Notes

- Migration 0046 lets a member have several AI connections, adds a priority column, and removes the one-per-member constraint.

## [2.11.0]

### Added

- **Direct messages through the AI (MCP and Telegram).** New tools:
  - `list_message_recipients` (the same people the Messages page offers);
  - `send_message` (a direct message to chosen people);
  - `message_management` (one shared conversation with the managers).
  The sending rules, the 30-second limit and notifications are the same as in the app, and every send waits for the «Yes/No» button in Telegram. Before, «send a message to my manager» became a project comment.
- **Project buttons in the bot.** When a request needs a project and none is named, the bot shows the member's open projects as buttons, plus «None of these», and continues the same request with the choice. Only projects from that list are accepted.
- **Voice messages.** A voice message is turned into text with the member's own AI key, shown back as «🎤 …», and handled like typed text.
  - Works with Groq (free tier), OpenAI and OpenAI-compatible addresses. Other providers get a clear note about which ones support voice.
  - Voice longer than 3 minutes or 8 MB is refused. Audio is kept only in memory.

### Changed

- The AI is told to report only what a tool actually did. A comment is no longer described as «sent to the project manager».
- Confirmation messages in the bot are readable: project, task, assignee and recipients by name, and labelled fields, instead of raw keys and ids.

### Fixed

- Profile: with the «My access» tab the tab row was wider than the fixed width and scrolled sideways. The tab row now sets the width, and the panels below stretch to match it however many tabs there are. Sideways scrolling remains only on screens narrower than the tab row.

## [2.10.0]

### Added

- **Telegram mini app.** The bot has an «Open the app» button (in the menu and next to the message box). It opens Kabarza inside Telegram and signs the member in automatically, with no password.
  - Sign-in is based on Telegram's signed `initData`, checked against the bot token on the server. Data older than one hour is refused.
  - Only a Telegram account already linked from the profile can sign in. Locked and deleted users are refused, and an unknown Telegram account never creates or links anything.
  - Each sign-in is recorded as «Sign-in from the Telegram mini app».
  - It needs `APP_URL` to be a public HTTPS address; without HTTPS the button is hidden.
- **AI status in the bot.**
  - The menu shows which AI is connected (provider and model), or says that one can be added and how.
  - A new «AI» button and `/ai` command explain the current setup and open the AI settings in the mini app.
  - Connecting or disconnecting an AI in the profile now sends a short note to the member's Telegram.
- Work hours: each entry shows the weekday next to its date.

### Changed

- The bot replies to voice messages with a short note instead of staying silent. Voice is not understood yet.

## [2.9.2]

### Fixed

- Profile: the panel under the tabs was narrower than the tab row. The tab row and every tab's panels now share one width, and the tabs stretch to fill it. On phones the tab row still scrolls sideways.

### Changed

- Profile: the separate «Telegram» tab is merged into «Notifications & Telegram».
  - Connecting, the test message and disconnecting now sit in the same Telegram panel as the «Receive notifications in Telegram» switch.
  - The switch appears only once Telegram is connected; before, it pointed to the other tab.
  - Old links to `?tab=telegram` open the merged tab.
- Telegram bot: every submenu now has a «Back» button. Project lists and the running timer go back to the main menu, and the duration picker goes back to the project list.

## [2.9.1]

### Fixed

- A member whose access to a project was blocked could still see that project's tasks under «My tasks», see the project in the hours project list, and log time or start a timer on it. All three now follow the same rule as opening the project. This also applies to the bot and MCP.

### Tests

- New access audit for the bot and MCP: strangers, locked, offboarded and deleted users, clients, and members trying private, other people's or blocked projects through commands, forged buttons, the AI and tokens. No forbidden data comes out and nothing is written.

### Security

- Bot button data is validated strictly; malformed or forged values (text, negative ids, odd durations) do nothing.

## [2.9.0]

### Added

- **Telegram bot with commands and buttons.** Members who linked Telegram can now use the bot, not only receive notifications:
  - `/tasks` (open tasks, reviews waiting for you), `/hours` (today, this week, this month, running timer), `/timer` and `/stop`, `/log` (pick a project, then a duration), `/new` and `/help`, plus inline menu buttons.
  - Linking now happens inside the bot: opening the link from Profile → Telegram connects the chat right away. One Telegram account still links to only one user.
  - Only private chats are answered; group messages are ignored. Locked or offboarded members get no data.
  - Everything runs with the member's own permissions through the existing services, and every change is recorded as «Action via the Telegram bot».
- **Smart replies with the member's own AI.** Under Profile → «AI assistant» → «Smart Telegram bot», each member can connect their own provider. The company pays nothing and holds no shared key.
  - **Sign in with OpenRouter** (OAuth PKCE): no key to copy, and a free model is picked by default.
  - Or bring your own key: DeepSeek, ChatGPT (OpenAI), Claude (Anthropic), Z.ai (GLM), AgentRouter, Gemini, Groq, or any other OpenAI-compatible service by address.
  - Models can be listed and switched from the profile; free and tool-capable models are listed first.
  - The AI uses the same MCP tools, with the member's own permissions. Reading happens directly. **Every change (logging hours, timers, tasks, status, comments) waits for a «Yes/No» button.**
  - If the quota runs out, the key stops working or the model can't use tools, the bot says so and falls back to the buttons. Models without tool support still chat.
  - Short conversation memory (30 minutes, `/new` clears it) and a limit of 20 AI messages per 5 minutes per member.
- Events: «Connect AI to the bot» and «Disconnect the bot's AI».

### Security

- AI keys are stored encrypted with AES-256-GCM (from `AI_KEY_SECRET`, or `SESSION_SECRET` by default). They are never sent back to the browser; only the last four characters are shown, and keys are never written to the audit log.
- Custom AI addresses must be public HTTPS. Private, loopback and link-local addresses are refused, including names that resolve to them, and redirects are not followed.
- The webhook only accepts requests carrying the secret registered with Telegram, and repeated updates are processed once.

### Notes

- Migration 0045 adds `ai_connections`.
- `TELEGRAM_BOT_MODE` controls how the bot receives messages: `auto` (default) uses a webhook when `APP_URL` is https, polling in production otherwise, and stays off in development. Polling hands each update to the local webhook route.

## [2.8.0]

### Added

- **Connect web AI apps (claude.ai, ChatGPT and others) through OAuth 2.1.** Add the server address as a custom connector in the app. Kabarza's sign-in page and a consent page («“Claude” wants to connect to your account») open, where the user picks read-only or read and write. No token to copy. It works in the service's mobile app too.
  - Standard discovery: `/.well-known/oauth-protected-resource` (RFC 9728), `/.well-known/oauth-authorization-server` (RFC 8414, also served as `openid-configuration`), and a `401` from `/api/mcp` that points to them.
  - Dynamic client registration (RFC 7591), limited to 30 per IP per hour. Allowed redirect addresses are https, loopback http, or an app's own scheme.
  - Authorization code with PKCE S256 only. Codes are single-use and last 10 minutes; access tokens last 1 hour; refresh tokens last 90 days and rotate. Only hashes are stored.
  - An invalid request (unknown app, unregistered redirect, no PKCE) shows an error instead of redirecting anywhere.
  - Revocation endpoint (RFC 7009).
  - Connected apps get exactly the same tools, permissions and audit trail as personal tokens.
- **Profile → «AI assistant»** (renamed from «Claude (MCP)»):
  - the server address for web connectors;
  - the list of connected web apps, with disconnect;
  - ready-made setup for Claude Code, Cursor, VS Code, Gemini CLI, and the Claude desktop app, Zed and others (via `mcp-remote`).
- Sign-in now returns to the page that sent you there, but only to paths on this site.
- Events: «AI web connection» and «AI web connection removed». Tool calls now show as «Action through AI (MCP)».

Migration 0044 adds the OAuth tables, plus an expiry and connection link on `api_keys`. `APP_URL` must be the public HTTPS address so web apps can reach the sign-in and token addresses.

## [2.7.0]

### Added

- **Connect Claude to Kabarza through MCP.** Kabarza now runs an MCP server at `/api/mcp` (Streamable HTTP), so Claude Code and the Claude desktop app can work with the app directly.
  - **Personal tokens:** created under Profile → «Claude (MCP)», read-only or read and write. Only a SHA-256 hash is stored, and the token is shown once. A token can be revoked at any time and stops working immediately. Each user can have up to 10 active tokens, with a limit of 600 requests a minute per token. The tab also gives a ready-to-copy `claude mcp add` command and a desktop config snippet.
  - **Same access as the owner, never more.** Each request rebuilds the owner's permissions from the database. A disconnected or former member is refused. Tools only call existing services and return a fixed list of safe fields: the project price only for people who see it in the app, and member pay amounts never.
  - **Tools (read):** `whoami`, `list_my_tasks`, `search`, `list_projects`, `get_project`, `list_task_statuses`, `my_hours`, `team_availability`.
  - **Tools (write, need a read-and-write token):** `log_hours`, `start_timer`, `stop_timer`, `create_task`, `set_task_status`, `add_comment`. Money, deleting, people and access changes are deliberately not available.
  - Every write call is recorded in «Events» as «Action through Claude (MCP)», with the tool and the token's name. Creating and revoking tokens are recorded too.
  - Only `Authorization: Bearer` is accepted. The browser session cookie is ignored, so other websites can't call the server on a user's behalf.
  - Migration 0043 links `api_keys` to a user. Set `APP_URL` so the connection address shown in the profile is the public one.

## [2.6.1]

### Security

Dependency updates for every open Dependabot alert. `pnpm audit` now reports no known vulnerabilities.

- **Next.js 16.3.3 → 16.3.8 (critical).** Remote code execution in `next/og` `ImageResponse`. The app uses `ImageResponse` to draw the favicon from the company logo (`/brand-icon`), so it was exposed.
- **Nodemailer 9.0.6 → 10.0.15 (high).** This fixes:
  - denial of service through crafted address lists;
  - delivery to an unintended domain through IDN or comment parsing;
  - SMTP credentials reused across transports;
  - a file and URL access bypass.

  The app only uses `createTransport` and `sendMail`, which haven't changed. `@types/nodemailer` → 8.0.2.
- **sharp → 0.35.5 (high).** Vulnerable bundled librsvg. Next.js pinned its own copy to 0.35.4, so a pnpm override now enforces one safe version for both.
- **source-map-js → 1.2.2 (high, build time only).** Pulled in by postcss and Tailwind; enforced through an override.
- **esbuild 0.18 → 0.25 (moderate, development only).** The old version reached the app only through `drizzle-kit`'s loader; it's enforced through an override, and `drizzle-kit` itself → 0.31.11.

Checked after the update:
- type check, unit and DB tests, page smoke test and Docker build;
- the favicon renders through `next/og`;
- sharp resizes images and writes WebP;
- Nodemailer builds a message with a Persian subject;
- `drizzle-kit` runs.

## [2.6.0]

### Added

- **Onboarding task details in a modal.** Click a checklist item's title, on the dashboard or the onboarding page, to see everything in one place:
  - type and status;
  - who it's with and the due date, plus the service and who completed it;
  - the full description, where a video link plays inline;
  - the link as a card, and the guide files.
  - Anyone allowed to tick the item can mark it done, or reopen it, from the modal.
- **Guide files on library items.** Add images, videos, PDFs or documents to an onboarding library item: several at once, by picking, dragging or pasting with Ctrl+V. It's the same uploader and limits as task media.
  - Files belong to the library item, so they reach every checklist that uses it right away.
  - Only the new member, the person responsible for that item, people who can see members, and library editors can open them.
  - Deleting a library item also removes its files. Migration 0042 adds the link column.

### Fixed

- **«Sync with library» ignored library edits.** It only added new items, so items already on a checklist kept their original title, description and link. Sync now also updates every item that isn't done yet: title, description, link, type, service, assignee, and the due date counted from that person's start. Completed items stay as they were, as a record of what was done. The message says how many items were added and how many were updated.

## [2.5.0]

### Added

- **Default avatar.** Anyone without a profile photo now shows the Kabarza mark instead of a blank or letter avatar. This covers names across the app, member cards, profile, «My team», reports, the team availability grid and messages. The image is a 12 KB, 256 px copy in `public/`. If it can't load, the previous initials on the person's color come back. Projects keep their colored monogram, and channels and «Management» in messages keep their letter. People whose name is hidden from a client also get the default image, since it doesn't reveal who they are.

## [2.4.1]

### Changed

- **Work hours: the timer sits in one row with «This week» and «This month».** The timer is the part of the page people use most. It now opens without scrolling, twice as wide as each total so the project picker and buttons fit. On phones the three stack, timer first. The «long timer, please confirm» notice stays full width above them.

## [2.4.0]

### Added

- **«Events» has live search and a date filter.** Search looks through all events on the server, not just the current page. It matches the person who acted, the event type (in Persian or your own language), and the item's name. Item names come both from what the event recorded and from the current project or task title, and an item's number also works. Search runs as you type. «From» and «To» dates follow the system timezone and can be combined with search. The filter lives in the address, so the browser's back button and shared links keep it, and paging keeps it too.

## [2.3.2]

### Fixed

- **Access → Add service → «New subscription»: the «Next renewal» date stuck out of its box.** The four fields shared one row in a narrow dialog, and the date picker was wider than its column. They now sit in two rows (amount and currency, then period and next renewal), and no field can be wider than its column.

## [2.3.1]

### Fixed

- **«Money»:** «Bank account details» and the per-project «Request payment» links are now buttons, like the others in the app.
- **«Access» opened for one person had no way back.** When it's opened from a member card or from «My team» → member → «External access», it now has a back link to where you came from, or to «Members» if there's no history.

### Changed

- «Team availability & leave» now sits right under «My team» in the menu.

## [2.3.0]

### Added

- **Links in a project description show as cards.** A line that holds only a link, such as «Figma: https://…», becomes a card with the service icon and a readable name taken from the address, for example «Peppers Unlimited | UI Kit». The label next to the link is kept. A link in the middle of a sentence shrinks to a short name. The description text itself is unchanged, and nothing is fetched from the linked site.
- **«Resources and links» in the Files tab, with pinning.** Links now come before attachments, with the service icon and a readable name when no label was given. A link or file can be pinned so it stays at the top. The uploader or the project's manager can pin, the same as for deleting. Migration 0041 adds the column.

### Fixed

- English text in descriptions, comments and notes now reads left to right, so the full stop is no longer at the start of the line.

## [2.2.0]

### Changed

- **The «Activity» and «Availability» menus have been rearranged by who they are for.** Before, «Activity» mixed system events, leave and your own weekly schedule. «Availability» showed the team, and your own schedule appeared there too.
  - **My schedule** (new, for every member): your working days and hours, and your leave.
  - **Team availability & leave** (was «Availability»), for owners and team managers: the team grid, the team's leave over the last 30 days (moved from «Activity»), and recording leave for a member.
  - **Events** (was «Activity»), for owners and finance: only the system event log.
  - Nothing was removed; everything moved to one place. Old links and notifications open the new pages.

## [2.1.0]

### Added

- **«Back» returns to the page you came from.** The back link above a page used to go to the page's parent section. Example: open a member in «My team», then one of their projects; the project page offered «Projects». It now offers the page you actually came from, here the member, and keeps the tab you had open there. The history is kept per browser tab. Without history, such as a link opened directly, the link still goes to the parent section. This applies to every page with a back link.
- **«Edit member» and «External access» on the member page in «My team».** It's the same dialog and register as on the members page, with the same permissions. The external access button shows the number of open grants.
- **The owner is told when a project or team manager removes a member from a project or cuts their project access.** The notice goes to the bell, Telegram and email, depending on each owner's settings. Changes made by global managers don't send it.

### Fixed

- After editing a member, the «My team» pages are refreshed as well.

## [2.0.0]

Version 2.0.0 marks the rebuilt app as the main release line. It has no breaking data changes, so updating works like any other release.

### Fixed

- **Weekly availability lost its ticks after the first save.** Days ticked in «Activity → Availability» disappeared on screen after «Save schedule», even though they were saved; they reappeared after leaving and coming back. Time ranges added in the same visit also snapped back to 09:00–17:00. The form now reloads with the saved schedule.
- **The same problem in other forms that stay open after saving.**
  - Profile → Notifications: the email and Telegram switches and the muted-event ticks went back to their old values.
  - Edit project: the dialog stays open after saving, and status, currency, office and scope went back to the values from when it was opened, so a second save sent the old values again.
- **«Manage members» didn't close on a second save** without a page reload.
- **Settings → Company details** now refreshes the settings page after saving.

## [1.119.2]

### Fixed

- **Project and team managers who are also project members couldn't request payment.** Since 1.119.0 they count as managers of the project, and the «Request payment» form was hidden for any project manager. As in the previous version, the form is now hidden only for global project managers. Anyone else who is a member requests their own pay: a part of the agreed amount in fixed projects, or per logged row in unit-based projects.
- **A project manager logging their own unit-based work got «This person is not a member of this project».** Their form has no member picker, and the server expected one. When no member is chosen, the row is now logged for the person themselves, as in the previous version.
- **The «Reject» button on payment requests was off-screen.** On a normal laptop width, the long «Record payment in accounting» label pushed it out of the table. The button now reads «Pay», with the full text as a tooltip.
- **A clearer message when there is nothing to request.**
  - A member with no agreed amount yet is told that the amount hasn't been set.
  - In a unit-based project, the message points to the per-row request.
- On «Money», each project links straight to its request tab.

## [1.119.1]

### Fixed

- **Saving a person cleared their «Manager of these offices».** The person dialog is mounted once per page and kept the roles of the first person it showed. When editing a team manager, the «Manager of these offices» field didn't appear, and saving sent an empty list. The person lost office management, and with it «My team», the office's projects, member management and the team views.
  - The dialog now starts fresh for each person.
  - The server keeps the existing managed offices when the form didn't include that field.
  - Team managers whose offices were cleared need them set again once: Members → edit → «Manager of these offices».
- **Project and team managers saw and changed member pay.** The «Manage members» dialog and the «Add member» menu on project cards showed every member's agreed amount, unit rate and currency, and let them change it. Member amounts are now only for global project managers and finance, as in the previous version.
  - Others can add and remove members and set roles.
  - Saving keeps existing amounts, and new members start at zero.
- Other members' agreed amounts no longer reach the project page's data for viewers who may not see them.

## [1.119.0]

### Added

- **Avatars in the remaining places that show a person's name.**
  - Pages:
    - Reports: Members, Clients, Hours, Units and Attendance tabs, and the hours and client report headers.
    - Finance: payout dialogs, bank directory, ledger entry details, accountants list.
    - Activity: items that are a person.
    - Availability side panels; the dashboard's away, available, working and online lists; the focus list.
    - Onboarding: in-progress table, person header, «with» and «done by».
    - Access register: services owner, checklist; team hours and bars; QA tasks; project payments.
    - Who last edited a task, and who resolved a comment.
    - Meetings: attendee avatars on cards and in details.
    - Messages: recipients and their chips.
    - Admin staff list, onboarding library.
  - Pickers:
    - the «Record leave» person picker in Activity, Availability and member pages;
    - the payer and receiver fields of ledger entries;
    - people filters and pickers in the access register, onboarding, quick task, staff settings, project hours and member units;
    - new-project member and client fields, the clients dialog, the team task board filter;
    - existing-user search when adding a person, @mention suggestions;
    - member and client results in the command palette.
- Multi-select pickers can show an avatar beside each option and selected chip.
- **«My weekly schedule» on the Availability page.** Office managers work from this page and can now set their own days there. Before, the form was only under Activity → Availability.

### Fixed

- **Office managers couldn't add members or clients, or change status, from project cards**, although they can on the project page and the server allows it. Project cards now show these controls to office managers and tagged project managers, but only on projects they manage.

## [1.118.2]

### Changed

- Avatars in the member and client chips on project cards are larger (24 px instead of 16 px).
- The «Add member» and «Add client» menus on project cards, and the member picker in «Manage members», show each person's avatar next to their name, in the list and on the chosen value.

## [1.118.1]

### Changed

- The project image is now a 105×55 landscape frame instead of a 44×44 square on project cards, and instead of 56×56 in the project page header (including the bidder view). Website screenshots and covers are no longer cropped to a small square. Projects without an image get the same frame with their coloured initial.

## [1.118.0]

### Added

- **Member avatars next to names.** Wherever a person's name appears, their photo now appears beside it. A person without a photo gets their initial on a fixed colour picked from their account, so it doesn't change when they're renamed. Covered:
  - task cards, the task dialog (assignee, roles taken and note authors), the task inbox, and comments (author above each message);
  - reviews (creator and item assignee), project members and clients, the members dialog, project cards, file uploaders, QA «done by», tender bids;
  - hours on the project, member pay, payouts, ledger payer and receiver, the activity log and event dialog, absences, the dashboard's recent activity, team comment threads, onboarding and the access register;
  - direct conversations and message senders in Messages.
- The «Assign to…» and «Refer to…» pickers show each member's avatar.

### Security

- Photos follow the same rules as names:
  - a client sees no member's photo, because members appear to clients by role name;
  - members don't see the photo of a client or of an assistant manager, who appear to them as «Client» and «Assistant manager»;
  - in Messages, no photo is shown beside «Management».
- Photos come from a new address that takes only the person's ID. «No photo» and «not allowed» give the same answer, so the response doesn't reveal whether someone has a photo.

### Fixed

- A ledger test failed now and then because it looked up the entry's tags by ID only, without the object type.

## [1.117.0]

### Added

- **New reviews are created in one two-step dialog.**
  - Step 1: title, video (Loom/YouTube/Vimeo link or an uploaded video), audience, client visibility, notes and images.
  - Step 2: write the items one after another. Each item has a time, area, title, screenshots, priority and roles; Enter adds it to the list.
  - Items can be edited or removed before saving. «Create review» saves the review, its images and all items together.
  - If an item fails, the review and the items already saved are kept, and the button retries only the rest.
- **Large image box on the review page**, under the video.
  - Drop files onto it, click to choose, or press Ctrl+V anywhere on the page when you're not typing in a field. Files upload immediately, with no save button.
  - Images show as large thumbnails with the full-screen viewer.
- **Site areas in settings.** «Settings → Tags → Site area» holds a ready list (Header, Menu & navigation, Hero, Footer, Forms, Mobile version, CMS & content, SEO). The item's area field offers this list and still accepts free text.

### Changed

- The review audience and the item roles list only the roles assigned to members of this project, not every role defined in the system.
- After «Add item», every field of the item form is cleared, including the area. The roles go back to the review's audience.
- Pasting a screenshot inside an item's form attaches it to that item.
- The review source is always detected automatically (Loom, YouTube, Vimeo, uploaded video or other). The manual «Source» field was removed because it had no effect.

## [1.116.0]

### Added

- **Reviews tab on every project.** A review is the result of checking the project: usually a Loom video, but also a YouTube or Vimeo link, an uploaded video, a WhatsApp thread, a document or a meeting.
  - The video plays next to the list of items. Each item has a time range; clicking it jumps the player to that moment. For uploaded videos, the add form can take the start and end from the current playback time.
  - Each item becomes a normal task, with its area of the site (header, footer…), priority, assignee or roles, description and screenshots. Status, notes and notifications work as for any task. The area is remembered between items so a series can be entered quickly.
  - Each review shows its progress: how many items are done. «Done» and «Won't do» both count as resolved.
  - Notes and attachments (screenshots, documents) can be added to the review itself.
- **Audience and client visibility for reviews.**
  - A review can target one or more member roles. Only holders of those roles and the project's managers see it, and its items are assigned to those roles by default. With no role picked, the whole project team sees it.
  - «Show to the client» is off by default. While it's off, the client sees neither the review nor any task created from it. Turning it on later reveals the review and its items; individual items can still be kept hidden.
  - The audience is notified when a review is posted, and new people are notified when the audience is widened.
- **Hide a task from the client.** Managers can mark any task «Hidden from client» when creating or editing it. A hidden task assigned to the client stays visible to that client.
- **Three new task statuses:** «Needs Design», «Waiting on Client» and «Won't Do» (closed). They're added to existing installs without touching statuses you've renamed.
- Task cards and the task dialog show the review a task came from, its video time, its area and a «Hidden from client» mark. The dialog links back to the review.

### Fixed

- Moving a private task into review sent its title to the project's clients by in-app notification, email and Telegram. Clients now receive it only for tasks they can see.
- The client dashboard counted private tasks in «Awaiting your review», so the number didn't match the list.
- The «Waiting for…» line on a task card named the blocking task even when the viewer couldn't see it. It now says «another task».

## [1.115.0]

### Added

- **Images and files in tasks, task notes and comments.** The new-task form, the task edit form, the task conversation and project comments can now take attachments:
  - add them with a button, paste a screenshot with Ctrl+V, or drag and drop files onto the form;
  - several at once (up to 10 per submit), with thumbnails that can be removed before sending;
  - images show as thumbnails and open in a full-screen viewer with previous/next and arrow keys; uploaded videos play in place; other files show as download cards;
  - a note or comment can be just an image, without text.
  - The uploader or a projects manager can delete an item. Deleting a comment also deletes the files of the comment and its replies.
  - Task cards show a paperclip with the number of attached files.
- **Clickable links and inline video.** Links in task descriptions, notes, comments, the project description and the bidder view are clickable. Loom, YouTube and Vimeo links in tasks, notes and comments play inside the page, with a link to open them on the original site.

### Changed

- The Files tab lists only the project's own files. Task and comment media stay with their task or comment.

### Fixed

- Uploads larger than 1 MB failed with an unclear error because of the default request size limit. The limit now matches the 50 MB attachment limit.

### Security

- Media of a private task is visible only to people who can see that task. Other project members, clients and bidders can't open it by its address.

## [1.114.0]

### Added

- **History of the item in the event dialog.** Below the changes, the dialog lists every event on the same person, project, account and so on, newest first, each with its own date, time and author. The open event is highlighted. Clicking another one switches to it without closing the dialog. Events whose ID points to a task are kept apart from the project with the same number.
- The time, author and item now sit in their own labelled rows at the top of the dialog, which notes that all changes in one event were recorded at the same moment.

### Fixed

- **Event dialog showed changes that did not happen.**
  - Editing only a person's name listed «roles» and «offices» as changes too, because the form always resends them and their previous values were not recorded.
  - A person edit now records the previous roles, offices and managed offices, so only real changes appear.
  - In older events, fields without a recorded previous value are no longer listed under «Changes». They appear in a separate «Saved, previous value unknown» section that explains why.

## [1.113.0]

### Added

- **Event details in Activity.** Every row in Activity → Events opens a dialog showing who did what, when, on which item, and exactly what changed:
  - edits list only the fields that actually changed, with the old and new value side by side, plus a count of fields that were saved unchanged;
  - creations show the recorded values, and deletions show the state just before the item was removed.
  - IDs are shown as names: people, projects, tasks, tags, offices, currencies, accounts, services and vendors. Statuses, roles and yes/no values are shown as labels, and times use the viewer's time zone. A referenced item that no longer exists shows as «Deleted #id».
  - Where an older event didn't keep a field's previous value, the dialog says «Not recorded» instead of implying the field was empty.
  - The dialog links to the project when the item belongs to one that still exists.
- **Readable «Item» column.** It now shows the item by name, e.g. «Person: Sara» or «Task: Home page in project "Alpha website"», instead of `user #2`. Items deleted since keep the name stored in the event. Task events with a project ID now name the task when its title was recorded, and events whose ID pointed to a task or bid are no longer shown as a project.

### Security

- **Secrets removed from the activity log.** Editing or deleting a person used to store the full user record as the "before" state in the log, including the password hash, the two-factor secret, the password-reset token, the Telegram link token and personal bank details. The log is visible to finance managers and is included in backups. These fields are now stripped before writing, migration `0037_audit_redact` removes them from existing log rows, and the details dialog strips them again as a safeguard.

### Changed

- A task edit now records the task's previous description, due date, priority, dependency and roles, so its details show a real before/after comparison.
- Missing labels were added for events that showed raw keys: new or edited finance accounts, blocking or restoring a member's project access, and setting up or removing the Telegram bot. The label guard test now also catches event names chosen with a conditional.

### Upgrade note

- Migration `0037_audit_redact` runs automatically on start. It only removes secret fields from existing log entries; the rest of the history is unchanged.

## [1.112.0]

### Changed

- **New message dialog, reorganised.** Managers first choose who the message is for: specific people, all members, all clients, or everyone. The choice is shown as plain options instead of a drop-down.
- **«All members» can be limited to one office.** Leave it on «every office» to reach the whole team, or pick an office to reach only its members.
- **Picking a project selects its team.** Choosing a project in the recipient filter now ticks that project's team members automatically; untick anyone you don't want. The project's client is not ticked automatically. Switching to another project swaps the automatic ticks, while people you ticked yourself stay selected.
- **Name search in the recipient list**, tolerant of Arabic/Persian letter variants and half-spaces, plus «select everyone in this list» for the current filter and search.
- The selected people are listed under the recipient list with a remove button each, and the send button shows how many people the message goes to («Send to 3 people»). It stays disabled until someone is selected. For a preset audience, the dialog shows how many people it reaches before sending.

### Fixed

- Sending with nobody selected now says so («No recipient has been selected yet»), and an audience that reaches nobody, such as an office without members, says that instead.

## [1.111.0]

### Added

- **Team channels.** Owners and admins can create a channel from Messages → «New channel» for all members, one member role or one office. Everyone in the audience shares one conversation. Ordinary messages send no notification at all (only an unread count); a person is notified only when they are mentioned. A channel can be «announcements only», where only managers post.
- **Project chat groups.** A manager — or that project's manager — opens a chat group from the project's new «Chat group» tab. Its members are the project members, the managers of the project's office and the owners/admins. New messages notify the other members in the app and on Telegram, bundled: while someone still has an unread notice from the group, further messages don't send another one. Mentions are immediate and also go by email; ordinary group messages never send email.
- **Mentions.** Typing `@` in a channel or group opens a list of its members (arrow keys and Enter or Tab to pick). Mentions are highlighted in the message, and yours stand out. «@all» is available to managers, and in a project group to that project's manager.
- **Mute.** Anyone can mute a channel or group for themselves: it leaves the unread badge and stops group notices, while mentions still arrive.
- **Message deletion in groups:** authors can delete their own messages; managers (and the project's manager in its group) can delete any.
- The inbox is split into team channels, project groups and conversations whenever there are groups to show.

### Rules

- Clients are never members of a channel or a group, and people who left the team, or whose access to a project is blocked, are not either.
- Membership is computed live from project membership, roles, offices and member state rather than copied, so adding or removing someone on a project takes effect immediately.
- Managers' names stay masked as «Management» for members, as in all messages.
- Project group messages are kept for 90 days, regardless of the general message clean-up setting; channels and conversations follow that setting. Channels and groups themselves are never removed by the clean-up.
- An archived project's group becomes read-only. Lightening or deleting a project removes its group with all messages and notices.

### Changed

- Notifications can now be limited to fewer channels for a single notice; group messages use this to skip email.
- Mention-like tokens typed into direct messages are stored as plain text.

### Upgrade note

- Migration `0036_channels` runs automatically on start. Existing conversations are unchanged.
## [1.110.0]

### Added

- **Send a message with Ctrl+Enter** (⌘+Enter on a Mac) in the reply box, the new-message dialog and «message to management». Enter on its own still adds a new line, so multi-line messages are written as before and nothing is sent by accident. The shortcut is shown in the box, and it does nothing while a previous send is still in progress, so a message cannot go out twice.
## [1.109.0]

### Added

- **App icon (favicon).** The app had no icon at all — `/favicon.ico` returned 404 and browsers showed a generic one. The icon is now the company logo from Settings → Company profile, or, without a logo, the first letter of the brand name on the app's primary colour (the same mark as the sidebar and the sign-in page), drawn in Vazirmatn so Persian letters render too. Sizes: 32 (tab), 192 (Android), and a 180 apple-touch-icon on white for iPhone home screens. `/favicon.ico` answers with the same icon.
- The icon address carries a version derived from the logo and the brand name, so changing either shows the new icon instead of a cached one.
- **Tab titles.** Every page now has its own title followed by the brand name — for example «Projects — Kabarza» — instead of «KabarzaOS» everywhere. Single-item pages (a project, a member, a report) use their section name, so a name the viewer may not be allowed to see never appears in a tab.

### Security

- The icon is public because the sign-in page needs it, but it never serves a stored file: it takes no file id, knows only the logo set in the company profile (already shown on the sign-in page), and re-encodes it as a new PNG, which also drops hidden metadata such as EXIF location. SVG logos are not used.

### Notes

- Vazirmatn Bold (SIL Open Font License 1.1, licence text alongside) is bundled in `src/assets/fonts`, because the server image has no fonts.
## [1.108.0]

### Changed

- **Deleting a service now deletes it when it has no history.** Until now the delete button in Access → Services only ever deactivated the service, even one created by mistake that nobody had access to, and an inactive service could not be removed at all. Now:
  - a service with no recorded access (open or revoked) that is not used in onboarding is deleted completely — active or inactive;
  - a service with a history is deactivated as before, so the record of who had access is kept; once inactive, it has no delete button.
- The confirmation says which of the two will happen before you confirm («Delete the service “…”?» or «Deactivate the service “…”?» with the number of recorded accesses), and the message afterwards says which one did.
- A subscription linked to a deleted service stays in Finance.
- Deletion is recorded in the activity log as «Delete service».

### Fixed

- Counting the history and deleting happen in one transaction with the service row locked, so an access granted at the same moment cannot be silently removed with the service.
## [1.107.0]

### Added

- **Create a service without leaving the onboarding library.** In the «Service» picker of an onboarding item (and of a person's extra item), type a name that is not in the list and choose «Create “…”». The service is created in the access register when the item is saved — cancelling the dialog creates nothing. An existing name is reused instead of duplicated (case-insensitive), and a deactivated service with that name is reactivated.
- **Create a category from the service form.** The category picker in Access → Services now searches and offers «Create “…”»; the new category is the same service-category tag managed under Settings → Tags.
- **Create the subscription from the service form.** The «Financial subscription» picker offers «+ New subscription…» with amount, currency, period and next renewal. Saving creates a recurring expense named after the service (vendor = the service) in Finance and links it. Persian and Arabic digits and thousands separators are accepted in the amount.

### Security

- Each shortcut keeps the permission of the place it replaces: creating a service needs members management, a category needs settings management, a subscription needs finance management (seeing finance is not enough). Users without the permission do not see the shortcut, and the server checks it independently.
- Everything that can be rejected is checked before anything is written, so an invalid amount no longer leaves a half-created category or expense behind.
## [1.106.0]

### Added

- **Restore from the setup wizard.** On a fresh server with no users yet, the setup page now offers «Restore from a backup file»: pick a `.kbzbak` file, enter its passphrase, check the summary (date, version, database size, file count) and confirm. Progress is shown live. When it finishes, the app restarts itself so the restored secrets take effect, and you sign in with the previous accounts — no terminal needed, which suits Coolify, Portainer and similar panels.
- The upload goes in chunks and resumes from the right place after a dropped connection; if a proxy rejects large requests (HTTP 413) it switches to small chunks on its own.
- Only one restore at a time: whoever starts an upload gets a one-time token that every later step requires, so a second visitor can neither see, interrupt nor replace it. An abandoned upload is released after ten minutes. The normal setup form and the scheduler stand aside while a restore runs.
- `kbz-backup.mjs inspect <file>` prints a backup's summary as JSON without changing anything.

### Fixed

- **Restoring an older backup onto a newer install could leave the app unable to start.** The restore only dropped tables that existed in the backup, so tables added by newer versions stayed behind and the next start tried to create them again. The app's schemas are now replaced entirely, and the whole database restore runs in one transaction — a failure leaves the database as it was.
- A backup from a newer version than the app is now refused with a clear message instead of being restored into a schema the app does not know.

## [1.105.0]

### Added

- **Backups** under Settings → Backups (owner only). A backup is one encrypted file holding the database, every object in the file store and the internal secrets (session, cron and backup keys), plus the server's non-secret settings for reference — everything needed to bring the system back on another server without signing anyone out.
- **Encryption before upload.** Each file is locked with a backup passphrase the owner chooses (AES-256-GCM, key derived with scrypt); the destination only ever sees ciphertext. A wrong passphrase or a modified file is rejected, never half-restored. Without the passphrase no backup can be opened, so the screen says to keep it outside the server.
- **Daily schedule** at a chosen hour in the system time zone, run by the existing `cron` service, plus a «back up now» button. The last few backups also stay on the server for quick download; downloading asks for the owner's password again and is recorded in the activity log.
- **Destinations, as many as needed, each with its own folder:** S3-compatible storage (Amazon S3, Hetzner Object Storage, Cloudflare R2, Backblaze, Wasabi, ArvanCloud, Liara…), SFTP (Hetzner Storage Box or any server), WebDAV (Nextcloud, ownCloud), Google Drive and Dropbox (by pasting the token printed by `rclone authorize` on your own computer), and a raw rclone configuration for every other rclone backend (OneDrive, pCloud, Mega, Box…). Each destination has a «test connection» button. A failing destination does not stop the others.
- **Retention per destination** (default 7 daily, 4 weekly, 3 monthly). Only files named like our backups are ever deleted; anything else in the folder is left alone.
- **Status card** with the last run, its size, the result for each destination and how many old copies were pruned, refreshing itself while a backup runs. A failed backup notifies the owners; this notification cannot be muted.
- **Command-line tools:** `./scripts/backup.sh` makes a backup now, and `./scripts/restore.sh <file>` restores one on this server or a fresh one — it stops the app, asks for the passphrase, shows what the backup contains, waits for `yes`, restores the database, the files and the secrets, and starts everything again. It warns if the new server's `.env` overrides a restored secret. `docs/DEPLOY.md` has a new «Backups» section.

### Changed

- The app image now includes the PostgreSQL 17 client tools and rclone 1.75.1 (pinned and checksum-verified), and a `backups` volume. A `BACKUP_KEY` is generated on first boot next to the other secrets; it seals the passphrase and the destination credentials, which are never sent back to the browser.

## [1.104.1]

### Fixed

- **A fresh install stopped at pulling the file store.** MinIO stopped maintaining its free edition (no releases or security patches since late 2025) and deleted the `minio/minio` image from Docker Hub on 11 September 2026, so `docker compose up` could no longer download it. The bundled file store is now `pgsty/silo`, a maintained fork of MinIO with the same S3 API, the same `MINIO_*` variables, the same `mc` client and the same on-disk data format — existing files are read as they are, with no migration. The image is pinned to `RELEASE.2026-09-16T00-00-00Z` instead of `latest`, so upgrades of the file store are deliberate. Both the production and the development compose files use it.

### Upgrade note

- On a server that still runs `minio/minio`: back up the database and the `storage_data` volume, then `git pull` and `docker compose up -d`. Only the storage container is recreated; it reads the same volume with the same login. Until then, do not run `docker image prune -a` or `docker system prune -a` there — the old image can no longer be downloaded. `docs/DEPLOY.md` has a new «The bundled file store» section.

## [1.104.0]

### Added

- **Role-based onboarding for new members**, switched on and off under Settings → System («Onboarding for new members»). It is off by default; turning it off hides the menu, the settings tab and the cards but deletes nothing.
- **Onboarding library** (Settings → Onboarding library): first-days items per member role, plus «all roles» items that every new member gets. Each item has a kind (learning, task, access, meeting, document), who does it (the member, the member's office manager, a service's owner, or a specific person), a due day counted from the start, an optional link and a description.
- **A checklist is built automatically when a member is added**, from the «all roles» items and the items of the member's own roles, with real due dates and a resolved person for each task. Items no one can be found for (an office without a manager, a service without an owner) fall to the member managers. The checklist is a snapshot: later library changes do not alter it, and «sync with library» adds only new items, never duplicates.
- **Onboarding page** (for people who can see members): the tasks that are yours, every member in progress with progress and overdue counts, and a start button for members who joined before onboarding was on. Each person has a page with progress, overdue and recorded-access cards, the full task list, per-person extra items and deletion. The members list links to it from each card's menu.
- **«Your onboarding» card on the member dashboard**, day by day. A member ticks their own tasks; tasks that belong to someone else show «waiting on owner». Tasks the member has to do for other people's onboarding appear below it.
- **Access items are recorded in the access register when ticked**: the service's grant is opened for the new member (an existing open grant is linked, never duplicated). Unticking does not revoke it — revocation stays a deliberate step in the register. No password or key is stored.
- **Notifications:** each responsible person gets one grouped notice when a checklist starts, the new member gets a welcome notice, and each overdue task is reminded once by the scheduler (unowned tasks go to the owners). All three are in the «tasks» email category.

## [1.103.0]

### Added

- **The file store can be switched from `.env`.** `S3_ENDPOINT` was fixed to the bundled MinIO inside `docker-compose.yml` and overrode any value in `.env`, so moving files to Amazon S3, Cloudflare R2, ArvanCloud or another S3-compatible store meant editing the deployment file. It now comes from `.env`; empty keeps the bundled MinIO, so existing installs change nothing.
- **The bundled MinIO has its own login settings** (`MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`). They default to the `S3_*` keys as before, and let the old MinIO keep its login while files are copied out of it after the app has been pointed at a new store.
- **A «Switching the file store» section in `docs/DEPLOY.md`** with the steps: create a private bucket, back up, pin the MinIO login, copy and verify the files, switch, check, and how to go back.

### Fixed

- **The instructions for opening the MinIO console ran a second MinIO on the live data volume.** They now stop the running store first and start it again afterwards.

## [1.102.1]

### Fixed

- **A manual install with `.env` never reached the app, and the scheduler was refused on every tick.** `.env.example` says to copy it to `.env`, but the app container only read `.env.prod` (the file `install.sh` writes). `APP_URL`, `APP_TIMEZONE`, SMTP and Telegram settings from `.env` were ignored, while `CRON_SECRET` from `.env` did reach the cron container — so every tick was answered 403 and reminders, meeting notices, the daily report and cleanup never ran. The app now reads both `.env` and `.env.prod` (`.env.prod` wins), takes `CRON_SECRET` from the same source as the cron container, and the cron container ignores a secret shorter than 32 characters exactly as the app does.

### Upgrade note

- Apply with `git pull` and `docker compose up -d` (a restart alone does not reload env files). If `.env` sets `SESSION_SECRET`, the app starts using it instead of the generated one, which signs everyone out once; no data is lost.

## [1.102.0]

### Added

- **Presence dots update without a reload.** The dots on the availability page, the «online now» panel and the member and client cards refresh with each heartbeat through a light request that returns only the people the viewer already sees there; clients and members without a team scope get nothing.
- **A «notifications» tab in settings** holds the Telegram bot and the daily report, which used to sit under «system».

### Fixed

- **Settings switches and selects reverted after saving.** After a successful save the form reset to the values it had when the page opened, so «my team for the owner» showed as off right after being turned on — and the next save really turned it off. The system and daily-report forms now reload with the saved values.
- **The system tab had three save buttons,** one per form (system settings, Telegram bot, daily report); changing a field in the first card and pressing the button at the bottom saved nothing. Each tab now has a single form and a single save button.
- **Closing one of several open tabs marked the user offline** until another tab's next heartbeat. Tabs of the same browser now share a register, and only the last tab to close sends «offline»; background tabs also skip heartbeats another tab has just sent.

### Changed

- **The «brand name» field was removed from the system tab.** It only served as the invoice issuer when the company name was empty, so changing it had no visible effect. The company name (company tab) is what the menu, sign-in pages and invoices show; an existing brand name is kept and still used when the company name is empty.
- **The heartbeat reads the system settings once per request** instead of twice.

## [1.101.1]

### Fixed

- **Approving a second bid for an already-awarded role looked like it did nothing.** The approval did go through — the previous winner was removed from the project and the new bidder took the role — but there was no message, and the rows re-sorted so the clicked row still showed «approve». Approving now asks first when the role already has a winner, naming both people, and confirms the result with a message («bid approved» or «winner replaced»).
- **The notifications and «my finances» pages were centred** while every other page starts next to the menu. They now use the full width like the rest; pages that keep a narrower reading width are aligned to the start instead of centred.

## [1.101.0]

### Changed

- **Project search looks through every project, not just the open tab.** Typing a name used to filter only the current tab, so a completed project could not be found from «in progress». The search now covers all projects the user can see — archived ones included, listed last with a badge — and hides the tabs while a query is typed; clearing it brings them back.
- **Search results open the project directly.** Results are a compact list (picture, name, status); clicking a row opens that project's page, and Enter opens the first result. This replaces the «show N results on other tabs» button from 1.100.0.

## [1.100.1]

### Fixed

- **The work-hours figure in the manage tab's project status read as two unlabelled numbers** («54 · 179:00»). The total hours are now the main figure, with the number of entries on a line of its own under it («54 entries»).

## [1.100.0]

### Added

- **The project's manage tab opens with a «project status» summary:** the number of ledger rows, recorded payments, work-hour entries (with the total) and open payment requests, followed by what that means for deletion — locked while a client or member balance is open, confirmation needed when the project has financial or work data, or free to delete. Before, the state was only visible inside the delete box at the bottom of the tab.
- **Project search points to results on other tabs.** When the query matches projects outside the current tab, a «show N results on other tabs» button switches to «all» (or «archived» when every match is archived), with up to eight of the matching names listed under it.
- **The member dashboard has a time-logging card:** start a timer or log hours by hand without leaving the dashboard. It hides while a timer is running or waiting for confirmation, since the timer bar at the top already handles that.
- **The bidder view is split into tabs** — tender, description, tasks and files, each shown only when it has content — and `?tab=` opens a tab directly. The dashboard's «my bid» link lands on the tender tab.
- **Recurring expenses can be filtered by several vendors at once.** The vendor totals above the list toggle a vendor in or out of the filter.
- **Videos in a project's files play inline** from a play button, through the same access-checked route with range support.
- **The profile picture shows a preview as soon as a file is picked,** before it is saved.
- **The daily report can be sent to Discord alone,** next to «send now», which sends to every enabled destination.
- **The new-project form has a «tender bids» tab** once the project is marked as a tender, explaining where bids will appear.

### Changed

- **Comments are tinted by who wrote them:** a project member's comment takes their role colour, a client's comment a fixed teal, and staff comments stay neutral.
- **Task cards carry a light tint of their priority colour** in both the list and the board.
- **Links to project files and external links carry `nofollow`.**

## [1.99.0]

### Fixed

- **Project cards showed Persian masking labels to non-Persian users.** A member with an English interface saw «کارفرما» for the client and «عضو تیم» for a member without a role on the project cards. The cards now use the viewer's language, like the project page.
- **Tag names in the settings catalogue and the QA role picker skipped the base language.** A tag saved from the form has no Persian entry in its translation map, so a Persian viewer saw its English name. Both now use the same label rule as the rest of the app.
- **The Telegram test message from settings was always Persian;** it now uses the sender's language.
- **The period-closing CSV had a Persian file name for every user;** the name now follows the user's language.
- **The meeting calendar download answered errors in Persian plain text;** it now uses the user's language.

### Changed

- **A project's team list shows only to people who manage the project,** as in the previous version. Members and clients see their work on the tasks tab; the client list stays.

## [1.98.0]

### Fixed

- **Bidders could not open a tender project's files.** The bidder view lists the project's files so a bidder can study the work before quoting, but the file gate admitted only members, clients and managers, so every link returned 403. In the previous version project files were public media. A user who can bid on the project — an open tender role, or a bid already placed — can now open its attachments. Receipts and other files keep their own rules.

### Added

- **The bidder view shows every tender role** with its cap, marked «واگذار شد» when awarded to someone else or «برنده» when awarded to the viewer.
- **The bidder view's header shows the project's picture and status,** its task cards show the priority, and its files show image previews and a video icon.
- **The project page shows the project's picture next to the title.**
- **The member and client dashboards show each project's picture** next to its name.
- **A meeting's details link to its project** and show when the meeting was created.

## [1.97.0]

### Added

- **A «من» sub-tab on a project's tasks** lists the tasks assigned to the viewer or whose role they took, as in the previous version. It appears when the viewer has any.
- **«وابسته به» opens the prerequisite task** inside the task dialog, when the viewer can see it.
- **Inbox rows show the task conversation:** the number of notes and the latest one under the title, plus «👤 به نامِ شما» for tasks assigned to the viewer by name.
- **The bids table shows each bid's note and currency.**
- **The per-member hours table on a project's manage tab shows each member's role on the project.**
- **A featured image can be removed** from the project's edit form, not only replaced.
- **The QA library in settings has a tab per role and one for clients,** with counts, and says to create member roles first when none exist.
- **The weekly availability editor marks today,** like the team matrix.
- **A reminder whose time has passed but that has not gone out yet shows «در حال ارسال…».**
- **The actor's name in the dashboard's latest events links to their member report** for viewers who can see reports.

### Changed

- **The tasks sub-tabs always start on «شروع نشده».** The tab is always there, even when empty. Before, the page opened on the first non-empty group and the tabs moved with every status change. Other empty groups stay hidden, and a group emptied by a status change says «تسکی نیست.» instead of going blank. Any sub-tab can be opened from the address.
- **Completed tasks are muted and struck through** on the task cards.
- **The status list in the task edit form is grouped** by status group.
- **Task cards say «تخصیص‌نیافته»** when a task has neither a person nor a role.

### Fixed

- **Only global managers could set a project's featured image.** An office manager's or project manager's edit and create forms offered the picker, but saving the image failed silently. Anyone who manages the project can now set or remove it.

## [1.96.0]

### Added

- **«پروژه ساخته شد.» after creating a project,** and a warning that stays until closed if part of the creation form could not be saved: members, clients, tasks, the QA checklist, links, files or the featured image. Before, a failed part left the project silently incomplete.
- **«ارسال پیام تست» on the profile's Telegram tab.** A connected user can send a test message to their own chat and see whether it arrived.

### Changed

- **Finished projects show no deadline bar.** A completed or cancelled project showed «N روز گذشته» in red; it now shows only the date, as the previous version did.
- **The bids tab stays while bids exist.** Turning the tender flag off hid the whole bid history. The tab now stays read-only as long as bids were placed.
- **The QA tab shows only when it has something for the viewer.** A member with no checklist items saw an empty tab. Managers still see it, because the apply form lives there.
- **The members dialog offers each person's own roles.** The role list of a row now lists only the roles the chosen person holds, like quick add and the create form. A row's current role is always kept, and a person with no roles still sees all of them.
- **The Telegram tab is hidden when no bot is configured,** instead of a tab that only said so.
- **The zero-balance note in «مالیِ من» is hidden while a payment request is open;** the request itself is shown above it.
- **Reminders are removed a week after their time, sent or not,** as in the previous version, and the list says so. Reminders that were never sent, for example while the scheduler was down, stayed forever.
- The role map used by the member pickers ignores off-boarded people.

### Fixed

- **Two project statuses kept older names on fresh installs.** Migration 0034 renames «متوقف» to «نگه‌داشته‌شده» and «لغو شده» to «کنسل شده» where the name is still the untouched default, matching the project tabs. A status a manager renamed is left alone.

## [1.95.0]

### Fixed

- **Specific error messages never reached the user.** A permission error carries its reason in a separate field, but fifteen actions compared the message text instead, so the comparison never matched. Users saw a generic «دسترسی ندارید» or «انجام نشد» instead of the real reason. Affected messages include: the e-mail is already registered, the hours edit window has closed, the link is not http(s), only the uploader can delete a file, the task cannot be taken, the date is invalid, the project was not found on an invoice, a message is empty, and only the owner can change access. A test now fails if the pattern returns.
- **Actions on a frozen project said «انجام نشد».** Comments, files, task status, taking a task and editing hours on an archived, cancelled or on-hold project now say the project is closed to changes.
- **Hours could be edited to zero or a negative duration.** Editing now applies the same rule as logging.
- **The project card's open-task count included tasks in review,** overlapping the «needs review» count beside it. It now counts only tasks that are neither closed nor in review.
- **The project card's comment count counted messages, not threads.** It now counts open threads, matching the review list.
- **A task's creator could not edit or delete it.** The server allowed a client or member to edit their own task, but the dialog showed the buttons only to managers. Referring a task stays manager-only.
- **Project managers and office managers could not log piecework for a member** unless they were members themselves, although the previous version allowed it. Seeing other members' amounts still needs the global permission.
- **Adding the same member twice reported success.** Adding a person with the same role and no higher amount now says that no duplicate row was created. Adding an inactive member says so.
- **Delete and «lighten» showed to people who cannot use them.** A project's manage tab offered deletion to every manager and lightening to project-scoped managers; both failed on click. Delete now shows to the owner only, and lighten to holders of the global project permission.
- **Ledger rows did not record their project in the description.** Saving a ledger row linked to a project now appends «بابت پروژه: …» to its description, as the previous version did. Detaching a project's finances also writes the tag into the ledger rows before unlinking them, so detached money keeps its origin.
- **«Resolved comments» on the dashboard missed comments reopened later.** The weekly count now includes every comment closed in the period, as the previous version did.
- **Tasks created by the project form or by QA each wrote an activity row.** Creating a project with twenty starter tasks filled the activity feed. Those tasks no longer write their own rows; the project creation and the QA apply still do.

### Changed

- **The hours drill-down keeps the office filter.** Opening a member from the hours report with an office selected now shows only that office's projects, and the filter carries through the drill-down's own links.
- **The owner gets a link to manage the fiscal period** from the ledger's lock notice.
- **Printing shows only the page.** The sidebar, the top bar and notice bars no longer print on invoices and reports.
- **Pages are marked `noindex`.** The app is internal and no page should appear in search engines.
- The page smoke test no longer mistakes a non-Persian user's embedded translations for an error page.

## [1.94.0]

### Added

- **A starter office on a fresh install.** Installing the app now creates one office, «دفتر مرکزی», with a business account of the same name in the default currency, as the previous version did on activation. The ledger has something to book against from the first minute. An install that already has offices or accounts gets nothing extra.
- **Vendors moved to Finance.** Vendors are a tab of the finance page, as in the previous version, and need the finance permission. Before, they sat under Settings, where a finance manager without the settings permission could not see them. The tab shows each vendor's number of expenses, linking to the expenses list filtered to that vendor, and whether it is active. A vendor can be deactivated. Inactive vendors are no longer offered when picking a vendor for a new entry or expense; an expense that already uses one keeps it.
- **A private-files self-test.** The app writes a probe with a random token to the file bucket and reads it back without credentials. If it comes back, the bucket is open to the outside and every receipt or contract could be read by guessing its address. The result is kept for 12 hours. The owner sees it as a card under Settings › System, with «بررسی دوباره». A warning bar appears on every page while the bucket is exposed or cannot be checked.
- **Page smoke test.** `pnpm smoke` opens every page and tab as the owner, a member and a client against the running local server and reports any page that fails to render. It signs a short session with the local secret, stores no credentials, and refuses non-local addresses.

### Changed

- **Files are streamed and support ranges.** A file used to be read completely into server memory before it was sent. Files are now streamed straight from storage, and `Range` requests get `206 Partial Content`, so audio and video can be seeked and interrupted downloads resumed. An out-of-range request gets `416`. Access checks run before any byte is read.

### Fixed

- **Deleting a vendor in use failed with a generic error.** A vendor that ledger entries or expenses refer to now cannot be deleted, and the message says to deactivate it instead.

## [1.93.0]

### Added

- **A list of comments waiting for review, for members and clients.** The «کامنت‌های نیازمند بررسی» card on the member and client dashboards opened the projects list. It now opens a page with one row per open thread on the viewer's projects: its latest message, the author, the date and a link to the project's comments. Names follow the project page's masking: a client sees a member's role, and a member sees «کارفرما».
- **The projects page separates your projects by relation.** Someone who is a member of some projects, a client of others or manages an office now gets a row of tabs above the status tabs: your projects, your projects as a client, and projects of the offices you manage. Status counts follow the chosen tab. With a single relation nothing changes.
- **QA preview in the create form.** After picking roles in the QA step, the form lists the library items that will be added, split into tasks and checklist, each with its role.

### Fixed

- **The QA tab never listed the tasks QA created.** A task item becomes a real task and no checklist row, so the tab's task section stayed empty. The tab now has two tabs, tasks and checklist. The tasks are grouped by role and open in the task dialog.
- **The comment review count counted messages, not threads.** A thread with three open replies counted three, and a thread closed by its latest message still counted. The dashboard card now counts open threads and matches the new list.
- **An office manager's view of a member ignored role tasks.** Open-task counts on the staff cards, the hours table and the profile, the profile's task list and the member's projects counted only tasks assigned to the member by name. They now also count the role tasks the member can take on their projects, as the previous version did. «تسک باز» on the profile opens the board filtered to all of that member's work; the member filter still shows only tasks in their name.

## [1.92.0]

### Added

- **Team cards for office managers.** The member dashboard of an office manager shows five counts under their own cards: managed projects, staff, open team tasks, tasks in review and comment threads waiting for review, each linking to its tab in «تیمِ من». The same cards head the team page.
- **«تیمِ من» follows the previous version's team pages.** The page has five tabs, and the tab is part of the address, so links from the dashboard and from a member's profile open the right one. Before, the page always opened on the members tab.
  - **Members and hours:** a from/to date range next to «this week / this month / all», a table of everyone who logged time on the offices' projects (projects, hours, open tasks, details) with a bar chart, the staff cards (now with a project count) and the team availability matrix.
  - **Projects:** status-group tabs with counts, the office, registration date, task count, progress and total time columns, paging with 10/25/50/100 rows, and «افزودن پروژه» for office managers.
  - **Open tasks:** status tabs whose counts follow the other filters, a member-or-role filter, priority and status chips, the assigned person and roles, paging with a page-size choice, and the task dialog on the title. It lists open tasks, as the previous version did; a checkbox adds closed tasks and tasks in review.
  - **Tasks in review:** live search, project link, assignment, status chip and the task dialog.
  - **Comments needing review:** one row per open thread with its latest message, a link to the project's comments and a quick reply that posts into the thread.
- **Member profile drill-downs.** The profile shows the member's picture. «پروژه‌ها» opens every project of the member in the managed offices, with status tabs, their roles, progress, hours and open tasks. «تسک باز» opens the task board filtered to them. Task titles on the profile open the task dialog.

### Fixed

- **Staff cards listed people from other offices.** Anyone who had once logged time on an office project appeared as managed staff. The cards now list the offices' own members. Others still appear in the hours table and can be opened from there.
- **Comment review listed every message instead of every thread.** A thread with several open replies appeared several times, and a thread closed by its latest message could still appear. The list and its count now follow each thread's latest message and skip frozen projects.
- **The member profile's open tasks included closed ones.** The list now shows only open tasks, matching its title and the count above it.
- **The member profile's project count missed archived projects,** so it did not match the list behind it.
- The team hours CSV now exports the on-screen hours table, with a project count.

## [1.91.0]

### Added

- **Office managers can create projects.** An office manager without the global project permission could not start a project at all, although the previous version gave them their own form. They now get «افزودن پروژه» on the projects page. The office field is required and lists only the offices they manage, the parent list shows only those offices' projects, and price, currency and tender are hidden. The project is created without a price and opens with them as its manager.

### Fixed

- **Editing a project could move it out of the editor's reach.** A project or office manager without the global permission could change the office to any other office, or to none, and lose the project. The office can now change only to an office the editor manages; the global permission is unchanged.
- The server enforces the same limits whatever the form sends: another office, no office, a parent from another office, a price or a tender from an office manager are refused or ignored.

## [1.90.0]

### Added

- **A notifications page.** The bell only holds the latest 30 notifications, so anything older could not be reached. The new page lists up to 200, unread ones by default with a tab for all of them. It has «خواندنِ همه», a «خوانده شد» button on each unread row, and «مشاهده», which marks the notification read and then opens its target. The bell and the account menu link to it.
- **Payment notifications carry their meaning.** An approved or paid payment request shows a green icon and a rejected one a red icon, on the page and wherever the notification appears.
- **The account menu shows the profile picture and every role.** The account button uses the uploaded picture instead of initials. The menu lists every system role as a chip and each job role as a chip with its tag's colour dot.

### Changed

- **Light/dark mode and the palette are saved on the user.** They were kept only in the browser, so a choice made on one device did not reach another and was lost when the browser data was cleared. They now follow the account to every device. The browser still remembers them for the sign-in page and for users who have not picked anything. Migration 0033 adds the two columns.

### Fixed

- **Payment decision notifications opened a forbidden page.** Approving, rejecting or paying a member's request sent a notification that linked to Finance, which a member cannot open. It now opens «امور مالی», the member's own finance page.
- Tests that scan the whole source tree got a longer time limit. Under load they sometimes passed the five-second default and failed at random.

## [1.89.1]

### Changed

- The last hand-made list rows are `Item`s too: the reminders list in Meetings and the read-only task list in the bidder view.
- The last two raw tables in the app use the shared `Table`: the field/value list in the ledger entry dialog and the payment lines under a project in the member and client reports. The invoice keeps its own tables because it is a printed document.
- Two internal links (the closed-period rows in the ledger, «مرور کامل در حسابداری» in Settings → Fiscal) navigate in place instead of reloading the page.

## [1.89.0]

### Added

- **Page path in the header bar.** The strip above the content now shows where you are, the way the shadcn sidebar demo does: «پروژه‌ها › طراحی وب‌سایت شرکت آلفا», «گزارش‌ها › نامِ عضو», «نمای کلی › ددلاینِ نزدیک». The section comes from the menu and the page from its own header; a top-level page shows only its section, and on phones only the last part is shown. It replaces the fixed «KabarzaOS» label, which the sidebar already carries.
- **Company brand on the sign-in pages.** Sign-in, forgotten password, reset and setup show the company logo (or its monogram) and the company name above the card, laid out like the shadcn login block, with the «رمزم را فراموش کرده‌ام» link next to the password label. The logo is inlined into the page, so the gated file route stays closed to visitors.
- shadcn `Pagination`, `Breadcrumb`, `Field`, `Item` and `Input Group` are now part of the UI kit, together with a `Hint` tooltip helper and one shared `Pager`.

### Changed

- **One pager everywhere.** Tables, card lists, the ledger, team tasks, the activity feed and the hours log each had their own pager: five designs and two wordings («قبلی/بعدی» here, «تازه‌تر/قدیمی‌تر» there, a row of page numbers elsewhere). They all use one `Pager` now: «۱–۲۰ از ۵۷ ردیف», previous, page numbers with an ellipsis, next. The ledger keeps its rows-per-page select. Where the page lives in the URL (ledger, activity, hours) the numbers are links, so the browser's back button and shared links still work.
- **One field layout everywhere.** 207 label-and-control pairs in 32 forms are shadcn `Field`s, with the help line and the error line in their own slots. Groups of fields are `FieldSet`s with the legend inside the box. The search box and the exchange-rate field («1 EUR = … IRR») are `InputGroup`s, with the icon or the currency codes as part of the field instead of floating beside it.
- **List rows are `Item`s:** notifications (with the kind's icon in the media slot), the inbox, this week's meetings on the member dashboard, member cards in «تیمِ من» and the rows of the focus lists.
- **Hover help is the app's tooltip**, not the browser's `title` attribute: read receipts and full timestamps in messages, the lock on a closed period, receipt thumbnails, presence dots, the hidden-amount buttons, file names in the file picker, the availability cells and the palette dots.

### Fixed

- **Framed boxes inside dialogs.** The design rule says a box inside a surface is a soft fill, not another frame, but the checks had only ever run with the dialogs closed. Twenty-three boxes in the entry form, the person, meeting, message, account, access, task, project and tag dialogs and the access checklist are muted fills now. The member and client views were checked signed in as those roles: the dashboard's meeting rows and the team's member cards no longer read as empty frames.
- The closing-date chips in Reports → Closings are proper segmented buttons (the active one `secondary`) instead of hand-drawn frames.
- The audit scripts scan the whole document now, so open dialogs are covered, and they run for every role.

## [1.88.1]

### Fixed

- **Phrases with numbers were read backwards in Persian.** The `num` class makes its whole element left-to-right, and it sat around 23 translated sentences instead of around their values. A sentence that starts with a number was scrambled. For example, the pager under every paged table read «از ۵۷ ردیف ۱–۲۰» instead of «۱–۲۰ از ۵۷ ردیف», and task counts showed «تسک ۰/۴». The affected places were:
  - the table and card pagers, and the pagers in the ledger and team filters;
  - task counts on project cards, the project page and the task table;
  - «{n} مورد» on the focus dashboard and the seconds choices in Settings → System.

  `num` now sits on the value only.
- **Bank card numbers and IBANs in member payouts** had their groups in reverse order. The label and the number are now separate, and the number stays in one piece.
- **Dates inside Persian sentences** showed as «01-10-2026», unlike everywhere else in the app. They now show as «2026-10-01» through a new `ltr()` helper, which isolates a value inside a translated string. This covers:
  - task deadlines;
  - the closed-period notices in the ledger, reports and Settings;
  - the hours log;
  - the "last edited" line on tasks;
  - the fiscal "last change" line;
  - the invoice's tax ID;
  - the saved-card line in the profile;
  - the report's date range.
- The availability tables in the Availability page and in a project's Manage tab keep their times left-to-right without flipping the whole cell.
- The date picker field has the same border as the other fields and pickers.
- The expandable rows in «امور مالی» (member and client money) use the shadcn `Collapsible` instead of a hand-made toggle.

### Added

- A test fails if a translated sentence is put inside `num` again. DESIGN.md records the rule under Typography.

### Removed

- An unused select class in Settings.

---

## [1.88.0]

### Added

- **Toast from shadcn.** Notifications are now the official shadcn Toast, which is built on Base UI:
  - Toasts stack at the bottom on the end side (left in Persian, right in English).
  - Hovering over them expands the stack and pauses the timer. A toast can be swiped away.
  - A toast can carry an action button.
  - The card is neutral and only the icon carries the colour.
  - Errors stay on screen longer and are announced to screen readers at once.
  - The 34 forms that show a toast work unchanged.
- **Attachment from shadcn.** Every file, image and link shown as an item is now an Attachment card with:
  - a thumbnail or icon;
  - the name;
  - a muted line with the uploader and size, or the link's site;
  - its actions.

  The whole card opens the file, and download and delete stay separate buttons on it. A file that has been chosen but not saved yet has a dashed frame. The cards are used in:
  - a project's files and links;
  - the bidder view;
  - a ledger entry's receipts;
  - the entry form, for new receipts and saved ones (a saved receipt marked for removal turns pale red);
  - the new-project form.

### Changed

- **Confirmation dialogs** use the newer shadcn AlertDialog:
  - a compact card with an icon: a red warning for a destructive action, a question mark otherwise;
  - the title and description beside the icon;
  - the buttons in a pale band at the bottom.

  Focus still starts on Cancel.
- **One backdrop for every modal.** Dialogs, confirmation dialogs and the mobile sidebar now dim the page lightly and blur it slightly. Before, the backdrop was 50% black.
- **One family of pickers.** The person/project picker (`Combobox`) and both multi-selects were hand-made lists with their own positioning. They now use the same shadcn Popover and Command as the searchable select, so every picker opens, searches and responds to the keyboard in the same way.
  - Typing on a closed picker opens it and starts the search.
  - The multi-select list shows every option with a checkbox. Backspace in its search removes the last chip, and clicking an option keeps the focus in the search.
  - Free names, such as the payer or receiver in the ledger, are the last row of the list, so Enter picks a real user when one matches.
  - Clearing a picker is a row at the top of its list.
  - Every picker field uses the field border colour.
- **Raw HTML replaced by shadcn parts:**
  - The payout rejection reason is a `Textarea`. The old box had no focus ring.
  - The broadcast groups in Messages and the tag-name translations in Settings are `Collapsible`. The translation fields stay in the form while the section is closed.
  - The project members dialog uses the shared `Table`.
- Project file thumbnails load the small version (`?thumb`) instead of the full image.
- DESIGN.md describes the pickers, modals, confirmation, toast, attachment and collapsible sections.

### Fixed

- **The "3 of 8 translated" counter in the tag form** was forced left-to-right, so in Persian its first number was read last.

### Removed

- The unused Radix `Select` component.
- Four `@radix-ui/react-*` packages that nothing imported. Every component uses the unified `radix-ui` package.

---

## [1.87.1]

### Changed

- **The sidebar is its own column again.** Since 1.87.0 it had the same colour as the page canvas, so navigation and content read as one piece. It now sits one step below the canvas (`#f1efec` light, `#121110` dark) with a hairline on its inner edge. It is a full-height column beside the content instead of a frame around it, and it still collapses to icons. On screens wider than the 1920 px shell, its colour reaches the window edge. All six palettes follow the same steps, and sidebar text stays at 4.5:1 or better in both themes.
- DESIGN.md describes the order of depth, from back to front: sidebar, canvas, surface, floating.

### Fixed

- **In right-to-left languages the sidebar jumped 15 px when a menu or dialog opened on a scrolling page**, for example the account menu at the bottom of the sidebar on the dashboard. Opening it hides the scrollbar. The content was compensated for the missing scrollbar but the fixed sidebar was not, because Chrome draws the page scrollbar on the right even in right-to-left. The sidebar now gets the same compensation, and the space the scrollbar leaves is filled with the sidebar colour, so nothing on the page moves.
- On screens wider than 1935 px the sidebar sat 7.5 px off the edge of the centred content. Its offset was measured from the full window width, including the scrollbar.

---

## [1.87.0]

### Changed

- **A calmer design language, written down in DESIGN.md.** One visual rulebook now sits on top of shadcn/ui and reaches every page through the shared tokens and components:
  - A warm paper canvas with white surfaces. Cards, panels, tables, filter forms, dialogs and fields are white, and the sidebar shares the canvas. Separation comes from the change of colour instead of lines: panel titles lost their divider, cards and tables their shadow, and badges their outline.
  - A clearer hierarchy: page titles are 24/700, section titles 16/700 and descriptions 13 px muted. Letter-spacing was removed from Persian titles, where it breaks the joined letters.
  - One accent. Tag colours (project and task status, priority, member role, service category) show as a dot on a neutral chip instead of a solid badge with white text. Success, warning and destructive badges are soft tints with dark text. Workflow buttons in finance table rows are outline buttons, and an active date preset is grey rather than a second blue button.
  - Dark mode is a warm grey instead of near-black, and its blue carries dark text: button labels go from 3.5:1 to 6.3:1.
  - All six palettes follow the same canvas and surface steps. The ocean and sunset accents were darkened to reach 4.5:1 on the new canvas.
- **Every page and every tab was reviewed** as owner, member and client:
  - Bordered boxes that sat transparent on the canvas are white surfaces now: filter forms, upload and link forms, file and QA rows, reminders, the weekly schedule, board cards and empty states.
  - A box nested inside a surface became a soft fill (the people box on project cards), and comment threads no longer draw a box around boxes.
  - Loose fields in Settings → System and in the daily report moved into panels.
- **The invoice** is a white sheet on screen and prints without its frame.

### Fixed

- **Avatar initials of a name with brackets showed the bracket:** «سارا (دولوپر)» gave «س(».
- **A comment whose status has no label showed an empty green badge.**
- **A former member's card was dimmed with opacity,** which put its email and phone at 3.6:1. It is now marked with a dashed border.
- **The scheduler health card in Settings → System** was 3.9–4.2:1 (red on red). It now uses the soft semantic colours.

### Removed

- `chipStyle`, the helper for solid tag-colour badges, and its tests. Nothing uses it any more.

---

## [1.86.0]

### Changed

- **Service categories are managed in Settings → Tags.** The categories on the Access page's Services tab (AI, VoIP & phone, Storage, …) were a fixed list of nine in the code and in a database check, so adding, renaming or removing one needed a new release. They are now a sixth tag type, «Service category», beside member roles and ledger categories: add, rename, recolour, reorder and translate them there, like any other tag.
- **Migration 0032 keeps every service's category.** The nine existing categories become tags with all their translations, and each service is linked to its own. The migration stops and rolls back if any service would be left without its category, before the old column is dropped.
- A category that a service still uses cannot be deleted — including a deactivated service, which still shows its category in the register. A tag of another type is not accepted as a category.
- The service form lists the categories in their Settings order and in the viewer's language, and allows «No category». The services table shows each category with its colour dot, and the CSV export uses the translated name.

### Added

- **«Manage categories»** beside the category field opens Settings on that list. It is shown only to those who can manage settings.
- Settings opens on the tab and tag type named in the address, e.g. `/settings?tab=tags&type=service_category`.

---

## [1.85.0]

### Changed

- **One layout contract for every page.** The shared shell now provides the pieces each page used to build its own way:
  - `Section` / `SectionHeader` — a small semibold title, one line of description, and its actions on the same row. Section titles had eleven different styles, and «Add» buttons sat beside the title in some places and under it in others.
  - `Panel` — a titled card with a compact header bar and a divider, the dashboard's panel. Titled cards came in five forms. On the project page, «Manage members» and «Edit clients» used to drop below the title; they now sit on the title row.
  - Tables — a standalone table gets a rounded frame and a tinted header row; a table inside a panel has no frame of its own. The actions column shrinks to its buttons and always comes last. Numbers, dates and headers no longer wrap.
- **Settings → Tags: every tag type has the same columns.** Each type had its own columns at automatic widths, so switching types moved every header; the actions column ranged from 107 to 357 pixels. All five types now show «Name, Color, Properties, Order» at fixed widths. What is specific to a type (kanban column, pipeline tab, accounting direction, access, done, review) is a badge under «Properties», with the field name as its tooltip. Ledger categories that take both directions now say so.
- **Row actions:** edit and delete are icons everywhere; bank accounts, the ledger, expenses and hours used a text «Edit» button.
- **Toolbars:** search boxes, selects, date pickers and buttons in a filter row are all 32 px high. Search boxes were built five different ways, one of them with a class Tailwind does not have. Filter bars share one frame, and «Apply» is always the primary button.
- **Tabs:** page sections use line tabs everywhere (Tasks and Meetings used pills), and filter tabs share one size.
- **Expenses:** the due-date buckets are one table with one header row and a group row per bucket. Each bucket used to be its own header-less table, so its columns did not line up with the next.
- **File pickers** are the app's own control, in the interface language (company logo, attachments, avatars, receipts). The browser's native input said «Choose File / No file chosen» in English.
- **Empty states:** an empty page or tab shows the empty box; an empty section among others shows one line of text. Forbidden and not-found pages keep their page header instead of a lone box filling the screen.
- **Widths:** panels in a tab share one width (the manage tab mixed 2xl and 5xl cards), and settings forms and profile tabs each use a single width.
- The availability matrix and the fiscal-period balances use the shared table instead of their own raw tables.

### Fixed

- **Payment-request dates showed as «Fri Aug 28»** — the English form of the date cut to ten characters — in the payouts table and the project money tab. They, access-grant dates and the requests list in «My money» now show the date in the viewer's time zone.
- **The QA library showed a role's base name** instead of its translation.
- **A member's leave list said "you haven't registered any leave"** when a manager viewed someone else.

---

## [1.84.0]

### Changed

- **Dark mode, reviewed page by page.** Every page, and the project edit dialog, was measured for text contrast against its real, composited background in both themes. Red text in dark mode ("27 days late") reached only 3.8:1; the dark theme now uses shadcn's official dark red. Destructive buttons and badges already lighten it with `bg-destructive/60` and keep their look.
- **Coloured status text is readable in the light theme.** Amber, orange and green text used the 600 shade, 3.2–3.8:1 on white, below the 4.5:1 small text needs. It now uses 700 everywhere, as a few places already did. Dark mode is unchanged, and icons keep the 600 shade, for which 3:1 is enough. The dashboard's review count used the raw warning colour at 2.3:1 and follows the same rule.
- **The green badge** («default», «paid», «won») is readable: its token served only that badge and gave white text 3.4:1. **The client chip on project cards** moves from sky-600 to sky-700 for the same reason.
- **The dashboard's «active members» and «on projects» tiles are no longer dimmed.** They were drawn at 60% opacity, as if disabled, only because they are not links.
- **Both bars on the project card use shadcn `Progress`**, like the rest of the app, with the deadline colour passed through a new `indicatorClassName`. `Progress` now also hands its value to Radix, so screen readers announce the percentage instead of "indeterminate" — a gap in the official component.
- **The accepted-bid note shows an icon instead of 🎉**, the last emoji in the interface.
- **The account-transfer dialog scrolls on short screens**, like every other form dialog; its top used to be cut off.

---

## [1.83.0]

### Fixed

- **The Projects report counted projects in the base currency at a price of zero.** The raw query returns the currency id as text, so the comparison with the base currency failed and the price was treated as "no exchange rate". Found by the new tests.
- **Team cost and estimated profit now match the old app and the overall card.** The Projects report showed "paid to members" and subtracted payouts from profit, so unpaid commitments inflated profit. «Team cost» is the sum of agreed amounts, converted per currency, and «Estimated profit» is the price minus that commitment. The CSV export follows.
- **A member's money is counted in the contract currency** — the membership's currency, otherwise the project's. Agreed, paid and remaining on the project page, in the member report and on the payout list now convert payouts made in another currency; before, a dollar payout on a euro contract was subtracted as if it were euros. Payment requests are recorded in the contract currency and the summary shows its code.
- **The "still owed" check that protects members from bulk removal is currency-aware**, using the same rule — a member paid in another currency could be kept or removed wrongly.
- **The project card converts billable expenses into the project currency** and shows the currency code next to the amount.
- **A piecework row with no amount can no longer become a zero payment request.**

### Security

- **A member's role must be a role.** Quick-add and the members form accepted any tag id — a status, an office, a ledger category — as the member's role.
- **Project money stays with those allowed to see it.** Project and office managers could see the price in the edit form, and in the page payload, and change the price, currency and tender caps. Now only the owner and global project or finance managers can; the server keeps the stored values for everyone else.

### Changed

- **The task dialog respects frozen projects.** On an archived, cancelled or stopped project, a project or office manager no longer sees edit, delete, status or claim controls that the server would refuse. The owner and global managers remain exempt, as before.
- **The file delete button follows the server rule**: project-scoped managers see it only on their own files.
- **Tasks can be assigned to the owner or an admin from the task form**, which already offered them; the choice used to be dropped silently.
- **Quick-add from a project card takes the member's currency**, defaulting to the project's, and on piecework projects the unit rate instead of an amount. The members dialog now also defaults new rows to the project currency rather than the system default.
- **Member hours show the number of entries**, as the old app did.
- **Tag slugs are unique.** Migration `0031` renames existing duplicates — the catalogue row keeps its slug, nothing is deleted — and adds a unique index. The development seed no longer wipes the tag catalogue and the base currencies; it looks catalogue tags up by slug.
- **Interface polish.** The Ctrl+K palette is built on shadcn `Command`; progress bars in tables use shadcn `Progress`, mirrored for right-to-left; leave markers and the access-register note use icons instead of emoji; the bidder view drops a nested frame and shows bid amounts without trailing zeros; view spacing follows the 4 / 6 scale.

---

## [1.82.0]

### Changed

- **Messages is a real messenger now.** The page is rebuilt on shadcn's chat components — `Message`, `Bubble`, `Marker` and `Avatar` — inside the Mail layout: one frame, the inbox on one side and the conversation on the other, each scrolling on its own while the reply box stays in view.
  - Your messages are coloured bubbles on the far side; the other person's are muted, with their avatar and name at the head of each run of messages.
  - Days are separated by a dated marker ("Today", "Yesterday", or the date), so each bubble carries only its time; read receipts are icons instead of ✓ characters.
  - The inbox gets avatars, a compact time (today's time, this year's month and day), bold rows and a count for unread threads, a search box, and an "Unread" tab.
  - Opening a thread scrolls to the latest message; a new message only scrolls you down if you are already at the bottom, and a button takes you back down when you have scrolled up.
  - On a phone the inbox and the conversation take turns, with a back button, instead of being stacked on one long page.
  - "New message" and "Message management" moved into the page header, where every other page keeps its main action.
- **Deleting a conversation asks first**, like every other delete in the app, and says whether it disappears for everyone or only from your inbox.

---

## [1.81.0]

### Changed

- **Detail pages share one header.** The member, client and hours reports, a teammate's profile, the focus lists, the bidder view and the project page itself now use `PageHeader` with a back link above the title. The back link had four shapes before: an arrow typed into the translation ("← Projects"), an icon that stayed pointing the wrong way in left-to-right languages, a breadcrumb, and two font sizes. It now names the parent page, with an arrow that follows the reading direction.
- **The last pages moved onto the shell** — dashboard, tasks, finance, my money, the former-member view, the loading skeleton and every "no access / not found" state — so padding and spacing no longer change from one screen to the next.
- **One stat card.** The small label-over-number card was hand-built in ten files with five different sizes. `StatCard` follows shadcn's `SectionCards`: one label size, one figure size, a quieter figure for secondary totals, amber for warnings, red for problems, and the whole card as the link target where it links.
- **Search sits beside the primary button on Projects.** It used to sit alone below the status tabs; there are too many tabs to share their row, so it moved into the header next to "Add project".
- **Controls look like controls.** CSV exports, the invoice link, the activity pager and the team's period switch were styled links; they are shadcn buttons now, matching the rest of the app. Section headings use one size.
- **Icons instead of emoji.** The command palette, the locked-hours marker, the latest task note, the team cards and the sign-out button use the same icon set as the sidebar.

### Fixed

- **Pages no longer overflow on phones.** A scrolling tab strip or wide table inside a grid forced its minimum width onto the whole page, so the browser zoomed out: Reports rendered 975 px wide on a 375 px screen, Settings 772, a project's manage tab 576, Tasks 451. Tab roots may shrink now and page stacks use `minmax(0, 1fr)` columns, so only the strip or the table scrolls.
- **"Go to …" arrows pointed backwards in Persian.** The `→` glyph is not mirrored in right-to-left text; these links use a direction-aware icon now.
- **The invoice used half its width.** A centred flex child shrinks to its content; it now takes its full reading column.

---

## [1.80.0]

### Changed

- **Every page is built from the same shell.** All eighteen screens now use `PageShell`, and twelve of them state their title, one-line description and primary action through `PageHeader` instead of hand-writing the markup. Headings, spacing and the position of the main button are the same everywhere; before, each page decided for itself and they drifted.
- **A project's details read as a grid, not a sentence.** Registration date, deadline, progress, your hours and the team's hours were strung along one line — "Registered: … Deadline: … Progress: …" — where the eye could not find the boundaries. Each is now a small label above a bold value, laid out in a responsive grid, which is how shadcn presents metadata. Parent and sub-projects moved to their own line, since titles are long and do not fit a grid cell.
- **Dashed boxes share one shape.** They had three paddings and two corner radii across twelve places; now one of each.

---

## [1.79.0]

### Added

- **A layout contract for the whole app.** `PageShell`, `PageHeader` and `TabPanel` hold the decisions every screen used to make for itself: one spacing scale (4 between blocks, 6 on large screens, 2 inside a block), one header typography, and a two-tier width rule — tables, cards and dashboards run edge to edge; text and forms sit in a reading column of `max-w-4xl`. It is the rule shadcn follows in its own examples.
- **A new "Urgent" task priority**, above High, with translations in all nine languages. The ported catalogue had three steps and no "right now"; migration `0030` adds the fourth.

### Changed

- **Messages is a proper mail layout.** The list and the conversation are two panels of equal height that reach the bottom of the page, each with a fixed header and a body that scrolls on its own; the reply box is pinned to the foot of the conversation. Before, the two columns were free-standing and their heights drifted with their content — one half the page, the other to the floor.
- **The project tabs follow one rule.** Comments, files, my payment, my bid and QA use the reading width; tasks, information, finance, management and bids stay full width. Every panel now shares the same spacing. Until now the tabs of a single page used three different gaps and two different widths.

### Fixed

- **Two project statuses shared a sort order** ("In review" and "Completed" were both 5), so their order in the list was undefined. Only corrected where the collision still stands, so a deliberate ordering is left alone.

---

## [1.78.0]

### Added

- **Loading skeletons.** Sixteen pages — overview, projects, a project, tasks, members, clients, access, finance, reports, meetings, messages, activity, settings, profile, team and hours — now show the shape of the page while the data is on its way. Until now nothing appeared at all: a click left you on the previous page with no sign it had registered.
- **Tooltips on icon-only buttons.** All fifteen of them — edit, delete, revoke access, pay, tick a checklist item — had a label for screen readers but nothing for anyone using a mouse. They share one component now, so the accessible name and the tooltip can never drift apart.
- **A spinner on every button that is working.** Forty-one buttons changed their text while a form was being submitted but showed no motion; three of them said only "…".
- **Collapsible sidebar groups.** "Operations" and "Basic data" fold away, and each group remembers whether you left it open. The group holding the page you are on opens by itself — but stays yours to close. When the sidebar is collapsed to icons the groups always stay open, since the labels are hidden there and a closed group would leave an empty strip.
- shadcn **Alert Dialog**, **Collapsible**, **Spinner** and **Kbd** components.

### Changed

- **Confirmations are alert dialogs now.** Every "are you sure?" — sixteen of them, from deleting a task to lightening a project — is announced as an alert, has no corner close button, and cannot be dismissed by clicking outside. The initial focus is on **Cancel** rather than the red button, so a hurried Enter no longer deletes anything. The way the code calls it did not change at all.
- The keyboard hint in the search button uses the Kbd component instead of hand-styled markup.

---

## [1.77.0]

### Added

- **A revocation checklist when someone leaves.** Deactivating a member now warns the colleague responsible for each outside service that the person's account there is still open, and the Access page has a checklist that lists every former member's open entries grouped by person — with the responsible colleague's name and a link to the service's admin panel — and closes the ones you tick in a single step. The checklist closes the register, not the outside account: the wording says so, because a register that claims an account is closed while it is still open is worse than no register.
- **"N open accesses" on a former member's card.** The badge appears on the Members page exactly where someone is deactivated, so the unfinished work is visible at the moment it is created.
- **CSV export of the register**, following the filters on screen. The password-vault reference is deliberately left out of the file: a CSV travels by e-mail and USB stick, and a map of vault entry names is not something to send that way.
- **Monthly cost per service.** A service can be linked to its recurring expense in Finance; the Services tab then shows the cost normalised to a month (a yearly subscription is divided by twelve), the cost per person with open access, and the monthly total per currency. Nothing is stored twice — the amount, currency and period stay in Finance — and a service you deactivated whose subscription still renews is flagged, because that is money leaving quietly.

### Changed

- **Numbers in catalogue tables line up with their headers.** Settings and the Services tab use the numeric alignment rule from 1.74.0, which their tables had not yet adopted; in left-to-right languages the number and its heading sat at opposite edges of the column.

### Security

- **Cost is guarded separately from access.** Managing members does not grant sight of what the subscriptions cost: without `finance.view` the cost columns are not rendered, the subscription list is never read, and editing a service keeps its existing link to Finance instead of quietly clearing it.
- **The "close their access" notice is never silenced.** It is a security task for whoever holds the keys to the service, so it is not a category a recipient can switch off.

---

## [1.76.0]

### Added

- **Access register — who has access to what.** A new Access page lists every account the team holds in outside systems: AI tools, VoIP, company storage, e-mail and anything else you define. Each row records the person, the service, the level (admin, user, view only), the account identifier in that service, when it was granted and by whom, and — once it is cut — when it was revoked and by whom. Rows are never deleted, so "what did they have, and when did we take it back?" always has an answer. A second tab holds the catalogue of services, each with the colleague responsible for granting access and a link to its admin panel; a service is deactivated rather than deleted, so its history survives. The page opens for anyone who can see members, and only those who can manage members can write to it. A member's card links straight to their own row.
- **A warning for former members who still have open access.** Deactivating someone closes their KabarzaOS account, but their accounts in outside systems stay open. The Access page now says how many former members still hold open access and how many entries that is, and lists them in one click. Granting new access to a former member is refused, and so is granting on an inactive service.
- **"My access" in the profile.** Everyone can see the read-only list of systems they have been given access to. The tab appears only when there is something in it.

### Security

- **No credentials are stored.** The register records who has access to what — never a password, token or key. A grant can carry the name of its entry in a password manager as a pointer, nothing more.
- **The audit-label guard now covers action keys with underscores.** The check that proves every audited action has a readable label matched only letters and dots, so a family such as `service_grant.revoke` slipped past it and would have reached the Activity page as a raw key.

---

## [1.75.0]

### Added

- **"My team" for the owner.** Settings → System has a new switch, "My team for the owner". When it is on, the owner sees the My team menu with every office — its members and their hours, projects, tasks and review queue — without being made the manager of an office, which the owner's account cannot be from the Members page. It is off by default. Projects that have no office are not part of My team, the same as for office managers.

### Security

- **The owner can no longer be changed through "Add existing user".** Editing refuses the owner's account, but choosing an existing user in the Add form skipped that check, so anyone allowed to manage members could pick the owner and change the owner's roles and offices (not the name, email or password). The Add form now follows the same rule as editing: the owner is never offered or accepted, and admin colleagues can be added only by the owner.

---

## [1.74.0]

### Added

- **Live search in pickers.** 28 dropdowns — every one that picks a person, project, task, account, vendor or expense category, and the timezone list — now open a searchable list: type part of a name to narrow it down, move with the arrow keys and pick with Enter, or click. The Arabic and Persian forms of «ی» and «ک» match each other and zero-width non-joiners are ignored, so a name is found whichever keyboard typed it. The fields submit exactly the same values as before, so nothing changes on the server. Short fixed lists (status, priority, currency, type, unit, language, office, role) stay plain dropdowns.
- **A date range with shortcuts in Log details.** The date filter on a project's Log details takes a start and an end date, picked on one calendar in either order, and the calendar offers "This week" and "This month" — the week starts on the day set in Settings, as in Reports. The member filter has live search.
- shadcn **Command** component (with its `cmdk` dependency), plus a **Searchable Select** built from Popover and Command and a **Date Range Picker**.

### Changed

- **The featured image is set in the project's Edit form**, under the title and description — the same place as in the New project form — instead of in a card at the top of the Manage tab. The current image is shown beside the picker, a new one is saved with "Save changes", and a rejected file (wrong type or too large) is reported before anything else in the form is saved.
- **Number columns line up on the right in every language.** Numbers, amounts, dates and durations, and their headers, now share the right edge of their column — the start of the row in Persian, Arabic and Kurdish, and the usual end in left-to-right languages — so units sit under units. In 1.73.0 they shared the left edge, which still looked misaligned on right-to-left pages. All 110 number columns follow the same rule, set in one place.
- **The Manage tab is laid out for reading**: "Project members' availability" is the first card; "Members' working hours" and "Log details" are as wide as the archive and lightening cards instead of stretching across the page; and the log details columns are spread evenly across the card, whatever their content.

---

## [1.73.0]

### Added

- **Filters for a project's log details.** The "Log details" table on the project's Manage tab can be narrowed to one member and one day. The filters work on the entries already loaded on the page (the latest 500, as before), so the table updates instantly; while a filter is on, the total time of the matching entries is shown under the table, and "Clear" removes both filters.

### Fixed

- **Table headers line up with their values in right-to-left languages.** Number, amount, date and duration cells are aligned to the end of their column, but most of their headers were aligned to the start, so in Persian, Arabic and Kurdish the header sat on the right of the column and its values on the left. 98 headers across Reports, Finance, Hours, My money, the Team pages, Activity and the project tabs — including "Members' working hours" and "Log details" — now sit above their values.

---

## [1.72.1]

### Fixed

- **Project cards line up with the cards beside them.** Each card on the Projects page stacked its sections on its own, so a card with a deadline, a parent link, a longer title or more team chips pushed everything below it down, and the task counters, progress bars and View buttons of cards in the same row ended up at different heights. The cards now share the grid's rows (CSS subgrid): the deadline line, counters, progress bar, team box, quick-add links and View button each start on the same line across a row, and the dashed team boxes in a row are the same height. A card without a deadline says "No deadline" on that line instead of leaving a gap.

---

## [1.72.0]

### Changed

- **Dates are picked from a calendar.** All 29 date fields now use the shadcn Date Picker instead of the browser's native control, which looked different in every browser and ignored the app's theme and language. Month and weekday names follow the user's language, the calendar runs right-to-left in Persian, Arabic and Kurdish, and month and year drop-downs make distant dates quick to reach. The meeting time and reminder fields use the matching date-and-time layout. Values are still submitted as `yyyy-mm-dd` (and `yyyy-mm-ddThh:mm`), so nothing changes on the server; required fields still refuse to submit empty, and forms still clear them after saving.
- **Empty states use shadcn Empty** — every "nothing here yet" message across the app now shares one layout.
- **The dashboard's "Needs action" groups no longer nest cards inside cards.** Each group is a single card with its figures laid out inside it, instead of a bordered box full of separately bordered cards.
- **The project Manage tab is built from cards**: working hours, archive, database lightening, thumbnail and delete each sit in their own card, the delete card keeps its red edge, and the errors and the "archive first" note are alerts.
- **The timer bar** under the header is a shadcn Alert with icons instead of emoji.
- **The last hand-rolled controls moved to shadcn**: sign-in, forgot-password and reset fields use Input and Label; icon-only delete buttons, "select all" and "none" links, reply and quick-add actions use Button; the ledger's unit chips use Toggle; tag types in Settings use Tabs; the command-palette trigger, the payment rejection note and the company logo upload use their shadcn counterparts; the availability panels are cards.
- **Page titles** share one size.

### Added

- shadcn components: **Calendar**, **Popover** and **Empty**, plus a **Date Picker** and **Date-Time Picker** composed from them. The Calendar's range corners and drop-down padding were made direction-aware.
- Dependencies `react-day-picker` and `date-fns`, required by the shadcn Calendar.

---

## [1.71.0]

### Changed

- **The app now uses shadcn/ui components throughout instead of hand-styled controls.** The official shadcn primitives were installed but barely used: 73 dropdowns, 35 checkboxes, a radio group, 8 section tab bars, 9 segmented switches and every filter chip were hand-rolled with their own class strings, so the same control looked and behaved differently from page to page.
  - **Dropdowns** → shadcn **Native Select** — one height, border, focus ring and chevron everywhere. It is still a real `<select>`, so every form submits exactly as before.
  - **Checkboxes** → shadcn **Checkbox**; on/off settings (presence, live pulse, chat polling, e-mail and Telegram notifications, report delivery) → **Switch**; access levels → **Radio Group**.
  - **Section tabs** (project, settings, finance, reports, activity, profile, team, project dialog) → shadcn **Tabs** in the line style. On narrow screens they scroll sideways instead of wrapping — Reports used to break onto a second row.
  - **Segmented switches** (project status, task inbox, active/former members, meetings, payment requests, comment buckets, task sub-tabs) → shadcn **Tabs**; list/board → **Toggle Group**; office and vendor filter chips → **Toggle**.
  - **Inline errors and warnings** (sign-in, form errors, closed financial periods, missing or stale exchange rates) → shadcn **Alert** with an icon. The exchange-rate warnings on Reports were small coloured text inside a row of numbers; they now stand on their own.

### Fixed

- **Right-to-left direction for every Radix component.** Radix does not read `<html dir>`: without a direction provider each component sets `dir="ltr"` on itself, so in Persian, Arabic and Kurdish the order of tabs came out reversed and arrow-key navigation in menus ran backwards. A `DirectionProvider` at the root now passes the page direction to all of them, including menus and dialogs rendered in portals.

### Added

- shadcn components: **Native Select**, **Toggle**, **Toggle Group**, **Alert** (with a `warning` variant), **Radio Group**, **Switch** and **Direction**. Where the official code uses physical sides it was adapted for right-to-left: the Native Select chevron, the Toggle Group's rounded ends and borders, and the Switch thumb, which would otherwise slide out of its track.

---

## [1.70.0]

### Fixed

- **Removing the "Team manager" role now actually removes the offices that person manages.** The "manages these offices" field stayed on screen after the role was taken away — so it could be given back — and saving simply resubmitted the same offices. The person kept the authority, which comes from those rows, and the role and the access drifted apart. The role is now the gate: the field appears only with the role, a line says what removing it will take away, and the **server** enforces the rule, so the form cannot grant office management without the role. Office *membership* is untouched — this is only about managing.

### Changed

- **The board view's cards are smaller.** Narrower columns and tighter cards, with the description on one line, so more of a column fits on screen at once. The list view is unchanged.

---

## [1.69.0]

### Fixed

- **The QA tab shows each item's description, not just its title.** A QA library item has two halves — what to check and how to check it — and only the title ever reached the project. The task-creating path had always copied the description onto the task; the checklist path had nowhere to put it, so the instructions stayed in the library and nobody saw them. Applied items now carry their own copy of the description (a snapshot, like the title, so editing the library later does not rewrite a past project's checklist), and existing rows are backfilled from the library.

### Changed

- **The description field in the QA library is multi-line.** A check is often a few steps; one line could not hold them. Line breaks are kept when the checklist is displayed.

---

## [1.68.1]

### Fixed

- **Changing a task's status from the edit form now notifies, like the status menu does.** Sending a task back with "needs more work" from the edit dialog changed the row and told nobody — the person doing the work only found out by looking. The status menu had always sent that notification; the edit form wrote the column directly and skipped every consequence. Both paths now run the same rule, so a task sent for review notifies the reviewers, a task sent back notifies whoever is doing it, and a task finished from the edit form releases the tasks queued behind it. An edit that leaves the status alone still sends nothing.

---

## [1.68.0]

### Removed

- **The "Reviews" thread inside the Comments tab.** It was a second thread with the same mechanics as comments and only one difference — the closed state was called "resolved" instead of "done". Nothing counted it: the dashboard filtered comments by type, and the project's "open comments" card treated a *resolved* review as still open. A migration turns every review into a comment (resolved → done), so nothing is lost. One place to talk, tasks for work.

### Fixed

- **Deleting a project now deletes its notifications.** "You were added to the project" and "a task needs review" stayed in the bell after the project was gone, and their View button landed on a 404.
- **A notification opens the right tab even when you are already on that project.** The tab was component state while the address said something else, so clicking a comment notification from the Tasks tab was, to the router, a move to the page you were already on — and nothing happened. Selecting a tab now updates the address too, so the two can no longer drift.
- **A task that is up for review no longer appears under "In progress" as well.** That status belongs to the in-progress group, so the same task showed in two sub-tabs and managers met it twice.

### Changed

- **"A task needs review" goes to the Tasks page**, not to one project. Review is done across projects from the "Waiting for your review" card.
- **The whole row opens a task in the Tasks page**, with a pointer cursor, instead of the title alone; the project link and the claim button still do their own job.
- **The task dialog can change the status.** Anyone who can work on the project can approve or send a task back from the dialog, including from the Tasks page — no need to find the task again inside the project.

---

## [1.67.0]

### Added

- **Every notification shows its category** — message, meeting, task, comment, financial, project — in the list as well as the dialog. One event can be titled several ways ("New message from Sara", "New reply from Sara") and the title alone left you guessing; the category comes from the event type, so both now read as **message**.

### Changed

- **The notification dialog gives each fact its own line.** A meeting invitation arrived as one run-on grey line — "Time: … · Location: … · Project: …" — which is right for e-mail and Telegram but unreadable in a dialog. Time, location and project now each get their own row. Free text — a message, a comment, a task title — is never split, so a colon inside someone's sentence cannot turn into a label.
- **The received time is written once**, small, under the title, instead of appearing again as a "Time" row that repeated the same value.

### Removed

- **The "Goes to" row in the notification dialog.** The "View" button already says where it leads.

---

## [1.66.0]

### Added

- **The QA tab says when the checklist created real tasks.** A QA item marked "task" is not stored as a checklist row at all — it becomes work on the project board — so until now applying the checklist produced tasks with nothing anywhere to say so. Applying now reports "5 items applied — 2 tasks created on the project", and the tab keeps a standing line, "2 of this project's tasks came from this checklist", with a link to the Tasks tab.
- **Select every QA audience at once** on the project page, the same pair of buttons the new-project dialog already had. A quality checklist is usually wanted for every role, and ticking nine boxes by hand was busywork.

### Changed

- **"Select all" in the new-project dialog now includes the client's items**, and "Clear all" clears them; before, it filled the roles and left the client checkbox behind, so "all" was only half the audiences.
- **The QA tab has a readable width.** A checklist row is a title and a couple of chips; stretched to the edge of a wide screen it put tens of centimetres between the tick box and the text it belongs to.

---

## [1.65.1]

### Fixed

- **Numeric columns line up with their headers in every language.** The `num` class forces digits to left-to-right, and when it sat on the table cell itself, "align to the end" meant the right edge for the value and the left edge for the header in a right-to-left page — the two pointed opposite ways. The class now sits on an inner span, so cell and header take their alignment from the table's own direction. Measured in both Persian and English: header and value share the same edge, to the pixel.
- **Amounts on the dashboard stay covered even when they are zero.** A zero was printed plainly, so "•••" on the other cards announced "there is something here".
- **The Finance tab is no longer empty for someone who both manages a project and works on it.** The personal block was hidden from anyone who manages the project and the project price is not theirs to see, so the tab opened blank. They now see their own contract, payments and requests; only the "request a payment" form stays out, since they record payments themselves. A manager who is not a member of the project gets no Finance tab at all instead of an empty one.
- **The payment-request form has a readable width** instead of stretching across the window.

---

## [1.65.0]

### Added

- **A task opens in place from the Tasks page.** Clicking a task in your inbox opens the full task — status, roles, description, conversation, and the manager's edit and refer controls — in a dialog, with a "Go to the project" button inside it. Looking through your tasks no longer means leaving the page and finding your way back for each one. The project name in its column still links straight to the project.
- **Filter your current tasks**: a live search over title, project, status, priority and role, plus a project picker when the list spans more than one project, and a count of what is shown.

### Changed

- **The notification dialog reads line by line**, like the meeting detail: kind (task, comment, meeting, money, message, project) with an icon, time, the full text, and where the "View" button leads — "the project's Tasks tab" rather than a raw path.
- **"View" lands on the right tab.** Task notifications open the project's Tasks tab, comment and review notifications its Comments tab, and a meeting notification opens that meeting's detail dialog instead of the meetings list.
- **The task inbox cards are stacked full width** instead of two columns: the six-column table no longer scrolls sideways inside a half-width card.

---

## [1.64.0]

### Added

- **A meeting opens into a detail view.** Clicking a meeting card shows the meeting line by line — kind (project or general), date and time, location (a video-call link is clickable, not raw text), the description, and every invitee on their own row with their role and a count. The description was stored but printed nowhere. "Add to calendar" is available inside the view too.
- **Members and clients get the "Overview" menu item.** They land on the dashboard after signing in but had no way back to it from any other page.

### Changed

- **Amounts on the dashboard are hidden until clicked.** The outstanding balance card and the price and remaining columns of the projects table show "•••" and reveal on click (and hide again on a second click) — the dashboard is what people open in meetings and on shared screens. This is a display cover, not an access rule: who may see a figure at all is still decided on the server.
- **Table headers line up with their values.** The registration date, start date and deadline columns had start-aligned headers over end-aligned values, so in right-to-left the number did not sit under its own heading.

---

## [1.63.0]

### Added — task dependencies actually mean something

"Depends on" used to be a decorative line on the card: nothing followed from it, and nobody learned when their turn came. It is now a rule, and it gives the "Next Up" status a real job — a task in the queue behind another one.

- **A task with an open dependency is queued.** Setting "depends on" puts the task in "Next Up" automatically, on create and on edit. Work that has actually started or finished is left alone — that is a person's decision, not the rule's.
- **Finishing a task releases what waited on it.** Its dependents move from "Next Up" to "Not started" and whoever holds them — the assignee or the holders of its role — is notified that their turn has come. A task somebody already started on their own is not touched.
- **The card says what it is waiting for**: a "Waiting on: <task>" line while the dependency is still open, so a queued task no longer looks abandoned.

---

## [1.62.0]

### Added

- **Clients see the tasks assigned to them.** A task handed to the client (approve a text, send material, sign a contract) never appeared anywhere for them; their Tasks page now has "Assigned to you" next to "Awaiting review".
- **Managers see what was sent for review.** The owner, a project manager and an office manager get a "Sent for your review" card on their Tasks page, listing the work their team pushed to review across the projects they manage — until now the only way to find it was opening each project.

### Changed

- **The tasks page is a table with fixed columns** — task, priority, status, project, deadline — instead of chips wrapping wherever they fit, and its width is capped so rows stay readable.
- **The user menu lists the person's work roles** (developer, project manager, team manager) under their name, not only their system role.
- **Counters in the task and comment sub-tabs are separated from their label** with a rounded badge, as on the project tabs.
- **The "On Hold" task status is renamed "Stopped" in Persian** (migration 0025). "در انتظار" sat next to "آماده برای بررسی" and both read as "waiting", so nobody could tell the blocked task from the one awaiting approval. Only the default name is changed — a status the team renamed itself is left alone, and tasks keep their status.

---

## [1.61.0]

### Changed

- **Task status chips take the colour of their own tag**, with black or white text chosen for contrast, on the task cards, the kanban board and the task dialog. The task dialog now also colours the priority chip — neither colour was being read from the database there.
- **Group headings in the task status list are smaller and dimmer**, matching the project status list: "To do" and "In progress" read as section headings, not as options.

### Fixed

- **A task created from a QA checklist item starts as "Not started".** It was inserted with no status at all, so it had no column on the kanban board and showed an empty chip in the list.

---

## [1.60.0]

### Changed

- **An admin assistant's name is not shown to members and clients.** Someone the owner adds as an admin colleague now appears as "Manager's assistant" wherever their name would otherwise be printed — comments, tasks, the member list — while the owner's own name stays visible as before. The mask is applied on the server, so the real name never reaches the page; it takes precedence over the project role, so an assistant who is also a project member is still shown as the assistant; the assistant sees their own name, and managers of the project see the real name. Messages already grouped every manager under "Management" and are unchanged.

---

## [1.59.0]

### Added

- **Clients get the Meetings menu.** A client could be invited to a meeting but had no page to see it on. The menu now appears for them and shows the meetings they were invited to, plus their own reminders. Creating a meeting and inviting people stays out of their hands: the "New meeting" button is not rendered for them and the server refuses the call even if the form is bypassed.

---

## [1.58.1]

### Fixed

- **Search dropdowns inside dialogs could not be clicked.** Since the option lists were moved out of the dialog (so they are no longer clipped by its scroll area), they inherited the `pointer-events: none` that the dialog puts on the page behind it, and a real mouse click passed straight through them. They now take pointer events again — this affected the meeting project picker, the task assignee, role and dependency pickers, and every other searchable field opened from a dialog.
- **The meeting project field could not be typed into.** The field rebuilt its text from the selected project on every keystroke, so a typed letter was wiped before it could filter anything. It keeps what is typed, and reopening "New meeting" clears the previously chosen project instead of carrying it over.

---

## [1.58.0]

### Added — task assignment

- **Refer a task to someone else.** A manager (owner, project manager or office manager) can hand a task to another person with a note: the note is posted into the task's own conversation, the recipient is notified, and the previous owner's role claim is released so a task never has two owners.
- **Tasks can be written for a role that has no one yet.** A manager now picks from every defined role, not only the roles someone currently holds — so the "designer" work can be written before a designer exists. When a person with that role joins the project, the waiting tasks are assigned to them automatically if they are the only holder of the role; with more than one holder the tasks stay open for whoever claims them first.
- **A blocked member's unfinished work is handed over.** When a member's access to a project is cut, their open tasks move to the one remaining holder of the same role, or return to the role for anyone to claim. Finished tasks are left untouched.
- **Managers can assign a task to the owner or an admin**, who are not project members but are often the ones a decision or a sign-off waits on.

### Changed

- **A member sees their own work on the project board.** Tasks assigned to another member are no longer listed for them; role tasks stay visible to every holder of the role until one claims it, and a task that one of their own tasks depends on stays visible so they can see what they are waiting for. Managers and clients still see the whole board.
- **Assignee, role and dependency fields are searchable** in the add and edit task dialogs, and picking a person hides the role field — a task is either someone's or a role's, never both.
- **The user menu lists every role of the signed-in user** under their name.
- **Comment threads are separated** by their own dashed card, and replies are indented by their real depth so a reply to a reply is no longer flush with a reply to the thread.
- **The whole task card opens the task**, not only its title; status and claim controls inside the card still act on their own.
- Task status group names are set smaller and dimmer, like the project status list.
- The "manage members" dialog closes after a successful save.

---

## [1.57.1]

### Changed

- **The project header cards now count open work, not money.** The "Amount" card is gone — the project price has its own place in the Finance tab, and on the header it only put the contract figure in front of every client and member who opened the page. The row is now members / open tasks / **open comments**, the last one counting comment threads whose latest message is still unresolved.

---

## [1.57.0]

### Changed

- **One "Finance" tab on the project page instead of two.** The project money (price, billable expenses, amount due, payments) and the viewer's own pay (contract, piecework rows, payout lines, payment requests) used to live in two separate tabs, so a manager who is also a member of the project saw two tabs that both meant "money". They are now a single "Finance" tab, as in the plugin: it shows the project figures to whoever may see the price, the personal section to a member, and both — separated by a heading — when both apply. Old `?tab=my-money` links open the same tab.

---

## [1.56.1]

### Changed

- **The project "Manage" tab reads as separate cards.** Every section — featured image, member hours, log detail, availability, archive and database slimming — sits in its own dashed-bordered card, so it is clear where one ends and the next begins. The featured image, archive, slimming and delete cards keep a readable width instead of stretching across the window, and the delete card keeps its solid red border so it stands apart from the rest.

---

## [1.56.0]

### Changed

- **Deleting a project asks twice.** A project with no financial or work data used to go with a single click. It now opens a confirmation dialog that names the project, says the deletion cannot be undone, and keeps the destructive button disabled until the project name is typed exactly — the same guard the "has financial data" path already had.
- **A new task starts as "not started" and with nobody assigned.** The status field is pre-filled with the first "to do" status (what the server already stored), and the assignee no longer defaults to the person creating the task, so handing a task to a **role** — "one of the designers will pick it up" — is the natural path.
- **The count next to a project tab is spaced with a layout gap** instead of a logical margin, which in right-to-left languages landed on the same side as the label and glued the number to the last letter.

---

## [1.55.0]

### Added

- **"Tasks" page with two tabs.** The sidebar item "My tasks" is now "Tasks". The first tab is the inbox — what is assigned to you and what waits for your review. The second is **quick add**: pick a project, type a title and file the task without opening the project. Assignee, roles, priority, deadline and the private flag load for the chosen project, the project stays selected for the next one, and everything added in the session is listed with a link to its project.
- **"Add to calendar" is now a menu**: Google Calendar, Outlook (personal and work), Yahoo, and the calendar file that covers Apple, phones and desktop apps.

### Changed

- **Bar-chart labels are readable in right-to-left languages** — see 1.54.0 — and the status chips now take **the colour of the status tag itself**, with black or white text chosen by WCAG contrast instead of always-white, which was unreadable on light tags. The same rule applies to task priority, task status, member role and QA chips.
- The status group headings in the status picker are smaller and dimmer than the statuses themselves.
- The count next to a project tab ("Tasks 4") is a separate small badge, so it no longer sticks to the last letter in right-to-left languages.
- **Task list view shows up to four cards per row** on wide screens instead of one full-width card; the kanban board keeps fixed-width columns and scrolls inside itself, never widening the page.
- Attachments, external links, comments and the reminder form no longer stretch to the full window width.
- **The meeting creator is invited by default.** An owner opening "new meeting" is pre-checked; other admins stay unchecked as before.
- **The new-meeting form resets every time it opens** — the project, attendees and fields of the previous meeting no longer carry over.
- **The owner does not log working hours for themselves** unless they also hold the member role; the "Working hours" item disappears for them. Admin staff and finance keep it.
- **"Manager of these offices" appears only for a person holding the "team manager" role**, and never for clients. It stays visible for someone who already manages an office, so the assignment can be taken back.

---

## [1.54.0]

### Fixed — right-to-left charts and the new-project dialog

- **Dashboard bar charts are readable in right-to-left languages.** The axis labels of "Project status" and "Member hours" were drawn on top of the bars: inheriting the RTL text direction makes an SVG `text-anchor="start"` run leftwards, so each label left its own column and covered the bar. The chart surface is now explicitly left-to-right, while the tooltip stays right-to-left.

### Changed — new-project dialog

- **Dropdowns open above the dialog.** The role pickers (initial tasks and the QA checklist) rendered inside the dialog's scroll area, so the option list was clipped at its edge and had to be scrolled into view. Both lists are now rendered outside the dialog and float over it, flipping above the field when there is no room below.
- **A task handed to the client no longer keeps team roles.** Ticking "assign to the client" clears the roles that were picked and replaces the field with a note, instead of sending the task to both the team and the client.
- **"Select all" and "Clear all" for the QA checklist roles**, so a checklist meant for the whole team is not picked one role at a time.
- **The featured image moved next to the title and description**, as in the plugin, and shows a preview of the chosen picture before saving.
- **Project files can be added in several rounds.** "Add file" keeps the previous picks instead of replacing them, lists every chosen file with its size, and lets any single one be removed before saving.

---

## [1.53.0]

### Added — personal finance page

- **"Finance" for members and clients.** A cross-project personal statement, as the plugin's dashboard had: a client sees every project with its price, billable expenses, total due, amount paid and outstanding balance; a team member sees each project with the contract amount, what has been paid, the balance and the payment status. Opening a row shows the actual payment lines with their date, amount, equivalent in the project currency, note and receipt, plus the member's own payment requests. Piecework projects show their unit rows with paid and unpaid totals.
- **Payments without a project** — rows left behind when a project was deleted with "detach" — are listed in their own section for members and clients; previously only off-boarded members ever saw them.
- **Dashboard card** with the outstanding balance, per currency, linking to the new page.
- Payment totals are summed **in the contract or project currency** instead of adding raw amounts across currencies.

---

## [1.52.1]

### Fixed

- The sign-in action no longer fails outside a request context (tests, scripts): the client address is optional for the login throttle.
- Test suite aligned with the NOT NULL ledger creator constraint.

---

## [1.52.0]

### Added — second-pass audit fixes (parity with the plugin)

- **Piecework picker in the ledger form.** A withdrawal to a member of a project lists that member's unpaid piecework rows; picking one fills the settlement amount and currency, and saving marks the row paid (validated before the row is written: unpaid, no open request, same project and receiver). The settlement currency can now be changed by hand.
- **Ledger project pickers** offer only projects booked on the current account (filter) or involving the chosen party (entry form).
- **Telegram "send the report to my chat"** sends the real daily report to the owner's own chat instead of every configured destination.
- **Login throttling is active:** ten failed attempts per identifier or client address within fifteen minutes block further attempts for the window.
- **Receipts** are no longer visible to a client whose project access is blocked.
- **Members and clients land on their own dashboard** from the root and after signing in, as in the plugin.
- **Translations:** the extractor now sees action messages (error/message/text/list titles); 22 previously untranslated notices are translated.

### Changed — schema hardening (migration 0024)

- Indexes the plugin had and the port lacked (offices, accounts, account users, vendors, project clients, timelogs, comments, ledger incl. a GIN index on receipts, QA items, payment requests, fiscal closings, notifications, meetings, attendees, reminders, threads, absences, unit entries).
- NOT NULL on columns the code always writes (task creator, comment project and author, attachment uploader, ledger creator, currency of payments, requests, recurring expenses and unit rows), real defaults for comment status and payment type, `paid_at` as a date, and stable slugs for hand-made tags. Existing rows are back-filled before the constraints apply.

---

## [1.51.0]

### Added — settings polish (parity with the plugin)

- **Tags:** protected tags carry a "system" badge and no delete button; the base-name field is labelled with the base language ("Name (base — Persian)"); the translation editor marks translated languages with a check, shows "N of 8 translated" and uses "Name in <language>" placeholders.
- **Catalog rows ask before deleting** (tags, currencies, rates, offices, vendors, QA items), as the plugin does.
- **Company details** are available to every settings manager, not only the owner; removing the logo stays owner-only.
- **Scheduler health** is shown to the owner only, matching the plugin's owner-only health tab.
- **Invoice access** follows the plugin: project managers can open a project's invoice even without finance access (finance viewers and the project's client keep theirs).

---

## [1.50.0]

### Added — dashboard panels (parity with the plugin)

- **Office filter on the hours charts.** A multi-office owner can scope the "team hours trend" and "member hours" charts to one office; counters and risk lists stay global, as in the plugin.
- **Expense dues for finance managers:** an "overdue / due soon" card in the finance group (active recurring expenses past due or due within 7 days) and a risk panel listing them with amount and due date, overdue rows in red, with "+N more" beyond eight.
- **Tasks stuck in review, per project:** a risk panel with the count per project, linking to that project's review tab.
- **Project status chart by status tag.** The chart now shows each status tag by its own (translated) name instead of merging statuses that share a group.
- **"Online now" panel** on the dashboard (active first, then idle), next to the running timers.
- **This week's meetings are the viewer's own:** meetings in the next 7 days where the viewer is an attendee or the organiser, up to 20, instead of every meeting of the calendar week.

---

## [1.49.0]

### Added — ledger details and receipts (parity with the plugin)

- **Ledger row details.** Clicking the row number or the date opens the row: date, direction, signed amount, EUR equivalent, settlement equivalent, payer, receiver, project, tags, description, the receipts as thumbnails, and a who/when history of the row's creation and edits, read from the shared audit log.
- **Receipt thumbnails and zoom.** Image receipts show as thumbnails in the ledger table and in the row details; clicking one opens it full-screen (click, the close button or Escape closes it). PDFs keep their link.
- **Receipt picker.** Newly chosen receipts are previewed before saving, each can be removed again, and an image can be pasted straight from the clipboard (Ctrl+V).
- **Transfer receipt.** The transfer dialog accepts one receipt, attached to both legs as in the plugin. Removing a shared receipt from one leg no longer deletes the file the other leg still references, and both legs now record who made the transfer.
- **Closing preview.** The fiscal-period tab shows the current balance of every account (the figures that closing will freeze), a link to the ledger, and when and by whom the lock was last changed.

---

## [1.48.0]

### Added — remaining parity gaps

- **Owner dashboard "live" panel:** who is working right now (running timers with project and elapsed time) and the latest activity events.
- **Availability page:** office managers can record leave for a member straight from the board, and the office filter accepts several offices at once.
- **Daily report settings:** a "test Discord connection" button posts a test message to the configured webhook and reports whether it was accepted.
- **Company logo** can be removed from the company settings, not only replaced.

---

## [1.47.0]

### Added — report drill-downs and invoice (parity with the plugin)

- **Member report:** avatar and role names, EUR cards (total commitment, paid, debt), operational cards (projects, hours this week from the configured week start, remaining tasks, finished tasks, weekly availability days), this week's work per project, a searchable projects table in each project's own currency with the payout lines (amount with currency and receipt link) under the project, tasks in three buckets grouped by project with priority, and the weekly availability rows.
- **Client report:** EUR cards (total value, received, due), a searchable projects table in each project's own currency with the status pill, a "partner" badge on shared projects the client does not owe for, and the expense lines with note and receipt under each project. Project links are shown only to project managers.
- **Daily report settings** are sanitised on save as in the plugin: an invalid time falls back to 09:00, the day offset is clamped to 0–7, unknown sections are dropped and a webhook that is not an http(s) URL is cleared.
- **Invoice:** expense and payment rows are converted into the project currency at the recorded rate, amounts print with the currency's own decimals, a print / save-as-PDF button, a "project not found" message for an unknown id, and no invented issuer name when neither company nor brand name is set.

---

## [1.46.0]

### Added — "My team" (parity with the plugin)

- **Member cards** instead of a bare table: avatar, name with a leave badge for anyone away today, role names, hours in the selected range and the number of open tasks, with a live name search.
- **Member profile:** role names under the name, four stat cards (projects, in progress, total hours, open tasks — the last one opens the team task board filtered to that member), an in-progress projects table with role, progress bar, the member's hours and open tasks, all-time hours per project with a total, the member's weekly availability matrix, and a leave card where the office manager records or removes leave for that member.

---

## [1.45.0]

### Added — work hours (parity with the plugin)

- **Global timer banner** on every page: a running timer shows a live clock with a stop-and-log field; a parked timer (over five hours) asks to confirm or adjust the amount, or to resume.
- **Hours page filters:** date range and project name (contains, with suggestions from the projects you logged on), a range total shown only while a filter is active, and fifteen-per-page pagination that keeps the filters.
- **Editing a log** can now change its date and project, not only the duration and description.
- The weekly figure is the calendar week from the configured week start, and "this month" replaces the all-time total.

### Changed

- **Who may log hours** now follows the plugin: the owner, project managers and finance users may log general (non-project) hours; an office manager may log on any project of their office without being signed onto it; members log on their own projects. The project picker lists only open, non-frozen projects, and the "no project" option appears only for those allowed to use it.

---

## [1.44.0]

### Added — project management tab (parity with the plugin)

- **Log details:** the management tab lists every hour entry on the project (date, member, duration, description), newest first, fifteen per page, next to the per-member totals.
- **Members' availability matrix** on the management tab: one row per project member with their roles, one column per weekday from the configured week start, compact time spans per day, "today" highlighted, and a leave marker with the end date for anyone on leave today.
- **QA checklist** shows, for each task-spawning item, the task it created and that task's status in the status colour.
- Member roles on the project page are shown as chips in the role's colour, and bid statuses use the plugin's labels (winner / not selected / withdrawn).

---

## [1.43.0]

### Added — project page (parity with the plugin)

- **Threaded comments and reviews.** Replies nest under their parent, a thread's status is the status of its latest message (a new reply reopens a closed thread), the status chip and toggle sit on the latest message only, and deleting a message removes its replies. The dashboard "comments needing review" card now counts threads, not rows.
- **Kanban board from task-status tags:** one column per status tag in tag order and colour, tasks with no status in the first column, drag-and-drop to change status, and a status picker on each card for touch screens.
- **Task cards** show the priority chip in the tag colour, a description excerpt, and the number and last line of the task's discussion notes, in both the list and the board.
- **Client finance tab** follows the plugin's summary: price, billable expenses, total due, paid, remaining and status in the project currency, plus a "counted equivalent" column that expresses each payment in the project currency.

---

## [1.42.0]

### Added — project rules (parity with the plugin)

- **Explicit member removal.** A project manager can remove a single membership row from the project page, even for a member who is still owed money or has left; payments stay on record. Bulk member editing still refuses to drop an owed member.
- **Bid approval signs the winner like the plugin:** an inactive member cannot be signed, an existing (member, role) row keeps the larger amount, and a newly signed winner gets the "signed onto project" notification.
- **Quick-add member** accepts a unit rate and currency; raising an amount rewrites both.
- Bid lists are ordered by role, then the winner first, then the cheapest bid; QA checklists are grouped by role in the library order.
- The over-cap bid error now names the cap in the project currency.

### Fixed

- A project saved without a currency now gets the company default currency instead of null.
- Task status changes stamp the editor, and approving a task from review to done no longer sends the "sent back" notification.
- Deleting a comment removes its whole reply subtree.
- Piecework rows are accepted only on unit-based projects; a malformed date falls back to today instead of failing.
- "Stalled" on the dashboard now means an in-progress project with no hours, tasks, comments or edits in the last 14 days, as in the plugin.

---

## [1.41.0]

### Added — dashboard review queues and daily report details (parity with the plugin)

- **Focused lists behind the "needs action" cards.** Tasks awaiting review are grouped by project in priority order with their assignee; open comment threads show a twelve-word excerpt and the last author; tenders awaiting a decision carry their bid count; deadlines within seven days show "today" or "N days left". Each row opens the project on the matching tab (tasks land on the review sub-tab).
- **Daily report lines match the plugin:** hours list every member's minutes per project, payment lines show the member, the project and the amount in its own currency, and meeting lines carry the time and project. The report day is the system-timezone day, so a payment near midnight lands on the right date.
- **Discord delivery** splits long reports into chunks of at most 1900 characters on line boundaries, posts each with a 15-second timeout and logs any non-2xx response instead of silently truncating.

---

## [1.40.0]

### Added — report filters (parity with the plugin)

- **Office filter** on the overview, members, clients, projects and hours tabs, multi-select. Client and project figures follow the project's office; member figures follow the member's office across all of their projects. The CSV export carries the same filter.
- **Expenses tab:** date range with "this month" / "this year" presets (default: current month), cards for the period total (red when positive), row count and monthly average over months with data, a by-vendor breakdown with a live vendor filter, and a by-month trend with bars. The CSV is now the by-vendor summary with a total row for the selected range.
- **Hours tab** answers the plugin's question: one row per member with project hours, general hours and the total, sorted by total, with "this week" (from the configured week start) / "this month" presets and a manual range. The CSV follows the same columns.
- **Member hours drill-down:** defaults to the current week from the configured week start, "all time" is an explicit preset, the range is shown under the name, the project picker lists every project the member ever logged on, and entries are capped at 500 rows.
- **Per-unit work tab:** rows sorted by total, a totals footer, and entries of a deleted user kept as "#id".
- **Projects tab:** the title links straight to the project's finance tab, and only for users who manage projects.

### Changed

- The closed-periods tab and its CSV need only the reports permission, as in the plugin; finance rights are no longer required to read a closing summary.
- Recomputing EUR equivalents is allowed for the owner and finance managers.
- The accounts report lists active accounts only.

---

## [1.39.0]

### Added — reports (parity with the plugin)

- **Rate banner on the overview:** the rates the totals rest on ("1 EUR = 52000 IRR" for every active currency), a warning when a rate is older than seven days, and a warning when an active currency has no rate at all. Rows without a rate are counted as zero, never at 1:1.
- **Overview cards grouped** into client / members / overall, with a new **estimated profit** card (project value minus commitments to members, red when negative) and its explanatory note.
- **Members tab:** every member-role user (also those without rows), a projects column, a "former" badge, per-currency debt chips, summary cards (agreed / paid / debt), and a debt-by-currency line. A former member with no remaining debt is hidden from the list.
- **Clients tab:** billed = price + billable expenses, both in the project currency, per-currency due chips, summary cards (billed / received / due), a due-by-currency line and a "former" badge.
- **Accounts tab:** EUR-equivalent column and a total-liquidity footer, also in the CSV export.
- **Closed periods:** lock notice ("the period is locked through …"), a "stale" badge on a closing whose period has since been reopened, and the closing balance in EUR.
- **Attendance:** leaves list only members and only upcoming ranges, oldest first.

### Fixed

- **Member debt no longer mixes units.** Agreed amounts and payouts are grouped per currency (payouts in their settlement currency), the debt is floored per currency and only then converted to EUR, so an overpayment in one currency can no longer hide a debt in another. The old figure subtracted a frozen-EUR paid total from a raw multi-currency agreed sum.
- **Client due** is computed the same way; the CSV "total value" column now really is price plus expenses, so it reconciles with the due column.
- Raw-SQL integer columns are coerced before being compared with the base currency id.

---

## [1.38.0]

### Added — project page (parity with the plugin)

- **Frozen projects are read-only everywhere on the page.** Cancelled and on-hold projects, not only archived ones, show a read-only banner, and the task, file, comment and piecework forms, the claim button and status pickers are hidden instead of failing after the fact.
- **Detail meta under the title:** registration date, deadline with a countdown ("N days left" / "today" / "N days ago"), progress as a percentage with done/total tasks, "your hours" for a member or "team hours" for a manager, the parent project link and the sub-project links. The status is a picker for managers and a chip for everyone else.
- **QA checklist per viewer:** a member sees only the items of their own roles, the client only the client items, managers everything; members and clients can tick their own items.
- **Comment and review threads are separate**, each with "needs review" / "done" sub-tabs and its own composer; newest first. Any participant can change a status; the composer is hidden on frozen projects.
- **Members' money tab shows the agreed amount, what has been paid, the balance with its status, the actual payout rows with receipts, the paid total of piecework rows and the request date.**
- **The finance tab carries a computed equivalent** of each payment in the project currency; clients still never see member payouts.
- Members and clients can change a task's status from the task list (sending their own work to review), the assignee of a new task defaults to the member creating it, and the delete button on files is shown only to the uploader or a manager.

---

## [1.37.0]

### Added — member and client dashboards, task inbox (parity with the plugin)

- **The task inbox follows the plugin's visibility rule.** A member sees tasks assigned to them, private tasks they created, and role tasks that nobody has claimed yet (or that they claimed) for a role they hold on the project; a role task claimed by a colleague disappears. Each row shows the private lock, the roles with their claimer, and a "claim" button when the task can be taken; the link opens the project on the right tasks sub-tab.
- **Clients get a review inbox:** the tasks awaiting their review across their non-frozen projects, and a matching "tasks awaiting review" card on the dashboard instead of a count that was always zero.
- **Member dashboard:** "open projects" lists only open, non-frozen projects (with the start date), open-task counts use the visibility rule and exclude tasks awaiting review, tenders the member qualifies for are listed in their own section with the roles and the member's bid state, and no longer inflate the project list or counts.
- **Client dashboard:** the projects table shows the registration date, price, payment status, remaining amount, total task count, progress and the team's logged hours, as in the plugin; a member who is also a client sees both sections.
- **"Meetings this week"** card for every role: the person's meetings (invited or created) in the next seven days.
- **Task dependencies.** A task can depend on another task of the same project; the dependency is shown in the task dialog and is editable in the task forms.
- **The task dialog shows the role assignees with their claimer** and offers the "claim" button.
- **Office managers see their offices' projects** in the projects list without a global permission, and the team's staff list counts only people with the member role. Office managers see private tasks on their offices' projects, as in the plugin.

---

## [1.36.0]

### Added — invitations and password recovery (parity with the plugin)

- **Invitation e-mail on save.** The person form has a "send an invitation by e-mail" checkbox (on by default when adding). A new person receives a link to set their own password, valid for three days, plus the dashboard address; an existing user receives the dashboard address. The message is written in the manager's panel language, and the form reports whether the e-mail went out or e-mail is not configured.
- **"I forgot my password."** The sign-in page links to a self-service reset: the person enters their e-mail or username and receives a one-day link; the response never reveals whether an account exists. The link opens a set-password page, and signing in afterwards shows a confirmation. Locked and deleted accounts never receive a link.
- Only a hash of the token is stored; a token is single-use and any new request invalidates the previous one. Migration 0023 adds the three columns.

---

## [1.35.0]

### Added — people (parity with the plugin)

- **Self-service account tab.** Every user can edit their own name, e-mail and phone on the profile page, see their username, and upload or remove their profile picture. The e-mail must be valid and not belong to another account (compared case-insensitively).
- **Profile pictures can be removed** by the person or by a member manager, falling back to the default monogram; before, a picture could only be replaced.
- **Usernames are shown on person cards** and included in the live search, and clients can be assigned to offices like everyone else.

### Changed — guards

- **Former members are refused server-side.** A member in the "finance only" state can save their bank details, language and theme, and read notifications; every other action is rejected on the server, not just hidden in the interface, as the plugin does.
- **Logging out marks the person offline at once** instead of leaving them "online" until the presence stamp expires.
- **Removing a person keeps history whenever any trace exists:** client assignments, comments, tasks created or assigned, claimed task roles, tender bids, piecework rows, ledger rows as payer or receiver, and QA sign-offs now count as a footprint, so the person is deactivated rather than deleted.

### Fixed

- **A bad profile picture is rejected before the person is created**, with a clear message, instead of creating the person and silently dropping the picture. If storage fails after creation, the form says so.
- **A member's own absence list shows upcoming ranges only**, as in the plugin.

---

## [1.34.0]

### Added — ledger and expense screens (parity with the plugin)

- **The ledger table has the plugin's columns:** row number, date, tag badges (with a "transfer" badge on transfer legs), description, a signed and coloured amount, payer, receiver, project, last editor, the EUR equivalent, and one link per receipt. Rows inside a closed period show a lock instead of the edit and delete buttons.
- **The EUR column follows the plugin's rule:** the settled equivalent when one was entered, else a rate-based conversion of the account amount, else a dash — never a frozen zero or a fake 1:1 figure. The column is shown only when the account currency is not the base currency.
- **Account pickers read "Office · Account (currency)"**, accounts are ordered by office, then sort order, then name, and the transfer dialog defaults its destination to the first other account.
- **Vendors are offered as receivers** of a withdrawal in the entry form, next to members and clients.
- **Expenses:** filters by category, payment account and due-date range, a "clear filters" button, a EUR equivalent per row with a live total of the filtered list, a per-vendor summary of active expenses (click to filter), and category and account shown on each row.
- **Rates in Settings** are displayed without trailing zeros and can be edited with the form pre-filled; the bank accounts page warns when no currency is defined yet.

### Fixed

- **The settlement calculator no longer overwrites the amount.** Typing the equivalent derives the rate, typing the rate derives the equivalent, and typing the amount updates whichever of the two is present — as in the plugin, where the bank amount is never touched. The rate field now shows the currency codes on both sides.

---

## [1.33.0]

### Added — accounting and payout flows (parity with the plugin)

- **Piecework rows can be paid directly from the payouts page.** An "unpaid work" list shows unit rows that have no open request; "Record in accounting" writes the withdrawal to the member, with the row amount as the settled equivalent, and marks the row paid. Rows with an open request are paid through the request, so nothing is paid twice.
- **Project-less payments are listed** on the payouts page: rows left behind when a project was deleted with "detach", with party, type, note and receipt.
- **The requests table shows the member's remaining contract balance, the request date, the member's note and their bank details** (card, IBAN, account), as in the plugin.
- **Paying a request or a unit row accepts the real bank amount** in the account currency; the requested amount is recorded as the settled equivalent of the member's obligation, and the resulting rate is learned for later conversions. Without it, the obligation amount converts through the stored rate, or refuses with a clear message when no rate exists.
- **Recurring expenses:** a new vendor can be typed by name, "pay the first occurrence now" on creation, and paying an expense that has no account advances the schedule after confirmation (as the plugin does) instead of being blocked. Paying puts the vendor and the category on the ledger row.
- **"Also register as a recurring expense"** on a new withdrawal takes a kind (recurring or one-off) and an interval, uses the receiver as the vendor, and is hidden when editing an existing row.

### Fixed

- **The party follows the direction server-side:** a deposit keeps only the payer and a withdrawal only the receiver, moving the existing party when the target is empty; a stale or crafted form can no longer store a payer on a withdrawal.
- **A free-text receiver of a withdrawal becomes a vendor** (created on first use, matched case-insensitively) and the row carries its vendor id, so per-vendor attribution works.
- **Ledger rows carry their account's office**, and the office amount is converted to the office's default currency instead of the account currency; a missing rate for the office currency no longer blocks booking.
- **A settled amount without a currency falls back to the obligation currency** (the member's contract currency, else the project currency) instead of being stored with no currency.

---

## [1.32.0]

### Added — accounting, payouts and finance access (parity with the plugin)

- **Finance access from member-role tags.** A member whose role tag grants "accountant" or "accounting manager" gets the matching finance permissions at login, like the plugin's capability sync; removing the tag removes the access at once. Tag holders are offered as accountant candidates when assigning accounts.
- **Scoped accountants can book.** An accountant limited to assigned accounts can now create, edit and delete rows and transfers on those accounts (they used to be read-only); other accounts stay invisible. Global project managers see every account, as in the plugin. Editing can no longer move a row to another account.
- **The ledger shows the open period only.** After a fiscal close the ledger starts the day after the lock and shows a "balance carried from the previous year" card; a "show rows of the closed period" link reveals everything. Totals stay the whole-account balance.
- **Payout request tabs and levels.** The owner sees pending / approved / paid / rejected / all tabs (plus "archived" after a close), with pending requests first; accountants see only approved and paid. Approving and rejecting is owner-only, rejecting asks for an optional reason that is sent to the member, the owner can pay a pending request in one step (the decision is recorded), and an accountant can pay approved requests only. Member phone numbers in the bank directory are shown to the owner only.
- **Recurring expenses keep their category, note and active flag**; the form pre-fills the currency and vendor when editing (they used to be cleared silently), inactive expenses can be listed through a status filter, and intervals read "every N months" when N > 1. An expense row can be turned into a monthly recurring expense from the entry form.
- **Transfers carry a description** onto both legs, with from/to labels and a EUR equivalent; deleting one leg deletes the whole transfer.
- **The accounts list shows the current balance**; editing an account pre-fills its note, sort order and private scope (they were wiped on every save); deleting asks for confirmation.
- **Currencies can be deactivated** (the default currency always stays active); saving a rate for the same pair and day updates it instead of failing, and the rates list shows the latest rate per pair.

### Changed

- **The finance role matches the plugin's lockdown:** an accountant reaches accounting and payouts only; settings, reports and activity need per-user access.
- A new ledger row defaults to a deposit, as before the rebuild.

---

## [1.31.0]

### Added — project and task rules (parity with the plugin)

- **Clients can be edited on the project page.** A "Clients" card lists the project's clients in assignment order (the first is the primary client) and an "Edit clients" dialog adds and removes them. Saving is a diff, so the primary client never reshuffles because the list was edited; newly added clients are notified. Before, a client could only be added from the card and never removed.
- **Confirmation before destructive actions.** Deleting a task, file, comment, QA item or QA role, lightening a project, withdrawing a winner, deleting a meeting, reminder, time entry, absence or ledger row, and removing a person all ask for confirmation first, through one shared dialog.
- **Default statuses.** A new project starts in "not started" (a new tender in "lead"), and a new task in the first "to do" status, instead of having no status at all — which used to leave projects out of every pipeline tab and tenders closed to bids.
- **The project description is shown on the project page** under the title.
- **A "no category" tab** for projects whose status has no known group; the projects page opens on "in progress" and lists "all" last, like the plugin; projects are listed newest first.

### Changed — guards

- **Frozen projects no longer lock the owner or global project managers** (the plugin's owner "manages from the admin card view"); members, clients, project managers and office managers stay read-only. The lock now also covers deleting an attachment, ticking a comment, and claiming a task.
- **Deleting a project is owner-only**, as in the plugin. Deleting a parent leaves its sub-projects as standalone projects instead of orphans, and deleting or lightening a project removes the attachment files from storage; lightening also clears the tender roles.
- **View-only staff can no longer change a task's status or post task notes**; both now require working access to the project, and the note composer is hidden from them. Members and clients may tick a comment as done, as in the plugin.
- **Project managers and office managers see private tasks on their own projects** (creator, assignee, or a manager of that project).
- **Claiming a task takes every unclaimed role the member holds** and keeps the task role-assigned instead of turning it into a personal task, so holders of the other roles keep seeing it.
- **A manager can withdraw only the approved winner** of a tender, not another member's pending bid.

### Fixed

- **"Overdue" and "deadline soon" follow the plugin:** cancelled and on-hold projects are excluded, completed ones are included until archived (the previous rule was the opposite), on the projects page and the dashboard.
- **The tender ribbon and tab appear only while the tender is open** (status "lead"); the dashboard's "tenders awaiting decision" counts open tenders with a pending bid and no winner, instead of every pending bid.
- **The delete banner on the manage tab could never say "locked"** because it was fed hard-coded balances; it now uses the real open balances.

---

## [1.30.0]

### Added — meetings, messaging and notifications (parity with the plugin)

- **Project managers and office managers can create meetings.** Creating a meeting required the staff-only `meetings.manage` permission, which no member has. A project meeting now needs management of that project (global, project manager by role tag, or manager of its office); a general meeting is open to owners/meeting staff for any office and to office managers for their own offices only, with the invitee pool scoped accordingly. Editing and deleting are allowed to the creator, a manager of the meeting's project, or global staff. The form lists only the projects and offices the person may use, and a creator who did not invite themself still sees their own meeting.
- **Attendee names are masked on meeting cards** the way they are on project pages: a client sees team members by role only, a member sees the client as "client", the owner sees everyone.
- **A meeting keeps its kind and project after creation.** Editing changes title, time, location, description and attendees only; the form shows the locked fields.
- **Manager identities are masked in messaging.** Members and clients see "Management" instead of a manager's real name in the inbox, the conversation header, message authors and notification titles; every manager in a conversation folds into one label. Anyone who can send on behalf of the organisation (owner, admin, staff with the send permission) counts as management.
- **Broadcast conversations are grouped in the sender's inbox** (count, unread total, child rows); recipients still see their own private conversation only.
- **Read receipts** (✓ delivered / ✓✓ read by every other participant) are shown to managers on their own messages, and stay live through the chat poll.
- **Deleting a conversation** is now two things, like the plugin: the creator or a manager deletes it for everyone; a recipient only removes it from their own inbox. Both also remove the bell notification of that conversation.
- **Recipient pickers list active members and clients only**, with their role; owners, admins and former members (including "finance only") are not offered, and broadcasts skip former members.
- **Clients added to a project are notified**, and the card's quick-add sends the same "added to project" notice as the members form. The member notice names the role ("as a member with role (Developer)").
- **Tender announcements are sent per role**, naming the role, so a member holding two opened roles gets two clear notices.
- **The daily report goes to every owner and admin with Telegram on**, chunked at 3,900 characters on line boundaries; long reports no longer fail silently. Telegram and Discord calls time out after 15 seconds.
- **A system time zone setting** (Settings → System) drives the daily report send time and the meeting reminders; it falls back to the `APP_TIMEZONE` environment variable.

### Fixed

- **Reading a conversation now clears its bell notification**; "new message" stayed unread after the conversation had been read.
- **Replies are no longer rate-limited.** The 30-second cooldown applies to new sends only, as in the plugin.
- **The inbox orders by latest activity**, so a conversation with a fresh reply rises to the top.
- **The daily-report gate compared the local hour with UTC minutes**, firing up to 30 minutes early or late in half-hour zones.
- **"Meeting soon" reminders reach the creator too, carry time and location, and tolerate a missed tick** (30-minute grace), instead of never firing once the start slipped past.
- **Personal reminders show the due time and the lead label** and link to the reminders tab; the timer reminder shows hours and minutes.
- **Former members in the "finance only" state receive money notifications only** — no task, comment, meeting or message alerts — and are never nudged to log hours.
- **Reconnecting Telegram turns the channel back on** for a user who had switched it off.

---

## [1.29.0]

### Changed — translations

- **Notifications are rendered in each recipient's language.** A notification used to be written once, in the sender's language, and stored as-is for every recipient. The service now takes a message key plus parameters and renders the title and body per recipient (falling back to the system default language). The scheduler, absence and payout emitters pass keys and parameters instead of pre-built Persian strings.
- **CSV exports carry translated headers.** Report, closing, team and finance exports used Persian column names in every language; the builders take the request's translator now.
- **The daily report is built in the configured default language** — the same text the settings preview shows. Section titles, the empty-section line and the absence rows are translated.
- **Dates and times are shown in the viewer's time zone.** Activity, meetings, messages, comments, tasks and the notification bell printed raw UTC. A shared formatter (`YYYY-MM-DD HH:mm`, Latin digits) renders in the profile's time zone; the meeting form reads and writes `datetime-local` values in that zone, so a 14:00 Tehran meeting is stored and shown as 14:00 Tehran.
- **The viewer-name masks ("member", "client") are translated** instead of always Persian.
- **Small fixed labels that stayed Persian in the English interface** — staff access badges, broadcast audience options, recurring payout units, the file-removal error, the member list joiner — go through the translator. Tag catalogue cells and the QA role picker fall back to the English name before the raw name.
- **The dashboard dates use Latin digits** like the rest of the app, and the document description is translated per request.

### Fixed — build

- **`next build` could die with "Zone Allocation failed"** when its fifteen default workers each reserved a heap. The build runs with four workers now.

---

## [1.28.1]

### Fixed — data correctness

- **The owner's "comments needing review" card was always 0**, and the team page's comments list always empty: both counted status `open`, while comments are written as `needs_review`. Both read the real status now, and the team list is limited to comment threads.
- **The dashboard week started on Saturday regardless of the setting.** It now follows the configured start of week, like the availability views.
- **The team page's "needs review" list came from the current page of the current task filter** — it changed with filters and paging and was never complete. It is its own query now, across every office project.
- **A task's roles could never change after creation.** Editing resolved roles and then updated only the `tasks` row; the edit form had no role picker at all. Edit now replaces the role set the way the plugin does — keeping `claimed_by` on roles that survive — and the form shows the picker with the current roles preselected.
- **Re-submitting a withdrawn tender bid left it withdrawn.** The bidder saw "your bid was recorded" while staying invisible to the manager. Re-submitting returns the bid to pending.
- **A manager could record piecework for someone who is not on the project**, producing a row with amount 0. It is refused with a clear message.
- **Editing logged hours skipped the frozen-project lock** that add, delete and the timer already enforce.
- **A managed office was dropped on save unless the person was also a member of it** — the form promised the opposite, and "team manager" access vanished after an edit. Managed offices are kept independently of membership.
- **The availability page listed locked, finance-only and deleted members** in the matrix, counts, timers and the "no schedule" list; it now shows active members only. Member names linked to a route that does not exist; they link to the member's report page.
- **The presence "offline" threshold could be shorter than "idle"**, making the three states inconsistent; offline is clamped to at least idle.
- **Clients saw real member names in role chips, and members saw the client's real name in the task assignment list.** Both go through the viewer-name mask now.

### Migration 0022

- **"Cancelled" (and "Completed") were seeded as open on databases that predate 0019.** 0019 adopts a pre-existing status row instead of inserting its own, and the adopted row kept `is_closed = false` — so cancelled projects counted as open everywhere `isOpenProject()` is used. 0022 sets `is_closed` for those groups where it is still wrong, and restores the plugin's colours where the seed colour was never changed.
- **Three unique keys the plugin has were missing:** thread participants, meeting attendees and account users. Duplicates meant double inbox rows and unread counts, and double invites. 0022 removes duplicates (keeping the oldest) and adds the indexes; the schema declares them.

---

## [1.28.0]

### Fixed — money

- **A project with unsettled client or member money could be deleted.** The delete guard's "locked" state was unreachable because its caller hard-coded both balances to `false`. Balances now come from the data (`repo.openBalances`): the client's paid-vs-due against price plus billable expenses, and each member's paid-vs-agreed, on the settled amount where one exists. "Open" means some paid and some still due; a price-less project with a deposit is not locked, nor is a fully paid one. Two older tests deleted projects carrying a real deposit and only passed because the guard was off; they use fully-paid fixtures now, and two new tests lock from real data.
- **Paid piecework rows stayed "requested" forever.** Paying a request computed which unit entry it closes and never wrote it, so the row was counted unpaid in reports, the member stayed "payable", and the double-pay guard was moot. The row is marked paid and linked to the ledger entry, with a DB test.
- **The primary client was the lowest user id, not the oldest assignment**, so QA client tasks and invoices could go to the wrong person. `repo.primaryClientId()` orders by the assignment row.
- **Ledger tags were never stored.** The form sent them and the filter queried them; nothing in between wrote a row, so the category filter and categorised expense reporting were dead. Tags are many-to-many now — written on create, replaced on edit, removed on delete, returned on the list row.
- **Editing a ledger row silently changed balances.** The list row never carried the payer/receiver links, the settled amount or the billable flag, so the edit form fell back to blanks and the payment mirror was rebuilt from them. The row carries every field the form needs and the form prefills all of them; a test saves an unchanged absorbed cost and checks the mirror still says absorbed.
- **A missing exchange rate produced rows with an account amount of zero.** The domain reported `missingRates` and the service ignored it. It is an error now with a clear message — unless the user entered the actual amount received, which needs no rate.
- **A second same-day settlement of the same currency pair threw** after the ledger row and mirror were written, because the learned-rate insert ran under a unique index with no conflict handling. It upserts.
- **Reports summed raw amounts across currencies.** Project prices, agreed amounts and unit entries are converted per row into the base currency with the configured rates; rows without a rate count as zero and the overall report says how many were excluded, rather than taking them 1:1.
- **A multi-client project was billed to every client**, doubling receivables; the plugin bills only the primary (oldest-assigned) client and shows the others the project as shared with nothing due. Both the receivables report and the client page follow that now.
- **Member payouts were counted as operating expenses.** Their ledger rows are recognised through the payment mirror and excluded from the expenses report, as the plugin does.

### Corrected from 1.27.4

- The client payment filter and the new delete guard used the mirror's direction names backwards: in this codebase `project_expense` is the *billable* expense and `project_cost` the absorbed one. Both now read the right one.

---

## [1.27.4]

### Fixed — access

- **An office manager or PM-by-tag got the error page on every project they manage.** The project page called two loaders that required the *global* `projects.view` / `projects.manage` whenever project-scoped `canManage` was true. Both loaders now take the project id and use the project-scoped guard, the same one the members and QA forms already used. Reproduced live before, verified live after.
- **A client could see member payouts.** The finance tab loaded every payment row for anyone allowed to see finance — which includes the project's client — and printed the per-member amounts. Rows are now filtered by audience before masking: a client sees incoming payments and billable expenses; a plain member sees only their own payouts; global managers see all. Rule in `domain/access/project-payments`, with tests.
- **Editing a meeting could leak a private project, and accepted any attendee id.** Create derived the meeting's private/company scope from its project; edit did not, so a meeting moved onto a private project stayed company-visible. Both paths now share one scope resolver, and attendee ids are intersected with the candidate pool (as the plugin does) instead of being inserted raw.
- **A staff admin with only members/meetings/messages/finance access was bounced to the login form after signing in.** The root page knew only projects, reports and the member/client roles. It now routes to the first allowed section (`domain/access/first-page`, tested), and never sends a live session back to `/login`.
- **The file gate re-implemented project access and got it wrong twice.** It read membership directly, ignoring `access_blocked` (a member whose access was cut could still download every file) and office/PM scope (an office manager got 403 on their own office's files). It now delegates to the project authority: members and clients unless blocked, otherwise manage-level authority (global, office manager, PM-by-tag) — global *viewers* still do not get files, as before. Two new DB tests pin both cases.

---

## [1.27.3]

### Fixed

- **Success toasts were Persian in every other language.** Ten `success:` strings passed to `useActionToast` — "Saved.", "Recorded.", "Task created.", "Entry recorded.", "Account saved.", "Payment recorded.", "Expense saved.", "Member added.", "Client added.", "Transfer recorded." — existed in no locale, because the key extractor only scanned `t()` calls and a fixed set of prop names that did not include `success`. So the coverage tool and its test both reported "nothing missing" while every save in an English UI said "ذخیره شد.". The extractor now scans `success` too, and the coverage test fails on exactly these the moment one is added without translations.
- **Task priority names showed raw Persian in every language.** `tagName()` always read the base `tags` table's `name_i18n`, so on the priority join — which is an alias — it returned the *status* tag's translation. It now takes the (possibly aliased) table; the two priority sites pass it.
- **Project deletion rendered a raw key in the activity feed.** Deletion writes `project.delete.none|detach|purge`; the label map only knew `soft|hard`, so every real variant showed as its identifier. The map now carries the three values the code writes, and the test that pinned the wrong pair was corrected.
- The work-hours hint rendered literal markdown asterisks (`**merged**`); the Kurdish locale was missing one key.

---

## [1.27.2]

### Security

- **A staff admin with "members → manage" could take over the owner's account.** `updatePerson`, `setMemberState` and `setPersonPassword` checked only the section permission and never looked at who the *target* was, so posting the owner's id renamed, re-emailed, re-usernamed or re-passworded the owner. The removal path already refused system admins; the other three did not. The people page now refuses to touch anyone holding `owner` (the owner edits themself from the profile) and lets only the owner edit a staff admin. Rule in `domain/access/people-edit`, pinned by unit and integration tests.

---

## [1.27.1]

### Changed

- **The app shell is capped at 1920px and centred on wider monitors.** The
  sidebar is `position: fixed` and anchors to the viewport, not the shell, so a
  plain `max-width` would have centred the content while the sidebar stayed
  glued to the screen edge with a gap between them. The shell now exposes
  `--shell-inset` — the same margin that centres it — and the fixed sidebar is
  offset by it. On any window narrower than the cap the inset is `0px` and
  nothing changes.

### Note on signing in with a username

If a member still cannot sign in with a username, the login form is not the
cause. The form has accepted usernames since 1.6.0; what was missing until
1.18.0 was **saving** one: the person-edit path never wrote the `username`
column, so anything typed into that field on a server older than 1.18.0 was
silently discarded and the column stayed `NULL`. There is no username to match.

To check, on the server's database:

```sql
select id, name, username from users where username is null;
```

Every row listed needs the username re-entered and saved once, on 1.18.0 or
later. Usernames are 3–32 characters of lowercase letters, digits, `.`, `_`
and `-`, starting and ending with a letter or digit; anything else — Persian
letters, spaces, `@` — is rejected at save time with "username invalid" rather
than stored.

---

## [1.27.0]

### Added

- **A standalone team availability page.** `/availability` replaces the tab
  buried inside Activity, which could not be linked to, did not appear in the
  command palette, and sat behind a permission its main audience does not hold.
  It carries the whole of the plugin's page: a summary strip (members / with a
  schedule / available now), a matrix and a board view, filters by name, office
  and role plus "available now only", the today column highlighted, presence
  dots and avatars, and four panels — on leave today, running timers, online
  now, and members with no schedule.

- **The matrix reads leave.** Someone on leave was previously shown with their
  normal working hours, which is worse than showing nothing. Leave now replaces
  **today's cell only** — the rest of the week keeps its schedule, because the
  matrix is a recurring weekly pattern while leave is a dated range, and the two
  only intersect on today. Leave also wins over the schedule for the
  "available now" count, and removes the person from today's board column.

- **"Who is working right now."** `work_timers` had only ever been queried for
  the current user, so a manager could not see who was on what. The panel shows
  each running timer with its project and elapsed `H:MM`. A timer with no
  project is kept, not hidden — untracked hours are still work.

- **An "online now" panel**, active before idle, each group newest first, with a
  relative last-seen. Offline people get no row, and with presence switched off
  the panel is empty rather than stale.

- **`isNowWithin()` is finally called.** It was implemented and unit-tested but
  referenced nowhere, so there was no "available now" count and no filter.

- **The office manager can see their team.** The page is gated on
  `members.view` **or** managing an office, and someone who only manages an
  office sees exactly their own offices' members — in the matrix, the filters,
  the timers, and the presence panel. This role holds no section permission at
  all, and previously had no route to any availability or presence view.

### Changed

- The Activity page's availability tab is now only the viewer's own weekly
  editor, matching how the plugin splits it: members record on their own
  dashboard, managers get the standalone page. One matrix in two places is two
  behaviours that drift apart.
- Dropped a `teamMatrix()` query the Activity page still paid for on every
  load after it stopped rendering the matrix.

---

## [1.26.0]

### Fixed

- **Nobody could record their working hours, so the team availability matrix
  was permanently empty.** The activity page called `listActivity()` first and
  returned an "access denied" page on `ForbiddenError` — before rendering the
  weekly schedule editor and the leave form, both of which are the user's *own*
  data and need no permission. Only `owner` and `finance` hold `activity.view`
  (`member: []`, `admin: []`), so no member ever reached the form. The rest of
  that same function already said as much in its comments — "the user's own
  weekly schedule always" — and the early return contradicted it. A missing
  permission now empties the events feed and hides its tab, nothing more.

- **The page was unreachable for the people who need it.** Its sidebar entry
  was gated on `activity.view` alone, but the page serves three audiences: the
  events feed (`activity.view`), the team availability matrix (`members.view`),
  and the viewer's own schedule and leave (any member). It is now shown to any
  of the three, and each sees only their part.

- **The availability view could not be linked to.** The tab lived in local
  state, so `/activity?tab=availability` was impossible and a refresh always
  bounced back to the first tab. The tab now comes from the URL.

### Known gaps (audited, not yet built)

An audit against the original plugin found more missing here. Not fixed yet,
recorded so they are not lost:

- The team matrix does not read `absences`, so someone on leave is still shown
  with their normal hours (`src/server/availability/service.ts` never imports
  the table).
- There is no "who is working right now" panel. `work_timers` is only ever
  queried for the current user; the plugin shows the whole team's running
  timers. The string "Running timers" is already translated into all nine
  locales and used by no component.
- `isNowWithin()` is implemented and unit-tested but called from nowhere, so
  there is no "available now" count or filter.
- No summary bar, board view, office/role filter, today-column highlight, or
  "no schedule" list — all of which the plugin's availability page has.
- An office manager still has no availability or presence view at all.

---

## [1.25.2]

### Changed

- **The Telegram connect button opens in a new tab.** It used to navigate the
  current page away to `t.me`, because `window.open` called after the `await`
  that mints the link is outside the click event and browsers treat it as a
  popup. The tab is now opened synchronously during the click — while it is
  still a user gesture — and pointed at the link once it arrives. If a popup
  blocker refuses it anyway, it falls back to the old same-tab behaviour rather
  than doing nothing, and if no link comes back the blank tab is closed instead
  of being left open.

### Fixed

- **The Telegram reminder banner dropped you on the wrong tab.** It links to
  `/profile?tab=telegram`, but the profile page kept its tab in local state and
  ignored the URL, so the button landed on "Bank account" — the one jump that
  banner exists to make. The profile page reads the tab from the URL now.

---

## [1.25.1]

### Fixed

- **The bell counted new notifications but never showed them.** The badge is
  driven by the live pulse; the list underneath it is server-rendered in the
  layout and only refreshed on a full page load. So the number climbed while
  the menu kept showing the old list, and the new notification appeared only
  after a manual refresh — exactly as reported. When the live count and the
  rendered list disagree, the bell now refreshes the server components, which
  updates the list without disturbing the open menu. Guarded to fire once per
  count, so a pulse that runs ahead of the page cache cannot loop.

---

## [1.25.0]

### Added

- **The app has error boundaries now.** There were none anywhere under
  `src/app` — no `not-found`, no `error`, no `global-error` — so any wrong
  address or server error dropped the user onto Next's bare screen: white
  background, English sentence, no shell, no menu, and no link back. That is
  why a broken link read as "it 404s" rather than "that address is wrong":
  there was no way out of it. All three boundaries exist now, themed and
  translated, each with a way home. The error page also shows the error digest,
  which is the only string that ties what the user saw to a line in the server
  log.

### Fixed

- **Purging old messages left their notifications behind.** The scheduled
  purge deletes the messages, the thread members and the thread, but never the
  `message.received` notifications pointing at them — so the bell kept offering
  conversations that no longer existed. The purge removes them now.

### Note on deployments

A member who cannot see their project, on a database that is behind on
migrations, is not a permissions bug: `0021_project_access_block` adds the
`access_blocked` column that the project queries filter on, and without it the
query fails outright. Migrations run at boot from `src/instrumentation.ts`, but
`register()` runs **once per process** — a server that was not restarted after
the upgrade keeps serving new code against the old schema. Check with:

```sql
select table_name from information_schema.columns where column_name = 'access_blocked';
```

Two rows is correct. Zero means the deployment needs `pnpm db:migrate`, or a
full restart.

---

## [1.24.0]

### Fixed

- **Clicking a message notification opened a 404.** Message notifications link
  to `/messages/{threadId}`, and that route had never been built — the messages
  page is a single view at `/messages`. Every such click landed on the raw
  Next.js 404: no app shell, no menu, no way back. The route exists now and
  opens the conversation directly, so the notifications already stored in the
  database work without a data migration, and so do the same links sent by
  email and Telegram.

- **A client could read every member's real name off the project cards.** The
  project page masks a member to their role for a client viewer ("Designer"),
  but the card grid printed the real name — the mask was applied on the detail
  page only. The original plugin never had this hole because its project cards
  live in the admin area, which a client cannot open; this rebuild shows the
  same grid to everyone, so the mask has to travel with it. Names are now
  masked in the list service, on the server, so the real name never reaches the
  page payload.

- **A read-only viewer could create tasks and post comments.** `createTask`,
  `addComment` and `getTaskFormOptions` were guarded by the *view* gate, which
  has a branch the original does not: a global view capability. The plugin's
  `user_can_access()` is manage ∨ member ∨ client ∨ office-manager, with no
  view branch at all. So a staff admin granted "view projects" — and nothing
  else — could write to every project in the system, which defeats the whole
  point of separating view from manage in the staff RBAC. There is now a
  separate interaction gate that ports the plugin's rule exactly.

- **The payment-request notification opened the wrong tab.** It links to
  `/finance?tab=…`, but the finance page kept the tab in local state and
  ignored the URL, so an accountant clicking the notification always landed on
  the ledger. The tab now comes from the URL, and the link — which still named
  `requests`, a key that stopped existing when the finance tabs were split in
  1.23.0 — points at the right tab again.

### Changed

- **Notifications open in a modal instead of navigating.** The body was
  truncated in the dropdown, so reading a notification in full meant leaving
  the page; and when its destination was broken there was nothing to read at
  all. The modal shows the whole message and makes going to the destination
  optional, which is also why a broken link can no longer strand anyone.

---

## [1.23.0]

### Changed

- **Feedback lives in the toast now.** Every inline status message is gone:
  seven duplicated local `Notice` components with nineteen usages, about
  twenty-five `state.error` / `state.message` paragraphs, and every local
  `notice` state. An inline message inside a form that closes on save
  disappears with the form — the worst possible place to say "it worked".

  Messages that said more than "done" kept their wording rather than being
  flattened: the member save still reports "2 added, 1 updated, 0 removed",
  the QA apply still counts the items, sending to several people still names
  the number, and "your message was sent to management" still names the
  recipient.

### Kept deliberately

- **Field-level errors stay under their own input.** A toast in the corner
  cannot say *which* field is wrong. The same goes for the per-row errors in
  the members dialog — they are row-scoped validation, not feedback.
- **Persistent state stays inline**: the "no mailer configured" warning, the
  closed-period banner, the scheduler health panel, empty states, and the
  hints under fields. None of them is the result of an action.
- **The login and setup errors stay inline.** That card is the page's whole
  content, and its message carries `role="alert"`; moving it to a polite
  toast in the corner would be an accessibility downgrade.

### Fixed

- **Saving a project reported nothing.** `updateProjectAction` returned only
  `savedId`, which no toast can observe, so a successful save was silent once
  the inline line was removed.

---

## [1.22.0]

### Fixed

- **Four buttons had been dead since 1.16.0.** The automated edit that added
  translators in that release put `const tr = useT()` as the first statement
  *inside* `startTransition(async () => {` in four files. A hook called
  outside render throws immediately, so the callback died on its first line:
  approve/reject a tender bid, pay or delete a recurring cost, delete a
  meeting or reminder, and — worst — picking a message recipient.

  The guard written in 1.17.0 missed them twice. First it judged scope by
  indentation, and the inserted lines carried the wrong indentation. Then it
  counted braces but looked for the nearest *named* function, and an
  anonymous callback has no name, so it walked past the boundary to the
  component outside. The rule is simply **any** function boundary. It is now
  a test (`src/domain/__tests__/hook-placement.test.ts`) that also asserts the
  detector catches the exact shape that escaped four times, so a green run
  means something.

- **The expense kind filter had a dead option.** It offered `one_off` where
  the type is `once`, so choosing "one-off" always matched zero rows.

### Changed

- **"Payments and expenses" is now two tabs.** Members' money — payment
  requests and their bank details — and the company's own recurring costs are
  different work for different people and were never looked at together. The
  previous system agrees: member finance is its own screen there, and
  recurring costs live under the finance hub.

- **The bank-accounts tab is hidden from view-only finance users** instead of
  rendering an empty panel, matching the previous system's capability gating.

### Added

- **Pagination on the project and people grids.** Neither query has a `LIMIT`
  — the whole table loads and the whole table renders. Harmless at a hundred
  rows, quietly slow after that.

- **More toasts**, on the forms where the surface disappears on success:
  quick-add member and client, bank account, pay request, expense, task edit.

---

## [1.21.0]

### Fixed

- **A dialog closed on the first save and never again.** The close handler was
  a `useEffect` keyed on `[state.ok, state.error]` — constants. The first save
  flips `undefined → true` and the effect runs; the second returns `true`
  again, both dependencies are unchanged, and React skips the effect. So the
  dialog closed exactly once per mount, which is why it read as intermittent
  (switching tabs remounts and resets the latch). The QA library was where it
  was noticed, but the same latch was in **thirteen** places: the six settings
  catalogues, ledger entry and transfer, payout and expense, meetings, both
  message composers, the reply-reload, add-task, task edit, and the person
  dialog.

- **Typing in the ledger's rate field silently zeroed the amount.**
  `amountFromSettled` guarded `rate <= 0` but not `settled <= 0`, and an empty
  field is `Number('') === 0`, so the product was a *valid* zero. Enter an
  amount, then touch the rate, and the amount became "0". From outside this
  looked like "the amount field will not accept input".

- **The company logo 403'd for anyone but the owner or finance.**
  `canViewFile` had no branch for it, so the logo was already broken on the
  invoice — a page a client is allowed to open.

### Added

- **Toasts.** Success and failure were shown inline, inside the form — which
  vanishes with the form when a dialog closes. There is now a toast, built
  with no new dependency, mounted at the root so it also covers login, setup
  and the off-boarded shell.

- **The company logo and name in the sidebar**, for every role.

- **Staff admins can be created from the UI.** The role was not reachable at
  all: the person form whitelists `member|client`, and Settings → staff access
  only configures people who already hold it — so the only way in was the seed
  script or manual SQL. Settings → staff access now has an add control and a
  remove button, and removing also clears the per-user permissions.

- **The owner co-owns every message thread they did not send.** "Manager"
  includes staff admins, so the existing co-ownership rule exempted them and a
  staff admin's thread held exactly two people. The owner could not see it.

### Changed

- **The tag colour picker is just a colour picker.** Twenty preset swatches
  took more room than the field and hid the control that actually gets used.

- **Telegram connects with one button.** It used to mint a link, then render
  an unstyled anchor you had to click as well.

- **Every world time zone**, with the browser's own live filtering. The list
  was seven entries; anyone outside them had to type the name from memory.

- **The ledger dialog shows which account the row lands on.** It always
  followed the page's account, but the modal covered the table that said so.

---

## [1.20.0]

### Added

- **A project's members and clients can create tasks**, matching
  `handle_add_task()`, whose only gate is `user_can_access()` — project
  participation, not a management capability. A client assigns to a
  **role**; the person picker is not offered to them and the private
  checkbox is not shown.

- **Assignment by role in the create form.** `roleTagIds` existed in the
  domain and in the database but no dialog ever sent it, and the action's
  schema dropped it — so a client-authored task would have had no assignee
  and no role, reached nobody, and been unclaimable.

- **Role holders are notified** for a role-assigned task. The notification
  only ever fired for a direct assignee, which a client never sets.

- **The creator can edit and delete their own task**, as `may_edit` allows.
  Without it a client could file a task and never correct it. A creator who
  is not a manager cannot change the assignee or the private flag.

### Security

Opening that gate turned three pieces of sloppiness into exploitable holes,
all closed server-side — the UI restriction is not the control:

- **`assignedTo` was written unvalidated.** A client sees only roles in the
  form, but a hand-built request could name a specific member — revealing
  who that id is, and sending them a notification with attacker-chosen text.
  The assignee must now be someone actually on the project, and a client
  cannot set one at all.

- **`isPrivate` was accepted from anyone.** Private visibility falls back to
  the *global* manage capability, so a task a client marked private would
  have been invisible to the project's own manager — and, before the change
  above, undeletable by its author. It is ignored for non-managers.

- **`priorityTagId` had no type check** where `statusTagId` had one, so any
  tag — an office, a member role, a project status — could be planted in the
  priority slot and shown to the whole team as the task's priority.

- **`getTaskDetail` was the one read path with no name masking**, so a
  client opening any task saw the real names of the assignee, the last
  editor and every note author. This was live before this release.

### Fixed

- **`updateTask` and `setTaskStatus` had no frozen-project guard**, unlike
  every neighbouring write. Status changes are deliberately open to anyone
  who can see the task, so this was a writable path on an archived project.

- **A frozen project now says so** when a task is submitted, instead of the
  generic "not saved", and the Add-task button is hidden there.

---

## [1.19.0]

### Security

- **Everyone could see a project's price.** The amount was rendered with no
  guard at all — on the project card and on the project page — so any team
  member saw the client's contract value. The previous system has three
  separate audiences and only one of them is "can manage the project":

  | Who | Sees |
  |---|---|
  | Owner / global project manager / finance manager | the project price |
  | The project's client | the project price — it is their bill |
  | A plain team member | only their own agreed pay |
  | A project or office manager without a global capability | nothing; no finance tab |

  `domain/access/project-money.ts` now holds that rule with tests, and the
  price is **removed from the payload** rather than hidden in the UI —
  hiding it client-side left the number readable in the page source.

- **Members' agreed pay was shown to everyone** in the project members
  table. It is money, and the previous system limits it to the same two
  global capabilities (`$hide_amounts`) — not even the client sees it.

- **A client could see team members' real names, and a member could see the
  client's.** The previous system masks both (`name_for_viewer`): a client
  sees a member's *role*, a member sees only "Client". The masking is
  applied on the server, across members, tasks, comments and QA, and a
  client composing a task is offered roles only — never people.

### Added

- **Cut a person's access to a single project** without removing them.
  Removal is blocked when there is money owed or the person is a former
  member — both correct, and both left no way to actually revoke access.
  A per-membership flag now does it: the row and its money stay, the
  project disappears from their list, and opening it by URL returns 404
  rather than "forbidden".

- **A dashboard for members and clients.** `getDashboard` opens with a
  global capability check, so both roles landed on "you do not have
  access". They now get the cards the previous system gives them —
  projects, open tasks, comments needing review, unread messages — and a
  project table with their role, their hours and progress. **No price**,
  matching the note in the original: "minimal columns, no price".

- **Local file upload and a featured image in the create-project form.**
  Only external links were possible; a file meant creating the project,
  reopening it and uploading from the files tab.

- **A profile image when creating a person.** The picker existed only in
  edit mode, so the same two-step dance applied.

- **The counters on a project card now open the tab they count** — tasks,
  comments, and the review counter lands on the "needs review" sub-tab.

---

## [1.18.0]

### Fixed

- **A member could open their project from the list, then got an error page.**
  The detail page fetched task-status options through a function that asserts
  the *global* `projects.view` capability — but a member reaches the page
  through project membership and holds no global capability, so every load
  threw. The options are now read only for someone who can manage the
  project, which is also the only person the picker is interactive for; a
  member sees the read-only chip, exactly as the previous system did.

- **Removing a project member did nothing and said nothing.** Two rules keep
  a row even after it is taken off the list — a former member, and a member
  with an unsettled balance — and neither was reported. The dialog said
  "0 removed" and the person reappeared. Both now name the person and the
  reason.

- **The role next to each name in the meeting invitee list** was printed raw.
  It is a translation key — either a tag name or one of three fixed words —
  so it stayed in the source language everywhere.

- **The comment status chip** ("Needs review", "Done") was printed raw for
  the same reason.

- **A username could not be changed, or even seen, after the person was
  created.** The field was shown only on the create form, and the update path
  never wrote the column. Someone created without one stayed without one
  permanently — and could not sign in by username. The field is now on the
  edit form, filled in, with the same validation and clash check as create.

### Changed

- **The piecework tab only appears on piecework projects.** Logging a
  quantity has no meaning without a per-unit rate; the tab is now named
  "Payment" on an agreed-amount project and keeps its payment-request
  section, matching `Projects::is_unit_based()`.

- **Adding a member from a project card offers only that person's own roles**,
  the way the full members form already did. The list previously offered
  every role in the system, so a person could be signed onto a project under
  a role they do not hold.

---

## [1.17.0]

### Fixed

- **The status menu did nothing when clicked.** A translator hook had been
  inserted inside the `pick` callback rather than in the component body, so
  the first click threw an invalid-hook-call and the status change never
  reached the server. The same edit had landed in three places: project
  status, task status, and the amount field of the finance entry form.

  The check that was supposed to catch this used indentation to decide which
  function a hook belonged to — and the inserted lines carried the wrong
  indentation, so they looked top-level. It now counts braces.

- **The same status appeared twice in the menu.** Migration 0016 wrote tag
  translations by matching `status_group`, but a group is a bucket, not a
  name: `in_progress` holds both "In progress" and "In review". Both were
  given the English of the group, so every language except the source one
  showed one option twice. Migration 0020 repairs the three affected rows,
  and only while they still carry 0016's exact blob — a tag a manager has
  since translated is left alone.

- **Two sets of pipeline-group labels had drifted apart.** `status-picker`
  kept a private copy that said "متوقف" and "لغوشده" where the tag form said
  "نگه‌داشته‌شده" and "کنسل‌شده", so one group answered to two names — and
  since those were also the tag names, two more groups read as duplicates.
  Both menus now take their labels from `domain/tags/groups.ts`.

### Added

- **A colour dot on every status option, and a tick on the current one** —
  `kteam-dot` and `kteam-status-cur` in the previous system, both missing
  here. Without them a group header and its only option are the same text at
  the same size, which is what made the list read as repeated.

---

## [1.16.1]

### Fixed

- **The last shape of untranslated message: `{notice.text}`.** 1.16.0 wrapped
  every render site of a server-produced message that matched `{error}`,
  `{notice}` or `{state.error}` — but the people pages hold theirs in an
  object, and `{notice.text}` did not match. Deleting a member and
  reactivating one both printed their result in the source language.

  The check no longer enumerates known shapes. It reads every JSX expression
  whose final property name looks like a message (`error`, `message`,
  `notice`, `text`, `reason`, `summary`) at any depth, and reports the ones
  that do not pass through the translator. That found eleven more:
  `{state.fieldErrors.*}` on five forms, `{notice.text}` in the staff-access
  section, and the per-row errors in the project-members dialog.

- **The former-member badge** ("Former · cut off", "Former · finance only")
  was rendered raw. `stateLabel()` returns a translation key, and the badge
  printed it as-is.

---

## [1.16.0]

### Fixed

- **The interface is fully translated.** Earlier sweeps searched the source
  for Persian text, and each one missed a different way of writing it. This
  release stops guessing from the source: every page, tab, dialog and menu
  was loaded in English and every Persian text node still on screen was
  collected from the rendered DOM. Whatever the code looks like, the reader
  is the judge.

  What that turned up, by shape:

  - **Submit buttons.** `{pending ? 'Saving…' : 'Save'}` inside tiny
    `useFormStatus` components. Twenty-six of them, in almost every form in
    the app. They are small components with no translator in scope, so the
    string had nowhere to go.
  - **Labels passed as props.** A constant such as `editLabel: 'Edit member'`
    is a *translation key*, not final text — the receiving component is
    supposed to translate it. Two receivers did not: the member card's
    menu and the profile page's tab bar. The identical arrays elsewhere
    were fine, which is why source-level search kept clearing them.
  - **Strings built with a value in them.** `` `${daysLeft} days left` ``
    can never be a key, so no amount of wrapping at the display site would
    help. These are now parameterised keys — `'{n} days left'` — resolved
    where the value is known.
  - **Server-side messages.** Every action's error text was already
    translatable, but sixteen render sites printed it raw. One wrapper each
    fixed several hundred messages at once.

- **Tag names follow the language in reports and the team page.** Two
  queries selected `tags.name` directly instead of going through
  `tagName(locale)`, so project statuses stayed in the source language on
  those two screens while the same statuses were translated everywhere
  else.

- **The command palette (Ctrl+K) lists pages in the reader's language.**
  The sidebar translates the navigation labels it is given; the palette,
  fed the same array, printed them as-is. Search now matches the
  translated label too, so what you type matches what you see.

- **Dashboard badges and the project-status chart** are translated. They
  are built during data fetching, where the layout's translation container
  is not filled yet — the badges now resolve the locale directly rather
  than depending on render order.

### Changed

- **Display helpers in `domain/` take an optional translator.**
  `deadlineLabel`, `humanSize`, `leadLabel`, `formatSlots` and
  `assigneeOptions` return text meant for a reader, so they now accept the
  translator instead of hard-coding one language. The parameter is
  optional and defaults to the source language, so existing callers and
  tests are unaffected.

  ⚠️ They take a translator rather than calling one. These are pure
  functions; reaching for a per-request container or a React context from
  inside them would tie the domain layer to a rendering environment.

### Added

- 30 new translation keys across all nine languages.

---

## [1.11.0]

### Added

- **Private-project access can now be granted.** The `private_access`
  column existed and the whole visibility rule read it, but no form could
  set it — so in practice only the owner ever saw a private project. It is
  a checkbox on the member form now.

  ⚠️ Only someone who has private access can grant it. Without that guard
  a staff admin holding `members.manage` could grant it to others — or to
  themselves by editing their own record — which is a privilege
  escalation through the people form.

  ⚠️ An absent value means "leave it alone", not "switch it off", so a
  form that does not render the field cannot silently revoke an existing
  grant.

### Changed

- **The project dialog has one tab bar**, matching the previous system:
  Info | Tasks | Files | QA, with the project's team under Info. 1.10.0
  had nested two bars.

---

## [1.10.0]

### Changed

- **Dialogs no longer close on an outside click or Escape.** A stray click
  discarded a half-filled form without warning; on "add project", with
  dozens of fields, that meant starting over. Dismissal is explicit now —
  the ✕ or Cancel. Display-only dialogs can opt back in.
- **Roles and offices are fields, not rows of checkboxes.** Chips show
  what is selected; the list opens on click. Office membership and office
  management are now two separate fields — they were two checkboxes on one
  row, which read as one setting with a modifier rather than two
  independent facts.
- **Creating a project is tabbed** — Team, Tasks, QA, Files — the way the
  previous system grouped it. Reaching "Files" used to mean scrolling past
  tasks and QA.
- **The ledger's project filter is a live search.** It listed every
  project, which on a long-running agency is hundreds of rows — slower to
  scan than typing the name.

### Fixed

- **A project member could be assigned a role they do not hold.** The
  dropdown listed every role in the system, and the per-role effort report
  would then report something that was never true. It lists only the roles
  tagged on that person now.

---

## [1.9.1]

### Fixed

- **Pages fell back to Persian on client-side navigation.** On such a
  navigation Next re-renders only the changed page segment and reuses the
  layout from the cached tree — so `primeTranslations()`, which lived only
  in the root layout, never ran for that request and `t()` returned the
  source string. A full reload was correct, navigating there was not,
  which is why it looked like a caching bug.

  All nineteen server pages now prime translations themselves rather than
  relying on the layout. `cache()` keeps it to one call per request.

- Sidebar links no longer prefetch. Every page here is per-user — language,
  permissions, visible scope — so a prefetched copy is a copy of somebody's
  state at some earlier moment.

- Changing the language reloads the page. The router cache holds RSC
  payloads for routes already visited, and neither `revalidatePath` nor
  `router.refresh()` clears them all; the previous language kept coming
  back on the pages you had already opened.

- The theme label ("System", "Light", "Dark") was never translated.

---

## [1.9.0]

### Changed

- **The Persian locale now uses the Gregorian calendar.** The BCP-47 tag
  is `fa-IR-u-ca-gregory`: Gregorian dates with Persian text and digits.
  The whole system stores and reasons in Gregorian dates — deadlines,
  fiscal periods, meetings — so showing Jalali beside them meant
  converting between two calendars in your head.

### Fixed

- **Members and Clients rendered entirely in Persian** whatever the
  chosen language. Both pages were synchronous, and layouts and pages
  render in parallel in the App Router — so `t()` ran before the
  translator container was primed and always returned the source string.
  Every other page happens to be fine because it awaits data first.
- **The coverage check was blind to two whole classes of string.** Table
  headers (`header: '…'`) and add buttons (`addLabel="…"`) reach the
  component as props and never appear inside `t()`, so the extractor never
  saw them and reported zero missing while they stayed Persian in all nine
  languages. Both forms are now extracted and translated where they render.
- Six strings whose translation existed but was never used, because the
  literal in the code and the key in the message file differed by a
  hamza or a zero-width space.

---

## [1.8.0]

Review pass over settings, people and projects.

### Fixed

- **Finance was a dead end on a fresh install.** With no accounts the page
  showed "create a bank account first" while replacing the very tab where
  accounts are created. You now land on the create form.
- **The plaintext password of a new member went into the audit log.** Only
  `hasPassword` is recorded now. Audit rows are widely readable and nobody
  expects a secret in one.
- **No password policy when creating a member**, while changing a password
  enforced one — a password the change form rejected could be planted at
  creation.
- **Email uniqueness compared case-sensitively** while the database index
  does not, so `A@x.com` passed the check and then hit a raw Postgres
  error instead of a readable message.
- **Deleting an office was permanent in practice.** It sets `isActive`
  false so old references survive, but no form field could set it back.

### Changed

- **Company details moved from Profile to Settings.** Profile is about the
  user; company data belongs to the organisation.
- **Profile and Settings moved into the account menu** at the bottom of
  the sidebar. The Settings entry there had been disabled with a comment
  saying its page did not exist yet; it does.
- **Daily report is a section under System**, not its own tab — both are
  system settings and both depend on the scheduler.
- **The project dialog is tabbed** (details / settings and access) instead
  of one long scroll. Both panels stay mounted, so hidden fields still
  submit.

### Added

- **Optional username when creating a member.** The login form already
  accepted either identifier; there was no way to set the second one.

---

## [1.7.0]

### Added

- **The full default tag catalogue** — 32 tags: member roles, ledger
  categories, project statuses, task statuses and priorities, each with
  names in all nine languages. Only three status tags shipped before,
  which left a fresh install unable to give a project a status, tag a
  ledger row, or assign a role.
- **Tags now expose what they actually mean.** `status_group` is a
  dropdown whose choices and label change with the tag type — kanban
  column for task statuses, pipeline tab for project statuses, and
  **accounting direction** (deposit / withdrawal / both) for ledger
  categories. It used to be a free-text box whose placeholder was
  `in_progress`, so the value had to be memorised.
- **"This status means the task is done"** and **"this status is the
  review column"** checkboxes. The columns existed in the schema and were
  read by the app, but nothing could set them.
- **All five access categories** a member-role tag can grant: project
  manager, team manager, accountant (assigned accounts), accounting
  manager (all accounts), or none. Two were exposed before.

### Changed

- **Catalogue forms open in a dialog** instead of expanding in place. The
  form used to push the table down by its own height, so on longer lists
  the row being edited scrolled out of view.
- **A colour picker with swatches** replaces the raw `<input type=color>`,
  which the browser renders as an oversized box that does not line up with
  the rest of the form.
- Catalogue tables show readable labels instead of raw keys, and drop
  columns that do not apply to the tag type being viewed.

---

## [1.6.1]

### Fixed

- **The app could connect to another project's database.** Compose service
  names become DNS names on *every* network the container joins, and
  deployment tools attach the app to a shared proxy network as well. On a
  host running more than one stack, the generic name `db` resolved to a
  different project's Postgres — which reported
  `password authentication failed for user "kabarza"`, pointing at
  credentials when the real problem was the destination.

  It failed *intermittently*: each connection resolves the name on its
  own, so the setup wizard could succeed while the dashboard behind it
  failed on the very next request.

  Services now answer to unique network aliases — `kabarzaos-db`,
  `kabarzaos-storage`, `kabarzaos-app` — which no other stack can claim.
  Service names are unchanged, so volumes and habits are untouched.

  ⚠️ Redeploy is required for the fix to take effect; the aliases only
  exist once the new compose file is applied.

---

## [1.6.0]

### Added

- **Telegram bot credentials are configurable from the admin panel**
  (Settings → System). Previously they could only come from environment
  variables, which meant editing `.env` and restarting a container to
  change a setting.

  ⚠️ The token is a secret and is kept apart from `SystemConfig`, which is
  deliberately readable **without any permission** — half the app needs it,
  and gating it would show ordinary users a blank page. The token never
  reaches the browser and never enters the audit trail; the page only
  learns whether one is set.

  ⚠️ An environment variable always wins. Existing deployments keep
  working, and when the environment supplies a token the form locks rather
  than silently storing a value the resolver would ignore.

  ⚠️ An empty token field means "leave it alone", not "delete it" — the
  form never renders the current token, so an empty box is the normal
  state on every visit. Clearing is a separate button.

### Fixed

- **The app could believe Telegram was configured when it was not.**
  `Boolean(botToken())` on a promise is always true. Type checking caught
  two of the seven call sites; the rest were silent.

---

## [1.5.1]

### Fixed

- **A fresh install had no currencies, which left the finance module dead
  on arrival.** `accounts.currency_id` is NOT NULL with a foreign key to
  `currencies`, so with an empty table the dropdown had nothing in it and
  no financial account could be created at all. Base currencies (EUR, USD,
  IRR) now ship as a migration, guarded on the table being empty so an
  operator who already configured their own is never touched.

  Base status tags already shipped this way; currencies had been left to
  the development seed script, which never runs in production.

---

## [1.5.0]

### Changed

- **The app now publishes on all interfaces by default** (`0.0.0.0`)
  instead of `127.0.0.1`. Deployment tools run their proxy in another
  container, which cannot reach the host loopback — so the old default
  made a perfectly healthy app look dead. Set `BIND=127.0.0.1` to keep
  the port closed to everything but a proxy you run yourself.

---

## [1.4.1]

### Fixed

- **`.env.example` was a development template** — it carried `localhost`
  values and, more importantly, did not mention `APP_PORT` or `BIND` at
  all. Those are the two variables anyone hits first: a port collision
  with another container, and needing to expose the app without a reverse
  proxy. It is now a production template, in English, with every value
  marked optional (the stack starts with no `.env` at all).

---

## [1.4.0]

### Changed

- **Repository documentation is now in English.** README, `docs/` and this
  changelog were rewritten; `docs/ARCHITECTURE.md` and
  `docs/DATA-MODEL.md` were also brought in line with the code, which had
  drifted (the architecture diagram described directories that no longer
  exist, and the data model predated the current 51 tables).
- Internal working notes (`docs/rules/`, `docs/REQUIREMENTS.md`) and
  one-time migration scripts are no longer tracked.

### Fixed

- **Five translation keys described a login flow this app does not have**,
  in all nine languages. They were dead entries, but they were wrong on
  their face — the app has its own login page.

---

## [1.3.0]

### Changed

- **`docker-compose.yml` is now the production file**, and development
  services moved to `docker-compose.dev.yml`. Deployment tools (Coolify,
  Portainer, Dokploy) and `docker compose` itself pick up the default
  name with no flag:

  ```bash
  docker compose up -d --build
  ```

  ⚠️ If you already deployed under the old name, drop the
  `-f docker-compose.prod.yml` flag. Development is now
  `docker compose -f docker-compose.dev.yml up -d`.

### Security

- **The app no longer runs as root** — it runs as `node` (uid 1000). The
  scheduler service uses the same uid, so no container in the stack is
  root and the secret file's permissions did not have to be loosened.

  ⚠️ Ownership of `/app/data` and `/app/.next/cache` is set **before**
  `VOLUME`: Docker initializes a named volume with the ownership the path
  has in the image. Get the order wrong and secret generation fails with
  permission denied, and the app never starts.

---

## [1.2.1]

### Fixed

- **`.gitattributes`: shell scripts are always LF.** On Windows with
  `core.autocrlf=true` (the Git for Windows default) scripts were checked
  out with CRLF and `docker-entrypoint.sh` failed inside the Linux
  container with `bad interpreter: /bin/sh^M`. The blob in Git was fine —
  the problem was the checkout, which is why it never appeared on the
  machine that wrote the file.

---

## [1.2.0]

### Fixed

- **The compose file had four required variables** and failed before
  starting under GUI deployment tools:

  ```
  required variable DB_PASSWORD is missing a value
  ```

  `install.sh` generated them, but a GUI tool never runs `install.sh` —
  it only reads the compose file. **No variable is required now**; a bare
  `docker compose up -d` works.

### Added

- **`docker-entrypoint.sh`** generates `SESSION_SECRET` and `CRON_SECRET`
  on first boot and keeps them in the `app_data` volume.

  ⚠️ Why the container and not the compose file: the session secret must
  be both random and stable across restarts. A fixed default would make
  the signing key guessable; generating it per boot would sign everyone
  out on every deploy. A file on a volume satisfies both. An
  operator-supplied variable always wins.
- The `cron` service mounts the same volume read-only so it sends the
  same secret the app expects.

---

## [1.1.0]

### Added

- **`install.sh`** — one-command install and update. Asks only for the
  domain; generates secrets, builds the image, brings up every service and
  waits until the app is healthy. Picks a free port if 3000 is taken.
- **A production compose file** covering the app, Postgres, object storage
  and the scheduler.

### Fixed

- **`.gitignore` had a gap** — the pattern listed names individually
  (`.env.production`) and did not catch `.env.prod`. It is now a
  whitelist: `.env.*` is ignored, `!.env.example` is the only exception.
  No secret had been committed; this is prevention.
- **The scheduler was dead for five minutes on every start** — the first
  tick hit an app that had not come up yet, failed, and slept until the
  next round. It now waits for the app to report healthy.
- The MinIO console no longer publishes a port. It was never needed —
  the bucket is created automatically — and it collided with port 9001.

---

## [1.0.0]

First complete release.

### Modules

- **Projects** — cards and detail view, tasks with role and priority,
  comments and reviews, QA, attachments and links, tenders and bids,
  archiving and multi-stage deletion
- **People and clients** — roles, tags, offices, live presence,
  three-state off-boarding
- **Finance** — multi-currency ledger, accounts, transfers, recurring
  costs, payment requests, piecework, invoices, fiscal period open/close
- **Reports** — ten tabs, CSV export, per-member and per-client detail
- **Time tracking** — server-side timer, manual entry, abandoned-timer
  nudge
- **Meetings and reminders** — invitations, multi-stage reminders, ICS
  export
- **Messaging** — conversations, one-way announcements, messages to
  management, live refresh
- **Leave** — for yourself or, with permission, for a member, merging
  adjacent ranges
- **Notifications** — in-app, email and Telegram, with per-user and bulk
  opt-out
- **Scheduler** — reminders, upcoming meetings, abandoned timers, time
  nudges, daily digest to Discord/Telegram, automatic cleanup

### Access control

- Five roles: owner, staff admin (section by section), finance, team
  member, client
- **Membership-based visibility** for members and clients — their own
  projects, not a global permission
- Project-scoped "project manager": full control of one project with no
  global access
- Office-manager scope, and accountant scope limited to assigned accounts

### Localization

Nine languages (Persian, English, Arabic, Kurdish, German, Spanish,
French, Portuguese, Turkish) with full RTL. Language and calendar are
per-user; the sidebar flips with text direction. Tag names are
translatable.

### Deployment

- **Setup wizard**: the first visit creates the owner account and signs in
- Sign in with **email or username**
- Three-stage Docker image with migrations applied at boot
- `POST /api/setup` for scripted installs, `/api/cron/tick` for the
  scheduler

### Infrastructure

Next.js 16 · PostgreSQL 17 · Drizzle · S3-compatible storage ·
1123 tests (758 unit + 365 integration) · zero type errors
