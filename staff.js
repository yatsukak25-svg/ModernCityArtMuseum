module.exports = function staff(app, services) {
  const findStaff = (staff, id) => staff.find((person) => person.dbId == id || person.id == id);

  app.get("/about", async (req, res) => {
    const data = await services.loadAll(req.lang);
    const guides = await services.getGuides(req.lang);

    res.render("about.hbs", {
      layout: "index",
      museumInfo: data.museumInfo,
      staff: data.staff,
      guides
    });
  });

  app.get("/staff/:id", async (req, res) => {
    const data = await services.loadAll(req.lang);
    const person = findStaff(data.staff, req.params.id);
    if (!person) {
      return res.status(404).render("events_detail.hbs", {
        layout: "index",
        notFound: true
      });
    }
    res.render("staff_detail.hbs", {
      layout: "index",
      person
    });
  });
};
