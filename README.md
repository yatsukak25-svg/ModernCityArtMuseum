## City Modern Art Museum Website

A bilingual (EN/UK) museum site for events, tours, staff/authors, and visitor info. Conference features were removed; everything is museum-focused and MySQL-backed.

### Quick start
- Install: `npm install`
- Run:
  ```
  DB_USER=museum_app DB_PASSWORD=strongpassword DB_NAME=museum_site npm run dev
  ```
- Assets: place images in `img/` (e.g., `/img/events/photo.jpg`, `/img/staff/avatar.jpg`).
- Views: `gallery/` and `gallery/partials/`.
- Language: switch via nav (`/lang/{en|uk}` cookie).

### Email (tours + contact form)
- Configure SMTP (example for Gmail app password):
  ```
  SMTP_HOST=smtp.gmail.com
  SMTP_PORT=465
  SMTP_SECURE=true
  SMTP_USER=modern.city.museum@gmail.com
  SMTP_PASS=YOUR_APP_PASSWORD
  SMTP_FROM="Modern City Museum <modern.city.museum@gmail.com>"
  ```
- Without SMTP, bookings/messages are saved but emails won’t send.

### Translation / auto-fill
- Optional: set `TRANSLATE_API_URL` (LibreTranslate-compatible) and optional `TRANSLATE_API_KEY`. If Ukrainian fields are blank on create, they auto-fill from English; otherwise English is reused.

### Data model (MySQL)
- `museum_info`: name, tagline, mission, history, address, address_uk, phone, contact_email, hero_image
- `visitor_info`: hours_json, tickets_json, access, transport, map_link
- `staff`: artists/authors/curators (name, role, discipline, bio, email, photo)
- `tour_guides`: guide profiles (name, languages, focus, availability_json with days/slots/photo)
- `tour_bookings`: requested tours (guide, date, time, visitor info)
- `events`: museum events with slugs, dates, author, images, content
- `translations`: per-entity, per-field, per-lang values
- `users`: app logins (username/password/name/email/role) used for dashboard context
- `user_favorites`: user-to-event favorites (unique per user/event)

### Seed & schema
- Latest dumps in `db/`:
  - `schema.sql` — structure
  - `seed.sql` — data
  - `dump.sql` — full schema + data
- Recreate DB:
  ```
  mysql -u root -p -e "CREATE DATABASE museum_site";
  mysql -u root -p museum_site < db/schema.sql
  mysql -u root -p museum_site < db/seed.sql   # or db/dump.sql
  ```
  Windows (PowerShell, if mysql is on PATH):
  ```
  mysql -u root -p -e "CREATE DATABASE museum_site"
  mysql -u root -p museum_site < db/schema.sql
  mysql -u root -p museum_site < db/seed.sql   # or db/dump.sql
  ```
- Optional app user:
  ```
  CREATE USER 'museum_app'@'localhost' IDENTIFIED BY 'strongpassword';
  GRANT ALL ON museum_site.* TO 'museum_app'@'localhost';
  FLUSH PRIVILEGES;
  ```

### Admin & roles
- Demo users: `admin` / `admin123` (full, email modern.city.museum@gmail.com), `visitor` / `visitor123` (read-only, email bozhenayatsuk@gmail.com). Logins are DB-backed.
- Admin panel: manage events, staff/authors, guides, bookings, translations, and image uploads.

### Pages
- Home: hero + events highlights; tours CTA.
- Events: grouped current/upcoming/past; detail pages.
- About: history, mission, staff/authors (clickable), guides.
- Tours: bookable calendar (2h slots), guide availability, DB-backed bookings, email confirmations if SMTP is set.
- Visit: hours, tickets, bilingual address, accessibility, transport, map link.
- Contact: localized info + working email form (uses SMTP).
- Favorites: logged-in users can add/remove events as favorites (buttons on list/detail); favorites surface in the dashboard.

### Notes
- Fallback Ukrainian content exists; best results come from filling translations via admin or `translations` table.
- Images served from `/img/...`; admin uploads land in `img/` with timestamped filenames.
