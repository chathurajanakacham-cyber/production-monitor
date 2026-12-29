# Naturub production monitor

GitHub Pages shows the web page. Supabase keeps the logins and the data.

| File | What it is |
|---|---|
| `index.html` | The app |
| `config.js` | Your Supabase address and publishable key. The only file you edit |
| `backend.js` | Sign-in, saving and live updates |
| `supabase.js` | Supabase's own library, version 2.121.0 |
| `schema.sql` | Database setup. Run once in Supabase |

## Part A: Supabase

1. Sign in at supabase.com and create a new project. Choose a strong database password and keep it safe. Choose a region in Europe, such as Frankfurt.
2. When the project is ready, open **SQL Editor**, start a new query, paste all of `schema.sql` and press **Run**. The result is an empty list for now.
3. Open **Authentication > Sign In / Providers** and switch **off** "Allow new users to sign up". Save.
4. Open **Authentication > Users > Add user > Create new user**. Enter your own email and a password, tick **Auto Confirm User**, and create it. The first login becomes the supervisor.
5. Add the other logins the same way.
6. Open **Table Editor > staff** and set each person's `role`:
   - `supervisor`: everything
   - `operator`: start, stop, hours, attendance and machine settings
   - `viewer`: can look but not change
   - `none`: no access
7. Copy the **Project URL** and the **Publishable key** (it starts with `sb_publishable_`) from the **Connect** window or **Settings > API Keys**.

## Part B: your files

8. Open `config.js` in Notepad, paste the two values between the quotes, and save.

Never put the secret key (`sb_secret_`) or the database password in these files.

## Part C: GitHub

9. Sign in at github.com and press **New repository**. Name it `production-monitor`. Choose **Public** (Private needs a paid GitHub plan for Pages).
10. Press **uploading an existing file**, drag in all the files from this folder (the files, not the folder), and press **Commit changes**.
11. Open **Settings > Pages**. Under "Build and deployment", set Source to **Deploy from a branch**, branch **main**, folder **/ (root)**, and press **Save**.
12. Wait a few minutes. The address appears on the same page: `https://YOUR-NAME.github.io/production-monitor/`

## Part D: check before real use

13. Sign in as supervisor and add one test machine. Press Start.
14. On a phone, sign in as an operator. You should see the machine running. Press Breakdown and watch the first screen change.
15. In the Supabase **Table Editor > docs** you should see the saved rows.

To remove test data, run this in the SQL Editor. It erases ALL records, so only use it before real work starts:

    delete from public.docs;

## Daily running

- **New employee login:** repeat steps 4 and 6.
- **Forgotten password:** delete the login in Authentication > Users, add it again, and set its role again. Production records are not affected.
- **Someone leaves:** delete their login.
- **Backup:** in Table Editor > docs, export the table to CSV every week and keep the file. The free Supabase plan has no automatic backups.
- **Changing the app:** upload the new file to the same GitHub repository with the same name. The site updates in a few minutes. Keep your own `config.js`.

## If something is wrong

| You see | Do this |
|---|---|
| Setup is not finished | `config.js` still has the PASTE text. Do step 8 and upload it again |
| Database is not ready | Run `schema.sql` (step 2) |
| No access yet | Set the person's role in `staff` (step 6), then reload |
| The email or password is wrong | Check the login exists and was auto confirmed |
| Could not reach the server | Check the internet, the Project URL, and that the project is not paused in Supabase |
| 404 on the web address | Wait a few minutes; check that `index.html` is at the top level of the repository |
