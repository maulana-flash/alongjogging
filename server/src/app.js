import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import multer from "multer";
import { rateLimit } from "express-rate-limit";
import { pool } from "./db.js";
import { allowRoles, authenticate } from "./middleware/auth.js";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDirectory = path.resolve(dirname, "../uploads/activities");
const adUploadDirectory = path.resolve(dirname, "../uploads/ads");
const profileUploadDirectory = path.resolve(dirname, "../uploads/profiles");
const itemUploadDirectory = path.resolve(dirname, "../uploads/items");
fs.mkdirSync(uploadDirectory, { recursive: true });
fs.mkdirSync(adUploadDirectory, { recursive: true });
fs.mkdirSync(profileUploadDirectory, { recursive: true });
fs.mkdirSync(itemUploadDirectory, { recursive: true });
const imageExtensions = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
const adMediaExtensions = { ...imageExtensions, "video/mp4": ".mp4", "video/webm": ".webm" };
const unsupportedAdMediaError = "Iklan hanya menerima gambar JPG, PNG, WebP atau video MP4, WebM.";
const imageFileFilter = (req, file, callback) => {
  if (!Object.hasOwn(imageExtensions, file.mimetype)) {
    return callback(new Error("Hanya file gambar JPG, PNG, atau WebP yang diperbolehkan."));
  }
  return callback(null, true);
};
const adFileFilter = (req, file, callback) => {
  if (!Object.hasOwn(adMediaExtensions, file.mimetype)) {
    return callback(new Error(unsupportedAdMediaError));
  }
  return callback(null, true);
};

const storage = multer.diskStorage({
  destination: uploadDirectory,
  filename: (req, file, callback) => {
    const extension = imageExtensions[file.mimetype];
    callback(null, `${req.user.userId}-${crypto.randomUUID()}${extension}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: imageFileFilter,
});
const adUpload = multer({
  storage: multer.diskStorage({
    destination: adUploadDirectory,
    filename: (req, file, callback) => callback(null, `ad-${crypto.randomUUID()}${adMediaExtensions[file.mimetype]}`),
  }),
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: adFileFilter,
});
const profileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: imageFileFilter,
});
const itemImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: imageFileFilter,
});

async function saveItemImage(file) {
  if (!file) return null;
  const filename = `item-${crypto.randomUUID()}${imageExtensions[file.mimetype]}`;
  await fs.promises.writeFile(path.join(itemUploadDirectory, filename), file.buffer);
  return `/uploads/items/${filename}`;
}

async function removeItemImage(imageUrl) {
  if (!imageUrl?.startsWith("/uploads/items/")) return;
  const filename = path.basename(imageUrl);
  if (!filename.startsWith("item-")) return;
  try {
    await fs.promises.unlink(path.join(itemUploadDirectory, filename));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

async function removeActivityImage(imageUrl) {
  if (!imageUrl?.startsWith("/uploads/activities/")) return;
  try {
    await fs.promises.unlink(path.join(uploadDirectory, path.basename(imageUrl)));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

async function removeProfileImage(imageUrl) {
  if (!imageUrl?.startsWith("/uploads/profiles/profile-")) return;
  try {
    await fs.promises.unlink(path.join(profileUploadDirectory, path.basename(imageUrl)));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

export const api = express.Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: "draft-7", legacyHeaders: false });
const userOnly = [authenticate, allowRoles("WARGA")];
const verifierOnly = [authenticate, allowRoles("ATTENDANT", "ADMIN")];
const adminOnly = [authenticate, allowRoles("ADMIN")];

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const validId = (value) => Number.isInteger(Number(value)) && Number(value) > 0;
const VIP_FREE_STORAGE_QUOTA = 6;
const depositItemsPrefix = "pos_deposit_items:";
const depositItemsSelect = `(SELECT SUBSTRING(ua.description, CHAR_LENGTH('${depositItemsPrefix}') + 1)
                               FROM user_activities ua
                              WHERE ua.user_id = b.user_id AND ua.activity_type = 'CHECKIN'
                                AND ua.target_id = b.booking_id
                                AND ua.description LIKE '${depositItemsPrefix}%'
                              ORDER BY ua.created_at DESC LIMIT 1) AS deposited_items`;
const alongPointCategories = new Set(["alongpoint", "pos_alongpoint", "pos_along_point", "posalongpoint", "along_point", "pos", "layanan_pos", "pos_penitipan", "pos_peminjaman"]);
const isAlongPointCategory = (category) => alongPointCategories.has(String(category || "").trim().toLowerCase().replace(/[\s-]+/g, "_"));
const splitTicketCodes = (ticketCode) => {
  const [storageCode, pickupCode] = String(ticketCode || "").split("|", 2);
  return storageCode && pickupCode
    ? { storage_code: storageCode, pickup_code: pickupCode }
    : { storage_code: null, pickup_code: ticketCode || null };
};
const visibleTicketCodes = (booking) => ["checked_in", "completed"].includes(booking.status)
  ? splitTicketCodes(booking.ticket_code)
  : { storage_code: null, pickup_code: null };
const pickupCodeAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
async function createUniquePickupCode(connection) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let code = "";
    for (let index = 0; index < 4; index += 1) {
      code += pickupCodeAlphabet[crypto.randomInt(pickupCodeAlphabet.length)];
    }
    const [existing] = await connection.execute(
      "SELECT booking_id FROM pos_bookings WHERE SUBSTRING_INDEX(ticket_code, '|', -1) = ? LIMIT 1",
      [code],
    );
    if (!existing.length) return code;
  }
  throw new Error("Tidak berhasil membuat Kode Pengambilan unik. Coba konfirmasi kembali.");
}
const parseGeoJson = (value) => {
  if (!value) return null;
  return typeof value === "string" ? JSON.parse(value) : value;
};

function distanceMeters(first, second) {
  const radians = (value) => value * Math.PI / 180;
  const latitudeDelta = radians(second[1] - first[1]);
  const longitudeDelta = radians(second[0] - first[0]);
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(first[1])) * Math.cos(radians(second[1])) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function validCoordinate(point) {
  return Array.isArray(point)
    && point.length >= 2
    && Number.isFinite(Number(point[0]))
    && Number(point[0]) >= -180
    && Number(point[0]) <= 180
    && Number.isFinite(Number(point[1]))
    && Number(point[1]) >= -90
    && Number(point[1]) <= 90;
}

function lineCoordinates(value) {
  const coordinates = value?.type === "LineString" ? value.coordinates : value;
  if (!Array.isArray(coordinates) || coordinates.length < 2 || !coordinates.every(validCoordinate)) return null;
  return coordinates.map(([longitude, latitude]) => [Number(longitude), Number(latitude)]);
}

function polygonCoordinates(value) {
  const rings = value?.type === "Polygon" ? value.coordinates : value;
  if (!Array.isArray(rings) || !rings.length) return null;
  const normalized = rings.map((ring) => {
    if (!Array.isArray(ring) || ring.length < 4 || !ring.every(validCoordinate)) return null;
    const points = ring.map(([longitude, latitude]) => [Number(longitude), Number(latitude)]);
    const first = points[0];
    const last = points[points.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) return null;
    return points;
  });
  return normalized.every(Boolean) ? normalized : null;
}

function wktLine(coordinates) {
  return `LINESTRING(${coordinates.map(([longitude, latitude]) => `${longitude} ${latitude}`).join(",")})`;
}

function wktPolygon(rings) {
  return `POLYGON(${rings.map((ring) => `(${ring.map(([longitude, latitude]) => `${longitude} ${latitude}`).join(",")})`).join(",")})`;
}

function lineDistanceKm(coordinates) {
  return coordinates.slice(1).reduce((total, point, index) => total + distanceMeters(coordinates[index], point), 0) / 1000;
}

async function getMembership(executor, userId) {
  const [rows] = await executor.execute(
    `SELECT us.subscription_id, us.plan_id, us.status, us.quota_granted,
            us.discount_pct_snapshot, us.remaining_storage_quota, us.ends_at,
            sp.name AS plan_name, sp.ad_mode
       FROM user_subscriptions us
       JOIN subscription_plans sp ON sp.plan_id = us.plan_id
      WHERE us.user_id = ? AND us.status IN ('active', 'trial') AND us.ends_at > NOW()
      ORDER BY us.ends_at DESC LIMIT 1`,
    [userId],
  );
  return rows[0] || null;
}

async function expireBookings(connection) {
  const [bookings] = await connection.execute(
    `SELECT b.booking_id, b.user_id, b.pos_item_id, b.points_used, b.used_sub_quota, i.item_type
       FROM pos_bookings b JOIN pos_items i ON i.pos_item_id = b.pos_item_id
      WHERE b.status = 'booked' AND b.expires_at <= NOW() FOR UPDATE`,
  );
  for (const booking of bookings) {
    const [result] = await connection.execute(
      "UPDATE pos_bookings SET status = 'expired' WHERE booking_id = ? AND status = 'booked'",
      [booking.booking_id],
    );
    if (!result.affectedRows) continue;
    if (booking.item_type !== "storage") {
      await connection.execute("UPDATE pos_items SET stock_qty = stock_qty + 1 WHERE pos_item_id = ?", [booking.pos_item_id]);
    }
    if (booking.used_sub_quota) {
      await connection.execute(
        `UPDATE user_subscriptions SET remaining_storage_quota = LEAST(quota_granted, remaining_storage_quota + 1)
          WHERE user_id = ? AND status IN ('active', 'trial') ORDER BY ends_at DESC LIMIT 1`,
        [booking.user_id],
      );
    }
    if (booking.points_used > 0) {
      await connection.execute("UPDATE users SET point_balance = point_balance + ? WHERE user_id = ?", [booking.points_used, booking.user_id]);
      await connection.execute(
        "INSERT INTO point_transactions (user_id, type, points_delta, reference_id, note) VALUES (?, 'refund_points', ?, ?, 'Pengembalian poin booking kedaluwarsa')",
        [booking.user_id, booking.points_used, booking.booking_id],
      );
    }
  }
}

async function withTransaction(handler) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const value = await handler(connection);
    await connection.commit();
    return value;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function currentUser(userId) {
  const [rows] = await pool.execute(
    `SELECT user_id, full_name, username, email, profile_photo_url, role, point_balance, profile_title, vip_badge_active, trial_used
       FROM users WHERE user_id = ?`,
    [userId],
  );
  if (!rows[0]) return null;
  const membership = await getMembership(pool, userId);
  return {
    ...rows[0],
    vip_badge_active: Boolean(membership),
    membership,
  };
}

api.get("/health", asyncRoute(async (req, res) => {
  const [rows] = await pool.query("SELECT COUNT(*) AS table_count FROM information_schema.tables WHERE table_schema = DATABASE()");
  res.json({ status: "ok", database: process.env.DB_NAME || "alongjogging", tables: rows[0].table_count });
}));

api.post("/auth/register", loginLimiter, asyncRoute(async (req, res) => {
  const fullName = String(req.body.fullName || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (fullName.length < 2 || fullName.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
    return res.status(400).json({ error: "Nama, email, atau kata sandi tidak memenuhi ketentuan (minimal 8 karakter)." });
  }
  const hash = await bcrypt.hash(password, 12);
  try {
    const [result] = await pool.execute(
      "INSERT INTO users (full_name, email, role, password_hash) VALUES (?, ?, 'WARGA', ?)",
      [fullName, email, hash],
    );
    const token = jwt.sign({ userId: result.insertId, role: "WARGA" }, process.env.JWT_SECRET, { expiresIn: "7d" });
    return res.status(201).json({ token, user: await currentUser(result.insertId) });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "Email sudah terdaftar." });
    throw error;
  }
}));

api.post("/auth/login", loginLimiter, asyncRoute(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const portal = req.body.portal === "admin" ? "admin" : "user";
  const [rows] = await pool.execute("SELECT user_id, full_name, email, role, password_hash FROM users WHERE email = ? LIMIT 1", [email]);
  const user = rows[0];
  if (!user?.password_hash || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: "Email atau kata sandi tidak cocok." });
  }
  if (portal === "admin" ? user.role !== "ADMIN" : !["WARGA", "ATTENDANT"].includes(user.role)) {
    return res.status(403).json({ error: portal === "admin" ? "Gunakan menu Login Pengguna untuk akun ini." : "Akun admin hanya dapat masuk melalui menu Admin." });
  }
  const token = jwt.sign({ userId: user.user_id, role: user.role }, process.env.JWT_SECRET, { expiresIn: "7d" });
  return res.json({ token, user: await currentUser(user.user_id) });
}));

api.get("/auth/me", authenticate, asyncRoute(async (req, res) => {
  const user = await currentUser(req.user.userId);
  if (!user) return res.status(401).json({ error: "Akun tidak ditemukan." });
  return res.json({ user });
}));

api.patch("/profile", authenticate, allowRoles("WARGA", "ADMIN"), profileUpload.single("profilePhoto"), asyncRoute(async (req, res) => {
  const fullName = String(req.body.fullName || "").trim();
  const username = String(req.body.username || "").trim().toLowerCase();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (fullName.length < 2 || fullName.length > 100) {
    return res.status(400).json({ error: "Nama lengkap harus terdiri dari 2–100 karakter." });
  }
  if (!/^[a-z0-9_]{3,30}$/.test(username)) {
    return res.status(400).json({ error: "Username harus 3–30 karakter dan hanya boleh berisi huruf, angka, atau garis bawah." });
  }
  if (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "Alamat email tidak valid." });
  }
  if (password && password.length < 8) {
    return res.status(400).json({ error: "Kata sandi baru minimal 8 karakter." });
  }

  const profilePhotoUrl = req.file
    ? `/uploads/profiles/profile-${req.user.userId}-${crypto.randomUUID()}${imageExtensions[req.file.mimetype]}`
    : null;
  if (req.file) {
    await fs.promises.writeFile(path.join(profileUploadDirectory, path.basename(profilePhotoUrl)), req.file.buffer);
  }
  const fields = ["full_name = ?", "username = ?", "email = ?"];
  const values = [fullName, username, email];
  if (profilePhotoUrl) {
    fields.push("profile_photo_url = ?");
    values.push(profilePhotoUrl);
  }
  if (password) {
    fields.push("password_hash = ?");
    values.push(await bcrypt.hash(password, 12));
  }
  values.push(req.user.userId);
  try {
    await pool.execute(`UPDATE users SET ${fields.join(", ")} WHERE user_id = ?`, values);
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ error: "Username atau email sudah digunakan akun lain." });
    }
    throw error;
  }
  return res.json({ user: await currentUser(req.user.userId) });
}));

api.get("/notifications", authenticate, asyncRoute(async (req, res) => {
  const notifications = [];
  if (req.user.role === "WARGA") {
    await withTransaction(async (connection) => expireBookings(connection));
    const [subscriptions] = await pool.execute(
      `SELECT us.subscription_id, us.status, us.created_at, sp.name AS plan_name
         FROM user_subscriptions us JOIN subscription_plans sp ON sp.plan_id = us.plan_id
        WHERE us.user_id = ? AND us.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
        ORDER BY us.created_at DESC LIMIT 20`,
      [req.user.userId],
    );
    subscriptions.forEach((subscription) => notifications.push({
      id: `subscription-${subscription.subscription_id}`,
      title: subscription.status === "trial" ? "Free trial VIP aktif" : "Langganan VIP aktif",
      message: `${subscription.plan_name} · status ${subscription.status}.`,
      created_at: subscription.created_at,
      kind: "vip",
    }));

    const [bookings] = await pool.execute(
      `SELECT b.booking_id, b.qr_code, b.ticket_code, b.status, b.created_at, b.expires_at,
              b.checked_in_at, b.completed_at, i.name AS item_name, f.facility_name
         FROM pos_bookings b
         JOIN pos_items i ON i.pos_item_id = b.pos_item_id
         JOIN sports_facilities f ON f.facility_id = b.facility_id
        WHERE b.user_id = ?
          AND (b.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) OR b.status IN ('booked', 'checked_in'))
        ORDER BY b.created_at DESC LIMIT 40`,
      [req.user.userId],
    );
    bookings.forEach((booking) => {
      notifications.push({
        id: `booking-${booking.booking_id}`,
        title: "Booking pos dibuat",
        message: `${booking.item_name} · ${booking.facility_name}. QR berlaku sampai ${new Date(booking.expires_at).toLocaleString("id-ID")}.`,
        created_at: booking.created_at,
        kind: "booking",
      });
      if (booking.status === "booked" && new Date(booking.expires_at).getTime() - Date.now() <= 6 * 60 * 60 * 1000) {
        notifications.push({
          id: `booking-expiry-${booking.booking_id}`,
          title: "QR booking segera kedaluwarsa",
          message: `${booking.item_name} · gunakan QR sebelum batas waktu 24 jam.`,
          created_at: booking.created_at,
          kind: "reminder",
        });
      }
      if (booking.checked_in_at) {
        const codes = splitTicketCodes(booking.ticket_code);
        notifications.push({
          id: `booking-checkin-${booking.booking_id}`,
          title: "Penitipan dikonfirmasi",
          message: `${booking.item_name} · Kode Penitipan ${codes.storage_code || "tersedia"} · Kode Pengambilan ${codes.pickup_code || "menunggu petugas"}.`,
          created_at: booking.checked_in_at,
          kind: "booking",
        });
      }
      if (booking.completed_at) notifications.push({
        id: `booking-complete-${booking.booking_id}`,
        title: "Pengambilan pos selesai",
        message: `${booking.item_name} di ${booking.facility_name} telah diselesaikan.`,
        created_at: booking.completed_at,
        kind: "booking",
      });
      if (booking.status === "expired") notifications.push({
        id: `booking-expired-${booking.booking_id}`,
        title: "QR booking kedaluwarsa",
        message: `${booking.item_name} telah kedaluwarsa; stok, kuota, atau poin yang terpakai dikembalikan.`,
        created_at: booking.expires_at,
        kind: "reminder",
      });
    });

    const [questEvents] = await pool.execute(
      `SELECT ua.activity_id, ua.target_id, ua.description, ua.created_at, q.quest_title
         FROM user_activities ua LEFT JOIN quests q ON q.quest_id = ua.target_id
        WHERE ua.user_id = ? AND ua.activity_type = 'CHECKIN'
          AND ua.description IN ('quest_started', 'quest_cancelled', 'booking_cancelled')
        ORDER BY ua.created_at DESC LIMIT 40`,
      [req.user.userId],
    );
    questEvents.forEach((event) => {
      const isQuest = event.description.startsWith("quest_");
      notifications.push({
        id: `${event.description}-${event.activity_id}`,
        title: event.description === "quest_started" ? "Quest dimulai"
          : event.description === "quest_cancelled" ? "Quest dibatalkan"
            : "Booking dibatalkan",
        message: isQuest ? `${event.quest_title || "Quest"} ${event.description === "quest_started" ? "siap dikerjakan." : "dibatalkan tanpa poin."}`
          : `Booking #${event.target_id} dibatalkan; pengembalian diproses.`,
        created_at: event.created_at,
        kind: isQuest ? "quest" : "booking",
      });
    });

    const [points] = await pool.execute(
      `SELECT point_tx_id, points_delta, note, created_at
         FROM point_transactions
        WHERE user_id = ? AND type = 'earn_quest'
          AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
        ORDER BY created_at DESC LIMIT 20`,
      [req.user.userId],
    );
    points.forEach((point) => notifications.push({
      id: `quest-reward-${point.point_tx_id}`,
      title: "Quest selesai · poin bertambah",
      message: `+${point.points_delta} poin. ${point.note || ""}`.trim(),
      created_at: point.created_at,
      kind: "quest",
    }));
  } else if (req.user.role === "ATTENDANT") {
    const [bookings] = await pool.execute(
      `SELECT b.booking_id, b.status, b.checked_in_at, b.completed_at, b.ticket_code,
              i.name AS item_name, u.full_name
         FROM pos_bookings b
         JOIN pos_items i ON i.pos_item_id = b.pos_item_id
         JOIN users u ON u.user_id = b.user_id
        WHERE b.attendant_id = ?
          AND (b.checked_in_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
            OR b.completed_at >= DATE_SUB(NOW(), INTERVAL 30 DAY))
        ORDER BY COALESCE(b.completed_at, b.checked_in_at) DESC LIMIT 30`,
      [req.user.userId],
    );
    bookings.forEach((booking) => {
      if (booking.checked_in_at) {
        const codes = splitTicketCodes(booking.ticket_code);
        notifications.push({
          id: `attendant-checkin-${booking.booking_id}`,
          title: "Penitipan dikonfirmasi",
          message: `${booking.item_name} · ${booking.full_name} · ${codes.storage_code ? `Kode Penitipan ${codes.storage_code} · ` : ""}Kode Pengambilan ${codes.pickup_code || "diterbitkan"}.`,
          created_at: booking.checked_in_at,
          kind: "booking",
        });
      }
      if (booking.completed_at) notifications.push({
        id: `attendant-complete-${booking.booking_id}`,
        title: "Sudah Diambil",
        message: `${booking.item_name} · ${booking.full_name}.`,
        created_at: booking.completed_at,
        kind: "booking",
      });
    });
  } else if (req.user.role === "ADMIN") {
    const [bookings] = await pool.execute(
      `SELECT b.booking_id, b.status, b.checked_in_at, b.completed_at,
              i.name AS item_name, u.full_name, f.facility_name
         FROM pos_bookings b
         JOIN pos_items i ON i.pos_item_id = b.pos_item_id
         JOIN users u ON u.user_id = b.user_id
         JOIN sports_facilities f ON f.facility_id = b.facility_id
        WHERE b.checked_in_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
           OR b.completed_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
        ORDER BY COALESCE(b.completed_at, b.checked_in_at) DESC LIMIT 40`,
    );
    bookings.forEach((booking) => {
      if (booking.checked_in_at) notifications.push({
        id: `admin-checkin-${booking.booking_id}`,
        title: "Penitipan dikonfirmasi",
        message: `${booking.item_name} · ${booking.full_name} · ${booking.facility_name}.`,
        created_at: booking.checked_in_at,
        kind: "booking",
      });
      if (booking.completed_at) notifications.push({
        id: `admin-complete-${booking.booking_id}`,
        title: "Sudah Diambil",
        message: `${booking.item_name} · ${booking.full_name} · ${booking.facility_name}.`,
        created_at: booking.completed_at,
        kind: "booking",
      });
    });
  }
  notifications.sort((first, second) => new Date(second.created_at).getTime() - new Date(first.created_at).getTime());
  return res.json({ notifications: notifications.slice(0, 60) });
}));

api.get("/routes", asyncRoute(async (req, res) => {
  const [rows] = await pool.query("SELECT route_id, zone_id, route_name, difficulty_level, distance_km, ST_AsGeoJSON(route_path) AS route_geojson FROM jogging_routes ORDER BY route_id");
  return res.json(rows.map((route) => ({ ...route, route_path: parseGeoJson(route.route_geojson), route_geojson: undefined })));
}));

api.get("/routes/:id", asyncRoute(async (req, res) => {
  const [rows] = await pool.execute(
    "SELECT route_id, zone_id, route_name, difficulty_level, distance_km, ST_AsGeoJSON(route_path) AS route_geojson FROM jogging_routes WHERE route_id = ?",
    [req.params.id],
  );
  if (!rows[0]) return res.status(404).json({ error: "Rute tidak ditemukan." });
  const route = { ...rows[0], route_path: parseGeoJson(rows[0].route_geojson) };
  delete route.route_geojson;
  const [facilities] = await pool.execute(
    `SELECT sf.facility_id, sf.zone_id, sf.facility_name, sf.category, sf.address, sf.is_operational,
            ST_AsGeoJSON(sf.location) AS location_geojson, rc.sequence_order
       FROM sports_facilities sf
       LEFT JOIN route_checkpoints rc ON rc.facility_id = sf.facility_id AND rc.route_id = ?
      ORDER BY rc.sequence_order IS NULL, rc.sequence_order, sf.facility_name`,
    [req.params.id],
  );
  const routeCoordinates = route.route_path?.coordinates || [];
  const nearbyFacilities = facilities.map((facility) => {
    const location = parseGeoJson(facility.location_geojson);
    const coordinate = location?.coordinates;
    const distance = coordinate && routeCoordinates.length
      ? Math.min(...routeCoordinates.map((point) => distanceMeters(point, coordinate)))
      : Number.POSITIVE_INFINITY;
    return { ...facility, location, distance_m: Math.round(distance), location_geojson: undefined };
  }).sort((first, second) => first.distance_m - second.distance_m);
  route.facilities = nearbyFacilities.filter((facility) => facility.sequence_order !== null || facility.distance_m <= 1500);
  if (!route.facilities.length) route.facilities = nearbyFacilities.slice(0, 3);
  return res.json({ route });
}));

api.get("/routes/:id/elevation", asyncRoute(async (req, res) => {
  const [rows] = await pool.execute(
    "SELECT ST_AsGeoJSON(route_path) AS route_geojson FROM jogging_routes WHERE route_id = ?",
    [req.params.id],
  );
  if (!rows[0]) return res.status(404).json({ error: "Rute tidak ditemukan." });
  const coordinates = parseGeoJson(rows[0].route_geojson)?.coordinates || [];
  if (coordinates.length < 2) return res.status(422).json({ error: "Koordinat rute belum cukup untuk profil elevasi." });
  const sampleCount = Math.min(30, coordinates.length);
  const samples = Array.from({ length: sampleCount }, (_, index) => coordinates[Math.round(index * (coordinates.length - 1) / (sampleCount - 1))]);
  const latitudes = samples.map((point) => point[1]).join(",");
  const longitudes = samples.map((point) => point[0]).join(",");
  const response = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${encodeURIComponent(latitudes)}&longitude=${encodeURIComponent(longitudes)}`);
  if (!response.ok) return res.status(502).json({ error: "Layanan data elevasi sedang tidak tersedia." });
  const result = await response.json();
  if (!Array.isArray(result.elevation) || result.elevation.length !== samples.length) {
    return res.status(502).json({ error: "Layanan elevasi mengembalikan data yang tidak lengkap." });
  }
  return res.json({ elevation: result.elevation.map((elevation, index) => ({ point: index + 1, elevation })) });
}));

api.get("/zones", asyncRoute(async (req, res) => {
  const [rows] = await pool.query("SELECT zone_id, zone_name, zone_description, ST_AsGeoJSON(boundary) AS boundary_geojson FROM sport_zones ORDER BY zone_name");
  return res.json(rows.map((zone) => ({ ...zone, boundary: parseGeoJson(zone.boundary_geojson), boundary_geojson: undefined })));
}));

api.get("/facilities", asyncRoute(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT facility_id, zone_id, facility_name, category, address, is_operational,
            ST_Longitude(location) AS longitude, ST_Latitude(location) AS latitude,
            ST_AsGeoJSON(location) AS location_geojson
       FROM sports_facilities
      ORDER BY facility_name`,
  );
  return res.json(rows.map((facility) => ({ ...facility, location: parseGeoJson(facility.location_geojson), location_geojson: undefined })));
}));

api.post("/admin/routes", ...adminOnly, asyncRoute(async (req, res) => {
  const name = String(req.body.route_name || "").trim();
  const difficulty = String(req.body.difficulty_level || "").trim();
  const coordinates = lineCoordinates(req.body.coordinates);
  const zoneId = validId(req.body.zone_id) ? Number(req.body.zone_id) : null;
  const distanceInput = req.body.distance_km === undefined ? 0 : Number(req.body.distance_km);
  const distance = distanceInput > 0 ? distanceInput : coordinates ? lineDistanceKm(coordinates) : 0;
  if (!name || name.length > 100 || !difficulty || difficulty.length > 30 || !coordinates || !Number.isFinite(distance) || distance <= 0 || distance > 1000) {
    return res.status(400).json({ error: "Nama, tingkat kesulitan, jarak, atau koordinat LINESTRING tidak valid." });
  }
  const checkpoints = req.body.checkpoints ?? [];
  if (!Array.isArray(checkpoints) || checkpoints.length > 100 || checkpoints.some((checkpoint, index) => (
    !validId(checkpoint.facility_id) || !Number.isInteger(Number(checkpoint.sequence_order ?? index + 1)) || Number(checkpoint.sequence_order ?? index + 1) < 1
  ))) {
    return res.status(400).json({ error: "Daftar checkpoint tidak valid." });
  }
  const created = await withTransaction(async (connection) => {
    const [result] = await connection.execute(
      `INSERT INTO jogging_routes (zone_id, route_name, difficulty_level, distance_km, route_path)
       VALUES (?, ?, ?, ?, ST_GeomFromText(?, 4326, 'axis-order=long-lat'))`,
      [zoneId, name, difficulty, distance, wktLine(coordinates)],
    );
    for (let index = 0; index < checkpoints.length; index += 1) {
      await connection.execute(
        "INSERT INTO route_checkpoints (route_id, facility_id, sequence_order) VALUES (?, ?, ?)",
        [result.insertId, Number(checkpoints[index].facility_id), Number(checkpoints[index].sequence_order ?? index + 1)],
      );
    }
    return result.insertId;
  });
  return res.status(201).json({ routeId: created });
}));

async function updateRoute(req, res) {
  const routeId = Number(req.params.id);
  if (!validId(routeId)) return res.status(400).json({ error: "ID rute tidak valid." });
  const result = await withTransaction(async (connection) => {
    const [existing] = await connection.execute("SELECT route_id FROM jogging_routes WHERE route_id = ? FOR UPDATE", [routeId]);
    if (!existing.length) return { error: "Rute tidak ditemukan.", status: 404 };
    const fields = [];
    const values = [];
    let coordinates;
    if (req.body.route_name !== undefined) {
      const name = String(req.body.route_name).trim();
      if (!name || name.length > 100) return { error: "Nama rute tidak valid.", status: 400 };
      fields.push("route_name = ?");
      values.push(name);
    }
    if (req.body.difficulty_level !== undefined) {
      const difficulty = String(req.body.difficulty_level).trim();
      if (!difficulty || difficulty.length > 30) return { error: "Tingkat kesulitan tidak valid.", status: 400 };
      fields.push("difficulty_level = ?");
      values.push(difficulty);
    }
    if (req.body.zone_id !== undefined) {
      const zoneId = validId(req.body.zone_id) ? Number(req.body.zone_id) : null;
      fields.push("zone_id = ?");
      values.push(zoneId);
    }
    if (req.body.coordinates !== undefined) {
      coordinates = lineCoordinates(req.body.coordinates);
      if (!coordinates) return { error: "Koordinat LINESTRING tidak valid.", status: 400 };
      fields.push("route_path = ST_GeomFromText(?, 4326, 'axis-order=long-lat')");
      values.push(wktLine(coordinates));
    }
    if (req.body.distance_km !== undefined || coordinates) {
      const requestedDistance = req.body.distance_km === undefined ? 0 : Number(req.body.distance_km);
      const distance = requestedDistance > 0 ? requestedDistance : coordinates ? lineDistanceKm(coordinates) : 0;
      if (!Number.isFinite(distance) || distance <= 0 || distance > 1000) return { error: "Jarak rute tidak valid.", status: 400 };
      fields.push("distance_km = ?");
      values.push(distance);
    }
    if (req.body.checkpoints !== undefined) {
      if (!Array.isArray(req.body.checkpoints) || req.body.checkpoints.length > 100 || req.body.checkpoints.some((checkpoint, index) => (
        !validId(checkpoint.facility_id) || !Number.isInteger(Number(checkpoint.sequence_order ?? index + 1)) || Number(checkpoint.sequence_order ?? index + 1) < 1
      ))) {
        return { error: "Daftar checkpoint tidak valid.", status: 400 };
      }
      await connection.execute("DELETE FROM route_checkpoints WHERE route_id = ?", [routeId]);
      for (let index = 0; index < req.body.checkpoints.length; index += 1) {
        const checkpoint = req.body.checkpoints[index];
        await connection.execute(
          "INSERT INTO route_checkpoints (route_id, facility_id, sequence_order) VALUES (?, ?, ?)",
          [routeId, Number(checkpoint.facility_id), Number(checkpoint.sequence_order ?? index + 1)],
        );
      }
    }
    if (fields.length) await connection.execute(`UPDATE jogging_routes SET ${fields.join(", ")} WHERE route_id = ?`, [...values, routeId]);
    return { updated: true };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  return res.json(result);
}

api.patch("/admin/routes/:id", ...adminOnly, asyncRoute(updateRoute));
api.put("/admin/routes/:id", ...adminOnly, asyncRoute(updateRoute));
api.delete("/admin/routes/:id", ...adminOnly, asyncRoute(async (req, res) => {
  const deleted = await withTransaction(async (connection) => {
    const [routes] = await connection.execute("SELECT route_id FROM jogging_routes WHERE route_id = ? FOR UPDATE", [req.params.id]);
    if (!routes.length) return false;
    await connection.execute("DELETE FROM route_checkpoints WHERE route_id = ?", [req.params.id]);
    await connection.execute("DELETE FROM jogging_routes WHERE route_id = ?", [req.params.id]);
    return true;
  });
  if (!deleted) return res.status(404).json({ error: "Rute tidak ditemukan." });
  return res.json({ deleted: true });
}));

api.post("/admin/zones", ...adminOnly, asyncRoute(async (req, res) => {
  const name = String(req.body.zone_name || "").trim();
  const boundary = polygonCoordinates(req.body.coordinates);
  if (!name || name.length > 100 || !boundary) return res.status(400).json({ error: "Nama atau koordinat POLYGON tidak valid." });
  const [result] = await pool.execute(
    `INSERT INTO sport_zones (zone_name, zone_description, boundary)
     VALUES (?, ?, ST_GeomFromText(?, 4326, 'axis-order=long-lat'))`,
    [name, String(req.body.zone_description || "").slice(0, 5000), wktPolygon(boundary)],
  );
  return res.status(201).json({ zoneId: result.insertId });
}));

async function updateZone(req, res) {
  const fields = [];
  const values = [];
  if (req.body.zone_name !== undefined) {
    const name = String(req.body.zone_name).trim();
    if (!name || name.length > 100) return res.status(400).json({ error: "Nama zona tidak valid." });
    fields.push("zone_name = ?");
    values.push(name);
  }
  if (req.body.zone_description !== undefined) {
    fields.push("zone_description = ?");
    values.push(String(req.body.zone_description).slice(0, 5000));
  }
  if (req.body.coordinates !== undefined) {
    const boundary = polygonCoordinates(req.body.coordinates);
    if (!boundary) return res.status(400).json({ error: "Koordinat POLYGON tidak valid atau ring belum tertutup." });
    fields.push("boundary = ST_GeomFromText(?, 4326, 'axis-order=long-lat')");
    values.push(wktPolygon(boundary));
  }
  if (!fields.length) return res.status(400).json({ error: "Tidak ada perubahan zona." });
  const [result] = await pool.execute(`UPDATE sport_zones SET ${fields.join(", ")} WHERE zone_id = ?`, [...values, req.params.id]);
  if (!result.affectedRows) {
    const [existing] = await pool.execute("SELECT zone_id FROM sport_zones WHERE zone_id = ?", [req.params.id]);
    if (!existing.length) return res.status(404).json({ error: "Zona tidak ditemukan." });
  }
  return res.json({ updated: true });
}

api.patch("/admin/zones/:id", ...adminOnly, asyncRoute(updateZone));
api.put("/admin/zones/:id", ...adminOnly, asyncRoute(updateZone));
api.delete("/admin/zones/:id", ...adminOnly, asyncRoute(async (req, res) => {
  const [routesInZone] = await pool.execute("SELECT route_id FROM jogging_routes WHERE zone_id = ? LIMIT 1", [req.params.id]);
  if (routesInZone.length) return res.status(409).json({ error: "Zona masih digunakan rute. Pindahkan rute terlebih dahulu." });
  const [facilitiesInZone] = await pool.execute("SELECT facility_id FROM sports_facilities WHERE zone_id = ? LIMIT 1", [req.params.id]);
  if (facilitiesInZone.length) return res.status(409).json({ error: "Zona masih digunakan fasilitas. Pindahkan fasilitas terlebih dahulu." });
  const [result] = await pool.execute("DELETE FROM sport_zones WHERE zone_id = ?", [req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: "Zona tidak ditemukan." });
  return res.json({ deleted: true });
}));

api.post("/admin/facilities", ...adminOnly, asyncRoute(async (req, res) => {
  const name = String(req.body.facility_name || "").trim();
  const category = String(req.body.category || "").trim();
  const address = String(req.body.address || "").trim();
  const point = req.body.location?.type === "Point" ? req.body.location.coordinates : req.body.location;
  if (!name || name.length > 100 || !category || category.length > 50 || !address || address.length > 150 || !validCoordinate(point)) {
    return res.status(400).json({ error: "Nama, kategori, alamat, atau koordinat POINT tidak valid." });
  }
  const rawZoneId = req.body.zone_id;
  const zoneId = rawZoneId === undefined || rawZoneId === null || rawZoneId === "" ? null : Number(rawZoneId);
  if (zoneId !== null && !validId(zoneId)) return res.status(400).json({ error: "Zona yang dipilih tidak valid." });
  if (zoneId !== null) {
    const [zones] = await pool.execute("SELECT zone_id FROM sport_zones WHERE zone_id = ?", [zoneId]);
    if (!zones.length) return res.status(400).json({ error: "Zona yang dipilih tidak ditemukan. Muat ulang daftar zona lalu coba lagi." });
  }
  const operational = req.body.is_operational === undefined ? 1 : Number(req.body.is_operational);
  if (![0, 1].includes(operational)) return res.status(400).json({ error: "Status operasional harus Beroperasi atau Tidak beroperasi." });
  let result;
  try {
    [result] = await pool.execute(
      `INSERT INTO sports_facilities (zone_id, facility_name, category, address, location, is_operational)
       VALUES (?, ?, ?, ?, ST_GeomFromText(?, 4326, 'axis-order=long-lat'), ?)`,
      [zoneId, name, category, address, `POINT(${Number(point[0])} ${Number(point[1])})`, operational],
    );
  } catch (error) {
    console.error("Failed to insert sports_facilities row.", error);
    if (error.code === "ER_NO_REFERENCED_ROW_2") {
      return res.status(400).json({ error: "Zona yang dipilih sudah tidak tersedia. Muat ulang daftar zona lalu coba lagi." });
    }
    if (["ER_GIS_INVALID_DATA", "ER_SRID_MISMATCH", "ER_DATA_OUT_OF_RANGE"].includes(error.code)) {
      return res.status(400).json({ error: "Koordinat POINT tidak cocok dengan SRID 4326. Pastikan formatnya [longitude, latitude]." });
    }
    if (["ER_BAD_NULL_ERROR", "ER_NO_DEFAULT_FOR_FIELD", "ER_DATA_TOO_LONG"].includes(error.code)) {
      return res.status(400).json({ error: "Database menolak field Pos/Fasilitas. Periksa nama, kategori, alamat, zona, dan status operasional." });
    }
    return res.status(500).json({ error: `Gagal menyimpan Pos/Fasilitas ke sports_facilities (${error.code || "SQL_ERROR"}). Periksa koneksi database dan format datanya.` });
  }
  return res.status(201).json({ facilityId: result.insertId, saved: true });
}));

async function updateFacility(req, res) {
  const fields = [];
  const values = [];
  const strings = [
    ["facility_name", "Nama pos", 100],
    ["category", "Kategori", 50],
    ["address", "Alamat", 150],
  ];
  for (const [field, label, maxLength] of strings) {
    if (req.body[field] === undefined) continue;
    const value = String(req.body[field]).trim();
    if (!value || value.length > maxLength) return res.status(400).json({ error: `${label} tidak valid.` });
    fields.push(`\`${field}\` = ?`);
    values.push(value);
  }
  if (req.body.category !== undefined && !isAlongPointCategory(req.body.category)) {
    const [existingFacility] = await pool.execute("SELECT category FROM sports_facilities WHERE facility_id = ?", [req.params.id]);
    if (!existingFacility.length) return res.status(404).json({ error: "Fasilitas tidak ditemukan." });
    if (isAlongPointCategory(existingFacility[0].category)) {
      const [items] = await pool.execute(
        "SELECT pos_item_id FROM pos_items WHERE facility_id = ? AND item_type IN ('storage', 'equipment') LIMIT 1",
        [req.params.id],
      );
      if (items.length) return res.status(409).json({ error: "Kategori Pos AlongPoint tidak dapat diubah karena masih memiliki barang penitipan/peminjaman. Pindahkan barang ke Pos AlongPoint lain terlebih dahulu." });
    }
  }
  if (req.body.zone_id !== undefined) {
    fields.push("zone_id = ?");
    values.push(validId(req.body.zone_id) ? Number(req.body.zone_id) : null);
  }
  if (req.body.location !== undefined) {
    const point = req.body.location?.type === "Point" ? req.body.location.coordinates : req.body.location;
    if (!validCoordinate(point)) return res.status(400).json({ error: "Koordinat POINT tidak valid." });
    fields.push("location = ST_GeomFromText(?, 4326, 'axis-order=long-lat')");
    values.push(`POINT(${Number(point[0])} ${Number(point[1])})`);
  }
  if (req.body.is_operational !== undefined) {
    fields.push("is_operational = ?");
    values.push(req.body.is_operational === false || Number(req.body.is_operational) === 0 ? 0 : 1);
  }
  if (!fields.length) return res.status(400).json({ error: "Tidak ada perubahan fasilitas." });
  const [result] = await pool.execute(`UPDATE sports_facilities SET ${fields.join(", ")} WHERE facility_id = ?`, [...values, req.params.id]);
  if (!result.affectedRows) {
    const [existing] = await pool.execute("SELECT facility_id FROM sports_facilities WHERE facility_id = ?", [req.params.id]);
    if (!existing.length) return res.status(404).json({ error: "Fasilitas tidak ditemukan." });
  }
  return res.json({ updated: true });
}

api.patch("/admin/facilities/:id", ...adminOnly, asyncRoute(updateFacility));
api.put("/admin/facilities/:id", ...adminOnly, asyncRoute(updateFacility));
api.delete("/admin/facilities/:id", ...adminOnly, asyncRoute(async (req, res) => {
  const [items] = await pool.execute("SELECT pos_item_id FROM pos_items WHERE facility_id = ? LIMIT 1", [req.params.id]);
  if (items.length) return res.status(409).json({ error: "Fasilitas masih memiliki item pos. Pindahkan item terlebih dahulu." });
  const [checkpoints] = await pool.execute("SELECT route_id FROM route_checkpoints WHERE facility_id = ? LIMIT 1", [req.params.id]);
  if (checkpoints.length) return res.status(409).json({ error: "Fasilitas masih digunakan sebagai checkpoint. Ubah rute terlebih dahulu." });
  const [result] = await pool.execute("DELETE FROM sports_facilities WHERE facility_id = ?", [req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: "Fasilitas tidak ditemukan." });
  return res.json({ deleted: true });
}));

api.post("/admin/ads", ...adminOnly, adUpload.single("media"), asyncRoute(async (req, res) => {
  if (req.file) {
    req.body.image_url = `/uploads/ads/${req.file.filename}`;
    req.body.media_type = req.file.mimetype.startsWith("video/") ? "video" : "image";
  }
  const { body, error } = normalizeAdvertisementPayload(req.body);
  if (error) {
    if (req.file) await fs.promises.unlink(req.file.path);
    return res.status(400).json({ error });
  }
  let result;
  try {
    [result] = await pool.execute(
      `INSERT INTO advertisements (ad_title, ad_type, description, image_url, media_type, target_url, start_date, end_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      adFields.map((field) => body[field] ?? null),
    );
  } catch (reason) {
    if (req.file) await fs.promises.unlink(req.file.path);
    throw reason;
  }
  return res.status(201).json({ ad_id: result.insertId, ...body });
}));

async function updateAdvertisement(req, res) {
  if (req.file) {
    req.body.image_url = `/uploads/ads/${req.file.filename}`;
    req.body.media_type = req.file.mimetype.startsWith("video/") ? "video" : "image";
  }
  if (!validId(req.params.id)) {
    if (req.file) await fs.promises.unlink(req.file.path);
    return res.status(400).json({ error: "ID iklan tidak valid." });
  }
  const normalized = normalizeAdvertisementPayload(req.body, true);
  if (normalized.error) {
    if (req.file) await fs.promises.unlink(req.file.path);
    return res.status(400).json({ error: normalized.error });
  }
  const [existing] = await pool.execute(
    "SELECT ad_id, start_date, end_date FROM advertisements WHERE ad_id = ?",
    [req.params.id],
  );
  if (!existing.length) {
    if (req.file) await fs.promises.unlink(req.file.path);
    return res.status(404).json({ error: "Iklan tidak ditemukan." });
  }
  const body = normalized.body;
  const startDate = body.start_date ?? String(existing[0].start_date).slice(0, 10);
  const endDate = body.end_date ?? String(existing[0].end_date).slice(0, 10);
  if (startDate > endDate) {
    if (req.file) await fs.promises.unlink(req.file.path);
    return res.status(400).json({ error: "Tanggal akhir iklan harus sama atau setelah tanggal mulai." });
  }
  const fields = Object.keys(body);
  let result;
  try {
    [result] = await pool.execute(
      `UPDATE advertisements SET ${fields.map((field) => `${field} = ?`).join(", ")} WHERE ad_id = ?`,
      [...fields.map((field) => body[field]), req.params.id],
    );
  } catch (reason) {
    if (req.file) await fs.promises.unlink(req.file.path);
    throw reason;
  }
  return res.json({ updated: true, changed: Boolean(result.affectedRows) });
}

api.patch("/admin/ads/:id", ...adminOnly, adUpload.single("media"), asyncRoute(updateAdvertisement));
api.put("/admin/ads/:id", ...adminOnly, adUpload.single("media"), asyncRoute(updateAdvertisement));
api.delete("/admin/ads/:id", ...adminOnly, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "ID iklan tidak valid." });
  const [result] = await pool.execute("DELETE FROM advertisements WHERE ad_id = ?", [req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: "Iklan tidak ditemukan." });
  return res.json({ deleted: true });
}));

api.get("/ads", asyncRoute(async (req, res) => {
  const [rows] = await pool.query(
    "SELECT ad_id, ad_title, ad_type, description, image_url, media_type, target_url, start_date, end_date FROM advertisements WHERE start_date <= CURDATE() AND end_date >= CURDATE() ORDER BY ad_id DESC",
  );
  return res.json(rows);
}));

api.get("/dashboard", ...userOnly, asyncRoute(async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await expireBookings(connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  const [activities] = await pool.execute(
    "SELECT activity_id, target_id AS route_id, description, created_at FROM user_activities WHERE user_id = ? AND activity_type = 'JOGGING' ORDER BY created_at DESC LIMIT 30",
    [req.user.userId],
  );
  const [quests] = await pool.execute(
    `SELECT q.quest_id, q.route_id, q.quest_title, q.description, q.target_distance_km, q.reward_points,
            EXISTS(SELECT 1 FROM point_transactions pt WHERE pt.user_id = ? AND pt.type = 'earn_quest' AND pt.reference_id = q.quest_id) AS completed,
            (SELECT MIN(started.created_at) FROM user_activities started
              WHERE started.user_id = ? AND started.activity_type = 'CHECKIN'
                AND started.target_id = q.quest_id AND started.description = 'quest_started') AS started_at
       FROM quests q ORDER BY q.quest_id`,
    [req.user.userId, req.user.userId],
  );
  const [points] = await pool.execute("SELECT type, points_delta, note, created_at FROM point_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 10", [req.user.userId]);
  const [bookings] = await pool.execute(
    `SELECT b.booking_id, b.qr_code, b.ticket_code, b.final_cash_idr, b.status, b.expires_at, b.payment_method,
            ${depositItemsSelect},
            i.name AS item_name, i.item_type, f.facility_name
       FROM pos_bookings b JOIN pos_items i ON i.pos_item_id = b.pos_item_id
       JOIN sports_facilities f ON f.facility_id = b.facility_id
      WHERE b.user_id = ? AND b.status IN ('booked', 'checked_in') ORDER BY b.created_at DESC`,
    [req.user.userId],
  );
  const [userRows] = await pool.execute("SELECT point_balance, trial_used FROM users WHERE user_id = ?", [req.user.userId]);
  const [[sessionCount]] = await pool.execute("SELECT COUNT(*) AS total FROM user_activities WHERE user_id = ? AND activity_type = 'JOGGING'", [req.user.userId]);
  const membership = await getMembership(pool, req.user.userId);
  const [questRuns] = await pool.execute(
    "SELECT target_id AS route_id, description, created_at FROM user_activities WHERE user_id = ? AND activity_type = 'JOGGING' ORDER BY created_at",
    [req.user.userId],
  );
  const questProgress = quests.map((quest) => {
    let progressKm = 0;
    if (quest.started_at) {
      for (const run of questRuns) {
        if (String(run.created_at) < String(quest.started_at)) continue;
        if (quest.route_id && Number(run.route_id) !== Number(quest.route_id)) continue;
        try {
          const activity = JSON.parse(run.description || "{}");
          progressKm += Number.isFinite(Number(activity.distanceKm)) ? Number(activity.distanceKm) : 0;
        } catch {
          continue;
        }
      }
    }
    return {
      ...quest,
      completed: Boolean(quest.completed),
      started: Boolean(quest.started_at),
      progress_km: Number(progressKm.toFixed(2)),
    };
  });
  const sessions = activities.map((row) => {
    let metric = {};
    try { metric = JSON.parse(row.description || "{}"); } catch { metric = {}; }
    return { ...row, ...metric };
  });
  return res.json({
    activities: sessions,
    quests: questProgress,
    pointTransactions: points,
    bookings: bookings.map((booking) => ({ ...booking, ...visibleTicketCodes(booking) })),
    membership,
    pointBalance: userRows[0]?.point_balance || 0,
    trialEligible: Boolean(userRows[0] && !userRows[0].trial_used && Number(sessionCount.total) >= 3 && !membership),
  });
}));

api.get("/pos/history", ...userOnly, asyncRoute(async (req, res) => {
  await withTransaction(async (connection) => expireBookings(connection));
  const [bookings] = await pool.execute(
    `SELECT b.booking_id, b.qr_code, b.ticket_code, b.original_price_idr, b.discount_idr,
            b.points_used, b.final_cash_idr, b.payment_method, b.status, b.expires_at,
            b.created_at, b.checked_in_at, b.completed_at,
            ${depositItemsSelect},
            i.name AS item_name, i.item_type, f.facility_name
       FROM pos_bookings b
       JOIN pos_items i ON i.pos_item_id = b.pos_item_id
       JOIN sports_facilities f ON f.facility_id = b.facility_id
      WHERE b.user_id = ?
      ORDER BY b.created_at DESC LIMIT 100`,
    [req.user.userId],
  );
  return res.json({
    bookings: bookings.map((booking) => ({ ...booking, ...visibleTicketCodes(booking) })),
  });
}));

api.delete("/pos/history/:bookingId", ...userOnly, asyncRoute(async (req, res) => {
  if (!validId(req.params.bookingId)) return res.status(400).json({ error: "ID booking tidak valid." });
  const bookingId = Number(req.params.bookingId);
  const outcome = await withTransaction(async (connection) => {
    await expireBookings(connection);
    const [rows] = await connection.execute(
      "SELECT booking_id, status FROM pos_bookings WHERE booking_id = ? AND user_id = ? FOR UPDATE",
      [bookingId, req.user.userId],
    );
    if (!rows.length) return { error: "Booking tidak ditemukan.", status: 404 };
    if (!["completed", "cancelled", "expired"].includes(rows[0].status)) {
      return { error: "Hanya riwayat booking selesai, dibatalkan, atau kedaluwarsa yang dapat dihapus.", status: 409 };
    }
    await connection.execute(
      `DELETE FROM user_activities
        WHERE user_id = ? AND target_id = ? AND activity_type = 'CHECKIN'
          AND (description LIKE 'pos_deposit_items:%' OR description = 'booking_cancelled')`,
      [req.user.userId, bookingId],
    );
    await connection.execute(
      "DELETE FROM pos_bookings WHERE booking_id = ? AND user_id = ?",
      [bookingId, req.user.userId],
    );
    return { deleted: true, bookingId };
  });
  if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
  return res.json(outcome);
}));

api.post("/activities", ...userOnly, asyncRoute(async (req, res) => {
  const routeId = validId(req.body.routeId) ? Number(req.body.routeId) : 0;
  const distanceKm = Number(req.body.distanceKm);
  const durationMinutes = Number(req.body.durationMinutes);
  const activityMode = String(req.body.activityMode || "jogging");
  if (!["jogging", "cycling", "walking"].includes(activityMode)) {
    return res.status(400).json({ error: "Mode aktivitas tidak dikenal." });
  }
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 200 || !Number.isFinite(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
    return res.status(400).json({ error: "Jarak atau durasi aktivitas tidak valid." });
  }
  const membership = await getMembership(pool, req.user.userId);
  const track = Array.isArray(req.body.track) ? req.body.track : [];
  if (track.length && !membership) return res.status(403).json({ error: "Rekaman GPS lengkap tersedia untuk member VIP." });
  if (track.length > 5000 || track.some((point) => !Array.isArray(point) || point.length !== 2 || point.some((coordinate) => !Number.isFinite(Number(coordinate))))) {
    return res.status(400).json({ error: "Data lintasan tidak valid." });
  }
  const avgPace = `${Math.floor(durationMinutes / distanceKm)}:${String(Math.round((durationMinutes / distanceKm % 1) * 60)).padStart(2, "0")}`;
  const caloriesPerKm = { jogging: 62, cycling: 35, walking: 45 }[activityMode];
  const description = JSON.stringify({
    distanceKm,
    durationMinutes,
    avgPace,
    avgSpeedKmh: Number((distanceKm / (durationMinutes / 60)).toFixed(1)),
    activityMode,
    calories: Math.round(distanceKm * caloriesPerKm),
    track: membership ? track : [],
  });
  const activityId = await withTransaction(async (connection) => {
    await connection.execute("SELECT user_id FROM users WHERE user_id = ? FOR UPDATE", [req.user.userId]);
    const [result] = await connection.execute(
      "INSERT INTO user_activities (user_id, activity_type, target_id, description) VALUES (?, 'JOGGING', ?, ?)",
      [req.user.userId, routeId, description],
    );
    const [countRows] = await connection.execute("SELECT COUNT(*) AS total FROM user_activities WHERE user_id = ? AND activity_type = 'JOGGING'", [req.user.userId]);
    const [userRows] = await connection.execute("SELECT trial_used FROM users WHERE user_id = ?", [req.user.userId]);
    if (countRows[0].total >= 3 && !userRows[0].trial_used) {
      const [active] = await connection.execute("SELECT subscription_id FROM user_subscriptions WHERE user_id = ? AND status IN ('active', 'trial') AND ends_at > NOW() LIMIT 1", [req.user.userId]);
      if (!active.length) {
        const [plans] = await connection.execute("SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY plan_id LIMIT 1");
        if (plans[0]) {
          const plan = plans[0];
          const days = Math.min(5, Math.max(3, Number(plan.trial_days)));
          await connection.execute(
            `INSERT INTO user_subscriptions
              (user_id, plan_id, status, payment_method, amount_paid_idr, quota_granted, discount_pct_snapshot, remaining_storage_quota, starts_at, ends_at)
             VALUES (?, ?, 'trial', 'trial_promo', 0, ?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL ${days} DAY))`,
            [req.user.userId, plan.plan_id, VIP_FREE_STORAGE_QUOTA, plan.equipment_discount_pct, VIP_FREE_STORAGE_QUOTA],
          );
          await connection.execute("UPDATE users SET trial_used = 1, vip_badge_active = 1, profile_title = COALESCE(profile_title, 'Pelari VIP') WHERE user_id = ?", [req.user.userId]);
        }
      }
    }
    return result.insertId;
  });
  return res.status(201).json({ activityId, message: "Aktivitas berhasil disimpan.", membership: await getMembership(pool, req.user.userId) });
}));

api.post("/quests/:id/start", ...userOnly, asyncRoute(async (req, res) => {
  const result = await withTransaction(async (connection) => {
    await connection.execute("SELECT user_id FROM users WHERE user_id = ? FOR UPDATE", [req.user.userId]);
    const [quests] = await connection.execute("SELECT quest_id FROM quests WHERE quest_id = ?", [req.params.id]);
    if (!quests[0]) return { error: "Quest tidak ditemukan.", status: 404 };
    const [already] = await connection.execute("SELECT point_tx_id FROM point_transactions WHERE user_id = ? AND type = 'earn_quest' AND reference_id = ? LIMIT 1", [req.user.userId, req.params.id]);
    if (already.length) return { error: "Quest ini sudah pernah diselesaikan.", status: 409 };
    const [started] = await connection.execute(
      "SELECT activity_id FROM user_activities WHERE user_id = ? AND activity_type = 'CHECKIN' AND target_id = ? AND description = 'quest_started' LIMIT 1",
      [req.user.userId, req.params.id],
    );
    if (started.length) return { started: true, alreadyStarted: true };
    await connection.execute(
      "INSERT INTO user_activities (user_id, activity_type, target_id, description) VALUES (?, 'CHECKIN', ?, 'quest_started')",
      [req.user.userId, req.params.id],
    );
    return { started: true, alreadyStarted: false };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  return res.json({ message: result.alreadyStarted ? "Quest ini sudah dimulai." : "Quest dimulai. Aktivitas berikutnya akan dihitung.", ...result });
}));

api.post("/quests/:id/cancel", ...userOnly, asyncRoute(async (req, res) => {
  const result = await withTransaction(async (connection) => {
    await connection.execute("SELECT user_id FROM users WHERE user_id = ? FOR UPDATE", [req.user.userId]);
    const [quests] = await connection.execute("SELECT quest_id FROM quests WHERE quest_id = ?", [req.params.id]);
    if (!quests[0]) return { error: "Quest tidak ditemukan.", status: 404 };
    const [completed] = await connection.execute(
      "SELECT point_tx_id FROM point_transactions WHERE user_id = ? AND type = 'earn_quest' AND reference_id = ? LIMIT 1",
      [req.user.userId, req.params.id],
    );
    if (completed.length) return { error: "Quest yang sudah selesai tidak dapat dibatalkan.", status: 409 };
    const [started] = await connection.execute(
      "SELECT activity_id FROM user_activities WHERE user_id = ? AND activity_type = 'CHECKIN' AND target_id = ? AND description = 'quest_started' LIMIT 1",
      [req.user.userId, req.params.id],
    );
    if (!started.length) return { error: "Quest ini belum dimulai.", status: 409 };
    await connection.execute(
      "DELETE FROM user_activities WHERE user_id = ? AND activity_type = 'CHECKIN' AND target_id = ? AND description = 'quest_started'",
      [req.user.userId, req.params.id],
    );
    await connection.execute(
      "INSERT INTO user_activities (user_id, activity_type, target_id, description) VALUES (?, 'CHECKIN', ?, 'quest_cancelled')",
      [req.user.userId, req.params.id],
    );
    return { cancelled: true };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  return res.json({ message: "Quest dibatalkan. Progresnya direset tanpa perubahan poin.", ...result });
}));

api.post("/quests/:id/complete", ...userOnly, asyncRoute(async (req, res) => {
  const result = await withTransaction(async (connection) => {
    await connection.execute("SELECT user_id FROM users WHERE user_id = ? FOR UPDATE", [req.user.userId]);
    const [quests] = await connection.execute("SELECT quest_id, route_id, target_distance_km, reward_points FROM quests WHERE quest_id = ?", [req.params.id]);
    if (!quests[0]) return { error: "Quest tidak ditemukan.", status: 404 };
    const [already] = await connection.execute("SELECT point_tx_id FROM point_transactions WHERE user_id = ? AND type = 'earn_quest' AND reference_id = ? LIMIT 1", [req.user.userId, req.params.id]);
    if (already.length) return { error: "Quest ini sudah pernah diselesaikan.", status: 409 };
    const [started] = await connection.execute(
      "SELECT created_at FROM user_activities WHERE user_id = ? AND activity_type = 'CHECKIN' AND target_id = ? AND description = 'quest_started' ORDER BY created_at LIMIT 1",
      [req.user.userId, req.params.id],
    );
    if (!started.length) return { error: "Klik Mulai Quest sebelum mengumpulkan jarak.", status: 409 };
    const [activities] = await connection.execute(
      `SELECT target_id AS route_id, description FROM user_activities
        WHERE user_id = ? AND activity_type = 'JOGGING' AND created_at >= ?
        ORDER BY created_at`,
      [req.user.userId, started[0].created_at],
    );
    let progressKm = 0;
    for (const activity of activities) {
      if (quests[0].route_id && Number(activity.route_id) !== Number(quests[0].route_id)) continue;
      try {
        const metric = JSON.parse(activity.description || "{}");
        progressKm += Number.isFinite(Number(metric.distanceKm)) ? Number(metric.distanceKm) : 0;
      } catch {
        continue;
      }
    }
    if (progressKm < Number(quests[0].target_distance_km)) {
      return {
        error: `Jarak quest belum cukup (${progressKm.toFixed(2)} dari ${quests[0].target_distance_km} km).`,
        status: 400,
      };
    }
    await connection.execute("UPDATE users SET point_balance = point_balance + ? WHERE user_id = ?", [quests[0].reward_points, req.user.userId]);
    await connection.execute(
      "INSERT INTO point_transactions (user_id, type, points_delta, reference_id, note) VALUES (?, 'earn_quest', ?, ?, 'Reward penyelesaian quest')",
      [req.user.userId, quests[0].reward_points, quests[0].quest_id],
    );
    return { points: quests[0].reward_points };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  return res.json({ message: "Quest selesai! Poin berhasil ditambahkan.", ...result });
}));

api.get("/community", authenticate, asyncRoute(async (req, res) => {
  const [posts] = await pool.execute(
    `SELECT p.post_id, p.user_id, p.photo_url, p.caption, p.distance_km, p.duration_minutes, p.avg_pace, p.created_at,
            u.full_name, u.profile_title, u.profile_photo_url, (us.subscription_id IS NOT NULL) AS vip_badge_active,
            COUNT(l.like_id) AS like_count, MAX(l.user_id = ?) AS liked
       FROM activity_posts p JOIN users u ON u.user_id = p.user_id
       LEFT JOIN user_subscriptions us ON us.user_id = u.user_id AND us.status IN ('active', 'trial') AND us.ends_at > NOW()
       LEFT JOIN activity_post_likes l ON l.post_id = p.post_id
      GROUP BY p.post_id, u.user_id, us.subscription_id
      ORDER BY p.created_at DESC LIMIT 50`,
    [req.user.userId],
  );
  const unique = new Map();
  for (const post of posts) {
    const current = unique.get(post.post_id);
    if (!current) unique.set(post.post_id, { ...post, like_count: Number(post.like_count), liked: Boolean(post.liked), vip_badge_active: Boolean(post.vip_badge_active) });
    else current.vip_badge_active = current.vip_badge_active || Boolean(post.vip_badge_active);
  }
  return res.json([...unique.values()]);
}));

api.post("/community", ...userOnly, upload.single("photo"), asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Foto kegiatan wajib diunggah." });
  const distance = req.body.distanceKm ? Number(req.body.distanceKm) : null;
  const duration = req.body.durationMinutes ? Number(req.body.durationMinutes) : null;
  if ((distance !== null && (!Number.isFinite(distance) || distance < 0)) || (duration !== null && (!Number.isInteger(duration) || duration < 0))) {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ error: "Jarak atau durasi tidak valid." });
  }
  const pace = distance > 0 && duration > 0 ? `${Math.floor(duration / distance)}:${String(Math.round((duration / distance % 1) * 60)).padStart(2, "0")}` : null;
  const [result] = await pool.execute(
    "INSERT INTO activity_posts (user_id, activity_id, route_id, photo_url, caption, distance_km, duration_minutes, avg_pace) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [req.user.userId, validId(req.body.activityId) ? Number(req.body.activityId) : null, validId(req.body.routeId) ? Number(req.body.routeId) : null, `/uploads/activities/${req.file.filename}`, String(req.body.caption || "").slice(0, 2000), distance, duration, pace],
  );
  return res.status(201).json({ post_id: result.insertId });
}));

api.post("/community/:id/like", ...userOnly, asyncRoute(async (req, res) => {
  const [result] = await pool.execute("INSERT IGNORE INTO activity_post_likes (post_id, user_id) SELECT post_id, ? FROM activity_posts WHERE post_id = ?", [req.user.userId, req.params.id]);
  if (!result.affectedRows) {
    const [exists] = await pool.execute("SELECT post_id FROM activity_posts WHERE post_id = ?", [req.params.id]);
    if (!exists.length) return res.status(404).json({ error: "Postingan tidak ditemukan." });
    await pool.execute("DELETE FROM activity_post_likes WHERE post_id = ? AND user_id = ?", [req.params.id, req.user.userId]);
    return res.json({ liked: false });
  }
  return res.json({ liked: true });
}));

api.get("/pos/items", ...userOnly, asyncRoute(async (req, res) => {
  await withTransaction(async (connection) => {
    await expireBookings(connection);
    const [facilities] = await connection.execute("SELECT facility_id, category FROM sports_facilities ORDER BY facility_id");
    for (const facility of facilities) {
      if (!isAlongPointCategory(facility.category)) continue;
      const [lockedFacilities] = await connection.execute(
        "SELECT facility_id, category FROM sports_facilities WHERE facility_id = ? FOR UPDATE",
        [facility.facility_id],
      );
      if (!lockedFacilities.length || !isAlongPointCategory(lockedFacilities[0].category)) continue;
      const [storageServices] = await connection.execute(
        "SELECT pos_item_id FROM pos_items WHERE facility_id = ? AND item_type = 'storage' AND is_active = 1 ORDER BY pos_item_id LIMIT 1 FOR UPDATE",
        [facility.facility_id],
      );
      if (!storageServices.length) {
        await connection.execute(
          "INSERT INTO pos_items (facility_id, item_type, name, price_idr, cost_price_idr, stock_qty, allow_point_redeem, is_active) VALUES (?, 'storage', 'Penitipan barang', 3000, 0, 0, 1, 1)",
          [facility.facility_id],
        );
      }
    }
  });
  const [items] = await pool.query(
    `SELECT i.pos_item_id, i.facility_id, i.item_type, i.name, i.price_idr, i.stock_qty, i.allow_point_redeem,
            i.is_active, f.facility_name, f.category
       FROM pos_items i JOIN sports_facilities f ON f.facility_id = i.facility_id
      WHERE i.is_active = 1 AND i.item_type IN ('storage', 'equipment')
      ORDER BY f.facility_name, i.item_type, i.name`,
  );
  const [users] = await pool.execute("SELECT point_balance FROM users WHERE user_id = ?", [req.user.userId]);
  return res.json({
    items: items.filter((item) => isAlongPointCategory(item.category)),
    membership: await getMembership(pool, req.user.userId),
    pointBalance: users[0]?.point_balance || 0,
  });
}));

api.post("/pos/bookings", ...userOnly, asyncRoute(async (req, res) => {
  const itemId = Number(req.body.itemId);
  const paymentMethod = ["qris", "cash"].includes(req.body.paymentMethod) ? req.body.paymentMethod : null;
  const quantity = req.body.quantity === undefined ? 1 : Number(req.body.quantity);
  if (!validId(itemId) || !paymentMethod || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    return res.status(400).json({ error: "Item, jumlah (1–100), atau metode pembayaran tidak valid." });
  }
  const booking = await withTransaction(async (connection) => {
    await expireBookings(connection);
    const [items] = await connection.execute(
      `SELECT i.*, f.category AS facility_category
         FROM pos_items i JOIN sports_facilities f ON f.facility_id = i.facility_id
        WHERE i.pos_item_id = ? AND i.is_active = 1 FOR UPDATE`,
      [itemId],
    );
    if (!items[0]) return { error: "Item pos tidak tersedia.", status: 404 };
    const item = items[0];
    if (!["storage", "equipment"].includes(item.item_type)) {
      return { error: "Item ini tidak tersedia untuk booking online.", status: 409 };
    }
    if (["storage", "equipment"].includes(item.item_type) && !isAlongPointCategory(item.facility_category)) {
      return { error: "Layanan penitipan/peminjaman hanya tersedia di Pos AlongPoint.", status: 409 };
    }
    if (item.item_type !== "storage" && Number(item.stock_qty) < quantity) {
      return { error: `Stok tidak cukup. Tersedia ${item.stock_qty} unit.`, status: 409 };
    }
    const [users] = await connection.execute("SELECT point_balance FROM users WHERE user_id = ? FOR UPDATE", [req.user.userId]);
    if (!users[0]) return { error: "Akun tidak ditemukan.", status: 404 };
    const membership = await getMembership(connection, req.user.userId);
    if (item.item_type !== "storage") {
      const [stockUpdate] = await connection.execute(
        "UPDATE pos_items SET stock_qty = stock_qty - ? WHERE pos_item_id = ? AND stock_qty >= ?",
        [quantity, itemId, quantity],
      );
      if (stockUpdate.affectedRows !== 1) return { error: "Stok berubah saat pemesanan. Coba lagi.", status: 409 };
    }
    let balance = Number(users[0].point_balance);
    const listedPrice = Number(item.price_idr);
    const unitBookings = [];
    for (let index = 0; index < quantity; index += 1) {
      let usedQuota = false;
      const originalPrice = item.item_type === "storage" ? 3000 : listedPrice;
      if (item.item_type === "storage" && membership) {
        const [quotaUpdate] = await connection.execute(
          "UPDATE user_subscriptions SET remaining_storage_quota = remaining_storage_quota - 1 WHERE subscription_id = ? AND remaining_storage_quota > 0",
          [membership.subscription_id],
        );
        usedQuota = quotaUpdate.affectedRows === 1;
      }
      const discount = usedQuota
        ? 0
        : item.item_type === "storage" && membership
          ? 1000
          : item.item_type === "equipment" && membership
            ? Math.floor(originalPrice * Number(membership.discount_pct_snapshot) / 100)
            : 0;
      const payableBeforePoints = usedQuota ? 0 : Math.max(0, originalPrice - discount);
      const pointsUsed = !usedQuota && item.allow_point_redeem && req.body.usePoints
        ? Math.min(balance, payableBeforePoints)
        : 0;
      balance -= pointsUsed;
      const finalCash = Math.max(0, payableBeforePoints - pointsUsed);
      const method = usedQuota ? "quota" : finalCash === 0 && pointsUsed ? "points" : pointsUsed ? "mixed" : paymentMethod;
      unitBookings.push({ originalPrice, usedQuota, discount, pointsUsed, finalCash, paymentMethod: method });
    }
    const totalPointsUsed = unitBookings.reduce((total, unit) => total + unit.pointsUsed, 0);
    if (totalPointsUsed) await connection.execute("UPDATE users SET point_balance = ? WHERE user_id = ?", [balance, req.user.userId]);
    const createdBookings = [];
    for (const unit of unitBookings) {
      const qrCode = `AJ-${crypto.randomBytes(18).toString("hex").toUpperCase()}`;
      const [created] = await connection.execute(
        `INSERT INTO pos_bookings
          (user_id, facility_id, pos_item_id, qr_code, original_price_idr, discount_idr, points_used, used_sub_quota, is_vip_priority, final_cash_idr, payment_method, status, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'booked', DATE_ADD(NOW(), INTERVAL 1 DAY))`,
        [req.user.userId, item.facility_id, itemId, qrCode, unit.originalPrice, unit.discount, unit.pointsUsed, unit.usedQuota ? 1 : 0, membership ? 1 : 0, unit.finalCash, unit.paymentMethod],
      );
      if (unit.pointsUsed) {
        await connection.execute(
          "INSERT INTO point_transactions (user_id, type, points_delta, reference_id, note) VALUES (?, 'redeem_pos', ?, ?, 'Penukaran poin untuk booking pos')",
          [req.user.userId, -unit.pointsUsed, created.insertId],
        );
      }
      createdBookings.push({
        bookingId: created.insertId,
        qrCode,
        finalCash: unit.finalCash,
        discount: unit.discount,
        pointsUsed: unit.pointsUsed,
        usedQuota: unit.usedQuota,
        paymentMethod: unit.paymentMethod,
      });
    }
    return {
      quantity,
      bookings: createdBookings,
      totalFinalCash: createdBookings.reduce((total, unit) => total + unit.finalCash, 0),
      totalDiscount: createdBookings.reduce((total, unit) => total + unit.discount, 0),
      totalPointsUsed,
      quotaUnitsUsed: createdBookings.filter((unit) => unit.usedQuota).length,
    };
  });
  if (booking.error) return res.status(booking.status).json({ error: booking.error });
  return res.status(201).json({ ...booking, expiresInHours: 24 });
}));

api.get("/pos/receipts", ...userOnly, asyncRoute(async (req, res) => {
  const code = String(req.query.code || "").trim();
  if (!code || code.length > 100) return res.status(400).json({ error: "Masukkan kode QR, kode tiket, atau ID booking." });
  await withTransaction(async (connection) => expireBookings(connection));
  const [rows] = await pool.execute(
    `SELECT b.booking_id, b.qr_code, b.ticket_code, b.original_price_idr, b.discount_idr,
            b.points_used, b.used_sub_quota, b.is_vip_priority, b.final_cash_idr, b.payment_method, b.status,
            b.expires_at, b.created_at, b.checked_in_at, b.completed_at,
            ${depositItemsSelect},
            i.name AS item_name, i.item_type, f.facility_name,
            CASE WHEN b.original_price_idr > 0
              THEN ROUND(b.discount_idr / b.original_price_idr * 100, 2)
              ELSE 0 END AS equipment_discount_pct
       FROM pos_bookings b
       JOIN pos_items i ON i.pos_item_id = b.pos_item_id
       JOIN sports_facilities f ON f.facility_id = b.facility_id
      WHERE b.user_id = ?
        AND (b.qr_code = ? OR b.ticket_code = ? OR CAST(b.booking_id AS CHAR) = ?
          OR SUBSTRING_INDEX(b.ticket_code, '|', 1) = ?
          OR SUBSTRING_INDEX(b.ticket_code, '|', -1) = ?)
      ORDER BY b.created_at DESC LIMIT 1`,
    [req.user.userId, code, code, code, code, code],
  );
  if (!rows[0]) return res.status(404).json({ error: "Struk tidak ditemukan untuk akun ini. Periksa kembali kode transaksi." });
  const membership = await getMembership(pool, req.user.userId);
  return res.json({
    receipt: {
      ...rows[0],
      ...visibleTicketCodes(rows[0]),
      remaining_storage_quota: membership?.remaining_storage_quota ?? null,
    },
  });
}));

api.post("/pos/bookings/:id/cancel", ...userOnly, asyncRoute(async (req, res) => {
  const result = await withTransaction(async (connection) => {
    await expireBookings(connection);
    const [rows] = await connection.execute(
      `SELECT b.*, i.item_type FROM pos_bookings b
         JOIN pos_items i ON i.pos_item_id = b.pos_item_id
        WHERE b.booking_id = ? AND b.user_id = ? FOR UPDATE`,
      [req.params.id, req.user.userId],
    );
    if (!rows[0]) return { error: "Booking tidak ditemukan.", status: 404 };
    const booking = rows[0];
    if (booking.status !== "booked") return { error: "Booking yang sudah dipindai tidak dapat dibatalkan.", status: 409 };
    await connection.execute("UPDATE pos_bookings SET status = 'cancelled' WHERE booking_id = ?", [booking.booking_id]);
    await connection.execute(
      "INSERT INTO user_activities (user_id, activity_type, target_id, description) VALUES (?, 'CHECKIN', ?, 'booking_cancelled')",
      [req.user.userId, booking.booking_id],
    );
    if (booking.item_type !== "storage") {
      await connection.execute("UPDATE pos_items SET stock_qty = stock_qty + 1 WHERE pos_item_id = ?", [booking.pos_item_id]);
    }
    if (booking.used_sub_quota) {
      await connection.execute(
        "UPDATE user_subscriptions SET remaining_storage_quota = LEAST(quota_granted, remaining_storage_quota + 1) WHERE user_id = ? AND status IN ('active', 'trial') ORDER BY ends_at DESC LIMIT 1",
        [booking.user_id],
      );
    }
    if (booking.points_used) {
      await connection.execute("UPDATE users SET point_balance = point_balance + ? WHERE user_id = ?", [booking.points_used, booking.user_id]);
      await connection.execute(
        "INSERT INTO point_transactions (user_id, type, points_delta, reference_id, note) VALUES (?, 'refund_points', ?, ?, 'Pengembalian poin booking dibatalkan')",
        [booking.user_id, booking.points_used, booking.booking_id],
      );
    }
    return { cancelled: true };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  return res.json(result);
}));

api.post("/subscriptions", ...userOnly, asyncRoute(async (req, res) => {
  const planId = Number(req.body.planId);
  const isTrial = req.body.trial === true;
  const paymentMethod = isTrial ? "trial_promo" : ["qris", "cash"].includes(req.body.paymentMethod) ? req.body.paymentMethod : null;
  if (!validId(planId) || !paymentMethod) return res.status(400).json({ error: "Paket atau metode pembayaran tidak valid." });
  const subscription = await withTransaction(async (connection) => {
    const [users] = await connection.execute("SELECT user_id, trial_used FROM users WHERE user_id = ? FOR UPDATE", [req.user.userId]);
    if (!users[0]) return { error: "Akun tidak ditemukan.", status: 404 };
    const existing = await getMembership(connection, req.user.userId);
    if (existing) return { error: "Keanggotaan aktif masih tersedia.", status: 409 };
    const [plans] = await connection.execute("SELECT * FROM subscription_plans WHERE plan_id = ? AND is_active = 1", [planId]);
    if (!plans[0]) return { error: "Paket tidak ditemukan atau tidak aktif.", status: 404 };
    const plan = plans[0];
    let status = "active";
    let amountPaid = Number(plan.price_idr);
    let durationDays = Number(plan.duration_days);
    if (isTrial) {
      if (users[0].trial_used) return { error: "Free trial sudah pernah digunakan.", status: 409 };
      const [[sessions]] = await connection.execute(
        "SELECT COUNT(*) AS total FROM user_activities WHERE user_id = ? AND activity_type = 'JOGGING'",
        [req.user.userId],
      );
      if (Number(sessions.total) < 3) return { error: "Free trial terbuka setelah minimal 3 sesi joging tercatat.", status: 409 };
      status = "trial";
      amountPaid = 0;
      durationDays = Math.min(5, Math.max(3, Number(plan.trial_days)));
    }
    const [result] = await connection.execute(
      `INSERT INTO user_subscriptions
        (user_id, plan_id, status, payment_method, amount_paid_idr, quota_granted, discount_pct_snapshot, remaining_storage_quota, starts_at, ends_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL ${durationDays} DAY))`,
      [req.user.userId, planId, status, paymentMethod, amountPaid, VIP_FREE_STORAGE_QUOTA, plan.equipment_discount_pct, VIP_FREE_STORAGE_QUOTA],
    );
    await connection.execute(
      "UPDATE users SET vip_badge_active = 1, profile_title = COALESCE(profile_title, 'Pelari VIP'), trial_used = IF(?, 1, trial_used) WHERE user_id = ?",
      [isTrial ? 1 : 0, req.user.userId],
    );
    return { subscriptionId: result.insertId, plan: plan.name, priceIdr: amountPaid, status, durationDays };
  });
  if (subscription.error) return res.status(subscription.status).json({ error: subscription.error });
  return res.status(201).json({
    ...subscription,
    message: subscription.status === "trial" ? "Free trial VIP aktif." : "Langganan VIP aktif. Pembayaran dicatat dengan metode yang dipilih.",
  });
}));

api.get("/subscription-plans", asyncRoute(async (req, res) => {
  const [rows] = await pool.query("SELECT plan_id, name, price_idr, duration_days, trial_days, 6 AS free_storage_quota, equipment_discount_pct, ad_mode FROM subscription_plans WHERE is_active = 1 ORDER BY plan_id");
  return res.json(rows);
}));

const verifierBookingQuery = `SELECT b.booking_id, b.user_id, b.qr_code, b.ticket_code, b.original_price_idr,
                                    b.discount_idr, b.points_used, b.final_cash_idr, b.payment_method,
                                    b.status, b.expires_at, b.created_at, b.checked_in_at, b.completed_at,
                                    ${depositItemsSelect},
                                    CASE WHEN b.status = 'booked' AND b.expires_at > NOW() THEN 1 ELSE 0 END AS can_confirm,
                                    CASE WHEN b.status = 'checked_in' THEN 1 ELSE 0 END AS can_complete,
                                    u.full_name, i.name AS item_name, i.item_type, f.facility_name
                               FROM pos_bookings b
                               JOIN users u ON u.user_id = b.user_id
                               JOIN pos_items i ON i.pos_item_id = b.pos_item_id
                               JOIN sports_facilities f ON f.facility_id = b.facility_id`;

api.post("/attendant/scan", ...verifierOnly, asyncRoute(async (req, res) => {
  const code = String(req.body.qrCode || "").trim().toUpperCase();
  const bookingQr = String(req.body.bookingQr || "").trim();
  if (!code || code.length > 100 || bookingQr.length > 100) return res.status(400).json({ error: "Masukkan kode booking atau penitipan yang valid." });
  const booking = await withTransaction(async (connection) => {
    await expireBookings(connection);
    const [rows] = await connection.execute(
      `${verifierBookingQuery}
        WHERE (b.qr_code = ? OR b.ticket_code = ?
          OR SUBSTRING_INDEX(b.ticket_code, '|', 1) = ?
          OR SUBSTRING_INDEX(b.ticket_code, '|', -1) = ?)
          AND (? = '' OR b.qr_code = ?)
        LIMIT 1 FOR UPDATE`,
      [code, code, code, code, bookingQr, bookingQr],
    );
    if (!rows[0]) return { error: "QR booking tidak ditemukan.", status: 404 };
    return { booking: { ...rows[0], ...visibleTicketCodes(rows[0]) } };
  });
  if (booking.error) return res.status(booking.status).json({ error: booking.error });
  return res.json(booking);
}));

api.post("/attendant/confirm", ...verifierOnly, asyncRoute(async (req, res) => {
  const qrCode = String(req.body.qrCode || "").trim();
  if (typeof req.body.depositedItems !== "string") return res.status(400).json({ error: "Catatan barang yang dititipkan wajib diisi dalam format teks." });
  const depositedItems = req.body.depositedItems.trim();
  if (!qrCode || qrCode.length > 100) return res.status(400).json({ error: "Masukkan kode QR booking yang valid." });
  if (!depositedItems) return res.status(400).json({ error: "Catatan barang yang dititipkan wajib diisi sebelum konfirmasi." });
  if (depositedItems.length > 2000) return res.status(400).json({ error: "Catatan barang maksimal 2.000 karakter." });
  const result = await withTransaction(async (connection) => {
    await expireBookings(connection);
    const [rows] = await connection.execute(`${verifierBookingQuery} WHERE b.qr_code = ? FOR UPDATE`, [qrCode]);
    if (!rows[0]) return { error: "QR booking tidak ditemukan.", status: 404 };
    if (rows[0].status !== "booked" || !rows[0].can_confirm) {
      return { error: "Booking tidak lagi berlaku untuk konfirmasi penitipan.", status: 409 };
    }
    const storageCode = `ST-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
    const pickupCode = await createUniquePickupCode(connection);
    const ticketCode = `${storageCode}|${pickupCode}`;
    const [updated] = await connection.execute(
      `UPDATE pos_bookings
          SET status = 'checked_in', attendant_id = ?, ticket_code = ?, checked_in_at = NOW()
        WHERE booking_id = ? AND status = 'booked' AND expires_at > NOW()`,
      [req.user.userId, ticketCode, rows[0].booking_id],
    );
    if (!updated.affectedRows) return { error: "QR booking sudah kedaluwarsa atau telah dikonfirmasi.", status: 409 };
    await connection.execute(
      "INSERT INTO user_activities (user_id, activity_type, target_id, description) VALUES (?, 'CHECKIN', ?, ?)",
      [rows[0].user_id, rows[0].booking_id, `${depositItemsPrefix}${depositedItems}`],
    );
    return {
      booking: {
        ...rows[0],
        status: "checked_in",
        ticket_code: ticketCode,
        deposited_items: depositedItems,
        ...splitTicketCodes(ticketCode),
      },
    };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  return res.json({ ...result, message: "Penitipan dikonfirmasi. Kode Penitipan dan Kode Pengambilan sudah diterbitkan." });
}));

api.post("/attendant/complete", ...verifierOnly, asyncRoute(async (req, res) => {
  const code = String(req.body.pickupCode || req.body.ticketCode || "").trim().toUpperCase();
  const bookingQr = String(req.body.bookingQr || "").trim();
  if (!code || code.length > 40 || !bookingQr || bookingQr.length > 100) {
    return res.status(400).json({ error: "Pindai atau pilih booking terlebih dahulu, lalu masukkan Kode Pengambilannya." });
  }
  const result = await withTransaction(async (connection) => {
    const [rows] = await connection.execute(
      `SELECT b.booking_id, b.user_id, b.qr_code, b.ticket_code, b.status, b.checked_in_at,
              b.created_at, b.expires_at, b.original_price_idr, b.discount_idr, b.points_used,
              b.final_cash_idr, b.payment_method, b.completed_at, ${depositItemsSelect}, u.full_name,
              i.name AS item_name, i.item_type, f.facility_name
         FROM pos_bookings b
         JOIN users u ON u.user_id = b.user_id
         JOIN pos_items i ON i.pos_item_id = b.pos_item_id
         JOIN sports_facilities f ON f.facility_id = b.facility_id
        WHERE b.status = 'checked_in'
          AND (? = '' OR b.qr_code = ?)
          AND (SUBSTRING_INDEX(b.ticket_code, '|', -1) = ? OR b.ticket_code = ?)
        LIMIT 1 FOR UPDATE`,
      [bookingQr, bookingQr, code, code],
    );
    if (!rows[0]) return { error: "Kode Pengambilan tidak valid atau booking sudah diselesaikan.", status: 404 };
    const [updated] = await connection.execute(
      "UPDATE pos_bookings SET status = 'completed', completed_at = NOW() WHERE booking_id = ? AND status = 'checked_in'",
      [rows[0].booking_id],
    );
    if (!updated.affectedRows) return { error: "Booking sudah berubah status. Muat ulang lalu coba lagi.", status: 409 };
    const [[completion]] = await connection.execute(
      "SELECT completed_at FROM pos_bookings WHERE booking_id = ?",
      [rows[0].booking_id],
    );
    return {
      booking: {
        ...rows[0],
        status: "completed",
        completed_at: completion.completed_at,
        ...visibleTicketCodes({ ...rows[0], status: "completed" }),
      },
    };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  return res.json({ ...result, message: "Kode Pengambilan valid. Pengambilan barang selesai." });
}));

api.get("/admin/overview", ...adminOnly, asyncRoute(async (req, res) => {
  const [[users]] = await pool.query("SELECT COUNT(*) AS total_users, SUM(role = 'WARGA') AS warga, SUM(role = 'ADMIN') AS admins, SUM(role = 'ATTENDANT') AS attendants FROM users");
  const [[activities]] = await pool.query("SELECT COUNT(*) AS total_activities FROM user_activities WHERE activity_type = 'JOGGING'");
  const [[bookings]] = await pool.query("SELECT COUNT(*) AS active_bookings FROM pos_bookings WHERE status IN ('booked', 'checked_in')");
  const [[posts]] = await pool.query("SELECT COUNT(*) AS community_posts FROM activity_posts");
  const [accounts] = await pool.query(
    "SELECT user_id, full_name, username, email, role, profile_photo_url, created_at FROM users WHERE role IN ('WARGA', 'ADMIN') ORDER BY role, full_name",
  );
  const [sessionRows] = await pool.query(
    `SELECT ua.activity_id, ua.created_at, ua.description, u.full_name
       FROM user_activities ua JOIN users u ON u.user_id = ua.user_id
      WHERE ua.activity_type = 'JOGGING'
      ORDER BY ua.created_at DESC LIMIT 20`,
  );
  const recentSessions = sessionRows.map((session) => {
    let details = {};
    try {
      const parsed = JSON.parse(session.description || "{}");
      details = {
        distanceKm: parsed.distanceKm,
        durationMinutes: parsed.durationMinutes,
        activityMode: parsed.activityMode,
        avgPace: parsed.avgPace,
        calories: parsed.calories,
      };
    } catch {
      details = {};
    }
    return { ...session, ...details, description: undefined };
  });
  const [activeBookings] = await pool.query(
    `SELECT b.booking_id, b.status, b.created_at, b.checked_in_at, b.completed_at,
            b.original_price_idr, b.discount_idr, b.final_cash_idr, b.payment_method,
            ${depositItemsSelect}, i.name AS item_name, i.item_type,
            f.facility_name, u.full_name
       FROM pos_bookings b
       JOIN pos_items i ON i.pos_item_id = b.pos_item_id
       JOIN sports_facilities f ON f.facility_id = b.facility_id
       JOIN users u ON u.user_id = b.user_id
      WHERE b.status IN ('booked', 'checked_in', 'completed')
      ORDER BY FIELD(b.status, 'booked', 'checked_in', 'completed'), b.created_at DESC
      LIMIT 60`,
  );
  const [communityPosts] = await pool.query(
    `SELECT p.post_id, p.user_id, p.photo_url, p.caption, p.distance_km, p.duration_minutes, p.created_at,
            u.full_name, (SELECT COUNT(*) FROM activity_post_likes l WHERE l.post_id = p.post_id) AS like_count
       FROM activity_posts p JOIN users u ON u.user_id = p.user_id
      ORDER BY p.created_at DESC LIMIT 50`,
  );
  const [planRows] = await pool.query("SELECT * FROM subscription_plans ORDER BY plan_id");
  const plans = planRows.map((plan) => ({ ...plan, free_storage_quota: VIP_FREE_STORAGE_QUOTA }));
  const [items] = await pool.query(
    "SELECT i.*, f.facility_name FROM pos_items i JOIN sports_facilities f ON f.facility_id = i.facility_id ORDER BY i.pos_item_id DESC",
  );
  const [facilityRows] = await pool.query(
    "SELECT facility_id, zone_id, facility_name, category, address, is_operational, ST_AsGeoJSON(location) AS location_geojson FROM sports_facilities ORDER BY facility_name",
  );
  const facilities = facilityRows.map((facility) => ({ ...facility, location: parseGeoJson(facility.location_geojson), location_geojson: undefined }));
  const [zoneRows] = await pool.query(
    "SELECT zone_id, zone_name, zone_description, ST_AsGeoJSON(boundary) AS boundary_geojson FROM sport_zones ORDER BY zone_name",
  );
  const zones = zoneRows.map((zone) => ({ ...zone, boundary: parseGeoJson(zone.boundary_geojson), boundary_geojson: undefined }));
  const [routeRows] = await pool.query(
    "SELECT route_id, zone_id, route_name, difficulty_level, distance_km, ST_AsGeoJSON(route_path) AS route_geojson FROM jogging_routes ORDER BY route_name",
  );
  const [checkpoints] = await pool.query(
    "SELECT rc.route_id, rc.facility_id, rc.sequence_order, sf.facility_name FROM route_checkpoints rc JOIN sports_facilities sf ON sf.facility_id = rc.facility_id ORDER BY rc.route_id, rc.sequence_order",
  );
  const routes = routeRows.map((route) => ({
    ...route,
    route_path: parseGeoJson(route.route_geojson),
    route_geojson: undefined,
    checkpoints: checkpoints.filter((checkpoint) => checkpoint.route_id === route.route_id),
  }));
  const [attendants] = await pool.query("SELECT user_id, full_name, email FROM users WHERE role = 'ATTENDANT' ORDER BY full_name");
  const [ads] = await pool.query("SELECT ad_id, ad_title, ad_type, description, image_url, media_type, target_url, start_date, end_date FROM advertisements ORDER BY ad_id DESC");
  return res.json({
    currentAdminId: req.user.userId,
    stats: { ...users, ...activities, ...bookings, ...posts },
    accounts,
    recentSessions,
    activeBookings,
    communityPosts,
    plans,
    items,
    facilities,
    zones,
    routes,
    attendants,
    ads,
  });
}));

const planFields = ["name", "price_idr", "duration_days", "trial_days", "free_storage_quota", "equipment_discount_pct", "ad_mode", "is_active"];
const itemFields = ["facility_id", "item_type", "name", "price_idr", "cost_price_idr", "stock_qty", "allow_point_redeem", "is_active"];
const itemTypes = ["storage", "equipment", "beverage_snack"];
const adFields = ["ad_title", "ad_type", "description", "image_url", "media_type", "target_url", "start_date", "end_date"];

function normalizeAdvertisementPayload(payload, partial = false) {
  const body = {};
  for (const field of adFields) {
    if (payload[field] !== undefined) body[field] = payload[field];
  }
  if (!partial && adFields.some((field) => body[field] === undefined)) {
    return { error: "Judul, jenis, URL gambar, dan tanggal tayang iklan wajib diisi." };
  }
  if (body.ad_title !== undefined && (typeof body.ad_title !== "string" || !body.ad_title.trim() || body.ad_title.trim().length > 150)) {
    return { error: "Judul iklan wajib diisi dan maksimal 150 karakter." };
  }
  if (body.ad_title !== undefined) body.ad_title = body.ad_title.trim();
  if (body.ad_type !== undefined && (typeof body.ad_type !== "string" || !body.ad_type.trim() || body.ad_type.trim().length > 80)) {
    return { error: "Jenis iklan wajib diisi dan maksimal 80 karakter." };
  }
  if (body.ad_type !== undefined) body.ad_type = body.ad_type.trim();
  if (body.description !== undefined) {
    if (typeof body.description !== "string" || body.description.trim().length > 5000) {
      return { error: "Deskripsi iklan maksimal 5.000 karakter." };
    }
    body.description = body.description.trim() || null;
  }
  if (body.media_type !== undefined && !["image", "video"].includes(body.media_type)) {
    return { error: "Jenis media iklan harus berupa gambar atau video." };
  }
  for (const field of ["image_url", "target_url"]) {
    if (body[field] === undefined) continue;
    if (field === "target_url" && (body[field] === null || body[field] === "")) {
      body[field] = null;
      continue;
    }
    if (typeof body[field] !== "string" || !body[field].trim() || body[field].trim().length > 255) {
      return { error: `${field === "image_url" ? "URL gambar" : "URL tujuan"} wajib berupa teks maksimal 255 karakter.` };
    }
    try {
      const url = new URL(body[field].trim(), "http://localhost");
      if (!["http:", "https:"].includes(url.protocol)) return { error: `${field === "image_url" ? "URL gambar" : "URL tujuan"} harus menggunakan HTTP atau HTTPS.` };
      body[field] = body[field].trim();
    } catch {
      return { error: `${field === "image_url" ? "URL gambar" : "URL tujuan"} tidak valid.` };
    }
  }
  for (const field of ["start_date", "end_date"]) {
    if (body[field] === undefined) continue;
    const parsedDate = typeof body[field] === "string" ? new Date(`${body[field]}T00:00:00Z`) : null;
    if (typeof body[field] !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body[field]) || Number.isNaN(parsedDate?.getTime()) || parsedDate.toISOString().slice(0, 10) !== body[field]) {
      return { error: "Tanggal mulai dan berakhir iklan tidak valid." };
    }
  }
  const startDate = body.start_date ?? payload.start_date;
  const endDate = body.end_date ?? payload.end_date;
  if (startDate && endDate && startDate > endDate) {
    return { error: "Tanggal akhir iklan harus sama atau setelah tanggal mulai." };
  }
  if (partial && !Object.keys(body).length) return { error: "Tidak ada data iklan untuk diperbarui." };
  return { body };
}

function normalizeItemPayload(payload, partial = false) {
  const body = { ...payload };
  const integerFields = ["facility_id", "price_idr", "cost_price_idr", "stock_qty", "allow_point_redeem", "is_active"];

  if (!partial) {
    body.stock_qty = body.stock_qty === undefined || body.stock_qty === "" ? 0 : body.stock_qty;
    body.allow_point_redeem = body.allow_point_redeem === undefined ? 1 : body.allow_point_redeem;
    body.is_active = body.is_active === undefined ? 1 : body.is_active;
  } else if (body.stock_qty === "") {
    body.stock_qty = 0;
  }

  for (const field of integerFields) {
    if (body[field] === undefined) continue;
    const value = Number(body[field]);
    if (!Number.isSafeInteger(value) || value < 0) {
      return { error: `${field} harus berupa bilangan bulat nol atau lebih.` };
    }
    body[field] = value;
  }

  if (body.facility_id !== undefined && !validId(body.facility_id)) {
    return { error: "Fasilitas item tidak valid." };
  }
  if (body.item_type !== undefined && !itemTypes.includes(body.item_type)) {
    return { error: "Kategori item tidak valid." };
  }
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) return { error: "Nama item wajib diisi." };
    body.name = body.name.trim();
  }
  if (body.allow_point_redeem !== undefined && ![0, 1].includes(body.allow_point_redeem)) {
    return { error: "Pengaturan penukaran poin tidak valid." };
  }
  if (body.is_active !== undefined && ![0, 1].includes(body.is_active)) {
    return { error: "Status aktif item tidak valid." };
  }

  return { body };
}

export async function initializeDefaultQuests() {
  const [rows] = await pool.query("SELECT COUNT(*) AS total FROM quests");
  if (Number(rows[0].total) > 0) return;
  await pool.query(
    `INSERT INTO quests (quest_title, description, target_distance_km, reward_points)
     VALUES
       ('Langkah Pertama', 'Catat satu sesi joging sejauh minimal 1 km.', 1.00, 50),
       ('Konsisten 3 Kilometer', 'Selesaikan sesi joging sejauh minimal 3 km.', 3.00, 100),
       ('Tantangan 5K', 'Tempuh minimal 5 km dalam satu sesi joging.', 5.00, 200)`,
  );
}

export async function expireStaleBookings() {
  await withTransaction(async (connection) => {
    await expireBookings(connection);
    await connection.execute("UPDATE user_subscriptions SET status = 'expired' WHERE status IN ('active', 'trial') AND ends_at <= NOW()");
    await connection.execute(
      `UPDATE users u SET vip_badge_active = EXISTS (
         SELECT 1 FROM user_subscriptions us
          WHERE us.user_id = u.user_id AND us.status IN ('active', 'trial') AND us.ends_at > NOW()
       ) WHERE u.vip_badge_active <> EXISTS (
         SELECT 1 FROM user_subscriptions us
          WHERE us.user_id = u.user_id AND us.status IN ('active', 'trial') AND us.ends_at > NOW()
       )`,
    );
  });
}

api.post("/admin/plans", ...adminOnly, asyncRoute(async (req, res) => {
  const values = planFields.map((field) => field === "free_storage_quota" ? VIP_FREE_STORAGE_QUOTA : req.body[field]);
  if (!values[0] || !["standard", "banner_only"].includes(values[6])) return res.status(400).json({ error: "Nama atau mode iklan paket tidak valid." });
  const [result] = await pool.execute(
    "INSERT INTO subscription_plans (name, price_idr, duration_days, trial_days, free_storage_quota, equipment_discount_pct, ad_mode, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    values,
  );
  return res.status(201).json({ planId: result.insertId });
}));

api.patch("/admin/plans/:id", ...adminOnly, asyncRoute(async (req, res) => {
  const entries = planFields.filter((field) => req.body[field] !== undefined);
  if (!entries.length) return res.status(400).json({ error: "Tidak ada perubahan paket." });
  if (req.body.ad_mode && !["standard", "banner_only"].includes(req.body.ad_mode)) return res.status(400).json({ error: "Mode iklan tidak valid." });
  const [result] = await pool.execute(
    `UPDATE subscription_plans SET ${entries.map((field) => `\`${field}\` = ?`).join(", ")} WHERE plan_id = ?`,
    [...entries.map((field) => field === "free_storage_quota" ? VIP_FREE_STORAGE_QUOTA : req.body[field]), req.params.id],
  );
  if (!result.affectedRows) {
    const [existing] = await pool.execute("SELECT plan_id FROM subscription_plans WHERE plan_id = ?", [req.params.id]);
    if (!existing.length) return res.status(404).json({ error: "Paket tidak ditemukan." });
  }
  return res.json({ updated: true });
}));

api.post("/admin/items", ...adminOnly, itemImageUpload.single("image"), asyncRoute(async (req, res) => {
  const normalized = normalizeItemPayload(req.body);
  if (normalized.error) return res.status(400).json({ error: normalized.error });
  const body = normalized.body;
  if (!validId(body.facility_id) || !itemTypes.includes(body.item_type) || !body.name
    || body.price_idr === undefined || body.cost_price_idr === undefined) {
    return res.status(400).json({ error: "Fasilitas, kategori, nama, harga jual, dan harga modal wajib diisi." });
  }
  const [facilities] = await pool.execute("SELECT facility_id, category FROM sports_facilities WHERE facility_id = ?", [body.facility_id]);
  if (!facilities.length) return res.status(404).json({ error: "Fasilitas untuk item ini tidak ditemukan." });
  if (["storage", "equipment"].includes(body.item_type) && !isAlongPointCategory(facilities[0].category)) {
    return res.status(400).json({ error: "Barang penitipan/peminjaman hanya dapat dikelola pada Pos AlongPoint." });
  }
  const imageUrl = await saveItemImage(req.file);
  let result;
  try {
    [result] = await pool.execute(
      "INSERT INTO pos_items (facility_id, item_type, name, price_idr, cost_price_idr, stock_qty, allow_point_redeem, is_active, image_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [...itemFields.map((field) => body[field]), imageUrl],
    );
  } catch (error) {
    await removeItemImage(imageUrl);
    throw error;
  }
  return res.status(201).json({ itemId: result.insertId });
}));

api.patch("/admin/items/:id", ...adminOnly, itemImageUpload.single("image"), asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "ID item tidak valid." });
  const normalized = normalizeItemPayload(req.body, true);
  if (normalized.error) return res.status(400).json({ error: normalized.error });
  const body = normalized.body;
  const entries = itemFields.filter((field) => body[field] !== undefined);
  if (!entries.length && !req.file) return res.status(400).json({ error: "Tidak ada perubahan item." });
  const [currentItems] = await pool.execute("SELECT facility_id, item_type FROM pos_items WHERE pos_item_id = ?", [req.params.id]);
  if (!currentItems.length) return res.status(404).json({ error: "Item tidak ditemukan." });
  const targetFacilityId = body.facility_id ?? currentItems[0].facility_id;
  const [facilities] = await pool.execute("SELECT facility_id, category FROM sports_facilities WHERE facility_id = ?", [targetFacilityId]);
  if (!facilities.length) return res.status(404).json({ error: "Fasilitas untuk item ini tidak ditemukan." });
  const targetItemType = body.item_type ?? currentItems[0].item_type;
  if (["storage", "equipment"].includes(targetItemType) && !isAlongPointCategory(facilities[0].category)) {
    return res.status(400).json({ error: "Barang penitipan/peminjaman hanya dapat dikelola pada Pos AlongPoint." });
  }
  const imageUrl = await saveItemImage(req.file);
  const updates = [...entries.map((field) => `\`${field}\` = ?`)];
  const values = entries.map((field) => body[field]);
  if (imageUrl) {
    updates.push("image_url = ?");
    values.push(imageUrl);
  }
  let result;
  try {
    [result] = await pool.execute(
      `UPDATE pos_items SET ${updates.join(", ")} WHERE pos_item_id = ?`,
      [...values, req.params.id],
    );
  } catch (error) {
    await removeItemImage(imageUrl);
    throw error;
  }
  if (!result.affectedRows) {
    const [existing] = await pool.execute("SELECT pos_item_id FROM pos_items WHERE pos_item_id = ?", [req.params.id]);
    if (!existing.length) return res.status(404).json({ error: "Item tidak ditemukan." });
  }
  return res.json({ updated: true });
}));

api.delete("/admin/items/:id", ...adminOnly, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "ID item tidak valid." });
  const result = await withTransaction(async (connection) => {
    const [items] = await connection.execute("SELECT pos_item_id, image_url FROM pos_items WHERE pos_item_id = ? FOR UPDATE", [req.params.id]);
    if (!items.length) return { status: 404, error: "Item tidak ditemukan." };
    const [bookings] = await connection.execute("SELECT booking_id FROM pos_bookings WHERE pos_item_id = ? LIMIT 1", [req.params.id]);
    if (bookings.length) return { status: 409, error: "Item memiliki riwayat booking dan tidak dapat dihapus. Nonaktifkan item agar tetap tercatat." };
    await connection.execute("DELETE FROM pos_items WHERE pos_item_id = ?", [req.params.id]);
    return { status: 200, imageUrl: items[0].image_url };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  await removeItemImage(result.imageUrl);
  return res.json({ deleted: true });
}));

api.post("/admin/accounts", ...adminOnly, asyncRoute(async (req, res) => {
  const fullName = String(req.body.fullName || "").trim();
  const username = String(req.body.username || "").trim().toLowerCase();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const role = String(req.body.role || "");
  if (fullName.length < 2 || fullName.length > 100
    || !/^[a-z0-9_]{3,30}$/.test(username)
    || email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || password.length < 8 || !["WARGA", "ADMIN"].includes(role)) {
    return res.status(400).json({ error: "Nama, username, email, peran, atau kata sandi akun tidak valid." });
  }
  try {
    const [result] = await pool.execute(
      "INSERT INTO users (full_name, username, email, role, password_hash) VALUES (?, ?, ?, ?, ?)",
      [fullName, username, email, role, await bcrypt.hash(password, 12)],
    );
    return res.status(201).json({ userId: result.insertId });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "Username atau email sudah digunakan akun lain." });
    throw error;
  }
}));

api.patch("/admin/accounts/:id", ...adminOnly, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "ID akun tidak valid." });
  const fullName = String(req.body.fullName || "").trim();
  const username = String(req.body.username || "").trim().toLowerCase();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (fullName.length < 2 || fullName.length > 100
    || !/^[a-z0-9_]{3,30}$/.test(username)
    || email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || (password && password.length < 8)) {
    return res.status(400).json({ error: "Nama, username, email, atau kata sandi akun tidak valid." });
  }
  const [accounts] = await pool.execute("SELECT user_id, role FROM users WHERE user_id = ?", [req.params.id]);
  if (!accounts.length || !["WARGA", "ADMIN"].includes(accounts[0].role)) {
    return res.status(404).json({ error: "Akun warga atau admin tidak ditemukan." });
  }
  const values = [fullName, username, email];
  let sql = "UPDATE users SET full_name = ?, username = ?, email = ?";
  if (password) {
    sql += ", password_hash = ?";
    values.push(await bcrypt.hash(password, 12));
  }
  sql += " WHERE user_id = ?";
  values.push(req.params.id);
  try {
    await pool.execute(sql, values);
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "Username atau email sudah digunakan akun lain." });
    throw error;
  }
  return res.json({ updated: true });
}));

api.delete("/admin/accounts/:id", ...adminOnly, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "ID akun tidak valid." });
  const result = await withTransaction(async (connection) => {
    const [accounts] = await connection.execute(
      "SELECT user_id, role, profile_photo_url FROM users WHERE user_id = ? FOR UPDATE",
      [req.params.id],
    );
    if (!accounts.length || !["WARGA", "ADMIN"].includes(accounts[0].role)) {
      return { status: 404, error: "Akun warga atau admin tidak ditemukan." };
    }
    if (Number(accounts[0].user_id) === Number(req.user.userId)) {
      return { status: 409, error: "Akun yang sedang digunakan tidak dapat dihapus." };
    }
    if (accounts[0].role === "ADMIN") {
      const [admins] = await connection.execute("SELECT user_id FROM users WHERE role = 'ADMIN' FOR UPDATE");
      if (admins.length <= 1) return { status: 409, error: "Admin terakhir tidak dapat dihapus." };
    }
    const [activeBookings] = await connection.execute(
      "SELECT booking_id FROM pos_bookings WHERE user_id = ? AND status IN ('booked', 'checked_in') LIMIT 1",
      [req.params.id],
    );
    if (activeBookings.length) {
      return { status: 409, error: "Akun memiliki booking POS aktif. Selesaikan atau batalkan booking sebelum menghapus akun." };
    }
    const [postPhotos] = await connection.execute("SELECT photo_url FROM activity_posts WHERE user_id = ?", [req.params.id]);
    await connection.execute("DELETE FROM users WHERE user_id = ?", [req.params.id]);
    return { status: 200, profilePhotoUrl: accounts[0].profile_photo_url, postPhotoUrls: postPhotos.map((post) => post.photo_url) };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  try {
    await removeProfileImage(result.profilePhotoUrl);
  } catch (error) {
    console.error(`Pembersihan foto profil akun terhapus gagal: ${error.message}`);
  }
  for (const imageUrl of result.postPhotoUrls) {
    try {
      await removeActivityImage(imageUrl);
    } catch (error) {
      console.error(`Pembersihan foto Album Kite akun terhapus gagal: ${error.message}`);
    }
  }
  return res.json({ deleted: true });
}));

api.patch("/admin/album/:id", ...adminOnly, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "ID postingan tidak valid." });
  if (typeof req.body.caption !== "string" || req.body.caption.length > 2000) {
    return res.status(400).json({ error: "Teks Album Kite maksimal 2.000 karakter." });
  }
  const [result] = await pool.execute("UPDATE activity_posts SET caption = ? WHERE post_id = ?", [req.body.caption.trim(), req.params.id]);
  if (!result.affectedRows) {
    const [posts] = await pool.execute("SELECT post_id FROM activity_posts WHERE post_id = ?", [req.params.id]);
    if (!posts.length) return res.status(404).json({ error: "Postingan Album Kite tidak ditemukan." });
  }
  return res.json({ updated: true });
}));

api.delete("/admin/album/:id", ...adminOnly, asyncRoute(async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "ID postingan tidak valid." });
  const [posts] = await pool.execute("SELECT post_id, photo_url FROM activity_posts WHERE post_id = ?", [req.params.id]);
  if (!posts.length) return res.status(404).json({ error: "Postingan Album Kite tidak ditemukan." });
  await pool.execute("DELETE FROM activity_posts WHERE post_id = ?", [req.params.id]);
  try {
    await removeActivityImage(posts[0].photo_url);
  } catch (error) {
    console.error(`Penghapusan foto Album Kite gagal: ${error.message}`);
  }
  return res.json({ deleted: true });
}));

api.post("/admin/attendants", ...adminOnly, asyncRoute(async (req, res) => {
  const fullName = String(req.body.fullName || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (fullName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
    return res.status(400).json({ error: "Nama, email, atau kata sandi petugas tidak valid." });
  }
  try {
    const [result] = await pool.execute(
      "INSERT INTO users (full_name, email, role, password_hash) VALUES (?, ?, 'ATTENDANT', ?)",
      [fullName, email, await bcrypt.hash(password, 12)],
    );
    return res.status(201).json({ userId: result.insertId });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "Email sudah terdaftar." });
    throw error;
  }
}));
