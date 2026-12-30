"use strict";

// Play history, live clock and friends. Needs a logged-in account.
window.cloudReady?.then(({ client, user }) => {
  const el = app.createElement;
  const check = ({ data, error }) => { if (error) throw error; return data; };
  const time = (minutes) => app.formatTime(minutes / 60);
  const day = (date) => new Date(date).toLocaleDateString("en-CA");
  const clock = (start) => {
    const s = Math.max(0, Math.floor((Date.now() - new Date(start)) / 1000));
    return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  };
  const panel = (title, ...content) => {
    const box = el("div", "panel");
    box.append(el("h3", "", title), ...content);
    return box;
  };
  const lines = (items, empty) => {
    if (!items.length) return el("p", "meta", empty);
    const list = el("ul", "lines");
    items.forEach((item) => list.append(el("li", "", item)));
    return list;
  };
  const button = (text, action) => {
    const node = el("button", "", text);
    node.type = "button";
    node.addEventListener("click", () => action().catch((error) => alert(error.message)));
    return node;
  };
  const page = (name, title) => {
    const section = el("section", "page");
    section.id = name;
    document.querySelector("main").append(section);
    const link = el("a", "", title);
    link.href = `#${name}`;
    document.querySelector("nav").append(link);
    return section;
  };
  const history_ = page("history", "History");
  const friends = page("friends", "Friends");
  let live = [];

  async function drawHistory() {
    const rows = check(await client.from("sessions").select("game, started, minutes").order("started", { ascending: false }).limit(1000));
    const sum = (list) => list.reduce((total, s) => total + s.minutes, 0);
    const byGame = Object.entries(rows.reduce((map, s) => ((map[s.game] ||= []).push(s), map), {}));

    const chart = el("div", "week");
    const week = [...Array(7)].map((_, i) => new Date(Date.now() - (6 - i) * 86400000));
    const totals = week.map((date) => sum(rows.filter((s) => day(s.started) === day(date))));
    week.forEach((date, i) => {
      const column = el("div");
      const bar = el("span");
      bar.style.height = `${(totals[i] / Math.max(1, ...totals)) * 100}px`;
      column.append(el("small", "", totals[i] ? time(totals[i]) : ""), bar, el("small", "", date.toLocaleDateString("en", { weekday: "short" })));
      chart.append(column);
    });

    const progress = byGame.map(([game, list]) => {
      const weeks = Math.max(1, Math.ceil((new Date(list[0].started) - new Date(list.at(-1).started)) / 604800000));
      return `${game}: ${list.length} sessions over ${weeks} week(s), ${time(sum(list))}`;
    });
    const stale = app.games.filter((g) => ["Playing", "On Hold", "Backlog"].includes(g.status) && g.hoursPlayed &&
      g.lastPlayed && Date.now() - new Date(g.lastPlayed) > 30 * 86400000).map((g) => `${g.title}: last played ${day(g.lastPlayed)}`);
    const year = new Date().getFullYear();
    const thisYear = rows.filter((s) => new Date(s.started).getFullYear() === year);
    const top = byGame.map(([game, list]) => [game, sum(list.filter((s) => thisYear.includes(s)))])
      .filter(([, m]) => m).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const finished = app.games.filter((g) => g.completedAt && new Date(g.completedAt).getFullYear() === year);

    history_.replaceChildren(el("h2", "", "Play history"),
      panel("Last 7 days", chart),
      panel("Haven’t touched in a month", lines(stale, "Nothing forgotten.")),
      panel(`${year} recap`, lines([`Time played: ${time(sum(thisYear))}`, `Games finished: ${finished.length}`,
        ...top.map(([game, m]) => `Top: ${game}, ${time(m)}`)], "")),
      panel("Progress per game", lines(progress, "No sessions yet.")),
      panel("Recent sessions", lines(rows.slice(0, 20).map((s) => `${day(s.started)}: ${s.game}, ${time(s.minutes)}`), "No sessions yet.")));
  }

  async function drawFriends() {
    const me = check(await client.from("profiles").select("username").eq("user_id", user.id).maybeSingle());
    const input = el("input");
    input.placeholder = me ? "Friend’s username" : "Choose your username";
    input.setAttribute("aria-label", input.placeholder);
    const send = button(me ? "Add friend" : "Save username", async () => {
      const name = input.value.trim();
      if (!me) check(await client.from("profiles").insert({ username: name }));
      else if (!check(await client.rpc("add_friend", { name }))) alert("No user with that name.");
      await drawFriends();
    });
    const form = el("div", "search");
    form.append(input, send);
    const list = check(await client.rpc("friends")).map((friend) => {
      const status = !friend.shares_me ? "Waiting for them to add you"
        : friend.playing ? `Playing ${friend.playing}, ${clock(friend.since)}` : "Not playing";
      const box = panel(friend.username, el("p", "meta", status));
      if (friend.shares_me) box.append(button("View library", async () => {
        const games = check(await client.rpc("friend_library", { friend: friend.friend_id }));
        box.append(lines(games.map((g) => `${g.title}: ${g.status}, ${time(g.hours * 60)}`), "No games yet."));
      }));
      box.append(friend.i_share
        ? button("Stop sharing with them", async () => {
            check(await client.from("shares").delete().eq("viewer_id", friend.friend_id));
            await drawFriends();
          })
        : button("Add back", async () => {
            check(await client.rpc("add_friend", { name: friend.username }));
            await drawFriends();
          }));
      return box;
    });
    friends.replaceChildren(el("h2", "", "Friends"),
      el("p", "meta", me ? `You are ${me.username}. Adding someone lets them see your library and what you’re playing.` : "Friends find you by username."),
      form, ...list);
  }

  // The live clock on your own cards.
  function paintLive() {
    document.querySelectorAll(".live").forEach((badge) => badge.remove());
    const clean = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    live.forEach((now) => {
      const game = app.games.find((g) => clean(g.title) === clean(now.game));
      const card = game && document.querySelector(`#game-grid [data-id="${CSS.escape(String(game.id))}"]`);
      if (card) card.append(el("p", "timer live", `● Playing ${clock(now.started)}`));
    });
  }
  async function loadLive() {
    live = check(await client.from("now_playing").select("game, started"));
    paintLive();
  }
  const previous = app.onRender;
  app.onRender = () => { previous?.(); paintLive(); };
  setInterval(paintLive, 1000);

  function show() {
    for (const [name, draw] of [["history", drawHistory], ["friends", drawFriends]]) {
      const on = location.hash === `#${name}`;
      document.body.classList.toggle(`${name}-page`, on);
      if (on) draw().catch((error) => alert(error.message));
    }
  }
  window.addEventListener("hashchange", show);
  show();

  // New hours from the bot appear without refreshing.
  client.channel("live")
    .on("postgres_changes", { event: "*", schema: "public", table: "now_playing" }, () => loadLive())
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "sessions" }, () => setTimeout(() => location.reload(), 3000))
    .subscribe();
  loadLive().catch(console.warn);
  setInterval(() => { loadLive().catch(console.warn); if (location.hash === "#friends" && document.activeElement?.tagName !== "INPUT") show(); }, 30000);

  // Sessions from the Start/Stop button go into the history too.
  window.logSession = async (game, started, hours) => {
    const minutes = Math.round(hours * 60);
    if (minutes) await client.from("sessions").insert({ game, started, minutes });
  };
});
