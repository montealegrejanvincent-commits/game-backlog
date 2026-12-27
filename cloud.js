"use strict";

// Login and cloud storage. Does nothing until cloud-config.js is filled in.
(() => {
  if (!CLOUD.url || !CLOUD.publishableKey || !window.supabase) return;
  const client = window.supabase.createClient(CLOUD.url, CLOUD.publishableKey);
  const table = () => client.from("games");
  const check = ({ data, error }) => { if (error) throw error; return data; };

  function showLogin() {
    return new Promise((resolve) => {
      const screen = document.createElement("div");
      screen.className = "login";
      screen.innerHTML = `<form>
        <p class="logo">BACKLOG</p>
        <label>Email <input name="email" type="email" autocomplete="email" required></label>
        <label>Password <input name="password" type="password" minlength="6" autocomplete="current-password" required></label>
        <p role="alert"></p>
        <button name="action" value="in">Log in</button>
        <button name="action" value="up">Create account</button>
      </form>`;
      document.body.append(screen);
      screen.querySelector("form").addEventListener("submit", async (event) => {
        event.preventDefault();
        const fields = event.target.elements;
        const message = screen.querySelector("[role=alert]");
        const login = { email: fields.namedItem("email").value, password: fields.namedItem("password").value };
        message.textContent = "Please wait";
        const { data, error } = event.submitter?.value === "up"
          ? await client.auth.signUp(login)
          : await client.auth.signInWithPassword(login);
        if (error) message.textContent = error.message;
        else if (!data.session) message.textContent = "Check your email to confirm, then log in.";
        else { screen.remove(); resolve(); }
      });
    });
  }

  // On a hosted copy there is no config.js, so keep the RAWG key in this browser.
  function ensureRawgKey() {
    if (typeof CONFIG !== "undefined") return;
    let key = localStorage.getItem("rawg-key");
    if (!key) {
      key = prompt("Paste your RAWG API key to enable game search (stored only in this browser):");
      if (!key) return;
      localStorage.setItem("rawg-key", key.trim());
    }
    window.CONFIG = { RAWG_API_KEY: key.trim() };
  }

  function addLogout() {
    const button = document.createElement("button");
    button.textContent = "Log out";
    button.addEventListener("click", async () => {
      await client.auth.signOut();
      location.reload();
    });
    document.querySelector(".sidebar").append(button);
  }

  // Swap the data layer: the rest of the app doesn't need to change.
  Object.assign(gameDB, {
    open: async () => {
      const { data } = await client.auth.getSession(); // stays logged in
      if (!data.session) await showLogin();
      ensureRawgKey();
      addLogout();
    },
    getAll: async () => check(await table().select("data")).map((row) => row.data),
    save: async (game) => check(await table().upsert({ id: String(game.id), data: game })),
    remove: async (id) => check(await table().delete().eq("id", String(id))),
  });
})();
