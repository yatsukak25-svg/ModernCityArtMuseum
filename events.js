module.exports = function events(app, dataService) {
  app.get("/events", async (req, res) => {
    const data = await dataService.loadAll(req.lang);
    const staff = data.staff || [];
    const eventsRaw = await dataService.getEvents(req.lang);
    const favoriteSlugs = req.user ? new Set(await dataService.getFavoriteSlugs(req.user.id)) : new Set();

    const events = eventsRaw.map((ev) => {
      const match = staff.find(
        (s) =>
          ev.author &&
          [s.name, s.nameRaw, s.nameUk]
            .filter(Boolean)
            .some((n) => n.toLowerCase().trim() === ev.author.toLowerCase().trim())
      );
      return {
        ...ev,
        authorLink: match ? `/staff/${match.dbId || match.id}` : null,
        authorDisplay: match ? match.name : ev.author,
        isFavorite: favoriteSlugs.has(ev.slug)
      };
    });

    const today = new Date();
    const normalize = (val) => (val ? new Date(val + "T00:00:00") : null);
    const buckets = { current: [], upcoming: [], past: [] };
    events.forEach((ev) => {
      const start = normalize(ev.start_date);
      const end = normalize(ev.end_date || ev.start_date);
      if (start && end) {
        if (start <= today && end >= today) {
          buckets.current.push(ev);
        } else if (start > today) {
          buckets.upcoming.push(ev);
        } else {
          buckets.past.push(ev);
        }
      } else {
        buckets.upcoming.push(ev);
      }
    });

    res.render("events.hbs", {
      layout: "index",
      events,
      groups: buckets
    });
  });

  app.get("/events/:slug", async (req, res) => {
    const data = await dataService.loadAll(req.lang);
    const staff = data.staff || [];
    const eventRaw = await dataService.getEventBySlug(req.params.slug, req.lang);
    const favoriteSlugs = req.user ? new Set(await dataService.getFavoriteSlugs(req.user.id)) : new Set();
    const match = eventRaw
      ? staff.find(
          (s) =>
            s.name &&
            eventRaw.author &&
            [s.name, s.nameRaw, s.nameUk]
              .filter(Boolean)
              .some((n) => n.toLowerCase().trim() === eventRaw.author.toLowerCase().trim())
        )
      : null;
    const event = eventRaw
      ? {
          ...eventRaw,
          authorLink: match ? `/staff/${match.dbId || match.id}` : null,
          authorDisplay: match ? match.name : eventRaw.author,
          isFavorite: favoriteSlugs.has(eventRaw.slug)
        }
      : null;
    if (!event) {
      return res.status(404).render("events_detail.hbs", {
        layout: "index",
        notFound: true
      });
    }
    res.render("events_detail.hbs", {
      layout: "index",
      event
    });
  });
};
