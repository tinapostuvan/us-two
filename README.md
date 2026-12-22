# Us Two ♥

Our own little app: timeline, travel map, countdowns, coupon book, watchlist and couples quiz.
It works on both phones and syncs between us.

**It's free.** Supabase (free plan) stores the data and photos, and GitHub Pages hosts the app.

Setup takes about 20 minutes, once.

## Where the keys live

The keys are never saved in the code, because the code is public on GitHub.

- **On your computer:** in the file `.env` (copy `.env.example` to start). Git ignores it, so it never gets uploaded.
- **On GitHub:** in the repository's **Secrets** (step 4).
- `python scripts/make_config.py` turns them into `js/config.js`, which the app reads. That file is also never uploaded.
  GitHub runs the same script every time it publishes the site.

> The live site still sends the keys to the browser. That's normal for a website. What keeps them safe:
> the Supabase anon key only works for signed-in users (security rules in `supabase/schema.sql`), and the Google key
> only works on your own web addresses and only for the two map services.

**Open it on your computer.** Run this in the `us-two` folder, then go to http://127.0.0.1:8080:

```
python scripts/make_config.py
python -m http.server 8080 --bind 127.0.0.1
```

Run the first line again whenever you change `.env`.
Until the Supabase values are in `.env`, the app runs in **demo mode** on a pretend database kept in your browser.
(Demo data is only in that browser and is not moved to Supabase later.)

---

## 1. Create the database (Supabase)

1. Go to **supabase.com** → *Start your project* → sign up (GitHub login is easiest).
2. **New project**. Name it `us-two`, choose a strong database password (save it somewhere), region **Central EU (Frankfurt)**, Free plan.
3. Wait about 2 minutes until the project is ready.
4. Left menu → **SQL Editor** → **New query**. Open `supabase/schema.sql` from this folder, copy everything, paste it in, and click **Run**. You should see "Success. No rows returned".

## 2. Connect the app to the database

1. **Project URL:** the project's home page shows it under the name (`https://<letters>.supabase.co`), with a **Copy** button.
2. **Publishable key:** left menu → **Project Settings** (gear icon) → **API Keys** → copy the **Publishable key** (`sb_publishable_...`).
   (It replaces the old "anon" key, which Supabase retires in 2027. The app works with either.)
   **Never** copy the **Secret key** (`sb_secret_...`) anywhere: the app doesn't need it, and it can bypass all the security rules.
3. Paste them into `.env` as `SUPABASE_URL=...` and `SUPABASE_ANON_KEY=...` (the publishable key goes in this line), then run `python scripts/make_config.py`.

> The publishable key is meant to be public. Your data is protected by the login and by the security rules from step 1.

## 3. Create your two accounts

1. Left menu → **Authentication** → **Users** → **Add user** → **Create new user**.
2. Enter your email and a password, and tick **Auto Confirm User**. Do the same for your boyfriend (no email is sent to him).
   He can pick his own password later in the app: **Us → Settings → Change password**.
3. **Important, so nobody else can join:** go to **Authentication → Sign In / Providers** (sometimes called *Settings*) and turn **off** "Allow new users to sign up".

## 4. Put it online (GitHub Pages)

1. Sign up at **github.com** if you don't have an account.
2. Top right **+** → **New repository** → name it `us-two` → **Public** → *Create repository*.
   (Pages is free only for public repositories. Only the app's code is visible there, never your photos or data.)
3. **Add the keys as secrets:** in the repository → **Settings** → **Secrets and variables** → **Actions** →
   **New repository secret**. Add four:
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `TMDB_API_KEY`: the same values as in your `.env`.
   - `GOOGLE_MAPS_API_KEY`: the **website** key ("Us Two - website (github.io only)"), **not** the one in `.env`.
4. **Settings** → **Pages** → *Source*: **GitHub Actions**.
5. **Upload the code with git** (don't drag files into the GitHub website: that would ignore `.gitignore` and could upload `.env`).
   In the `us-two` folder:
   ```
   git init -b main
   git add .
   git status
   ```
   Check that `.env` and `js/config.js` are **not** in the list. Then:
   ```
   git commit -m "First version"
   git remote add origin https://github.com/tinapostuvan/us-two.git
   git push -u origin main
   ```
6. GitHub now builds and publishes the site. Follow it in the repository's **Actions** tab.
   After 1–2 minutes your app is live at `https://tinapostuvan.github.io/us-two/`.

## Google Maps (for the map and its search)

Without this the app shows a simple gray map. With it you get real Google Maps and Google's search.

1. Go to **console.cloud.google.com** and sign in with your Google account.
2. Top bar → project picker → **New project** → name it `us-two` → **Create**, then select it.
3. **Billing:** ☰ menu → **Billing** → link a billing account (add your card).
   Google gives a free monthly allowance per service, and two people won't come close to it.
   New accounts also get a 90-day free trial. Before it ends, click **Upgrade** (top of the console), or the map stops working.
   Upgrading costs nothing by itself.
4. **Set a safety alert:** ☰ → **Billing** → **Budgets & caps** → **Create new**:
   **Alerts only**, name `us-two maps`, Monthly, under *Other savings* untick **Promotional credits**
   (so the trial money doesn't hide real costs), amount **€1**, keep the 50% / 90% / 100% alerts → **Finish**.
   You'll get an email if anything ever costs money.
5. **Turn on the two map services:** ☰ → **APIs & Services** → **Library**. Search for and **Enable** both:
   - **Maps JavaScript API** (Google asks you to accept its EEA terms: type *Confirm*)
   - **Places API (New)** (not the one called just "Places API")
6. **Two keys, so the one on the website can't be used anywhere else.** ☰ → **APIs & Services** → **Credentials**.
   Both keys: **API restrictions** → only **Maps JavaScript API** and **Places API (New)**; **Application restrictions** → **Websites**.
   - **Us Two - local (computer only)**: websites `http://127.0.0.1:8080/*` and `http://127.0.0.1:8081/*` (the port Claude tests on).
     Its value goes **only** into `.env` as `GOOGLE_MAPS_API_KEY=...`. Never into GitHub.
   - **Us Two - website (github.io only)**: website `https://tinapostuvan.github.io/*` only (not `.../us-two/*`: browsers send only the site name with search requests, so the longer address makes search fail).
     Its value goes **only** into the GitHub secret `GOOGLE_MAPS_API_KEY` (step 3 of "Put it online"). Not into `.env`.
   - Why: the live site shows its key to every visitor's browser. Because that key only works on your github.io address,
     and the local key is never published, nobody can use either one on their own computer.
7. To copy a key later: **Credentials** → **Show key** next to its name.

Done so far: steps 1–7 (the two keys were made on 2026-12-20). Daily usage limits (☰ → **APIs & Services** → each map service → **Quotas**)
couldn't be changed yet ("Adjustable: No", probably because of the trial). Set them after upgrading, so even a stolen key can't run up a bill.

Changes to the key can take up to 5 minutes to work. If the map shows "This page can't load Google Maps correctly",
wait a moment, then check steps 3, 5 and 6 (and that you used the right key in the right place).

**On the map:** zoomed out, tap a country to wish for it. Zoomed in, tap any shop, restaurant or sight on Google's map,
or use the search bar, to add it as a wish or to say "We went!".

## Movies and series (TMDB)

Without this you type titles by hand. With it, the title field searches as you type and saves the poster, year,
description, genres, length or seasons, and links to IMDb and TMDB. The list can be filtered by movies / series and by genre.
(IMDb itself has no free way for apps to do this; TMDB has the same titles and gives us the IMDb link.)

1. **themoviedb.org** → **Join TMDB** → sign up and confirm your email. It's free, no card.
2. Profile picture → **Settings** → **API** → **Create** → **Developer** → accept the terms → fill in the form
   (Personal use, app name *Us Two*, URL `https://tinapostuvan.github.io/us-two/`).
3. Copy the **API Key** (the short one, not the long "Read Access Token") into `.env` as `TMDB_API_KEY=...`
   and into the GitHub secret with the same name. Run `python scripts/make_config.py`.

> This key can't be locked to your website like Google's. The worst anyone could do with it is use your free TMDB
> allowance; there's no card, so it can never cost money. If it's ever misused, make a new key on the same page.

TMDB asks apps to credit them, so there's a small line about it at the bottom of Settings.

## 5. Install it on your phones

You both have Android phones. Open that link in Chrome on each phone, sign in, then:

- **Android (Chrome):** ⋮ menu → **Install app** (or *Add to Home screen*)

The first time you sign in, you choose your name and colour.

## 6. Reminders (notifications before your plans)

Each event in the calendar has **🔔 Remind us**: on by default, 1 day before, at 9:00. You can pick on the day, 2 days, a week, a custom number of days, or untick it so nobody gets one. Your anniversary always reminds you the day before. Both of you get every reminder.

How it works (already set up, free):
- The Supabase function **daily-reminders** (Edge Functions) runs every hour (Database → Cron job `us-two-reminders`) and sends at 9:00 Slovenian time, once a day.
- It needs one secret: **Edge Functions → Secrets → `VAPID_PRIVATE_KEY`** (the value from your `.env`). Never put it on GitHub. The matching public key is in `js/push.js` and is meant to be public.
- If you ever change the function code, paste `supabase/functions/daily-reminders/index.ts` into Edge Functions → daily-reminders → Code and deploy. Keep "Verify JWT" off in its settings (the schedule has no login).

On **each phone**: open the installed app → **Us → Settings → 🔔 Reminders → Turn on reminders** → Allow. Tap **Send a test** to check it works.

---

## Changing things later

Edit the files, then in the `us-two` folder:

```
git add .
git commit -m "What I changed"
git push
```

GitHub publishes it again by itself. The phones get the new version the next time the app opens online.
If a key changes, update it in `.env` **and** in the GitHub secret.

## Make a backup

Open a terminal in this folder and run `python scripts/backup.py`. Type your app email and password when it asks.
It saves everything you typed in and all photos into a new folder in `backups/`, which is never uploaded to GitHub.
It only reads, so it can't change anything in the app. Now and then, copy the newest folder to a USB stick or another drive too.

## Good to know

- **Photos** are shrunk before upload (to about 0.3–0.5 MB each), so the free 1 GB holds roughly 2,000–3,000 photos.
  One memory can hold as many photos as you like: on a phone, select many at once in the photo picker;
  on a computer, use **📁 Whole folder** or drag a folder onto the memory. Keep the app open until the upload finishes.
- **Sleeping project:** Supabase pauses free projects after 7 days with no use at all. If the app ever stops loading, open supabase.com and click **Restore project**. Nothing is lost.
- **The map** uses Google Maps when `GOOGLE_MAPS_API_KEY` is set. Without it, it uses Esri map tiles and OpenStreetMap search. Country shapes come from Natural Earth.
- **Chores** is a placeholder page for when you live together.
