# Salon Booking

A hair salon website with a real appointment system. Clients pick a service, stylist, date, and time, and the request is saved on your server. Full time slots are blocked automatically, and you confirm or cancel bookings from an admin page.

## Features

- Bilingual page (Amharic and English) with services, prices, stylists, gallery, reviews, FAQ, and live open/closed status
- Four-step booking form with a live summary and phone validation
- Bookings saved in SQLite, with a reference code for each request
- Time slots fill up automatically (set the limit with `CAPACITY_PER_SLOT`)
- Admin page to see the day's bookings, then confirm, cancel, or reopen them
- Optional WhatsApp button after booking, which can be turned off in the page settings

## Project structure

```
salon-app/
  server.js          Express server: API, validation, rate limiting
  db.js              SQLite schema and queries
  public/index.html  The salon website and booking form
  public/admin.html  Admin page for bookings
  .env.example       Settings template
  package.json
  .prettierrc
  README.md
```

## Requirements

- Node.js 20 or newer

## Setup and run

1. Install the packages:
    ```
    npm install
    ```
2. Create your settings file:
    - Windows: `copy .env.example .env`
    - Mac or Linux: `cp .env.example .env`
3. Open `.env` and set `ADMIN_TOKEN` to a long random text. Keep it secret.
4. Start the server:
    ```
    npm run start:env
    ```
    (Or `npm start`, which uses the default settings.)
5. Open:
    - Website: http://localhost:3000
    - Admin: http://localhost:3000/admin.html

## Using the admin page

1. Open `/admin.html` and enter your `ADMIN_TOKEN`, then press **Open**.
2. Choose a day. You will see every booking for that day, with the client's name, phone, service, and time.
3. Press **Confirm** after you call the client, or **Cancel** to free the slot.

Keep the admin page private. Do not share the token.

## Settings

| Setting             | Meaning                                            |
| ------------------- | -------------------------------------------------- |
| `PORT`              | Port the server listens on (default 3000)          |
| `DB_PATH`           | Where the SQLite database is stored                |
| `ADMIN_TOKEN`       | Password for the admin page. Required to use admin |
| `CAPACITY_PER_SLOT` | How many bookings one time slot can take per day   |

## Changing services, prices, and text

- **Services, prices, stylists, hours, and text:** edit the `CONFIG` and `TRANSLATIONS` sections at the top of the script in `public/index.html`.
- **Service and time IDs:** if you add or rename a service, also update `serviceIds` in `server.js`. The server only accepts IDs listed there. Time slots are `morning`, `afternoon`, and `evening`.
- **Contact buttons:** the `show` section in `CONFIG` turns WhatsApp, call, Telegram, and Instagram on or off.

## Backup

The whole database is one file: `data/salon.sqlite`. Copy it regularly to keep your bookings safe.

## Deploy

The server must keep running, so GitHub Pages and Netlify Drop will not work for this project. Use a service that runs Node.js:

**Render or Railway**

1. Put the project on GitHub (without `node_modules`, `data`, or `.env`).
2. Create a new Web Service from the repository.
3. Build command: `npm install`. Start command: `npm start`.
4. Add `ADMIN_TOKEN` and other settings in the environment variables.
5. Add a persistent disk (or volume) mounted at `/opt/render/project/src/data` (Render) or the matching path on Railway, and set `DB_PATH` to a file inside it. Without a disk, bookings are lost when the service restarts.

**Your own Linux server**
Run `npm install`, set up `.env`, and keep the app running with a process manager such as systemd or pm2. Put it behind nginx with HTTPS.

## Notes

- Prices are shown from the page settings. The server stores the price shown to the client, so update prices in the page before taking bookings.
- Rate limiting allows 10 booking requests per 15 minutes from one address.
- Customers can check a booking status with `/api/appointments/<ref>`. Phone numbers are never shown publicly.
