# Putting Bus Radio live on Hostinger (file upload)

Five parts, in this order: database, upload, settings, tables and accounts, cron. About 30 minutes.

You need: the upload zip (`busradio-upload.zip`), hPanel open on the client's account, and this
project on your computer (for part 4).

---

## 1. Make the database

1. hPanel → **Websites** → the site → **Databases** → **MySQL Databases**.
2. Create a database:
   - Database name: `busradio` (Hostinger adds a prefix, e.g. `u123456789_busradio`)
   - Username: `busradio` (becomes e.g. `u123456789_busradio`)
   - Password: **letters and numbers only**, 20 or more (symbols break the connection address)
3. Write down the full database name, the full username and the password.

## 2. Upload the app

1. hPanel → **Websites** → **Add website** → **Node.js Apps** (the "Deploy Your Web App" screen).
2. Click **Upload your files** → **Continue**, and choose `busradio-upload.zip`.
3. Build settings (Hostinger usually fills these in; check each):
   - Framework: **Next.js**
   - Node version: **22.x** (20.x also works; nothing older)
   - Root directory: `./`
   - Build command: `npm run build`
   - Start command: `npm start`
   - Package manager: **npm**
4. Don't deploy yet: add the settings below first (same screen, **Environment variables**).

## 3. Settings (environment variables)

Add these six. Names exactly as written.

| Name | Value |
|---|---|
| `DATABASE_URL` | `mysql://USERNAME:PASSWORD@localhost:3306/DATABASE` using the three values from part 1 |
| `AUTH_SECRET` | 44 random characters, made with the command below |
| `APP_URL` | the site's address, e.g. `https://shrijaibalaji.com` (no slash at the end) |
| `UPLOAD_DIR` | `/home/u123456789/busradio-uploads` (your own `u…` number; see below) |
| `CRON_SECRET` | another 44 random characters, made with the command below |
| `NODE_ENV` | `production` |

- **Random values:** run this on your computer twice, once for `AUTH_SECRET` and once for `CRON_SECRET`:

  ```powershell
  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  ```

- **Your `u…` number:** hPanel → **Files** → **File Manager** shows the home folder at the top,
  e.g. `/home/u123456789/`. The upload folder is created by the app on first use; keep it outside the
  app's own folder so a redeploy never deletes bus photos or payment screenshots.
- If the app can't reach the database with `localhost`, use the host shown on the MySQL Databases
  page instead.

Now click **Deploy**. The first build takes a few minutes. The site opens, but nobody can sign in
until part 4 is done.

## 4. Make the tables and the four starting accounts

This runs from your computer against the live database.

1. hPanel → **Databases** → **Remote MySQL** → add **your computer's IP address** (Google "what is
   my ip"), choose the database from part 1, save. Note the **host** shown there (e.g.
   `srv1234.hstgr.io` or an IP address).
2. In PowerShell, in the `busradio` folder, point the commands at the live database (this lasts only
   for this PowerShell window):

   ```powershell
   $env:DATABASE_URL = "mysql://USERNAME:PASSWORD@REMOTE_HOST:3306/DATABASE"
   ```

3. Make the tables:

   ```powershell
   npm run db:migrate
   ```

4. Make the four starting accounts (admin, conductor, agent, customer):

   ```powershell
   npm run seed:starter
   ```

   It prints each login and a new password **once**. Copy them somewhere safe right away.
   Defaults (change any with a flag, e.g. `npm run seed:starter -- --admin-email owner@example.com`):

   | Account | Signs in with |
   |---|---|
   | Admin | `admin@shrijaibalaji.com` |
   | Conductor | `9000000001` |
   | Agent (Chennai, approved) | `agent@shrijaibalaji.com` |
   | Customer | `user@shrijaibalaji.com` |

5. Close the PowerShell window (so the live address is forgotten), and in hPanel remove your IP from
   **Remote MySQL** again.

**Never run `npm run seed:demo` against the live database**: it makes demo accounts whose password
is public on GitHub.

## 5. The 5-minute cleanup job (cron)

Unpaid seat holds are let go by a job that runs every 5 minutes.

hPanel → **Advanced** → **Cron Jobs** → **Custom**:

- Command (your `CRON_SECRET` and your address):

  ```
  curl -s -H "x-cron-key: YOUR_CRON_SECRET" https://YOUR-DOMAIN/api/cron/sweep
  ```

- Every 5 minutes (`*/5 * * * *`).

---

## Check it works

1. Open the site: the radio page with the Shri Jai Balaji bus.
2. `/login` as the admin. Change the password: profile menu → password.
3. Admin → **Buses**: add a bus, then **Routes**, then **Schedules** to put the bus on a route.
4. Sign in as the customer, find that bus and **hold a seat**. If holding a seat shows an error,
   send it over: it is the one place the live database may behave differently from the test one.

## Updating later

Make a new zip the same way, then in hPanel open the app → **Deployments** → upload it again.
Settings, database and uploaded files all stay. If the update added tables, run part 4's
`npm run db:migrate` again (the accounts step is not needed again).

## Radio and booking on two addresses

`busradio.shrijaibalaji.com` shows the radio; `shrijaibalaji.com` opens straight on booking. Same app,
same zip: it decides by the address (lib/site-routing.ts).

1. hPanel → Domains → **Subdomains**: create `busradio` under `shrijaibalaji.com`.
2. Attach the subdomain to the Node.js app (the app's **Domains** settings). If hPanel only allows one
   domain per app, create a second Node.js app on `busradio.shrijaibalaji.com` from the same zip,
   with the same environment variables.
3. Environment variables (on the app, or on both apps):
   - `APP_URL` = `https://shrijaibalaji.com`
   - `RADIO_URL` = `https://busradio.shrijaibalaji.com` (new)
4. Redeploy. Check:
   - `https://busradio.shrijaibalaji.com`: the radio; **Book ticket** lands on `shrijaibalaji.com/book`
   - `https://shrijaibalaji.com`: the booking home; **Back to the radio** goes to the subdomain

Leave `RADIO_URL` empty to put everything back on one address.
