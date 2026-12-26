"use strict";

// Data layer: the only file that talks to the database.
const gameDB = (() => {
  const DB_NAME = "backlog";
  const STORE = "games";
  let connection;

  function open(seedGames) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);

      // Runs only when the database is first created (or the version rises).
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE, { keyPath: "id" });
        seedGames.forEach((game) => store.add(game));
      };
      request.onsuccess = () => {
        connection = request.result;
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
  }

  // Runs one operation in a transaction and resolves when it has committed.
  function run(mode, operation) {
    return new Promise((resolve, reject) => {
      const transaction = connection.transaction(STORE, mode);
      const request = operation(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  return {
    open,
    getAll: () => run("readonly", (store) => store.getAll()),
    save: (game) => run("readwrite", (store) => store.put(game)), // add or update
    remove: (id) => run("readwrite", (store) => store.delete(id)),
  };
})();
