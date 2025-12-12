const mysql = require("mysql2/promise");

const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "museum_site",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

const toJson = (value, fallback) => {
  try {
    return JSON.parse(value);
  } catch (e) {
    return fallback;
  }
};

function buildTranslationMap(rows) {
  const map = new Map();
  rows.forEach((row) => {
    const key = `${row.entity_type}:${row.entity_id}:${row.field}:${row.lang}`;
    map.set(key, row.value);
  });
  return map;
}

function pickTranslation(map, entity_type, entity_id, field, lang, fallback) {
  const key = `${entity_type}:${entity_id}:${field}:${lang}`;
  return map.get(key) || fallback;
}

async function loadAll(lang = "en", includeTranslations = false) {
  const [[museumInfo]] = await pool.query("SELECT * FROM museum_info LIMIT 1");
  const [[visitorInfoRow]] = await pool.query("SELECT * FROM visitor_info LIMIT 1");
  const [staffRows] = await pool.query("SELECT * FROM staff ORDER BY name");
  const [translationRows] = await pool.query("SELECT * FROM translations");
  const tMap = buildTranslationMap(translationRows);

  const museumFallbackUk = {
    name: "Сучасний музей міста",
    tagline: "Живий музей сучасного мистецтва та дизайну.",
    summary:
      "Сучасний міський музей демонструє сміливі роботи, поєднує митців із спільнотою та веде облік виставок, колекцій і людей, що за них відповідають.",
    mission: "Ми підтримуємо митців, які експериментують з матеріалами, технологіями та оповідями, щоб відвідувачі по-новому бачили сучасність.",
    history:
      "Заснований у 1987 році як невелика арт-простір, музей виріс у триповерховий кампус для експериментальної практики."
  };

  const staff = staffRows.map((row) => ({
    id: row.id.toString(),
    dbId: row.id,
    name: pickTranslation(tMap, "staff", row.id, "name", lang, row.name),
    nameRaw: row.name,
    nameUk: pickTranslation(tMap, "staff", row.id, "name", "uk", row.name),
    role: pickTranslation(tMap, "staff", row.id, "role", lang, row.role),
    discipline: pickTranslation(tMap, "staff", row.id, "discipline", lang, row.discipline),
    bio: pickTranslation(tMap, "staff", row.id, "bio", lang, row.bio),
    email: row.email,
    photo: row.photo
  }));

  const visitorInfo = visitorInfoRow
    ? {
        hours: toJson(visitorInfoRow.hours_json, []),
        tickets: toJson(visitorInfoRow.tickets_json, []),
        access: visitorInfoRow.access,
        transport: visitorInfoRow.transport,
        mapLink: visitorInfoRow.map_link
      }
    : { hours: [], tickets: [], access: "", transport: "", mapLink: "" };

  const museum = museumInfo
    ? {
        ...museumInfo,
        contactEmail:
          process.env.MUSEUM_CONTACT_EMAIL ||
          museumInfo.contact_email ||
          museumInfo.contactEmail ||
          "modern.city.museum@gmail.com",
        contact_email:
          process.env.MUSEUM_CONTACT_EMAIL ||
          museumInfo.contact_email ||
          museumInfo.contactEmail ||
          "modern.city.museum@gmail.com",
        name: pickTranslation(
          tMap,
          "museum_info",
          museumInfo.id || "main",
          "name",
          lang,
          lang === "uk" ? museumFallbackUk.name : museumInfo.name
        ),
        tagline: pickTranslation(
          tMap,
          "museum_info",
          museumInfo.id || "main",
          "tagline",
          lang,
          lang === "uk" ? museumFallbackUk.tagline : museumInfo.tagline
        ),
        summary: pickTranslation(
          tMap,
          "museum_info",
          museumInfo.id || "main",
          "summary",
          lang,
          lang === "uk" ? museumFallbackUk.summary : museumInfo.summary
        ),
        mission: pickTranslation(
          tMap,
          "museum_info",
          museumInfo.id || "main",
          "mission",
          lang,
          lang === "uk" ? museumFallbackUk.mission : museumInfo.mission
        ),
        history: (() => {
          const raw = pickTranslation(
            tMap,
            "museum_info",
            museumInfo.id || "main",
            "history",
            lang,
            lang === "uk" ? museumFallbackUk.history : museumInfo.history
          );
          if (!raw) return [];
          if (Array.isArray(raw)) return raw;
          if (typeof raw === "string") return raw.split(/\n+/).filter(Boolean);
          return [];
        })()
      }
    : {};

  return {
    museumInfo: museum,
    visitorInfo,
    staff,
    translations: includeTranslations ? translationRows : undefined
  };
}

async function addTranslation({ entity_type, entity_id, field, lang, value }) {
  await pool.query(
    "INSERT INTO translations (entity_type, entity_id, field, lang, value) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)",
    [entity_type, entity_id, field, lang, value]
  );
}

async function addStaff({ name, role, discipline, bio, email, photo }) {
  const [result] = await pool.query(
    "INSERT INTO staff (name, role, discipline, bio, email, photo) VALUES (?, ?, ?, ?, ?, ?)",
    [name, role, discipline, bio, email, photo]
  );
  return result.insertId;
}

async function updateStaff({ id, name, role, discipline, bio, email, photo }) {
  await pool.query(
    "UPDATE staff SET name=?, role=?, discipline=?, bio=?, email=?, photo=? WHERE id=?",
    [name, role, discipline, bio, email, photo, id]
  );
}

async function deleteStaff(id) {
  await pool.query("DELETE FROM staff WHERE id=?", [id]);
}

async function getEvents(lang = "en", limit) {
  const [rows] = await pool.query(
    `SELECT * FROM events ORDER BY start_date DESC ${limit ? "LIMIT ?" : ""}`,
    limit ? [limit] : []
  );
  const [translations] = await pool.query("SELECT * FROM translations WHERE entity_type='events'");
  const tMap = buildTranslationMap(translations);
  return rows.map((row) => ({
    ...row,
    slug: row.slug || row.id.toString(),
    start_date: row.start_date ? row.start_date.toISOString().slice(0, 10) : null,
    end_date: row.end_date ? row.end_date.toISOString().slice(0, 10) : null,
    title: pickTranslation(tMap, "events", row.slug || row.id, "title", lang, row.title),
    description: pickTranslation(tMap, "events", row.slug || row.id, "description", lang, row.description),
    content: pickTranslation(tMap, "events", row.slug || row.id, "content", lang, row.content)
  }));
}

async function getEventBySlug(slug, lang = "en") {
  const [rows] = await pool.query("SELECT * FROM events WHERE slug = ? LIMIT 1", [slug]);
  if (!rows.length) return null;
  const row = rows[0];
  const [translations] = await pool.query(
    "SELECT * FROM translations WHERE entity_type='events' AND entity_id = ?",
    [slug]
  );
  const tMap = buildTranslationMap(translations);
  return {
    ...row,
    start_date: row.start_date ? row.start_date.toISOString().slice(0, 10) : null,
    end_date: row.end_date ? row.end_date.toISOString().slice(0, 10) : null,
    title: pickTranslation(tMap, "events", row.slug || row.id, "title", lang, row.title),
    description: pickTranslation(tMap, "events", row.slug || row.id, "description", lang, row.description),
    content: pickTranslation(tMap, "events", row.slug || row.id, "content", lang, row.content)
  };
}

async function addEvent(event) {
  const { slug, title, description, content, start_date, end_date, author, image } = event;
  await pool.query(
    "INSERT INTO events (slug, title, description, content, start_date, end_date, author, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [slug, title, description, content, start_date || null, end_date || null, author, image]
  );
}

async function updateEvent(slug, event) {
  const { title, description, content, start_date, end_date, author, image } = event;
  await pool.query(
    "UPDATE events SET title=?, description=?, content=?, start_date=?, end_date=?, author=?, image=? WHERE slug=?",
    [title, description, content, start_date || null, end_date || null, author, image, slug]
  );
}

async function deleteEvent(slug) {
  await pool.query("DELETE FROM events WHERE slug=?", [slug]);
}

async function getGuides(lang = "en") {
  const [rows] = await pool.query("SELECT * FROM tour_guides");
  const [translations] = await pool.query(
    "SELECT * FROM translations WHERE entity_type='tour_guides'"
  );
  const tMap = buildTranslationMap(translations);
  return rows.map((row) => ({
    id: row.id,
    name: pickTranslation(tMap, "tour_guides", row.id, "name", lang, row.name),
    name_raw: row.name,
    languages: (row.languages || "").split(",").map((s) => s.trim()).filter(Boolean),
    focus: pickTranslation(tMap, "tour_guides", row.id, "focus", lang, row.focus),
    focus_raw: row.focus,
    availability: toJson(row.availability_json, { days: [], slots: [], photo: "" })
  }));
}

async function addGuide({ name, languages, focus, availability, photo }) {
  const availabilityJson = JSON.stringify({ ...(availability || { days: [], slots: [] }), photo });
  const [res] = await pool.query(
    "INSERT INTO tour_guides (name, languages, focus, availability_json) VALUES (?, ?, ?, ?)",
    [name, languages, focus, availabilityJson]
  );
  return res.insertId;
}

async function deleteGuide(id) {
  await pool.query("DELETE FROM tour_guides WHERE id=?", [id]);
}

async function updateGuide(id, { name, languages, focus, availability, photo }) {
  const availabilityJson = JSON.stringify({ ...(availability || { days: [], slots: [] }), photo });
  await pool.query(
    "UPDATE tour_guides SET name=?, languages=?, focus=?, availability_json=? WHERE id=?",
    [name, languages, focus, availabilityJson, id]
  );
}

async function getUserByCredentials(username, password) {
  if (!username || !password) return null;
  const [rows] = await pool.query(
    "SELECT id, username, password, role, name, email FROM users WHERE username = ? LIMIT 1",
    [username]
  );
  if (!rows.length) return null;
  const row = rows[0];
  if (row.password !== password) return null;
  return {
    id: row.id,
    username: row.username,
    role: row.role || "user",
    name: row.name || row.username,
    email: row.email
  };
}

async function addBooking({ guide_id, date, time, name, email, notes }) {
  await pool.query(
    "INSERT INTO tour_bookings (guide_id, date, time, name, email, notes) VALUES (?, ?, ?, ?, ?, ?)",
    [guide_id, date, time, name, email, notes]
  );
}

async function getBookingsForGuide(guide_id, startDate, endDate) {
  const [rows] = await pool.query(
    "SELECT guide_id, DATE_FORMAT(date, '%Y-%m-%d') AS date, time FROM tour_bookings WHERE guide_id=? AND date BETWEEN ? AND ?",
    [guide_id, startDate, endDate]
  );
  return rows.map((row) => ({
    guide_id: row.guide_id,
    date: row.date,
    time: row.time ? row.time.toString().slice(0, 5) : ""
  }));
}

async function getAllBookings(limit = 50) {
  const [rows] = await pool.query(
    `SELECT b.*, g.name AS guide_name
     FROM tour_bookings b
     LEFT JOIN tour_guides g ON g.id = b.guide_id
     ORDER BY b.date DESC, b.time DESC
     LIMIT ?`,
    [limit]
  );
  return rows.map((row) => ({
    id: row.id,
    guide_id: row.guide_id,
    guide_name: row.guide_name,
    date: row.date ? row.date.toISOString().slice(0, 10) : "",
    time: row.time,
    name: row.name,
    email: row.email,
    notes: row.notes
  }));
}

async function getBookingsByEmail(email, lang = "en") {
  if (!email) return [];
  const [rows] = await pool.query(
    `SELECT b.*,
            COALESCE(t.value, g.name) AS guide_name
     FROM tour_bookings b
     LEFT JOIN tour_guides g ON g.id = b.guide_id
     LEFT JOIN translations t
       ON t.entity_type = 'tour_guides'
       AND t.entity_id = CAST(b.guide_id AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_general_ci
       AND t.field = 'name'
       AND t.lang = ?
     WHERE b.email = ?
     ORDER BY b.date DESC, b.time DESC`,
    [lang, email]
  );
  return rows.map((row) => ({
    id: row.id,
    guide_id: row.guide_id,
    guide_name: row.guide_name,
    date: row.date ? row.date.toISOString().slice(0, 10) : "",
    time: row.time,
    name: row.name,
    email: row.email,
    notes: row.notes
  }));
}

async function addFavorite(user_id, event_slug) {
  await pool.query(
    "INSERT IGNORE INTO user_favorites (user_id, event_slug) VALUES (?, ?)",
    [user_id, event_slug]
  );
}

async function removeFavorite(user_id, event_slug) {
  await pool.query("DELETE FROM user_favorites WHERE user_id = ? AND event_slug = ?", [user_id, event_slug]);
}

async function getFavoriteSlugs(user_id) {
  if (!user_id) return [];
  const [rows] = await pool.query("SELECT event_slug FROM user_favorites WHERE user_id = ?", [user_id]);
  return rows.map((row) => row.event_slug);
}

async function getFavoriteEvents(user_id, lang = "en") {
  const slugs = await getFavoriteSlugs(user_id);
  if (!slugs.length) return [];
  const [eventRows] = await pool.query(
    `SELECT * FROM events WHERE slug IN (${slugs.map(() => "?").join(",")})`,
    slugs
  );
  const [translations] = await pool.query(
    `SELECT * FROM translations WHERE entity_type='events' AND entity_id IN (${slugs.map(() => "?").join(",")})`,
    slugs
  );
  const tMap = buildTranslationMap(translations);
  return eventRows
    .map((row) => ({
      ...row,
      slug: row.slug || row.id.toString(),
      start_date: row.start_date ? row.start_date.toISOString().slice(0, 10) : null,
      end_date: row.end_date ? row.end_date.toISOString().slice(0, 10) : null,
      title: pickTranslation(tMap, "events", row.slug || row.id, "title", lang, row.title),
      description: pickTranslation(tMap, "events", row.slug || row.id, "description", lang, row.description),
      content: pickTranslation(tMap, "events", row.slug || row.id, "content", lang, row.content)
    }))
    .sort((a, b) => (a.start_date || "").localeCompare(b.start_date || ""));
}

async function deleteBooking(id) {
  await pool.query("DELETE FROM tour_bookings WHERE id = ?", [id]);
}

module.exports = {
  loadAll,
  addStaff,
  updateStaff,
  deleteStaff,
  addTranslation,
  getEvents,
  getEventBySlug,
  addEvent,
  updateEvent,
  deleteEvent,
  getGuides,
  addGuide,
  updateGuide,
  deleteGuide,
  getUserByCredentials,
  addBooking,
  getBookingsForGuide,
  getAllBookings,
  getBookingsByEmail,
  addFavorite,
  removeFavorite,
  getFavoriteSlugs,
  getFavoriteEvents,
  deleteBooking,
  pool
};
