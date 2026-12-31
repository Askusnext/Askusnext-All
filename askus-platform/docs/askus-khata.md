# Askus Khata

A khata for shops: who owes what, GST bills, stock, cash, staff, reminders and an online shop. It has a website and a phone app, and is part of the Askus server and database.

| Part | Where |
| --- | --- |
| Server | `backend/askus-api/src/khata`, addresses under `/api/khata` |
| Database | schema `khata`, migrations `1800000000001` to `1800000000009`. People and devices are in the shared schema `identity` |
| Website | `apps/khata-web`, part of the solutions website under `/khata` |
| Phone app | `mobile/khata` (Flutter, not one of the npm workspaces) |
| Tests | `backend/askus-api/test/khata`, `mobile/khata/test`, and the switch in `apps/solutions-web/test/Layouts.test.tsx` |

## 1. How it fits in

```
 askussolutions website (plain files on Cloudflare)
   /          Askus ERP ── Apps > Askus Khata ──┐
   /khata     Askus Khata <─────────────────────┘
                   │                     one server on Railway
 Khata phone app ──┴─ /api/khata ──────> askus-api ──> one Postgres
                      /api/...  <── Askus ERP              identity, khata, tickets, ...
```

- **Two ways in, one account.** Shopkeepers open `/khata` or the app and log in with a code on their mobile, for 30 days. Askus staff press Apps, then Askus Khata, and go on with the login they already have. Admins, Super Admins and Employees see the switch; partners and customers do not.
- **It never works the other way.** A Khata login cannot open a staff page. Its codes, passes and renewal keys are made with keys of their own, so the rest of the server does not accept them. `test/khata/askus-login.spec.ts` checks this.
- **Signing out of the ERP ends Khata too** for someone who came from there. Their name comes from the staff list and cannot be changed in Khata.
- **Neither is slowed or changed by the other.** Khata's own limits, its raw webhook bodies and its cache rules apply only to `/api/khata`.
- **Online only.** The website and app keep no shop data of their own, so there is nothing to bring back in step. The one exception is a bill that is still being made at the counter: it waits on that device until it is saved.
- **Bill photos are read on the customer's own device** with PaddleOCR, the reader of Askus Insurance. No paid reading service is used. Nothing is saved until the shopkeeper has checked it.

### What a shop can do beyond the khata

| Feature | How it works |
| --- | --- |
| Languages | English, Hindi, Marathi, Gujarati, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi and Odia. The daily screens are translated; long explanations and the rarer screens are still English. The shop chooses the language of messages to customers separately |
| Counter | Scan or tap, take cash, UPI or credit, next customer. A bill can be put on hold. The app also takes a barcode scanner that is paired with the phone |
| Tell the customer | After an entry the message is ready in the shop's own WhatsApp or SMS. The shopkeeper presses send, so it costs nothing. Off until the shop turns it on in Settings |
| Printing | 58 mm and 80 mm rolls. In the app straight to a paired Bluetooth printer (Android) or through the phone's print window. On the website through Bluetooth, USB or the browser's print window. Slips are sent as a picture, so every script prints |
| Counting stock | Several people can count together while selling goes on. Finishing corrects the stock by the difference that was found |
| Monthly bills | A sale bill that repeats, made by itself in the early morning or with one tap |
| Business card | Eight designs, as a picture, a PDF or a sheet of ten |
| Deleted entries | Who deleted what, and a way back |
| Bringing things in | Items, and old bills to look up, from an Excel or CSV file of another app. Old bills never touch balances, stock or reports |
| GST return file | An Excel file with the tables of GSTR-1 for one month, and a list of what to check. It is for the accountant. Nothing is filed from here |
| Tally | Two XML files, accounts first and entries second. Import each period once |

**Changing words.** All texts are in `apps/khata-web/lib/lang/words-*.txt`, one row each with ten translations. `npm run words` in `apps/khata-web` checks them and writes the lists of the website and the app. A text that has no row is shown in English. Have someone who speaks the language read them before you advertise it.

**Not proven yet.** A real receipt printer, a real Tally company, and the newest GSTR-1 offline tool. The file follows the published tables, but its heading rows were not compared with that tool.

## 2. Running it on your computer

From `askus-platform`:

```
npm install
docker compose up -d                       # Postgres, port 5440
npm run dev -w @askus/api                  # server, port 4000
npm run dev -w @askus/solutions-web        # ERP, port 3005
npm run dev -w @askus/khata-web            # Khata, port 3006, also shown at http://localhost:3005/khata
```

Before the first start, make two settings files. Git ignores both.

- `backend/askus-api/.env`: a copy of `.env.example`. Set `DATABASE_URL` to port 5440 and `DUMMY_OTP_CODE=123456`. For a first staff login, put one email and one mobile in `SUPER_ADMIN_IDENTIFIER`.
- `apps/solutions-web/.env.local`: a copy of its `.env.example`. Without it the ERP runs on pretend data and never asks the server.

The server makes the Khata tables by itself when it starts, except with `NODE_ENV=production`. There, `npm run migration:run` does it before each release. With `DUMMY_OTP_CODE=123456` every login code is 123456 on your own computer. `node scripts/khata-demo.mjs` in `backend/askus-api` fills a demo shop.

Server tests need a Postgres they may create databases in. Each file makes one of its own, called `askus_khata_<name>_test`:

```
DATABASE_URL=postgres://askus:askus@localhost:5440/askus npx jest test/khata/
```

The app: `flutter run --dart-define=API_URL=http://10.0.2.2:4000/api/khata` (10.0.2.2 is your computer as the Android emulator sees it).

## 3. Building

`npm run build` in `apps/solutions-web` builds both websites. When the ERP is ready, `scripts/add-khata.mjs` builds Khata and puts it into `out/khata`. Cloudflare needs no new project, and requests for plain files are free. Both use `NEXT_PUBLIC_API_BASE_URL`; the build of Khata stops if it is not https, apart from localhost.

- `public/_headers` holds the security headers of `/khata`. The ERP pages are not changed by it.
- Khata uses Next.js 16 and React 19 in its own folder. The other websites keep theirs.
- `apps/khata-web` has no script called `build`, on purpose. Otherwise turbo would build it twice.

## 4. What it costs

Nothing new. It uses the server, database and website that are there already. What can add to the bill:

| Part | Cost |
| --- | --- |
| Server and database | More memory, processor and disk on the same Railway bill as shops are added |
| Login codes by SMS or WhatsApp | Paid per message. At most `KHATA_OTP_HOURLY_LIMIT` in an hour |
| Automatic WhatsApp reminders | Paid per message, and off until a template is set. Reminders sent from the shopkeeper's own phone are free |
| Payment links in a shop | Nothing for Askus. Each shop connects its own Razorpay account and pays the fee there. The UPI QR is free |
| Website, bill reading, barcodes, notifications | Free |
| Play Store and App Store | A registration fee to Google and a yearly one to Apple |

## 5. How data stays right

- Money is whole paise and quantities are whole thousandths. No decimals are ever rounded by accident.
- A posted entry is never edited or erased. A change voids it and writes a new one, and the earlier version stays readable.
- A bill, its khata entry, its stock movement and its cash entry are saved in one transaction: all of them or none.
- Everything created carries an id made by the device. Pressing Save twice, or a retry on a bad network, never makes two.
- Totals, prices, GST and coupons are always worked out by the server. What the device shows is a preview.
- A UPI payment counts only when the shopkeeper says it arrived. A plan payment or a payment link counts only when Razorpay says so itself, in a signed message or when our server asks it. If the amount or the customer does not fit, it waits for a person and the khata does not change.

## 6. Security

### Who can do what

| Layer | Protection |
| --- | --- |
| Logging in | A 6-digit code that lasts 5 minutes and 5 tries. Only its keyed fingerprint is stored. A number gets at most 1 code in 30 seconds, 5 in 10 minutes and 10 in a day, and the whole server at most `KHATA_OTP_HOURLY_LIMIT` in an hour, so nobody can run up the message bill |
| Staying logged in | A pass that lasts 15 minutes and a renewal key that changes each time it is used. An old renewal key that turns up again logs that device out. Every device is listed and can be logged out, which works at once |
| Every shop request | The API looks up, for that person and that shop, whether they are still a member, and what they may do. The shop id in the address is never trusted by itself |
| The database | Each request runs as a limited database user that sees only its own shop (Row-Level Security). That user cannot delete khata entries, bills or the activity list, cannot change the activity list, cannot mark a plan as paid, and cannot read login codes or devices. A mistake in the code is stopped here |
| Statement links | A long random address, an end date, and an optional PIN with 10 tries in all |
| Online shop | Buyers send only item ids and quantities. At most 200 orders can wait in one shop |
| A shop's Razorpay keys | Encrypted with `KHATA_DATA_KEY` and tied to that shop, so a copy in another shop's row cannot be opened. The secret is never sent back to a screen. Only the owner can set them |
| Keys for other software | Shown once, and only a fingerprint is stored. A key belongs to one shop, reads, or reads and adds, and never changes, cancels or deletes. At most 120 requests in a minute. The owner can remove it, which works at once |
| Backup file of a shop | Encrypted, and tied to the login that made it. A changed file, or another login, is refused before anything in it is used. It always becomes a new shop |

### Against floods and tricks

- Limits per visitor on every route, stricter on login, links and orders. A whole block of IPv6 addresses counts as one visitor.
- A request that holds far more than any screen sends is refused before it is looked at. Before this was added, one such request kept the server busy for more than 9 seconds. Now it takes 0.05.
- Only fields the API knows are accepted, each with a length or range. Values never become part of a database command.
- Files are checked by their content, not by their name: JPG, PNG, WebP or PDF, 3 MB each, `KHATA_SHOP_FILES_MB` for a shop.
- One slow database question ends after a minute instead of holding up others.

### The website

- Every page carries a list of what it may run and where it may connect (Content Security Policy). A script somebody manages to sneak in does not run, and data cannot be sent to another site. The build writes this list and stops if it cannot.
- It cannot be shown inside another site, asks for the camera only on its own pages, and tells other sites nothing about where a visitor came from.
- The part that reads bill photos may only load its own files.

### The app

- The login is kept in the phone's protected storage, and left out of phone backups.
- App lock: fingerprint, face or the phone's PIN, asked when the app opens and after a minute away. It is off until the shopkeeper turns it on under My account.
- Release builds talk only over https and refuse to start otherwise. Without your signing key a release cannot be installed, so a test build never reaches a shop by mistake.
- Logging out removes opened reports and bills from the phone.

### Settings that were forgotten

The fixed test code works in Khata only while the database is on the same computer and `NODE_ENV` is not `production`, so a forgotten setting cannot switch it on. Without `KHATA_DATA_KEY` a live server refuses to save payment keys or make backups instead of using a weak key, and says so in its log when it starts.

### Tested

`security`, `login`, `limits` and `outside` in `backend/askus-api/test/khata` try to break in on purpose: every route without a login, every shop route as a stranger, every shop route as a helper without permissions (the list of what a helper can reach is fixed in the test, so a new route cannot slip in unnoticed), forged and altered passes, a logged-out device, guesses sent all at once, fake payment messages, wrong files, changed or borrowed backup files, removed keys, huge requests, and direct database commands with a shop's rights.

### Risks that remain

Nobody can promise that a system can never be broken into. These are the known ones:

1. **Whoever has the phone number has the khata.** A stolen SIM or a shopkeeper who tells someone the code lets that person in. The device list and the app lock help. A second step, such as a PIN for new devices, is a possible addition.
2. **The website keeps its login in the browser.** The page rules above are the protection. A harmful browser extension could still read it. Moving the login into a protected cookie needs the website and API under one domain. Worth doing when you have the domain.
3. **Buyers in the online shop are not checked.** Somebody can send fake orders, within the limits. A code to the buyer's phone would stop it, at a cost per order.
4. **Notifications pass through Google's and the browsers' servers.** They carry a short text such as a name and an amount.
5. **A large attack from many networks** can still make the server slow. Putting the API behind Cloudflare's free plan helps; then set `KHATA_PROXIES=2`.
6. **Packages.** One known weakness is left in the server framework (Nest 10), in a feature this API does not use (live event streams, GHSA-36xv-jgw5-4q75). Checked again on 30 December 2026; the website has none. It goes away with the move to a newer version, best done together with askus-api, which has the same one.
7. **Nobody outside has tested it yet.** Before many shops depend on it, have an independent person try to break in. No GST, privacy-law or other compliance is claimed.

## 7. When it goes live

Nothing of this has been done yet.

1. Make a copy of the live database first, and run the migrations on that copy. They add the schema `khata`, the table `identity.push_devices`, two columns to `identity.sessions`, and the database role `khata_shop`, which may read four columns of `identity.users`. They change or remove nothing that is there already. The database user must be allowed to create a role, as Railway's own user is.
2. Set `KHATA_DATA_KEY` on Railway (`openssl rand -base64 48`) and keep a copy in a password manager. It has to stay the same for good.
3. Check that `SOLUTIONS_WEB_URL` is the real https address. Links in messages to customers are made from it.
4. Set `KHATA_SUPPORT_MOBILES`, and the notification keys if you want them. The other settings are in `backend/askus-api/.env.example`.
5. Log in once on a real phone, to see that a code arrives.
6. Build the app with `--dart-define=API_URL=https://<api>/api/khata` and your own signing key.

## 8. Backups and getting back

Before Khata became part of this project, a copy of its local database was restored into an empty server on 28 December 2026: 48 tables, the same number of rows in each, and every customer's balance equal to the sum of their entries.

```
pg_dump "$DATABASE_URL" -Fc --no-owner > khata.dump

# On the new, empty server. The limited user has to be there first, because a copy does not contain users.
psql "$NEW_URL" -c "CREATE ROLE khata_shop NOLOGIN; GRANT khata_shop TO CURRENT_USER"
pg_restore -d "$NEW_URL" --no-owner khata.dump
```

Repeat this test every few months with a live copy. A backup that was never restored is only a hope.

**A shop can also keep its own copy.** Under Reports, Downloads, the owner makes a `.khata` file and can load it back as a new shop. That is for one shop's peace of mind. It does not replace the copies of the whole database above: it has no photos, no team and no activity list, and it can only be opened by this server with the same `KHATA_DATA_KEY`.

| If this happens | Do this |
| --- | --- |
| `KHATA_DATA_KEY` leaked | Change it, and tell shops to enter their Razorpay keys again and make a new backup file. Old files can no longer be loaded |
| A shop's key for other software leaked | The owner removes it under Other software. It stops at once |
| A shopkeeper deleted something they need | If they have a backup file, they load it as a second shop and look it up there |
| Another secret or the database address leaked | Change it on Railway and restart. A new `JWT_SECRET` ends every pass at once. To log out every Khata device: `UPDATE identity.sessions SET revoked_at = now() WHERE app = 'khata' AND revoked_at IS NULL`. Without the part about `app` it logs out everyone at Askus |
| A shopkeeper lost their phone | They log out that device under My account from another phone or the website |
| Someone's account is misused | `UPDATE identity.users SET is_active = false WHERE mobile = '+91…'`. It stops at once, in every Askus app |
| The message bill jumps | Lower `KHATA_OTP_HOURLY_LIMIT` and look in the logs for "hourly limit" |
| A bad release | Go back to the earlier release on Railway. Migrations only add, so the earlier version keeps working |

## 9. Not done yet

- A load test, error alerts and an outside security test.
- Real SMS or WhatsApp codes for Khata, Firebase, Razorpay and the R2 bucket: built and tested with stand-ins, never with real accounts.
- An installable Android or iPhone app, and a test on a real phone.
