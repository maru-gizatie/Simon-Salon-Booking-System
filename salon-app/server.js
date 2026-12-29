/**
 * Salon booking server.
 * Serves the salon website and the appointment API.
 *
 * Public API:
 *   GET  /api/availability?date=YYYY-MM-DD   which time slots are full
 *   POST /api/appointments                   create a booking request
 *   GET  /api/appointments/:ref              check the status of a booking
 *
 * Admin API (header: x-admin-token):
 *   GET   /api/admin/appointments?date=...   list bookings for a day
 *   PATCH /api/admin/appointments/:ref       set status: pending | confirmed | cancelled
 */
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { createStore } = require("./db");

/* ===================== CONFIG ===================== */
const CONFIG = {
    port: Number(process.env.PORT) || 3000,
    dbPath: process.env.DB_PATH || "./data/salon.sqlite",
    adminToken: process.env.ADMIN_TOKEN || "",
    capacityPerSlot: Number(process.env.CAPACITY_PER_SLOT) || 2,
    maxDaysAhead: 90,
    timeZone: "Africa/Addis_Ababa",
    // Keep these IDs in sync with the services and time slots in public/index.html
    serviceIds: ["cut", "color", "bal", "braid", "cornrow", "treat", "keratin", "shave"],
    slotIds: ["morning", "afternoon", "evening"],
    statuses: ["pending", "confirmed", "cancelled"],
};

const store = createStore(CONFIG.dbPath);
const app = express();
app.disable("x-powered-by");

// The page uses inline scripts and styles, so the Content-Security-Policy is turned off.
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "20kb" }));

// One log line per request, without personal data
app.use((req, res, next) => {
    const started = Date.now();
    res.on("finish", () => {
        console.log(
            `${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - started}ms`,
        );
    });
    next();
});

app.use(express.static(path.join(__dirname, "public")));

const bookLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        error: { code: "rate_limited", message: "Too many requests. Please try again later." },
    },
});

/* ===================== HELPERS ===================== */
function fail(res, status, code, message) {
    return res.status(status).json({ error: { code, message } });
}

/** Today's date in Ethiopia as YYYY-MM-DD */
function todayISO() {
    return new Date().toLocaleDateString("en-CA", { timeZone: CONFIG.timeZone });
}

/** Returns an error message, or null when the date is valid. */
function checkDate(date) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return "Please choose a valid date.";
    }
    const day = Date.parse(date + "T00:00:00Z");
    if (Number.isNaN(day)) return "Please choose a valid date.";
    const today = Date.parse(todayISO() + "T00:00:00Z");
    if (day < today) return "That date has passed. Choose today or later.";
    if (day > today + CONFIG.maxDaysAhead * 86400000) {
        return `You can book up to ${CONFIG.maxDaysAhead} days ahead.`;
    }
    return null;
}

/** Short, readable reference code, for example SAL-0427-3F9A2C */
function makeRef() {
    const d = new Date();
    const mmdd = String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
    return `SAL-${mmdd}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

/** Admin check with a constant-time comparison */
function requireAdmin(req, res, next) {
    if (!CONFIG.adminToken) {
        return fail(
            res,
            503,
            "admin_disabled",
            "Admin is not set up. Add ADMIN_TOKEN to the .env file.",
        );
    }
    const given = Buffer.from(String(req.get("x-admin-token") || ""));
    const expected = Buffer.from(CONFIG.adminToken);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
        return fail(res, 401, "unauthorized", "Wrong admin token.");
    }
    next();
}

/* ===================== PUBLIC API ===================== */
app.get("/healthz", (req, res) => res.json({ ok: true }));

app.get("/api/availability", (req, res) => {
    const date = req.query.date;
    const problem = checkDate(date);
    if (problem) return fail(res, 400, "bad_date", problem);

    const full = {};
    for (const slot of CONFIG.slotIds) {
        if (store.countActive(date, slot) >= CONFIG.capacityPerSlot) full[slot] = true;
    }
    res.json({ date, capacityPerSlot: CONFIG.capacityPerSlot, full });
});

app.post("/api/appointments", bookLimiter, (req, res) => {
    const body = req.body || {};
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const phone = typeof body.phone === "string" ? body.phone.replace(/[\s-]/g, "") : "";
    const note = typeof body.note === "string" ? body.note.trim() : "";
    const stylist =
        typeof body.stylist === "string" && body.stylist.trim() ? body.stylist.trim() : null;
    const price =
        Number.isInteger(body.price) && body.price >= 0 && body.price < 1000000 ? body.price : null;

    if (!CONFIG.serviceIds.includes(body.service)) {
        return fail(res, 400, "bad_service", "Please choose a valid service.");
    }
    if (!CONFIG.slotIds.includes(body.time)) {
        return fail(res, 400, "bad_time", "Please choose a valid time.");
    }
    const dateProblem = checkDate(body.date);
    if (dateProblem) return fail(res, 400, "bad_date", dateProblem);
    if (name.length < 3 || name.length > 60) {
        return fail(res, 400, "bad_name", "Please enter your full name.");
    }
    if (!/^(09\d{8}|\+2519\d{8}|2519\d{8})$/.test(phone)) {
        return fail(
            res,
            400,
            "bad_phone",
            "Enter a valid Ethiopian phone number, for example 0912345678.",
        );
    }
    if (note.length > 200)
        return fail(res, 400, "bad_note", "The note can be at most 200 characters.");
    if (stylist && stylist.length > 60)
        return fail(res, 400, "bad_stylist", "Stylist name is too long.");

    const ref = makeRef();
    const saved = store.createAppointment(
        {
            ref,
            service_id: body.service,
            stylist,
            date: body.date,
            slot: body.time,
            name,
            phone,
            note: note || null,
            price,
        },
        CONFIG.capacityPerSlot,
    );
    if (!saved) {
        return fail(
            res,
            409,
            "slot_full",
            "This time is fully booked. Please choose another time.",
        );
    }
    res.status(201).json({ ref, status: "pending" });
});

/** Customers check their own booking by reference code. Phone numbers are never returned. */
app.get("/api/appointments/:ref", (req, res) => {
    const row = store.getByRef(req.params.ref);
    if (!row) return fail(res, 404, "not_found", "No booking with that reference code.");
    res.json(row);
});

/* ===================== ADMIN API ===================== */
app.get("/api/admin/appointments", requireAdmin, (req, res) => {
    const date = req.query.date ? String(req.query.date) : todayISO();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
        return fail(res, 400, "bad_date", "Use the format YYYY-MM-DD.");
    res.json({ date, items: store.listByDate(date) });
});

app.patch("/api/admin/appointments/:ref", requireAdmin, (req, res) => {
    const status = req.body && req.body.status;
    if (!CONFIG.statuses.includes(status)) {
        return fail(res, 400, "bad_status", "Status must be pending, confirmed, or cancelled.");
    }
    if (!store.setStatus(req.params.ref, status)) {
        return fail(res, 404, "not_found", "Booking not found.");
    }
    res.json({ ref: req.params.ref, status });
});

/* ===================== ERRORS ===================== */
app.use("/api", (req, res) => fail(res, 404, "not_found", "Not found."));

app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed")
        return fail(res, 400, "bad_json", "The request is not valid JSON.");
    if (err.type === "entity.too.large")
        return fail(res, 413, "too_large", "The request is too large.");
    console.error("Unexpected error:", err.message);
    return fail(res, 500, "server_error", "Something went wrong. Please try again.");
});

/* ===================== START / STOP ===================== */
const server = app.listen(CONFIG.port, () => {
    console.log(`Salon server running on http://localhost:${CONFIG.port} (db: ${CONFIG.dbPath})`);
    if (!CONFIG.adminToken)
        console.log("Note: ADMIN_TOKEN is not set, so the admin page is disabled.");
});

function shutdown(signal) {
    console.log(`${signal} received, shutting down`);
    server.close(() => {
        store.close();
        process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
