"use strict";

// The only file that talks to RAWG.
const rawg = (() => {
  async function request(path, params = {}) {
    // Logged in: ask our server function, which holds the key.
    if (window.rawgProxy) return window.rawgProxy(path, params);
    if (typeof CONFIG === "undefined") throw new Error("config.js is missing.");
    const query = new URLSearchParams({ key: CONFIG.RAWG_API_KEY, ...params });
    const response = await fetch(`https://api.rawg.io/api/${path}?${query}`);
    // fetch only rejects on network failure, so check the status ourselves.
    if (!response.ok) throw new Error(`RAWG replied with error ${response.status}.`);
    return response.json();
  }

  return {
    search: async (title) => (await request("games", { search: title, page_size: 6 })).results,
    details: (id) => request(`games/${id}`),
  };
})();
