import jwt from "jsonwebtoken";
import { pool } from "../db.js";

export async function authenticate(req, res, next) {
  const token = req.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Silakan masuk terlebih dahulu." });
  let user;
  try {
    user = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: "Sesi tidak valid atau telah berakhir." });
  }
  try {
    const [accounts] = await pool.execute("SELECT role FROM users WHERE user_id = ?", [user.userId]);
    if (!accounts[0] || accounts[0].role !== user.role) {
      return res.status(401).json({ error: "Akun tidak ditemukan atau sesi sudah tidak berlaku." });
    }
    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}

export function allowRoles(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user?.role)) {
      return res.status(403).json({ error: "Anda tidak memiliki akses ke fitur ini." });
    }
    return next();
  };
}
