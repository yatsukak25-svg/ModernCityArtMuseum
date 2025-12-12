const express = require("express");
const expressHbs = require("express-handlebars");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const fs = require("fs");
const nodemailer = require("nodemailer");

const dataService = require("./dataService");
const { translate } = require("./translations");
const fetch = global.fetch || require("node-fetch");

const app = express();
const viewPath = path.join(__dirname, "gallery");
const faviconPath = path.join(__dirname, "img", "favicon.svg");

app.use("/img", express.static(path.join(__dirname, "img")));
app.use(express.urlencoded({ extended: false }));
app.get("/favicon.ico", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.type("image/svg+xml").sendFile(faviconPath);
});
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

const uploadDir = process.env.IMG_DIR
  ? path.resolve(process.env.IMG_DIR)
  : path.join(__dirname, "img");
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const safeName =
      file.originalname
        .toLowerCase()
        .replace(/[^a-z0-9.]+/g, "-")
        .replace(/(^-|-$)+/g, "") || `image-${Date.now()}`;
    const timestamp = Date.now();
    cb(null, `${timestamp}-${safeName}`);
  }
});

const imageFilter = (req, file, cb) => {
  if (!file.mimetype.startsWith("image/")) {
    return cb(new Error("Only image uploads are allowed"), false);
  }
  cb(null, true);
};

const upload = multer({ storage, fileFilter: imageFilter });


app.engine(
  "hbs",
  expressHbs({
    layoutsDir: viewPath,
    defaultLayout: "index",
    extname: "hbs",
    partialsDir: path.join(viewPath, "partials"),
    helpers: {
      year: () => new Date().getFullYear(),
      eq: (a, b) => a === b,
      gt: (a, b) => Number(a) > Number(b),
      t: function (key, options) {
        const lang = (options && options.data && options.data.root && options.data.root.lang) || "en";
        return translate(key, lang);
      },
      isBlocked: function (blocked, date, slot) {
        if (!blocked || !date || !slot) return false;
        return Boolean(blocked[`${date}-${slot}`]);
      },
      tr: function (entity_type, entity_id, field, lang, options) {
        const lookup = (options && options.data && options.data.root && options.data.root.translationLookup) || {};
        const entityMap = lookup[entity_type] || {};
        const fieldMap = (entityMap[entity_id] || {})[field] || {};
        return fieldMap[lang] || "";
      },
      lowercase: function (str) {
        return (str || "").toString().toLowerCase();
      },
      concat: function () {
        const args = Array.from(arguments).slice(0, -1);
        return args.join("");
      },
      splitLines: function (text) {
        if (!text) return [];
        return text.split(/\n+/).filter(Boolean);
      }
    }
  })
);
app.set("view engine", "hbs");
app.set("views", viewPath);

let siteTitle = process.env.SITE_TITLE || "City Modern Art Museum";

let mailer;
function getMailer() {
  if (mailer) return mailer;
  if (!process.env.SMTP_HOST) return null;
  mailer = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true" || Number(process.env.SMTP_PORT) === 465,
    auth:
      process.env.SMTP_USER && process.env.SMTP_PASS
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined
  });
  return mailer;
}

async function sendTourEmail({ to, name, guide, date, time, notes, museumContactEmail, lang }) {
  const transporter = getMailer();
  if (!transporter) {
    console.warn("Email not sent: SMTP_HOST not configured");
    return;
  }
  const from = process.env.SMTP_FROM || process.env.SMTP_USER || "no-reply@museum.local";
  const isUk = lang === "uk";
  const strings = isUk
    ? {
        subject: `Запит на тур: ${date} о ${time}`,
        hello: `Вітаємо, ${name}!`,
        thanks: "Дякуємо за заявку на екскурсію. Ми отримали ваш запит.",
        guide: "Гід",
        date: "Дата",
        time: "Час (Київ)",
        duration: "Тривалість",
        notes: "Коментар",
        follow: "Ми підтвердимо доступність і надішлемо відповідь найближчим часом.",
        see: "Чекаємо на зустріч у музеї!"
      }
    : {
        subject: `Tour request received: ${date} at ${time}`,
        hello: `Hello ${name},`,
        thanks: "Thank you for booking a guided tour. We received your request.",
        guide: "Guide",
        date: "Date",
        time: "Time (Kyiv)",
        duration: "Duration",
        notes: "Notes",
        follow: "We will confirm availability and follow up shortly.",
        see: "See you soon at the museum!"
      };

  const plain =
    `${strings.hello}\n\n` +
    `${strings.thanks}\n\n` +
    `${strings.guide}: ${guide?.name || (isUk ? "Гід музею" : "Museum guide")}\n` +
    `${strings.date}: ${date}\n` +
    `${strings.time}: ${time}\n` +
    `${strings.duration}: ${TOUR_DURATION_HOURS} ${isUk ? "години" : "hours"}\n` +
    (notes ? `${strings.notes}: ${notes}\n` : "") +
    `\n${strings.follow}\n` +
    (museumContactEmail ? `${isUk ? "Контакт" : "Contact"}: ${museumContactEmail}\n` : "") +
    `\n${strings.see}`;

  const html = `
    <p>${strings.hello}</p>
    <p>${strings.thanks}</p>
    <ul>
      <li><strong>${strings.guide}:</strong> ${guide?.name || (isUk ? "Гід музею" : "Museum guide")}</li>
      <li><strong>${strings.date}:</strong> ${date}</li>
      <li><strong>${strings.time}:</strong> ${time}</li>
      <li><strong>${strings.duration}:</strong> ${TOUR_DURATION_HOURS} ${isUk ? "години" : "hours"}</li>
      ${notes ? `<li><strong>${strings.notes}:</strong> ${notes}</li>` : ""}
    </ul>
    <p>${strings.follow}${museumContactEmail ? ` ${isUk ? "Контакт" : "Contact"}: <a href="mailto:${museumContactEmail}">${museumContactEmail}</a>.` : ""}</p>
    <p>${strings.see}</p>
  `;
  await transporter.sendMail({
    from,
    to,
    subject: strings.subject,
    text: plain,
    html,
    replyTo: from
  });
}

async function sendContactEmail({ fromEmail, name, message, museumEmail, lang }) {
  const transporter = getMailer();
  if (!transporter) {
    throw new Error("Email not sent: SMTP not configured");
  }
  const to = museumEmail || process.env.SMTP_USER;
  const from = process.env.SMTP_FROM || process.env.SMTP_USER || "no-reply@museum.local";
  const isUk = lang === "uk";
  const subject = isUk
    ? `Нове повідомлення із сайту: ${name || "Відвідувач"}`
    : `New message from site: ${name || "Visitor"}`;
  const plain =
    `${isUk ? "Ім'я" : "Name"}: ${name || "—"}\n` +
    `Email: ${fromEmail || "—"}\n\n` +
    `${isUk ? "Повідомлення" : "Message"}:\n${message}\n`;
  const html = `
    <p><strong>${isUk ? "Ім'я" : "Name"}:</strong> ${name || "—"}</p>
    <p><strong>Email:</strong> ${fromEmail || "—"}</p>
    <p><strong>${isUk ? "Повідомлення" : "Message"}:</strong><br>${(message || "").replace(
      /\n/g,
      "<br>"
    )}</p>
  `;
  await transporter.sendMail({
    from,
    to,
    subject,
    text: plain,
    html,
    replyTo: fromEmail || from
  });
}

const sessions = new Map();

function slugify(text) {
  return text
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "") || `item-${Date.now()}`;
}

async function autoTranslate(text, targetLang = "uk", sourceLang = "en") {
  if (!text || !text.trim()) return "";
  const url = process.env.TRANSLATE_API_URL;
  if (!url) return text;
  try {
    const body = {
      q: text,
      source: sourceLang,
      target: targetLang,
      format: "text"
    };
    if (process.env.TRANSLATE_API_KEY) {
      body.api_key = process.env.TRANSLATE_API_KEY;
    }
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!resp.ok) throw new Error(`Translate failed: ${resp.status}`);
    const data = await resp.json();
    if (data && data.translatedText) return data.translatedText;
    if (Array.isArray(data) && data[0] && data[0].translatedText) return data[0].translatedText;
  } catch (err) {
    console.error("Auto-translate failed", err);
  }
  return text;
}

function parseCookies(req) {
  const header = req.headers.cookie;
  if (!header) return {};
  return Object.fromEntries(
    header.split(";").map((pair) => {
      const [key, ...rest] = pair.trim().split("=");
      return [key, decodeURIComponent(rest.join("="))];
    })
  );
}

async function saveTranslations(entity_type, entity_id, payload, fields) {
  const tasks = [];
  for (const field of fields) {
    const base = payload[field];
    const provided = payload[`${field}_uk`];
    if (provided && provided.trim().length) {
      tasks.push(dataService.addTranslation({ entity_type, entity_id, field, lang: "uk", value: provided.trim() }));
    } else if (base && base.trim().length) {
      tasks.push(
        autoTranslate(base, "uk", "en").then((val) =>
          dataService.addTranslation({ entity_type, entity_id, field, lang: "uk", value: val })
        )
      );
    }
  }
  await Promise.all(tasks);
}

function localizeVisitorInfo(visitorInfo, lang) {
  if (!visitorInfo) return visitorInfo;
  const hourMap = {
    "Tuesday–Friday": "Вівторок–Пʼятниця",
    Saturday: "Субота",
    Sunday: "Неділя"
  };
  const ticketMap = {
    "General admission": "Загальний вхід",
    "Students & seniors": "Студенти та пенсіонери",
    "Children under 12": "Діти до 12 років"
  };
  const priceMapUk = {
    Free: "Безкоштовно",
    "$18": "700 грн",
    "$12": "470 грн"
  };
  const defaultAccessUk =
    "Вхід, ліфти та вбиральні музею повністю доступні. Безкоштовні інвалідні візки та друковані матеріали великим шрифтом доступні на стійці привітання.";
  const defaultAccessEn =
    "The museum entrance, elevators, and restrooms are fully accessible. Complimentary wheelchairs and large-print guides are available at the welcome desk.";
  const defaultTransportEn =
    "Bus routes stop along Soborna St; 5-minute walk from central square. Limited street parking nearby; use public parking lots within 10 minutes on foot.";
  const defaultTransportUk =
    "Автобусні маршрути зупиняються на Соборній; 5 хвилин пішки від центральної площі. Обмежене паркування на вулиці; скористайтеся громадськими паркінгами за 10 хвилин пішки.";

  const defaultMap =
    "https://www.google.com/maps/search/?api=1&query=" +
    encodeURIComponent("Soborna St, 11, Rivne");

  if (lang === "uk") {
    return {
      ...visitorInfo,
      mapLink: visitorInfo.mapLink || defaultMap,
      address: visitorInfo.address_uk || visitorInfo.address || "Соборна, 11, Рівне",
      hours: (visitorInfo.hours || []).map((h) => ({
        ...h,
        days: hourMap[h.days] || h.days
      })),
      tickets: (visitorInfo.tickets || []).map((t) => ({
        ...t,
        type: ticketMap[t.type] || t.type,
        price: priceMapUk[t.price] || t.price
      })),
      access:
        visitorInfo.access && visitorInfo.access === defaultAccessEn
          ? defaultAccessUk
          : visitorInfo.access || defaultAccessUk,
      transport:
        visitorInfo.transport && visitorInfo.transport === defaultTransportEn
          ? defaultTransportUk
          : visitorInfo.transport || defaultTransportUk
    };
  }

  return {
    ...visitorInfo,
    mapLink: visitorInfo.mapLink || defaultMap,
    address: visitorInfo.address || "Soborna St, 11, Rivne",
    access:
      visitorInfo.access && visitorInfo.access === defaultAccessUk
        ? defaultAccessEn
        : visitorInfo.access || defaultAccessEn,
    transport:
      visitorInfo.transport && visitorInfo.transport === defaultTransportUk
        ? defaultTransportEn
        : visitorInfo.transport || defaultTransportEn
  };
}

app.use((req, res, next) => {
  const cookies = parseCookies(req);
  const token = cookies.session;
  if (token && sessions.has(token)) {
    req.user = sessions.get(token);
  }
  const lang = req.query.lang || cookies.lang || "en";
  if (req.query.lang) {
    res.cookie("lang", lang, { httpOnly: false, sameSite: "lax" });
  }
  req.lang = lang;
  res.locals.auth = req.user;
  res.locals.siteTitle = siteTitle;
  res.locals.lang = lang;
  res.locals.t = (key) => translate(key, lang);
  next();
});

app.get("/lang/:code", (req, res) => {
  const lang = req.params.code === "uk" ? "uk" : "en";
  res.cookie("lang", lang, { httpOnly: false, sameSite: "lax" });
  res.redirect(req.get("referer") || "/");
});

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.redirect("/login");
  }
  next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return res.redirect("/login");
    if (req.user.role !== role) {
      return res.status(403).render("unauthorized.hbs", {
        layout: "index"
      });
    }
    next();
  };
}

app.get("/", async (req, res) => {
  try {
    const data = await dataService.loadAll(req.lang);
    siteTitle = data.museumInfo.name || siteTitle;
    res.locals.siteTitle = siteTitle;
    const events = await dataService.getEvents(req.lang, 6);
    const seen = new Set();
    const eventHighlights = [];
    for (const ev of events) {
      const key = ev.slug || ev.title;
      if (seen.has(key)) continue;
      seen.add(key);
      eventHighlights.push(ev);
      if (eventHighlights.length >= 3) break;
    }
    const visitorInfo = localizeVisitorInfo(data.visitorInfo, req.lang);
    const heroImage =
      "/img/home.jpeg" ||
      data.museumInfo.hero_image ||
      data.museumInfo.heroImage ||
      (eventHighlights[0] && eventHighlights[0].image) ||
      "/img/header.jpg";
    res.render("home.hbs", {
      layout: "index",
      heroImage,
      intro: data.museumInfo.tagline || data.museumInfo.summary,
      visitorInfo,
      museumInfo: data.museumInfo,
      events: eventHighlights
    });
  } catch (err) {
    console.error("Home load failed", err);
    res.status(500).send("Unable to load museum data");
  }
});

const staff = require("./staff");
staff(app, dataService);

const events = require("./events");
events(app, dataService);

const TOUR_START_HOUR = 9;
const TOUR_END_HOUR = 18; // last start 17:00 for 2h tour
const TOUR_DURATION_HOURS = 2;
const TOUR_SLOTS = Array.from({ length: TOUR_END_HOUR - TOUR_START_HOUR }, (_, i) => {
  const hour = TOUR_START_HOUR + i;
  return `${hour.toString().padStart(2, "0")}:00`;
});

function generateDateRange(days = 14) {
  const today = new Date();
  const range = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    range.push(d.toISOString().slice(0, 10));
  }
  return range;
}

function isDayAllowed(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).toLocaleString("en-US", {
    weekday: "long",
    timeZone: "UTC"
  });
  return days.includes(day);
}

function timeToMinutes(t) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
}

function getKyivNow() {
  const zones = ["Europe/Kyiv", "Europe/Kiev", "UTC"];
  for (const zone of zones) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).formatToParts(new Date());
      const vals = Object.fromEntries(parts.map((p) => [p.type, p.value]));
      const date = `${vals.year}-${vals.month}-${vals.day}`;
      const minutes = Number(vals.hour) * 60 + Number(vals.minute);
      return { date, minutes };
    } catch (err) {
      continue;
    }
  }
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const minutes = now.getHours() * 60 + now.getMinutes();
  return { date, minutes };
}

function sortSlots(slots) {
  return Array.from(new Set(slots)).sort((a, b) => timeToMinutes(a) - timeToMinutes(b));
}

function buildBlockedSlots(availability, guideId) {
  const filtered = availability.filter((a) => String(a.guide_id || guideId) === String(guideId));
  const blocked = {};
  filtered.forEach((a) => {
    const timeStr = (a.time || "").slice(0, 5);
    const base = timeToMinutes(timeStr);
    for (let i = 0; i < TOUR_DURATION_HOURS; i++) {
      const minutes = base + i * 60;
      const slot = `${Math.floor(minutes / 60)
        .toString()
        .padStart(2, "0")}:00`;
      blocked[`${a.date}-${slot}`] = true;
    }
  });
  return blocked;
}

function computeNextAvailable(dates, slots, availability, guide, nowKyiv) {
  if (!guide) return null;
  const blocked = buildBlockedSlots(availability, guide.id);
  for (const d of dates) {
    const [y, m, day] = d.split("-").map(Number);
    const isMonday = new Date(Date.UTC(y, m - 1, day)).getUTCDay() === 1;
    if (isMonday) continue;
    if (nowKyiv && d < nowKyiv.date) continue;
    if (guide.availability.days && guide.availability.days.length && !isDayAllowed(d, guide.availability.days)) {
      continue;
    }
    for (const s of slots) {
      const isToday = nowKyiv && d === nowKyiv.date;
      if (isToday && timeToMinutes(s) <= nowKyiv.minutes) continue;
      if (!blocked[`${d}-${s}`]) return { date: d, time: s };
    }
  }
  return null;
}

app.get("/tours", async (req, res) => {
  const guides = await dataService.getGuides(req.lang);
  const selectedGuide =
    guides.find((g) => String(g.id) === String(req.query.guide)) || guides[0] || null;
  const dates = generateDateRange(90);
  const kyivNow = getKyivNow();
  let bookings = [];
  if (selectedGuide && dates.length) {
    bookings = await dataService.getBookingsForGuide(
      selectedGuide.id,
      dates[0],
      dates[dates.length - 1]
    );
  }
  const baseSlots =
    selectedGuide && selectedGuide.availability.slots.length
      ? selectedGuide.availability.slots
      : TOUR_SLOTS;
  const slots = sortSlots(baseSlots);
  const slotOptions = slots;
  const blocked =
    selectedGuide && bookings.length ? buildBlockedSlots(bookings, selectedGuide.id) : {};
  const nextAvailable = selectedGuide
    ? computeNextAvailable(dates, slots, bookings, selectedGuide, kyivNow)
    : null;
  const availabilityGrid = dates.map((date) => {
    const [y, m, d] = date.split("-").map(Number);
    const utcDate = new Date(Date.UTC(y, m - 1, d));
    const isMonday = utcDate.getUTCDay() === 1;
    const isPastDay = kyivNow && date < kyivNow.date;
    const dayAllowed =
      !isMonday &&
      (!selectedGuide ||
        !selectedGuide.availability.days.length ||
        isDayAllowed(date, selectedGuide.availability.days));
    const cells = slots.map((slot) => {
      if (isMonday) return { slot, state: "closed" };
      if (isPastDay) return { slot, state: "past" };
      const isToday = kyivNow && date === kyivNow.date;
      const isPastToday = isToday && timeToMinutes(slot) <= kyivNow.minutes;
      if (isPastToday) return { slot, state: "past" };
      const slotAllowed = dayAllowed;
      if (!slotAllowed) return { slot, state: "off" };
      return blocked[`${date}-${slot}`]
        ? { slot, state: "booked" }
        : { slot, state: "available" };
    });
    return {
      date,
      weekday: utcDate.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }),
      cells,
      available: cells.filter((c) => c.state === "available").length,
      closed: isMonday,
      pastDay: isPastDay
    };
  });
  const bookableDates =
    selectedGuide && selectedGuide.availability.days.length
      ? dates.filter((d) => isDayAllowed(d, selectedGuide.availability.days))
      : dates;
  res.render("tours.hbs", {
    layout: "index",
    guides,
    dates,
    bookableDates,
    grid: availabilityGrid,
    gridJson: JSON.stringify(availabilityGrid),
    selectedGuideId: selectedGuide ? selectedGuide.id : null,
    slots,
    slotOptions,
    blocked,
    nextAvailable,
    confirmation: req.query.msg,
    initialDate: req.query.date || ""
  });
});

app.post("/tours", async (req, res) => {
  const { guide_id, date, time, name, email, notes } = req.body;
  const guides = await dataService.getGuides(req.lang);
  const guide = guides.find((g) => String(g.id) === String(guide_id));
  if (!guide || !date || !time || !time.trim() || !name || !email) {
    return res.redirect("/tours?msg=Please%20fill%20all%20required%20fields");
  }
  const isMonday = new Date(date + "T00:00:00").getDay() === 1;
  if (isMonday) {
    return res.redirect("/tours?msg=The%20museum%20is%20closed%20on%20Mondays");
  }
  await dataService.addBooking({ guide_id, date, time, name, email, notes });
  try {
    const data = await dataService.loadAll(req.lang);
    const museumContactEmail =
      data?.museumInfo?.contact_email || data?.museumInfo?.contactEmail || "";
    await sendTourEmail({
      to: email,
      name,
      guide,
      date,
      time,
      notes,
      museumContactEmail,
      lang: req.lang
    });
  } catch (err) {
    console.error("Failed to send tour confirmation email", err);
  }
  res.redirect(`/tours?guide=${guide_id}&date=${date}&msg=We%20received%20your%20tour%20request`);
});

app.get("/visit", (req, res) => {
  dataService
    .loadAll(req.lang)
    .then((data) => {
      res.render("visit.hbs", {
        layout: "index",
        visitorInfo: localizeVisitorInfo(data.visitorInfo, req.lang),
        museumInfo: data.museumInfo
      });
    })
    .catch((err) => {
      console.error("Visit load failed", err);
      res.status(500).send("Unable to load visitor info");
    });
});

app.get("/contact", (req, res) => {
  dataService
    .loadAll(req.lang)
    .then((data) => {
      const visitorInfo = localizeVisitorInfo(data.visitorInfo, req.lang);
      const status = req.query.status;
      res.render("contact.hbs", {
        layout: "index",
        contact: {
          email: data.museumInfo.contactEmail,
          phone: data.museumInfo.phone,
          address: visitorInfo.address
        },
        contactStatus: status
      });
    })
    .catch((err) => {
      console.error("Contact load failed", err);
      res.status(500).send("Unable to load contact info");
    });
});

app.post("/contact", async (req, res) => {
  const { name, email, message, hp_contact } = req.body;
  if (hp_contact) {
    return res.redirect("/contact?status=sent");
  }
  if (!name || !email || !message) {
    return res.redirect("/contact?status=fail");
  }
  try {
    const data = await dataService.loadAll(req.lang);
    const museumEmail = data?.museumInfo?.contactEmail;
    await sendContactEmail({
      fromEmail: email,
      name,
      message,
      museumEmail,
      lang: req.lang
    });
    res.redirect("/contact?status=sent");
  } catch (err) {
    console.error("Contact send failed", err);
    res.redirect("/contact?status=fail");
  }
});

app.get("/login", (req, res) => {
  if (req.user) {
    return res.redirect("/dashboard");
  }
  res.render("login.hbs", { layout: "index" });
});

app.post("/login", async (req, res) => {
  const { username, password } = req.body;
  try {
    const user = await dataService.getUserByCredentials(username, password);
    if (!user) {
      return res.status(401).render("login.hbs", {
        layout: "index",
        error: "Invalid username or password"
      });
    }
    const token = crypto.randomBytes(16).toString("hex");
    sessions.set(token, {
      id: user.id,
      username: user.username,
      role: user.role,
      name: user.name,
      email: user.email
    });
    res.cookie("session", token, { httpOnly: true, sameSite: "lax" });
    res.redirect(user.role === "admin" ? "/admin" : "/dashboard");
  } catch (err) {
    console.error("Login failed", err);
    res.status(500).render("login.hbs", {
      layout: "index",
      error: "Unable to sign in right now"
    });
  }
});

app.post("/logout", (req, res) => {
  const cookies = parseCookies(req);
  const token = cookies.session;
  if (token) {
    sessions.delete(token);
    res.clearCookie("session");
  }
  res.redirect("/");
});

app.post("/favorites/:slug", requireAuth, async (req, res) => {
  const { slug } = req.params;
  const { action } = req.body;
  const redirect = req.body.redirect || req.get("referer") || "/events";
  try {
    const event = await dataService.getEventBySlug(slug, req.lang);
    if (!event) {
      return res.redirect(redirect);
    }
    if (action === "remove") {
      await dataService.removeFavorite(req.user.id, slug);
    } else {
      await dataService.addFavorite(req.user.id, slug);
    }
    res.redirect(redirect);
  } catch (err) {
    console.error("Favorite toggle failed", err);
    res.redirect(redirect);
  }
});

app.get("/dashboard", requireAuth, async (req, res) => {
  try {
    const bookings = await dataService.getBookingsByEmail(req.user.email, req.lang);
    const favorites = await dataService.getFavoriteEvents(req.user.id, req.lang);
    res.render("dashboard.hbs", {
      layout: "index",
      user: req.user,
      bookings,
      favorites
    });
  } catch (err) {
    console.error("Dashboard load failed", err);
    res.status(500).send("Unable to load dashboard");
  }
});

function buildTranslationLookup(rows) {
  const lookup = {};
  rows.forEach((row) => {
    lookup[row.entity_type] = lookup[row.entity_type] || {};
    const entityKey = row.entity_id.toString();
    lookup[row.entity_type][entityKey] = lookup[row.entity_type][entityKey] || {};
    lookup[row.entity_type][entityKey][row.field] = lookup[row.entity_type][entityKey][row.field] || {};
    lookup[row.entity_type][entityKey][row.field][row.lang] = row.value;
  });
  return lookup;
}

app.get("/admin", requireRole("admin"), (req, res) => {
  dataService
    .loadAll(req.lang, true)
    .then(async (data) => {
      const translationLookup = buildTranslationLookup(data.translations || []);
      const events = await dataService.getEvents(req.lang);
       const tours = await dataService.getAllBookings();
       const guides = await dataService.getGuides();
      res.render("admin.hbs", {
        layout: "index",
        user: req.user,
        staff: data.staff,
        events,
        tours,
        guides,
        message: req.query.msg,
        uploadedPath: req.query.path,
        translationLookup
      });
    })
    .catch((err) => {
      console.error("Admin load failed", err);
      res.status(500).send("Unable to load admin data");
    });
});

app.post("/admin/staff", requireRole("admin"), upload.single("staff_photo"), async (req, res) => {
  try {
    const { name, role, discipline, bio, email, photo } = req.body;
    const photoPath = req.file ? `/${req.file.filename}` : photo;
    const newId = await dataService.addStaff({ name, role, discipline, bio, email, photo: photoPath });
    await saveTranslations("staff", newId, req.body, ["name", "bio", "role", "discipline"]);
    res.redirect("/admin?msg=Staff%20added");
  } catch (err) {
    console.error("Add staff failed", err);
    res.status(500).send("Unable to add staff");
  }
});

app.post("/admin/staff/:id/edit", requireRole("admin"), upload.single("staff_photo"), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, role, discipline, bio, email, photo } = req.body;
    const photoPath = req.file ? `/${req.file.filename}` : photo;
    await dataService.updateStaff({ id, name, role, discipline, bio, email, photo: photoPath });
    await saveTranslations("staff", id, req.body, ["name", "bio", "role", "discipline"]);
    res.redirect("/admin?msg=Staff%20updated");
  } catch (err) {
    console.error("Edit staff failed", err);
    res.status(500).send("Unable to edit staff");
  }
});

app.post("/admin/staff/:id/delete", requireRole("admin"), async (req, res) => {
  try {
    await dataService.deleteStaff(req.params.id);
    res.redirect("/admin?msg=Staff%20deleted");
  } catch (err) {
    console.error("Delete staff failed", err);
    res.status(500).send("Unable to delete staff");
  }
});


app.post("/admin/upload", requireRole("admin"), upload.single("image"), (req, res) => {
  if (!req.file) {
    return res.status(400).send("No file uploaded");
  }
  const savedPath = `/${req.file.filename}`;
  res.redirect(`/admin?msg=Image%20uploaded&path=${encodeURIComponent(savedPath)}`);
});

app.post("/admin/translations", requireRole("admin"), async (req, res) => {
  try {
    const { entity_type, entity_id, field, lang, value } = req.body;
    if (value && field && lang) {
      await dataService.addTranslation({ entity_type, entity_id, field, lang, value });
    } else {
      const entries = Object.entries(req.body).filter(
        ([key, val]) => /.+_[a-z]{2}$/i.test(key) && val && val.trim().length
      );
      for (const [key, val] of entries) {
        const match = key.match(/^(.+)_([a-z]{2})$/i);
        if (!match) continue;
        const fieldKey = match[1];
        const langKey = match[2];
        await dataService.addTranslation({
          entity_type,
          entity_id,
          field: fieldKey,
          lang: langKey,
          value: val.trim()
        });
      }
    }
    res.redirect("/admin?msg=Translation%20saved");
  } catch (err) {
    console.error("Add translation failed", err);
    res.status(500).send("Unable to save translation");
  }
});

app.post("/admin/events", requireRole("admin"), upload.single("event_image"), async (req, res) => {
  try {
    const { title, description, content, start_date, end_date, author, image } = req.body;
    const slug = slugify(title);
    const imagePath = req.file ? `/${req.file.filename}` : image;
    await dataService.addEvent({
      slug,
      title,
      description,
      content,
      start_date,
      end_date,
      author,
      image: imagePath
    });
    await saveTranslations("events", slug, req.body, ["title", "description", "content"]);
    res.redirect("/admin?msg=Event%20added");
  } catch (err) {
    console.error("Add event failed", err);
    res.status(500).send("Unable to add event");
  }
});

app.post("/admin/events/:slug/edit", requireRole("admin"), upload.single("event_image"), async (req, res) => {
  try {
    const { slug } = req.params;
    const { title, description, content, start_date, end_date, author, image } = req.body;
    const imagePath = req.file ? `/${req.file.filename}` : image;
    const newSlug = slugify(title);
    await dataService.updateEvent(slug, {
      title,
      description,
      content,
      start_date,
      end_date,
      author,
      image: imagePath
    });
    await saveTranslations("events", newSlug, req.body, ["title", "description", "content"]);
    res.redirect("/admin?msg=Event%20updated");
  } catch (err) {
    console.error("Edit event failed", err);
    res.status(500).send("Unable to edit event");
  }
});

app.post("/admin/events/:slug/delete", requireRole("admin"), async (req, res) => {
  try {
    const { slug } = req.params;
    await dataService.deleteEvent(slug);
    res.redirect("/admin?msg=Event%20deleted");
  } catch (err) {
    console.error("Delete event failed", err);
    res.status(500).send("Unable to delete event");
  }
});

app.post("/admin/tours/:id/delete", requireRole("admin"), async (req, res) => {
  try {
    await dataService.deleteBooking(req.params.id);
    res.redirect("/admin?msg=Tour%20booking%20deleted");
  } catch (err) {
    console.error("Delete booking failed", err);
    res.status(500).send("Unable to delete booking");
  }
});

app.post("/admin/guides", requireRole("admin"), async (req, res) => {
  const { name, languages, focus, days, slots, name_uk, focus_uk, photo } = req.body;
  const availability = {
    days: (days || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    slots: (slots || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  };
  try {
    const guideId = await dataService.addGuide({ name, languages, focus, availability, photo });
    const translations = [];
    if (name_uk) {
      translations.push(dataService.addTranslation({
        entity_type: "tour_guides",
        entity_id: guideId.toString(),
        field: "name",
        lang: "uk",
        value: name_uk
      }));
    }
    if (focus_uk) {
      translations.push(dataService.addTranslation({
        entity_type: "tour_guides",
        entity_id: guideId.toString(),
        field: "focus",
        lang: "uk",
        value: focus_uk
      }));
    }
    await Promise.all(translations);
    res.redirect("/admin?msg=Guide%20added");
  } catch (err) {
    console.error("Add guide failed", err);
    res.status(500).send("Unable to add guide");
  }
});

app.post("/admin/guides/:id/delete", requireRole("admin"), async (req, res) => {
  try {
    await dataService.deleteGuide(req.params.id);
    res.redirect("/admin?msg=Guide%20deleted");
  } catch (err) {
    console.error("Delete guide failed", err);
    res.status(500).send("Unable to delete guide");
  }
});

app.post("/admin/guides/:id/edit", requireRole("admin"), async (req, res) => {
  const { id } = req.params;
  const { name, languages, focus, days, slots, name_uk, focus_uk, photo } = req.body;
  const availability = {
    days: (days || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    slots: (slots || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  };
  try {
    await dataService.updateGuide(id, { name, languages, focus, availability, photo });
    const translations = [];
    if (name_uk) {
      translations.push(dataService.addTranslation({
        entity_type: "tour_guides",
        entity_id: id.toString(),
        field: "name",
        lang: "uk",
        value: name_uk
      }));
    }
    if (focus_uk) {
      translations.push(dataService.addTranslation({
        entity_type: "tour_guides",
        entity_id: id.toString(),
        field: "focus",
        lang: "uk",
        value: focus_uk
      }));
    }
    await Promise.all(translations);
    res.redirect("/admin?msg=Guide%20updated");
  } catch (err) {
    console.error("Edit guide failed", err);
    res.status(500).send("Unable to edit guide");
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, function () {
  console.log(`Museum site running on port ${PORT}`);
});
