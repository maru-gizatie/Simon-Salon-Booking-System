const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
function createStore(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const db = new Database(file);
    db.pragma("journal_mode = WAL");

    db.exec(`
    CREATE TABLE IF NOT EXISTS appointments (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      ref         TEXT    NOT NULL UNIQUE,
      service_id  TEXT    NOT NULL,
      stylist     TEXT,
      date        TEXT    NOT NULL,
      slot        TEXT    NOT NULL,
      name        TEXT    NOT NULL,
      phone       TEXT    NOT NULL,
      note        TEXT,
      price       INTEGER,
      status      TEXT    NOT NULL DEFAULT 'pending',
      created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_appointments_date_slot ON appointments (date, slot);
  `);

    const stmts = {
        count: db.prepare(
            "SELECT COUNT(*) AS n FROM appointments WHERE date = ? AND slot = ? AND status != 'cancelled'",
        ),
        insert: db.prepare(`
      INSERT INTO appointments (ref, service_id, stylist, date, slot, name, phone, note, price)
      VALUES (@ref, @service_id, @stylist, @date, @slot, @name, @phone, @note, @price)
    `),
        byDate: db.prepare(`
      SELECT ref, service_id, stylist, date, slot, name, phone, note, price, status, created_at
      FROM appointments WHERE date = ? ORDER BY slot, created_at
    `),
        byRef: db.prepare(
            "SELECT ref, service_id, date, slot, status FROM appointments WHERE ref = ?",
        ),
        setStatus: db.prepare("UPDATE appointments SET status = ? WHERE ref = ?"),
    };
    const createTx = db.transaction((row, capacity) => {
        const { n } = stmts.count.get(row.date, row.slot);
        if (n >= capacity) return false;
        stmts.insert.run(row);
        return true;
    });

    return {
        countActive: (date, slot) => stmts.count.get(date, slot).n,
        createAppointment: (row, capacity) => createTx(row, capacity),
        listByDate: (date) => stmts.byDate.all(date),
        getByRef: (ref) => stmts.byRef.get(ref),
        setStatus: (ref, status) => stmts.setStatus.run(status, ref).changes > 0,
        close: () => db.close(),
    };
}

module.exports = { createStore };
