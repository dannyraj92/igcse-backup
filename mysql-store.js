// The application still works with one object-shaped snapshot. Each top-level
// collection is stored as ordered SQL records; settings live in a metadata row.
// Locking that row makes a complete read/modify/write operation one transaction.
const FORMAT = 1;
const META_TABLE = "igcse_storage_meta";
const RECORDS_TABLE = "igcse_storage_records";
const EMPTY_ROOT = JSON.stringify({ format: FORMAT, initialised: false, values: {}, collections: [] });
const VALID_ROOT_KEY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

function storageError(message, code = "STORAGE_INVALID") {
  return Object.assign(new Error(message), { code });
}

async function databaseCall(operation) {
  try { return await operation(); }
  catch {
    // Driver errors can include SQL parameters, passwords or whole customer
    // records. Do not retain the original message, cause or driver properties.
    throw Object.assign(storageError(
      "The database request could not be completed. Please try again.",
      "STORAGE_DATABASE",
    ), { statusCode: 503 });
  }
}

function synchronous(result) {
  if (result && typeof result.then === "function") {
    // Do not leave a rejected async callback as an unhandled rejection.
    Promise.resolve(result).catch(() => {});
    throw storageError("Database update callbacks must be synchronous.", "STORAGE_ASYNC_MUTATOR");
  }
  return result;
}

function encode(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw storageError("The database snapshot must be an object.");
  }
  // Serialising first rejects cycles/BigInt and isolates the caller's objects.
  let plain;
  try { plain = JSON.parse(JSON.stringify(snapshot)); }
  catch { throw storageError("The database snapshot cannot be saved."); }
  const values = {};
  const collections = [];
  const records = [];
  for (const [key, value] of Object.entries(plain)) {
    if (!VALID_ROOT_KEY.test(key)) {
      throw storageError("The database snapshot contains an invalid collection name.");
    }
    if (Array.isArray(value)) {
      collections.push(key);
      value.forEach((item, index) => records.push([key, index, JSON.stringify(item)]));
    } else {
      Object.defineProperty(values, key, { value, enumerable: true, writable: true, configurable: true });
    }
  }
  return { root: JSON.stringify({ format: FORMAT, initialised: true, values, collections }), records };
}

function decode(rootText, rows) {
  let root;
  try { root = typeof rootText === "string" ? JSON.parse(rootText) : rootText; }
  catch { throw storageError("The saved database metadata could not be read."); }
  if (!root || root.format !== FORMAT || typeof root.initialised !== "boolean" ||
      !root.values || typeof root.values !== "object" || Array.isArray(root.values) ||
      Object.keys(root.values).some((name) => !VALID_ROOT_KEY.test(name)) ||
      !Array.isArray(root.collections) || new Set(root.collections).size !== root.collections.length ||
      root.collections.some((name) => typeof name !== "string" || !VALID_ROOT_KEY.test(name)) ||
      root.collections.some((name) => Object.hasOwn(root.values, name))) {
    throw storageError("The saved database format is not supported.");
  }
  const snapshot = { ...root.values };
  for (const name of root.collections) snapshot[name] = [];
  for (const row of rows) {
    const list = snapshot[row.collection_name];
    if (!root.collections.includes(row.collection_name) || !Array.isArray(list) ||
        !Number.isSafeInteger(Number(row.item_index)) || Number(row.item_index) !== list.length) {
      throw storageError("The saved database collection is incomplete.");
    }
    try { list.push(typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload); }
    catch { throw storageError("A saved database record could not be read."); }
  }
  return { initialised: root.initialised, snapshot };
}

async function createMysqlStore(options = {}) {
  const { pool, databaseFactory, normalise, storagePath } = options;
  if (!pool || typeof pool.getConnection !== "function" || typeof pool.execute !== "function") {
    throw storageError("A MySQL connection pool is required.", "STORAGE_CONFIGURATION");
  }
  let closed = false;

  async function transaction(write, operation) {
    if (closed) throw storageError("The database connection is closed.", "STORAGE_CLOSED");
    const connection = await databaseCall(() => pool.getConnection());
    let begun = false;
    let failed = false;
    let discardConnection = false;
    try {
      // Explicit isolation also protects consistent read snapshots when the
      // hosting provider's default is READ COMMITTED.
      await databaseCall(() => connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"));
      await databaseCall(() => connection.beginTransaction());
      begun = true;
      const [metadata] = await databaseCall(() => connection.execute(
        `SELECT root_json, revision FROM ${META_TABLE} WHERE id = 1${write ? " FOR UPDATE" : ""}`,
      ));
      if (metadata.length !== 1) throw storageError("The database metadata is missing.");
      const [records] = await databaseCall(() => connection.execute(
        `SELECT collection_name, item_index, payload FROM ${RECORDS_TABLE} ORDER BY collection_name, item_index`,
      ));
      const state = decode(metadata[0].root_json, records);
      state.revision = Number(metadata[0].revision);
      if (!Number.isSafeInteger(state.revision) || state.revision < 0) {
        throw storageError("The database revision is invalid.");
      }
      const result = await operation(connection, state);
      await databaseCall(() => connection.commit());
      begun = false;
      return result;
    } catch (error) {
      failed = true;
      if (begun) {
        try { await databaseCall(() => connection.rollback()); }
        catch { discardConnection = true; }
      }
      throw error;
    } finally {
      // A failed rollback may leave an open transaction. It must never be
      // handed to another request through the connection pool.
      try {
        await databaseCall(() => discardConnection ? connection.destroy() : connection.release());
      }
      catch (error) { if (!failed) throw error; }
    }
  }

  async function save(connection, snapshot) {
    const encoded = encode(snapshot);
    // Replace the ordered records within the same transaction as the root.
    // No partial collection or partial purchase can become visible to readers.
    await databaseCall(() => connection.execute(`DELETE FROM ${RECORDS_TABLE}`));
    for (let offset = 0; offset < encoded.records.length; offset += 100) {
      const records = encoded.records.slice(offset, offset + 100);
      await databaseCall(() => connection.execute(
        `INSERT INTO ${RECORDS_TABLE} (collection_name, item_index, payload) VALUES ${records.map(() => "(?, ?, ?)").join(", ")}`,
        records.flat(),
      ));
    }
    await databaseCall(() => connection.execute(
      `UPDATE ${META_TABLE} SET root_json = ?, revision = revision + 1 WHERE id = 1`, [encoded.root],
    ));
  }

  try {
    await databaseCall(() => pool.execute(`CREATE TABLE IF NOT EXISTS ${META_TABLE} (
      id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
      root_json LONGTEXT NOT NULL,
      revision BIGINT UNSIGNED NOT NULL DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`));
    await databaseCall(() => pool.execute(`CREATE TABLE IF NOT EXISTS ${RECORDS_TABLE} (
      collection_name VARCHAR(64) NOT NULL,
      item_index INT UNSIGNED NOT NULL,
      payload LONGTEXT NOT NULL,
      PRIMARY KEY (collection_name, item_index)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`));
    await databaseCall(() => pool.execute(
      `INSERT IGNORE INTO ${META_TABLE} (id, root_json, revision) VALUES (1, ?, 0)`, [EMPTY_ROOT],
    ));
    await transaction(true, async (connection, state) => {
      let snapshot = state.snapshot;
      let changed = false;
      if (!state.initialised) {
        if (Object.keys(snapshot).length) throw storageError("The database cannot be initialised over existing records.");
        if (options.existingOnly === true) {
          throw storageError("The production database has not been initialised.", "STORAGE_NOT_INITIALISED");
        }
        if (typeof databaseFactory !== "function") {
          throw storageError("A new database requires an administrator setup.", "STORAGE_CONFIGURATION");
        }
        snapshot = synchronous(databaseFactory());
        changed = true;
      }
      if (normalise) changed = Boolean(synchronous(normalise(snapshot))) || changed;
      if (changed) await save(connection, snapshot);
    });
  } catch (error) {
    // Never fall back to a JSON file or silently create replacement accounts.
    if (options.closePool !== false) {
      try { await databaseCall(() => pool.end()); } catch {}
    }
    throw error;
  }

  async function read() {
    return transaction(false, async (_connection, state) => {
      if (!state.initialised) throw storageError("The database has not been initialised.");
      return state.snapshot;
    });
  }

  async function update(mutator) {
    if (typeof mutator !== "function") throw storageError("A database update callback is required.");
    return transaction(true, async (connection, state) => {
      if (!state.initialised) throw storageError("The database has not been initialised.");
      const result = synchronous(mutator(state.snapshot));
      await save(connection, state.snapshot);
      return result;
    });
  }

  async function replaceSnapshot(snapshot, { expectedRevision } = {}) {
    // Validate the replacement before opening a transaction.
    const encoded = encode(snapshot);
    const replacement = decode(encoded.root, encoded.records.map(([collection_name, item_index, payload]) =>
      ({ collection_name, item_index, payload }))).snapshot;
    return transaction(true, async (connection, state) => {
      if (expectedRevision !== undefined && state.revision !== expectedRevision) {
        throw storageError("The database changed before restoration. Stop the app and try again.", "STORAGE_CONFLICT");
      }
      await save(connection, replacement);
      return { revision: state.revision + 1 };
    });
  }

  async function health() {
    return transaction(false, async (_connection, state) => ({
      driver: "mysql", initialised: state.initialised, revision: state.revision,
    }));
  }

  async function close() {
    if (closed) return;
    closed = true;
    if (options.closePool !== false) await databaseCall(() => pool.end());
  }

  return { driver: "mysql", storagePath, read, update, exportSnapshot: read, replaceSnapshot, health, close };
}

module.exports = { createMysqlStore };
