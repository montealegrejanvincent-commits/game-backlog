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
      ["Time played", app.formatTime(game.hoursPlayed)],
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
    message.textContent = "Importing, please don't refresh…";
    let report;
    try {
      const list = JSON.parse(await fileInput.files[0].text());
      const incoming = new Map(); // one entry per id
      let invalid = 0;
      let duplicate = 0;
      for (const item of list) {
        if (!item?.id || !app.isValidGame(item)) { invalid += 1; continue; }
        const title = item.title.toLowerCase();
        if (app.games.some((old) => old.id !== item.id && old.title.toLowerCase() === title)) { duplicate += 1; continue; }
        const game = app.normalizeGame(item);
        game.dateAdded = String(game.dateAdded || "");
        game.lastPlayed = game.lastPlayed ? String(game.lastPlayed) : null;
        incoming.set(game.id, game);
      }
      const games = [...incoming.values()];
      if (gameDB.saveMany) await gameDB.saveMany(games); // one request online
      else for (const game of games) await gameDB.save(game);
      games.forEach((game) => {
        const index = app.games.findIndex((old) => old.id === game.id);
        if (index < 0) app.games.push(game); else app.games[index] = game;
      });
      app.render();
      report = `Imported ${games.length} of ${list.length} games. Already in your library under another ID: ${duplicate}. Unreadable: ${invalid}.`;
    } catch (error) {
      console.error(error);
      report = `Import failed: ${error.message}`;
    }
    message.textContent = report;
    alert(report);
    fileInput.value = "";
  }

  // ---------- Charts ----------
  const stats = el("section");
  stats.id = "stats";
  $("#recent").after(stats);
  const link = el("a", "", "Stats");
  link.href = "#stats";
  $("nav").append(link);

  let statStatus = "All";
  let statMode = "Hours played";

  // A row of choices where one is selected.
  function choices(label, options, chosen, onPick) {
    const group = el("div", "choices");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", label);
    options.forEach((option) => {
      const node = button(option, () => { onPick(option); renderStats(); });
      node.setAttribute("aria-pressed", String(option === chosen));
      group.append(node);
    });
    return group;
  }

  function highlight(label, name, value, note) {
    const box = el("div", "panel");
    const number = el("p", "big", value);
    number.append(el("small", "", ` ${note}`));
    box.append(el("h3", "", label), el("p", "panel-name", name), number);
    return box;
  }

  // One expandable game row with a dot on a scale from 0 to max.
  function gameRow(game, value, max) {
    const row = el("details", "panel row-stat");
    const head = el("summary");
    const name = el("span");
    name.append(el("strong", "", game.title), el("em", "", game.status));
    const track = el("span", "track");
    const dot = el("span");
    dot.style.left = `${(value / max) * 100}%`;
    track.append(dot);
    const shown = statMode === "Rating" ? (value ? `${value}/10` : "–") : app.formatTime(value);
    head.append(name, track, el("strong", "value", shown));
    row.append(head, el("p", "meta", `${game.genre || "No genre"} · ${game.platform.join(", ")}`),
      el("p", "meta", game.review || "No review yet."));
    return row;
  }

  function renderStats() {
    if (location.hash !== "#stats") return; // don't draw a page nobody sees
    const owned = app.games.filter((game) => game.status !== "Wishlist");
    const done = owned.filter((game) => game.status === "Completed").length;
    const hours = Math.round(owned.reduce((sum, game) => sum + game.hoursPlayed, 0) * 100) / 100;
    const top = [...owned].sort(sorters["Most played"])[0];
    const field = statMode === "Rating" ? "rating" : "hoursPlayed";
    const list = app.games.filter((game) => statStatus === "All" || game.status === statStatus)
      .sort((a, b) => (b[field] || 0) - (a[field] || 0));
    const max = statMode === "Rating" ? 10 : Math.max(10, ...list.map((game) => game.hoursPlayed));

    const controls = el("div", "panel controls");
    controls.append(
      choices("Status", ["All", "Playing", "Completed", "Backlog", "On Hold", "Dropped", "Wishlist"], statStatus,
        (option) => { statStatus = option; }),
      choices("Measure", ["Hours played", "Rating"], statMode, (option) => { statMode = option; }));

    const highlights = el("div", "panels");
    highlights.append(
      highlight("Most played", top?.hoursPlayed ? top.title : "No hours recorded yet", app.formatTime(top?.hoursPlayed || 0), "played"),
      highlight("Completion", `${done} of ${owned.length} games finished`,
        `${owned.length ? Math.round((done / owned.length) * 100) : 0}%`, "complete"));

    const scale = el("p", "meta scale", `Scale: 0 to ${max} ${statMode === "Rating" ? "points" : "hours"}`);
    const rows = list.map((game) => gameRow(game, game[field] || 0, max));
    stats.replaceChildren(el("h2", "", "How's your library doing?"),
      el("p", "meta subtitle", `${owned.length} games · ${app.formatTime(hours)} played`),
      controls, highlights, el("h3", "", "Every game"), scale,
      ...(rows.length ? rows : [el("p", "meta", "No games with this status.")]));
  }

  // ---------- Stats is its own page, chosen by the address (#stats) ----------
  function showPage() {
    const onStats = location.hash === "#stats";
    document.body.classList.toggle("stats-page", onStats);
    if (onStats) { renderStats(); window.scrollTo(0, 0); }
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
  // Load only the brand icons, not the whole icon library.
  const sheet = (file) => {
    const node = el("link");
    node.rel = "stylesheet";
    node.href = `https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/${file}`;
    return node;
  };
  document.head.append(sheet("fontawesome.min.css"));
  const iconSheet = sheet("brands.min.css");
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

  app.openDetails = openDetails;

  // The recent rows slide in one by one, the first time you scroll to them.
  if (window.IntersectionObserver) {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const watcher = new IntersectionObserver(([entry]) => {
      const rows = document.querySelectorAll("#recent li");
      if (!entry.isIntersecting || !rows.length) return;
      watcher.disconnect();
      if (still) return;
      rows.forEach((row, number) => row.animate(
        [{ opacity: 0, transform: "translateX(-24px)" }, { opacity: 1, transform: "none" }],
        { duration: 450, delay: (number % 3) * 110, easing: "ease-out", fill: "backwards" }));
    }, { threshold: 0.2 });
    watcher.observe($("#recent"));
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

  // ---------- Session timer ----------
  // Only the start time is saved, so the timer survives a refresh or a closed tab.
  $('#game-form [name="hoursPlayed"]').step = "any"; // timed hours have two decimals

  function elapsed(start) {
    const total = Math.max(0, Math.floor((Date.now() - new Date(start)) / 1000));
    const pad = (n) => String(n).padStart(2, "0");
    return `${Math.floor(total / 3600)}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
  }

  async function toggleTimer(game) {
    const before = { ...game };
    if (game.startedAt) {
      let hours = (Date.now() - new Date(game.startedAt)) / 3600000;
      if (hours > 12 && !confirm(`This session ran ${elapsed(game.startedAt)}. Add it all? Cancel discards it.`)) hours = 0;
      game.hoursPlayed = Math.round((game.hoursPlayed + hours) * 100) / 100;
      if (hours) Object.assign(game, { lastPlayed: new Date().toISOString(), playtimeSource: "timer" });
      window.logSession?.(game.title, game.startedAt, hours);
      delete game.startedAt;
    } else {
      const running = app.games.find((item) => item.startedAt);
      if (running) { alert(`Stop the timer for ${running.title} first.`); return; }
      game.startedAt = new Date().toISOString();
    }
    try {
      await gameDB.save(game);
    } catch (error) {
      delete game.startedAt;
      Object.assign(game, before);
      alert("Could not save the session.");
    }
    app.render();
  }

  function addTimer(card, game) {
    const control = button(game.startedAt ? "Stop" : "Start", () => toggleTimer(game));
    control.setAttribute("aria-label", `${control.textContent} timer for ${game.title}`);
    card.querySelector(".actions").prepend(control);
    if (!game.startedAt) return;
    const badge = el("p", "timer", `● ${elapsed(game.startedAt)}`);
    badge.dataset.start = game.startedAt;
    card.append(badge); // visible even when you aren't hovering
  }

  setInterval(() => document.querySelectorAll(".timer").forEach((badge) => {
    badge.textContent = `● ${elapsed(badge.dataset.start)}`;
  }), 1000);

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
      addTimer(card, game);
    });
    renderStats();
    renderRecord();
    applyFilters();
  };
})();
