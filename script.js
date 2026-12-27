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
  function calculateStats(all) {
    const list = all.filter((game) => game.status !== "Wishlist"); // not owned yet
    const countStatus = (status) => list.filter((game) => game.status === status).length;
    const completed = countStatus("Completed");

    return {
      total: list.length,
      playing: countStatus("Playing"),
      completed,
      backlog: countStatus("Backlog"),
      dropped: countStatus("Dropped"),
      onhold: countStatus("On Hold"),
      hours: Math.round(list.reduce((sum, game) => sum + game.hoursPlayed, 0) * 100) / 100,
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

  // RAWG can send a smaller copy of an image, which loads much faster.
  const resized = (url, width) =>
    url.replace("media.rawg.io/media/games/", `media.rawg.io/media/resize/${width}/-/games/`);

  function createArt(source, title, width = 640) {
    const image = createElement("img");
    image.alt = ""; // decorative: the title is written next to it
    const small = source ? resized(source, width) : "";
    // If the small copy fails, try the original, then the placeholder.
    image.onerror = () => {
      if (source && image.getAttribute("src") !== source) { image.src = source; return; }
      image.onerror = null;
      image.src = makeArt(title);
    };
    if (width < 1280) image.loading = "lazy"; // load only when scrolled near
    image.decoding = "async";
    image.src = small || makeArt(title);
    return image;
  }

  function createCover(game) {
    const cover = createElement("div", "cover");
    cover.append(createArt(game.cover, game.title));
    return cover;
  }

  let slide = 0; // which "Playing" game the banner shows
  let slideTimer;

  function renderHero() {
    const playing = games.filter((game) => game.status === "Playing");
    const hero = document.querySelector("#hero");
    clearInterval(slideTimer); // never run two timers at once
    hero.hidden = !playing.length;
    if (!playing.length) return;

    const stillMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const dots = createElement("div", "dots");
    hero.replaceChildren(dots);

    // Wraps around: after the last slide comes the first.
    function show(index, direction = 0) {
      slide = (index + playing.length) % playing.length;
      const current = playing[slide];
      const text = createElement("div", "hero-text");
      text.append(
        createElement("h2", "", current.title),
        window.app.platformRow?.(current, false) ?? createElement("p", "meta", current.platform.join(", "))
      );
      const next = createElement("div", "slide");
      next.append(createArt(current.backgroundImage || current.cover, current.title, 1280), text);

      const old = [...hero.querySelectorAll(".slide")];
      const previous = old.pop();
      old.forEach((item) => item.remove()); // clear leftovers from fast clicks
      hero.insertBefore(next, dots);

      // direction 1 slides in from the right, -1 from the left.
      if (previous && direction && !stillMotion && previous.animate) {
        const timing = { duration: 600, easing: "ease-in-out", fill: "forwards" };
        next.animate([{ transform: `translateX(${100 * direction}%)` }, { transform: "translateX(0)" }], timing);
        previous.animate([{ transform: "translateX(0)" }, { transform: `translateX(${-100 * direction}%)` }], timing)
          .onfinish = () => previous.remove();
      } else {
        previous?.remove();
      }
      [...dots.children].forEach((dot, number) => dot.setAttribute("aria-current", String(number === slide)));
    }

    if (playing.length > 1 && playing.length <= 5) { // too many dots look cluttered
      playing.forEach((game, number) => {
        const dot = createElement("button");
        dot.setAttribute("aria-label", `Show ${game.title}`);
        dot.addEventListener("click", () => {
          if (number !== slide) show(number, number > slide ? 1 : -1);
        });
        dots.append(dot);
      });
    }

    show(slide);
    if (playing.length > 1 && !stillMotion) {
      slideTimer = setInterval(() => {
        if (!hero.matches(":hover, :focus-within")) show(slide + 1, 1); // pause while in use
      }, 5000);
    }
  }

// "Today", "Yesterday", "4 days ago", then the date itself.
  function ago(value) {
    const day = (date) => new Date(new Date(date).toLocaleDateString("en-CA"));
    const days = Math.round((day(Date.now()) - day(value)) / 86400000);
    if (days === 0) return "Today";
    if (days === 1) return "Yesterday";
    return days > 1 && days < 7 ? `${days} days ago` : new Date(value).toLocaleDateString("en-CA");
  }

  // Newest first by any date field; games without that date are left out.
  function renderRecent(selector, field) {
    const rows = games
      .filter((game) => game[field])
      .sort((a, b) => b[field].localeCompare(a[field]))
      .slice(0, 3)
      .map((game) => {
        const row = createElement("li");
        const open = createElement("button", "recent-row");
        open.type = "button";
        const text = createElement("span", "recent-text");
        text.append(createElement("strong", "", game.title),
          createElement("span", "meta", `${game.status} · ${formatTime(game.hoursPlayed)}`));
        open.append(createArt(game.cover, game.title, 420), text, createElement("span", "meta", ago(game[field])));
        open.addEventListener("click", () => window.app.openDetails?.(game));
        row.append(open);
        return row;
      });
    if (!rows.length) rows.push(createElement("li", "meta", "Nothing recorded yet."));
    document.querySelector(selector).replaceChildren(...rows);
  }

  // Change status straight from the card.
  function createStatusSelect(game) {
    const select = createElement("select", `status status-${game.status.toLowerCase().replace(" ", "-")}`);
    select.setAttribute("aria-label", `Status of ${game.title}`);
    ["Backlog", "Playing", "Completed", "Dropped", "On Hold", "Wishlist"]
      .forEach((status) => select.add(new Option(status, status)));
    select.value = game.status;
    select.addEventListener("change", async () => {
      const previous = game.status;
      game.status = select.value;
      stampCompletion(game, previous);
      try {
        await gameDB.save(game);
      } catch (error) {
        game.status = previous;
        alert("Could not save the new status.");
      }
      render();
    });
    return select;
  }

  // First click asks, second click removes.
  function createRemoveButton(game) {
    const button = createElement("button", "remove", "Remove");
    button.setAttribute("aria-label", `Remove ${game.title}`);
    button.addEventListener("click", async () => {
      if (button.textContent === "Remove") {
        button.textContent = "Confirm";
        button.setAttribute("aria-label", `Confirm removing ${game.title}`);
        return;
      }
      try {
        await gameDB.remove(game.id);
        games = games.filter((item) => item !== game);
        render();
      } catch (error) {
        alert("Could not remove the game.");
      }
    });
    // Moving away cancels.
    button.addEventListener("blur", () => {
      button.textContent = "Remove";
      button.setAttribute("aria-label", `Remove ${game.title}`);
    });
    return button;
  }

  function createGameCard(game) {
    const card = createElement("li", "card");
    card.dataset.id = game.id;
    const body = createElement("div", "card-body");
    const footer = createElement("div", "card-footer");

    footer.append(
      createStatusSelect(game),
      createElement("span", "meta", formatTime(game.hoursPlayed))
    );
    body.append(
      createElement("h3", "", game.title),
      createElement("p", "meta", `${game.genre}, ${game.platform.slice(0, 2).join(", ")}`),
      footer
    );
    const edit = createElement("button", "", "Edit");
    edit.setAttribute("aria-label", `Edit ${game.title}`);
    edit.addEventListener("click", () => openForm(game));
    const actions = createElement("div", "actions");
    actions.append(edit, createRemoveButton(game));
    body.append(actions);
    // Everything except the title moves into a panel shown on hover or focus.
    const details = createElement("div", "details");
    details.append(...[...body.children].slice(1));
    card.append(createCover(game), details, body);
    return card;
  }

  function renderLibrary() {
    const grid = document.querySelector("#game-grid");
    grid.replaceChildren(...games.map(createGameCard));
  }

// 1.5 hours is shown as "1h 30m".
  function formatTime(hours) {
    const minutes = Math.round(hours * 60);
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  }

  function renderStats() {
    const stats = calculateStats(games);
    const setText = (selector, value) => {
      document.querySelector(selector).textContent = value;
    };

    ["total", "playing", "completed", "backlog", "dropped", "onhold", "hours"].forEach((key) => {
      setText(`#stat-${key}`, key === "hours" ? formatTime(stats[key]) : stats[key]);
    });
    setText("#completion-rate", `${stats.completionRate}%`);
    document.querySelector("#progress-fill").style.width = `${stats.completionRate}%`;
  }

  // One function to refresh the screen after any future change.
  function render() {
    renderStats();
    renderLibrary();
    renderHero();
    window.app.onRender?.();
    renderRecent("#recent-added", "dateAdded");
    renderRecent("#recent-played", "lastPlayed");
  }

  // Rejects damaged records so one bad entry can't break the page.
  function isValidGame(game) {
    return typeof game.title === "string" &&
      ["Backlog", "Playing", "Completed", "Dropped", "On Hold", "Wishlist"].includes(game.status) &&
      Number.isFinite(game.hoursPlayed) && game.hoursPlayed >= 0;
  }

// ---------- RAWG import ----------
  // Converts RAWG's data into the shape our app uses.
  function fromRawg(data) {
    return {
      externalId: String(data.id),
      releaseDate: data.released || "",
      cover: data.background_image || "",
      backgroundImage: data.background_image || "",
    };
  }

  const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
  const inLibrary = (result) => games.some((game) =>
    game.externalId === String(result.id) || sameName(game.title, result.name));

  async function addGame(result, button) {
    button.disabled = true;
    button.textContent = "Adding";
    try {
      const data = await rawg.details(result.id);
      const names = (list) => (list || []).map((item) => item.name).join(", ");
      const game = normalizeGame({
        ...fromRawg(data),
        id: `rawg-${data.id}`,
        title: data.name,
        genre: data.genres?.[0]?.name || "Unknown",
        platform: (data.platforms || []).map((item) => item.platform.name),
        developer: names(data.developers),
        publisher: names(data.publishers),
        description: data.description_raw || "",
        status: "Backlog",
        hoursPlayed: 0,
        dateAdded: new Date().toISOString(),
      });
      await gameDB.save(game); // save first, then show it
      games.push(game);
      render();
      button.textContent = "In library";
    } catch (error) {
      console.error(error);
      button.disabled = false;
      button.textContent = "Failed, try again";
    }
  }

  function createResult(result) {
    const card = createElement("li", "card");
    const cover = createElement("div", "cover");
    cover.append(createArt(result.background_image, result.name));
    const body = createElement("div", "card-body");
    const button = createElement("button", "", inLibrary(result) ? "In library" : "Add to library");
    button.disabled = inLibrary(result);
    button.addEventListener("click", () => addGame(result, button));
    body.append(createElement("h3", "", result.name),
      createElement("p", "meta", (result.released || "").slice(0, 4)), button);
    card.append(cover, body);
    return card;
  }

  document.querySelector("#search-form").addEventListener("submit", async (event) => {
    event.preventDefault(); // stop the page from reloading
    const title = document.querySelector("#search-input").value.trim();
    const message = document.querySelector("#search-message");
    if (!title) return;
    message.textContent = "Searching";
    try {
      const results = await rawg.search(title);
      if (title !== document.querySelector("#search-input").value.trim()) return; // outdated reply
      message.textContent = results.length ? "" : "No games found. Try another title.";
      document.querySelector("#search-results").replaceChildren(...results.map(createResult));
    } catch (error) {
      message.textContent = `Search failed. ${error.message}`;
    }
  });

  // Gets images for saved games that have none. Saved, so it happens only once.
  async function fillMissingCovers() {
    for (const game of games.filter((item) => !item.cover)) {
      try {
        const match = (await rawg.search(game.title)).find((item) => sameName(item.name, game.title));
        if (!match) continue;
        Object.assign(game, fromRawg(match));
        await gameDB.save(game);
        render();
      } catch (error) {
        console.warn("Could not fetch cover:", error.message);
        return;
      }
    }
  }

// ---------- Add, edit and delete ----------
  const dialog = document.querySelector("#game-dialog");
  const form = document.querySelector("#game-form");
  const deleteButton = document.querySelector("#delete-button");
  const formMessage = document.querySelector("#form-message");
  const field = (name) => form.elements.namedItem(name);
  let editing = null; // the game being edited, or null when adding

  function openForm(game = null) {
    editing = game;
    form.reset();
    formMessage.textContent = "";
    deleteButton.textContent = "Delete";
    deleteButton.hidden = !game;
    document.querySelector("#dialog-title").textContent = game ? "Edit game" : "Add a game";
    if (game) {
      ["title", "genre", "status", "hoursPlayed", "rating", "cover", "review"]
        .forEach((name) => { field(name).value = game[name] ?? ""; });
      field("platform").value = game.platform.join(", ");
    }
    dialog.showModal();
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = (name) => field(name).value.trim();
    const title = value("title");
    if (!title) {
      formMessage.textContent = "Enter a title.";
      return;
    }
    if (games.some((game) => game !== editing && sameName(game.title, title))) {
      formMessage.textContent = "That game is already in your library.";
      return;
    }
    const hours = Number(value("hoursPlayed"));
    const game = normalizeGame({
      ...(editing || { id: `manual-${Date.now()}`, dateAdded: new Date().toISOString() }),
      title,
      genre: value("genre") || "Unknown",
      platform: value("platform").split(",").map((item) => item.trim()).filter(Boolean),
      status: value("status"),
      hoursPlayed: hours,
      rating: value("rating") ? Number(value("rating")) : null,
      cover: value("cover"),
      review: value("review"),
    });
    if (editing && hours !== editing.hoursPlayed) {
      game.playtimeSource = "manual";
      if (hours > editing.hoursPlayed) game.lastPlayed = new Date().toISOString();
    }
    stampCompletion(game, editing?.status);
    try {
      await gameDB.save(game);
      games = editing ? games.map((item) => (item === editing ? game : item)) : [...games, game];
      dialog.close();
      render();
    } catch (error) {
      formMessage.textContent = "Could not save the game.";
    }
  });

  // Two clicks to delete, so one slip can't remove a game.
  deleteButton.addEventListener("click", async () => {
    if (deleteButton.textContent === "Delete") {
      deleteButton.textContent = "Confirm delete";
      return;
    }
    try {
      await gameDB.remove(editing.id);
      games = games.filter((item) => item !== editing);
      dialog.close();
      render();
    } catch (error) {
      formMessage.textContent = "Could not delete the game.";
    }
  });

  document.querySelector("#add-manual").addEventListener("click", () => openForm());
  document.querySelector("#cancel-button").addEventListener("click", () => dialog.close());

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
    await fillMissingCovers();
  }

  // Remembers when a game was finished, for the yearly recap.
  function stampCompletion(game, previous) {
    if (game.status !== "Completed") delete game.completedAt;
    else if (previous !== "Completed") game.completedAt = new Date().toISOString();
  }

  // What features.js is allowed to use.
  window.app = { formatTime, get games() { return games; }, render, createElement, isValidGame, normalizeGame };

  start();
})();
