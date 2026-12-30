"use strict";

// Login and cloud storage. Does nothing until cloud-config.js is filled in.
(() => {
  if (!CLOUD.url || !CLOUD.publishableKey || !window.supabase) return;
  // A failed email link leaves "#error=..." in the address. On refresh Supabase
  // reads it as a failed login and deletes your session, so remove it first.
  if (location.hash.includes("error_description=")) {
    alert(new URLSearchParams(location.hash.slice(1)).get("error_description"));
    history.replaceState(null, "", location.pathname + location.search);
  }
  const client = window.supabase.createClient(CLOUD.url, CLOUD.publishableKey);
  const table = () => client.from("games");
  let ready;
  window.cloudReady = new Promise((resolve) => { ready = resolve; });
  const check = ({ data, error }) => { if (error) throw error; return data; };

  // A password box with its own Show/Hide button.
  const passwordField = (label, name, mode) => `
    <label>${label}
      <span class="password">
        <input name="${name}" type="password" minlength="8" autocomplete="${mode}" required>
        <button type="button" class="reveal" aria-pressed="false">Show</button>
      </span>
    </label>`;

  const views = {
    login: () => `
      <h1>Log in</h1>
      <label>Email <input name="email" type="email" autocomplete="email" required></label>
      ${passwordField("Password", "password", "current-password")}
      <p role="alert"></p>
      <button>Log in</button>
      <p class="switch">Don’t have an account? <a href="#signup">Sign up</a></p>`,
    signup: () => `
      <h1>Create your account</h1>
      <label>Username <input name="username" autocomplete="username" minlength="3" maxlength="20"
        pattern="[A-Za-z0-9_]+" title="Letters, numbers and underscores" required></label>
      <label>Email <input name="email" type="email" autocomplete="email" required></label>
      ${passwordField("Password (8 or more characters)", "password", "new-password")}
      ${passwordField("Confirm password", "confirm", "new-password")}
      <p role="alert"></p>
      <button>Create account</button>
      <p class="switch">Already have an account? <a href="#login">Log in</a></p>`,
  };

  function showLogin() {
    return new Promise((resolve) => {
      const screen = document.createElement("div");
      screen.className = "login";
      const form = document.createElement("form");
      screen.append(form);
      document.body.append(screen);
      let view;
      let notice = "";

      // The address decides which page is shown: #signup or anything else.
      function draw() {
        view = location.hash === "#signup" ? "signup" : "login";
        form.innerHTML = `<p class="logo">BACKLOG</p>` + views[view]();
        form.querySelector("[role=alert]").textContent = notice;
        notice = "";
      }
      window.addEventListener("hashchange", draw);
      draw();

      // One listener handles every Show button.
      form.addEventListener("click", (event) => {
        const button = event.target.closest(".reveal");
        if (!button) return;
        const input = button.previousElementSibling;
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        button.textContent = show ? "Hide" : "Show";
        button.setAttribute("aria-pressed", String(show));
      });

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const value = (name) => form.elements.namedItem(name)?.value;
        const message = form.querySelector("[role=alert]");
        const login = { email: value("email"), password: value("password") };
        if (view === "signup" && login.password !== value("confirm")) {
          message.textContent = "The passwords don’t match.";
          return;
        }
        message.textContent = "Please wait";
        const { data, error } = view === "signup"
          ? await client.auth.signUp({ ...login, options: {
              data: { username: value("username") },
              emailRedirectTo: location.origin + location.pathname } })
          : await client.auth.signInWithPassword(login);
        if (error) {
          message.textContent = error.message;
        } else if (!data.session) {
          notice = "Check your email to confirm, then log in.";
          location.hash = "login";
        } else {
          window.removeEventListener("hashchange", draw);
          history.replaceState(null, "", location.pathname);
          screen.remove();
          resolve(data.session);
        }
      });
    });
  }

  // Connecting proves the Discord account is yours; the bot then records its games.
  async function addDiscord() {
    const { data, error } = await client.auth.getUserIdentities();
    if (error) return;
    const linked = data.identities.find((identity) => identity.provider === "discord");
    const button = document.createElement("button");
    button.textContent = linked ? "Disconnect Discord" : "Connect Discord";
    button.addEventListener("click", async () => {
      const question = linked
        ? "Stop recording your Discord playtime?"
        : "BACKLOG's bot will record which games you play on Discord, and when, to add up your hours. Connect?";
      if (!confirm(question)) return;
      const result = linked
        ? await client.auth.unlinkIdentity(linked)
        : await client.auth.linkIdentity({ provider: "discord", options: { redirectTo: location.origin + location.pathname } });
      if (result.error) alert(result.error.message);
      else if (linked) location.reload();
    });
    document.querySelector(".sidebar").append(button);
  }

  function addLogout(username) {
    if (username) {
      const hello = document.createElement("span");
      hello.textContent = `Hi, ${username}`;
      document.querySelector(".sidebar").append(hello);
    }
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
      const session = data.session || await showLogin();
      localStorage.removeItem("rawg-key"); // no longer needed
      window.rawgProxy = async (path, params) =>
        check(await client.functions.invoke("rawg", { body: { path, params } }));
      await addDiscord();
      addLogout(session.user?.user_metadata?.username);
      ready({ client, user: session.user });
    },
    getAll: async () => check(await table().select("data")).map((row) => row.data),
    save: async (game) => check(await table().upsert({ id: String(game.id), data: game })),
    saveMany: async (games) => check(await table().upsert(games.map((game) => ({ id: String(game.id), data: game })))),
    remove: async (id) => check(await table().delete().eq("id", String(id))),
  });
})();
