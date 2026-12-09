import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { api, expireStaleBookings, initializeDefaultQuests } from "./app.js";
import { pool } from "./db.js";

const filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(filename);
const app = express();
const port = Number(process.env.PORT || 3001);
const webRoot = path.resolve(dirname, "../../dist");

if (!process.env.JWT_SECRET && process.env.NODE_ENV === "production") {
  throw new Error("JWT_SECRET wajib diatur di lingkungan production.");
}
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = "alongjogging-local-development-secret-change-before-deploy";
  console.warn("JWT_SECRET belum diatur; nilai pengembangan lokal sedang digunakan.");
}

app.disable("x-powered-by");
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: { directives: { imgSrc: ["'self'", "data:", "https:"], mediaSrc: ["'self'", "https:"] } },
}));
app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173" }));
app.use(express.json({ limit: "1mb" }));
app.use("/uploads", express.static(path.resolve(dirname, "../uploads"), { maxAge: "1d" }));
app.use("/api", api);
app.use(express.static(webRoot));
app.use((req, res, next) => {
  if (req.method !== "GET" || req.path.startsWith("/api/") || req.path.startsWith("/uploads/")) return next();
  return res.sendFile(path.join(webRoot, "index.html"), (error) => {
    if (error) next();
  });
});
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.code === "LIMIT_FILE_SIZE" && error.field === "media") {
    return res.status(413).json({ error: "Ukuran media iklan maksimal 30 MB." });
  }
  if (error.code === "LIMIT_FILE_SIZE" && error.field === "profilePhoto") {
    return res.status(413).json({ error: "Foto profil maksimal 3 MB." });
  }
  if (error.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "Ukuran foto maksimal 5 MB." });
  }
  if (["Hanya file gambar JPG, PNG, atau WebP yang diperbolehkan.", "Iklan hanya menerima gambar JPG, PNG, WebP atau video MP4, WebM."].includes(error.message)) {
    return res.status(415).json({ error: error.message });
  }
  console.error(error);
  return res.status(500).json({ error: "Terjadi kesalahan pada server." });
});

const server = app.listen(port, async () => {
  try {
    const connection = await pool.getConnection();
    await connection.ping();
    connection.release();
    await initializeDefaultQuests();
    await expireStaleBookings();
    console.log(`AlongJogging API aktif di http://localhost:${port}`);
  } catch (error) {
    console.error(`Koneksi database gagal: ${error.message}`);
  }
});

const expiryInterval = setInterval(() => {
  expireStaleBookings().catch((error) => console.error(`Pembersihan booking/langganan gagal: ${error.message}`));
}, 60_000);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    clearInterval(expiryInterval);
    server.close(async () => {
    await pool.end();
    process.exit(0);
    });
  });
}
