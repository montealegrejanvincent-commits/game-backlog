"use strict";

// Extra features. They use the small "app" object that script.js shares.
(() => {
  const el = app.createElement;
  const $ = (selector) => document.querySelector(selector);
  const button = (text, onClick) => {
    const node = el("button", "", text);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  };
  const select = (label, options) => {
    const node = el("select");
    node.setAttribute("aria-label", label);
    options.forEach((option) => node.add(new Option(option, option)));
    node.addEventListener("change", applyFilters);
    return node;
  };

  // ---------- Search, filter, sort ----------
  const status = select("Status", ["All statuses", "Backlog", "Playing", "Completed", "Dropped", "On Hold", "Wishlist"]);
  const genre = select("Genre", ["All genres"]);
  const platform = select("Platform", ["All platforms"]);
  const sorters = {
    "Newest first": (a, b) => String(b.dateAdded).localeCompare(String(a.dateAdded)),
    "Title A to Z": (a, b) => a.title.localeCompare(b.title),
    "Most played": (a, b) => b.hoursPlayed - a.hoursPlayed,
    "Highest rated": (a, b) => (b.rating || 0) - (a.rating || 0),
  };
  const sort = select("Sort by", Object.keys(sorters));
  const empty = el("p", "meta", "No games match. Change the search or filters.");

  const toolbar = el("div", "toolbar");
  toolbar.append(status, genre, platform, sort,
    button("Pick my next game", pickRandom),
    button("Export backup", exportBackup),
    button("Import backup", () => fileInput.click()));
  const fileInput = el("input");
  fileInput.type = "file";
  fileInput.accept = ".json";
  fileInput.hidden = true;
  fileInput.addEventListener("change", importBackup);
  const message = el("p", "meta");
  message.setAttribute("role", "status");
  $("#library-title").after(toolbar, fileInput, message, empty);

  function refill(node, values) {
    const chosen = node.value;
    const first = node.options[0].text;
    node.replaceChildren(...[first, ...[...new Set(values)].sort()].map((v) => new Option(v, v)));
    node.value = [...node.options].some((o) => o.value === chosen) ? chosen : first;
  }

  // Hides and reorders the existing cards. Favorites always come first.
  function applyFilters() {
    const sorted = [...app.games].sort((a, b) => !!b.favorite - !!a.favorite || sorters[sort.value](a, b));
    let shown = 0;
    document.querySelectorAll("#game-grid .card").forEach((card) => {
      const game = app.games.find((item) => String(item.id) === card.dataset.id);
      const match = (status.selectedIndex === 0 || game.status === status.value) &&
        (genre.selectedIndex === 0 || game.genre === genre.value) &&
        (platform.selectedIndex === 0 || game.platform.includes(platform.value));
      card.hidden = !match;
      card.style.order = sorted.indexOf(game);
      shown += match;
    });
    empty.hidden = shown > 0;
  }

  // ---------- One search box for everything ----------
  const form = $("#search-form");
  const input = $("#search-input");
  const panel = $("#search-panel");
  let timer;

  // Your own games show instantly.
  function showMatches() {
    const text = input.value.trim().toLowerCase();
    const found = app.games.filter((game) => game.title.toLowerCase().includes(text)).slice(0, 4);
    const rows = found.map((game) => {
      const row = el("li");
      row.append(button(`${game.title} (${game.status})`, () => openDetails(game)));
      return row;
    });
    if (!rows.length) rows.push(el("li", "meta", "Not in your library."));
    $("#library-matches").replaceChildren(...rows);
    panel.hidden = !text;
  }

  input.addEventListener("input", () => {
    showMatches();
    clearTimeout(timer);
    $("#search-results").replaceChildren();
    const long = input.value.trim().length >= 3;
    $("#search-message").textContent = long ? "Searching" : "Type at least 3 letters.";
    // Wait for a pause in typing, to avoid a request per letter.
    if (long) timer = setTimeout(() => form.requestSubmit(), 500);
  });
  input.addEventListener("focus", showMatches);
  form.addEventListener("submit", () => { clearTimeout(timer); showMatches(); });
  const finder = $(".finder");
  finder.addEventListener("keydown", (event) => { if (event.key === "Escape") panel.hidden = true; });
  document.addEventListener("pointerdown", (event) => {
    if (!finder.contains(event.target) && !event.target.closest("dialog")) panel.hidden = true;
  });

  // ---------- Details window ----------
  const dialog = el("dialog");
  document.body.append(dialog);

  function showDetails(game) {
    const image = el("img", "banner");
    image.alt = "";
    image.src = game.backgroundImage || game.cover || "";
    image.hidden = !image.getAttribute("src");
    const facts = [
      ["Status", game.status], ["Genre", game.genre], ["Platforms", game.platform.join(", ")],
      ["Released", game.releaseDate], ["Developer", game.developer], ["Publisher", game.publisher],
      ["Hours played", game.hoursPlayed],
      ["Last played", game.lastPlayed && new Date(game.lastPlayed).toLocaleDateString("en-CA")],
      ["Your rating", game.rating && `${game.rating}/10`], ["Your review", game.review],
    ].filter(([, value]) => value || value === 0);
    dialog.replaceChildren(image, el("h2", "", game.title),
      ...facts.map(([label, value]) => el("p", "", `${label}: ${value}`)),
      el("p", "meta", game.description), button("Close", () => dialog.close()));
    if (!dialog.open) dialog.showModal();
  }

  async function openDetails(game) {
    showDetails(game);
    if (game.description || !game.externalId) return;
    try { // fetch once, then keep it in the database
      const data = await rawg.details(game.externalId);
      const names = (list) => (list || []).map((item) => item.name).join(", ");
      Object.assign(game, { description: data.description_raw || "",
        developer: names(data.developers), publisher: names(data.publishers) });
      await gameDB.save(game);
      if (dialog.open) showDetails(game);
    } catch (error) {
      console.warn("Could not load details:", error.message);
    }
  }

  function pickRandom() {
    const backlog = app.games.filter((game) => game.status === "Backlog");
    if (!backlog.length) { message.textContent = "No games in your Backlog to pick from."; return; }
    openDetails(backlog[Math.floor(Math.random() * backlog.length)]);
  }

  // ---------- Backup ----------
  function exportBackup() {
    const link = el("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(app.games, null, 2)], { type: "application/json" }));
    link.download = "backlog-backup.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  // Restores games. A game with the same id is overwritten by the backup.
  async function importBackup() {
    try {
      const list = JSON.parse(await fileInput.files[0].text());
      let count = 0;
      for (const item of list) {
        if (!item?.id || !app.isValidGame(item)) continue;
        const game = app.normalizeGame(item);
        game.dateAdded = String(game.dateAdded || "");
        game.lastPlayed = game.lastPlayed ? String(game.lastPlayed) : null;
        const index = app.games.findIndex((old) => old.id === game.id);
        if (index < 0 && app.games.some((old) => old.title.toLowerCase() === game.title.toLowerCase())) continue;
        await gameDB.save(game);
        if (index < 0) app.games.push(game); else app.games[index] = game;
        count += 1;
      }
      app.render();
      message.textContent = `Imported ${count} games.`;
    } catch (error) {
      message.textContent = "That file is not a readable BACKLOG backup.";
    }
    fileInput.value = "";
  }

  // ---------- Charts ----------
  const stats = el("section");
  stats.id = "stats";
  $("#recent").after(stats);
  const link = el("a", "", "Stats");
  link.href = "#stats";
  $("nav").append(link);

  const statCard = (title, ...content) => {
    const box = el("div", "panel");
    box.append(el("h3", "", title), ...content);
    return box;
  };

  // A labelled bar. "share" is a number from 0 to 1.
  function barRow(label, value, share) {
    const row = el("li");
    const bar = el("div", "bar");
    const fill = el("span");
    fill.style.width = `${share * 100}%`;
    bar.append(fill);
    row.append(el("span", "", label), el("strong", "", value), bar);
    return row;
  }

  function list(rows, emptyText) {
    if (!rows.length) return el("p", "meta", emptyText);
    const node = el("ul", "bars");
    node.append(...rows);
    return node;
  }

  function renderStats() {
    const owned = app.games.filter((game) => game.status !== "Wishlist");
    const rated = owned.filter((game) => game.rating);
    const done = owned.filter((game) => game.status === "Completed").length;
    const hours = owned.reduce((sum, game) => sum + game.hoursPlayed, 0);

    const summary = el("div", "summary-tiles");
    [["Games owned", owned.length],
      ["Completion", `${owned.length ? Math.round((done / owned.length) * 100) : 0}%`],
      ["Hours played", hours],
      ["Average rating", rated.length ? (rated.reduce((sum, g) => sum + g.rating, 0) / rated.length).toFixed(1) : "–"],
    ].forEach(([label, value]) => summary.append(statCard(label, el("p", "big", value))));

    // Donut chart: each status gets a solid slice of the circle.
    const colors = { Backlog: "#e5222e", Playing: "#ff8a8f", Completed: "var(--text)",
      "On Hold": "#8f0d18", Dropped: "#5c5052", Wishlist: "#3a1a1d" };
    const legend = el("ul", "legend");
    let start = 0;
    const slices = Object.entries(colors).map(([name, color]) => {
      const count = app.games.filter((game) => game.status === name).length;
      const end = start + (count / (app.games.length || 1)) * 100;
      const slice = `${color} ${start}% ${end}%`;
      start = end;
      const item = el("li", "", `${name}: ${count}`);
      item.style.setProperty("--dot", color);
      legend.append(item);
      return slice;
    });
    const donut = el("div", "donut");
    if (app.games.length) donut.style.background = `conic-gradient(${slices.join(", ")})`;
    const status = el("div", "status-chart");
    status.append(donut, legend);

    const played = owned.filter((game) => game.hoursPlayed).sort(sorters["Most played"]).slice(0, 5);
    const genres = Object.entries(owned.reduce((counts, game) => {
      if (game.genre) counts[game.genre] = (counts[game.genre] || 0) + 1;
      return counts;
    }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5);

    const panels = el("div", "panels");
    panels.append(
      statCard("By status", status),
      statCard("Most played", list(played.map((g) => barRow(g.title, `${g.hoursPlayed} h`, g.hoursPlayed / played[0].hoursPlayed)),
        "Add hours to your games to fill this in.")),
      statCard("Top genres", list(genres.map(([name, count]) => barRow(name, count, count / genres[0][1])), "No genres yet.")));
    stats.replaceChildren(el("h2", "", "Stats"), summary, panels);
  }

  // ---------- Stats is its own page, chosen by the address (#stats) ----------
  function showPage() {
    const onStats = location.hash === "#stats";
    document.body.classList.toggle("stats-page", onStats);
    if (onStats) window.scrollTo(0, 0);
    else if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }
  window.addEventListener("hashchange", showPage);
  showPage();

  // ---------- Progress card extras ----------
  function renderRecord() {
    const top = [...app.games].sort(sorters["Most played"])[0];
    $("#top-game").textContent = top?.hoursPlayed ? `Most played: ${top.title}` : "Add hours to see your most played game";
    const done = app.games.filter((game) => game.status === "Completed").slice(-8);
    $("#markers").replaceChildren(...done.map((game) => {
      const marker = el("img");
      marker.src = game.cover || "";
      marker.alt = marker.title = `Completed: ${game.title}`;
      return marker;
    }));
  }

  // ---------- Platform icons (from the Font Awesome icon library) ----------
  const iconSheet = el("link");
  iconSheet.rel = "stylesheet";
  iconSheet.href = "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css";
  iconSheet.addEventListener("load", async () => {
    const fonts = await document.fonts.load('400 1em "Font Awesome 6 Brands"');
    if (fonts.length) document.body.classList.add("icons-ready");
  });
  document.head.append(iconSheet);
  const families = [[/playstation|^ps\d/i, "fa-playstation"], [/^pc$|windows/i, "fa-windows"], [/xbox/i, "fa-xbox"]];

  function platformRow(game, withGenre = true) {
    const row = el("p", "meta platforms", withGenre ? game.genre : undefined);
    const used = new Set(); // PlayStation 4 and 5 share one icon
    game.platform.forEach((name) => {
      const family = families.find(([pattern]) => pattern.test(name));
      const key = family ? family[1] : name;
      if (used.has(key)) return;
      used.add(key);
      const item = el("span", family ? `fa-brands ${key}` : "", family ? undefined : name);
      if (family) {
        item.setAttribute("role", "img");
        item.setAttribute("aria-label", game.platform.filter((p) => family[0].test(p)).join(", "));
        item.title = item.getAttribute("aria-label");
        item.dataset.name = { "fa-playstation": "PlayStation", "fa-windows": "PC", "fa-xbox": "Xbox" }[key];
      }
      row.append(item);
    });
    return row;
  }

  app.platformRow = platformRow; // the banner uses it too

  // ---------- Light and dark mode ----------
  const root = document.documentElement;
  const toggle = button("", switchTheme);
  toggle.className = "theme-toggle";
  $(".sidebar").append(toggle);

  function setTheme(theme) {
    root.dataset.theme = theme;
    const light = theme === "light";
    toggle.textContent = light ? "☾" : "☀"; // shows what you would switch to
    toggle.setAttribute("aria-label", `Switch to ${light ? "dark" : "light"} mode`);
    try { localStorage.setItem("backlog-theme", theme); } catch (error) { /* not saved */ }
  }

  function switchTheme() {
    const next = root.dataset.theme === "light" ? "dark" : "light";
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !document.startViewTransition) { setTheme(next); return; }

    // The new theme grows in a circle from the middle of the button.
    const box = toggle.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.startViewTransition(() => setTheme(next)).ready.then(() => {
      root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 600, easing: "ease-in-out", pseudoElement: "::view-transition-new(root)" });
      toggle.animate({ transform: ["rotate(-180deg) scale(.4)", "rotate(0) scale(1)"] }, { duration: 600 });
    });
  }

  let saved = "dark";
  try { saved = localStorage.getItem("backlog-theme") || "dark"; } catch (error) { /* use dark */ }
  setTheme(saved);

  // ---------- Runs after every render in script.js ----------
  app.onRender = () => {
    refill(genre, app.games.map((game) => game.genre));
    refill(platform, app.games.flatMap((game) => game.platform));
    document.querySelectorAll("#game-grid .card").forEach((card) => {
      const game = app.games.find((item) => String(item.id) === card.dataset.id);
      const star = button(game.favorite ? "★" : "☆", async () => {
        game.favorite = !game.favorite;
        await gameDB.save(game);
        app.render();
      });
      star.setAttribute("aria-label", `Favorite ${game.title}`);
      star.setAttribute("aria-pressed", String(!!game.favorite));
      card.classList.toggle("favorite", !!game.favorite);
      card.querySelector(".details .meta").replaceWith(platformRow(game));
      card.querySelector(".actions").prepend(star, button("Details", () => openDetails(game)));
    });
    renderStats();
    renderRecord();
    applyFilters();
  };
})();
