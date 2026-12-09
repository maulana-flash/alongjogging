import "dotenv/config";
import bcrypt from "bcryptjs";
import { pool } from "./db.js";

const args = process.argv.slice(2);
const emailArg = args.find((arg) => arg.startsWith("--email="))?.slice(8);
const passwordArg = args.find((arg) => arg.startsWith("--password="))?.slice(11);

if (!emailArg || !passwordArg || passwordArg.length < 10) {
  console.error("Gunakan: npm run create-admin -- --email=admin@jogging.com --password=kata-sandi-minimal-10");
  process.exitCode = 1;
} else {
  try {
    const [result] = await pool.execute(
      "UPDATE users SET password_hash = ? WHERE email = ? AND role = 'ADMIN'",
      [await bcrypt.hash(passwordArg, 12), emailArg.trim().toLowerCase()],
    );
    if (!result.affectedRows) throw new Error("Akun ADMIN dengan email tersebut tidak ditemukan.");
    console.log("Kata sandi admin berhasil diperbarui.");
  } catch (error) {
    console.error(`Gagal memperbarui admin: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
