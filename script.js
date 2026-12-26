"use strict";

// Wrapped in a function so nothing leaks into the global scope.
(() => {
  // ---------- State: the single source of truth ----------
  // Filled from the database when the page loads.
  let games = [];

  // Written to the database only when it is first created.
  const sampleGames = [
    // id, title, genre, platform, status, hours, rating, added, last played
    [1, "Hollow Knight", "Metroidvania", "PC", "Completed", 42, 9, "2026-10-02", "2026-11-14"],
    [2, "Elden Ring", "Action RPG", "PC", "Playing", 63.5, null, "2026-10-20", "2026-12-24"],
    [3, "Celeste", "Platformer", "Switch", "Completed", 12, 9, "2026-11-05", "2026-11-30"],
    [4, "Hades", "Roguelike", "PC", "Backlog", 0, null, "2026-12-01", null],
    [5, "Disco Elysium", "RPG", "PC", "On Hold", 6, null, "2026-12-10", "2026-12-12"],
    [6, "Cyberpunk 2077", "Action RPG", "PS5", "Dropped", 8, 6, "2026-12-18", "2026-12-19"],
  ].map(([id, title, genre, platform, status, hoursPlayed, rating, dateAdded, lastPlayed]) =>
    normalizeGame({ id, title, genre, platform, status, hoursPlayed, rating, dateAdded, lastPlayed, playtimeSource: "sample" }));

  // Fills missing fields, so records saved by the earlier version still work.
  function normalizeGame(game) {
    return {
      externalId: null, developer: "", publisher: "", releaseDate: "", description: "",
      cover: "", backgroundImage: "", playtimeSource: "manual", lastPlayed: null,
      rating: null, review: "", dateAdded: "",
      ...game,
      platform: [].concat(game.platform || []), // always an array
    };
  }

  // ---------- Calculations: data in, numbers out ----------
  function calculateStats(list) {
    const countStatus = (status) => list.filter((game) => game.status === status).length;
    const completed = countStatus("Completed");

    return {
      total: list.length,
      playing: countStatus("Playing"),
      completed,
      backlog: countStatus("Backlog"),
      dropped: countStatus("Dropped"),
      onhold: countStatus("On Hold"),
      hours: list.reduce((sum, game) => sum + game.hoursPlayed, 0),
      completionRate: list.length ? Math.round((completed / list.length) * 100) : 0,
    };
  }

  // ---------- Rendering: turn state into HTML ----------
  // textContent (not innerHTML) means user-typed text can never run as code.
  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  // Original placeholder art, generated from the title (same title, same picture).
  function makeArt(title) {
    const seed = [...title].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 9973, 7);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400">
      <rect width="300" height="400" fill="#14080a"/>
      <circle cx="${60 + seed % 180}" cy="${80 + seed % 130}" r="${50 + seed % 60}" fill="#b3141f"/>
      <path d="M0 400V${220 + seed % 90}L${80 + seed % 140} ${150 + seed % 120}L300 ${250 + seed % 80}V400Z" fill="#3d0b10"/>
      <path d="M0 400V${320 + seed % 40}L300 ${280 + seed % 70}V400Z" fill="#080606"/></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }

  function createArt(source, title) {
    const image = createElement("img");
    image.alt = ""; // decorative: the title is written next to it
    image.onerror = () => { image.onerror = null; image.src = makeArt(title); };
    image.src = source || makeArt(title);
    return image;
  }

  function createCover(game) {
    const cover = createElement("div", "cover");
    cover.append(createArt(game.cover, game.title));
    return cover;
  }

  function renderHero() {
    const current = games.find((game) => game.status === "Playing");
    const hero = document.querySelector("#hero");
    hero.hidden = !current;
    if (!current) return;
    const text = createElement("div", "hero-text");
    text.append(
      createElement("p", "", "Now playing"),
      createElement("h2", "", current.title),
      createElement("p", "meta", `${current.hoursPlayed} hours, ${current.platform.join(", ")}`)
    );
    hero.replaceChildren(createArt(current.backgroundImage, current.title), text);
  }

  // Newest first by any date field; games without that date are left out.
  function renderRecent(selector, field) {
    const rows = games
      .filter((game) => game[field])
      .sort((a, b) => b[field].localeCompare(a[field]))
      .slice(0, 3)
      .map((game) => {
        const row = createElement("li");
        row.append(createElement("span", "", game.title),
          createElement("span", "meta", game[field].slice(0, 10)));
        return row;
      });
    if (!rows.length) rows.push(createElement("li", "meta", "Nothing recorded yet."));
    document.querySelector(selector).replaceChildren(...rows);
  }

  function createGameCard(game) {
    const card = createElement("li", "card");
    const body = createElement("div", "card-body");
    const footer = createElement("div", "card-footer");

    footer.append(
      createElement("span", `status status-${game.status.toLowerCase().replace(" ", "-")}`, game.status),
      createElement("span", "meta", `${game.hoursPlayed} h`)
    );
    body.append(
      createElement("h3", "", game.title),
      createElement("p", "meta", `${game.genre}, ${game.platform.join(", ")}`),
      footer
    );
    card.append(createCover(game), body);
    return card;
  }

  function renderLibrary() {
    const grid = document.querySelector("#game-grid");
    grid.replaceChildren(...games.map(createGameCard));
  }

  function renderStats() {
    const stats = calculateStats(games);
    const setText = (selector, value) => {
      document.querySelector(selector).textContent = value;
    };

    ["total", "playing", "completed", "backlog", "dropped", "onhold", "hours"].forEach((key) => {
      setText(`#stat-${key}`, stats[key]);
    });
    setText("#completion-rate", `${stats.completionRate}%`);
    document.querySelector("#progress-fill").style.width = `${stats.completionRate}%`;
  }

  // One function to refresh the screen after any future change.
  function render() {
    renderStats();
    renderLibrary();
    renderHero();
    renderRecent("#recent-added", "dateAdded");
    renderRecent("#recent-played", "lastPlayed");
  }

  // Rejects damaged records so one bad entry can't break the page.
  function isValidGame(game) {
    return typeof game.title === "string" &&
      ["Backlog", "Playing", "Completed", "Dropped", "On Hold"].includes(game.status) &&
      Number.isFinite(game.hoursPlayed) && game.hoursPlayed >= 0;
  }

  // Database calls take time, so we "await" them before drawing.
  async function start() {
    try {
      await gameDB.open(sampleGames);
      games = (await gameDB.getAll()).map(normalizeGame).filter(isValidGame);
    } catch (error) {
      console.error("Database unavailable:", error);
      games = sampleGames;
      document.querySelector("#notice").hidden = false;
    }
    render();
  }

  start();
})();
