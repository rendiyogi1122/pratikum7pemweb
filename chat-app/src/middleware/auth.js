import { getCookie } from "hono/cookie";
import pool from "../db.js";

export async function authMiddleware(c, next) {
  const sessionId = getCookie(c, "session_id");

  if (!sessionId) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const [sessions] = await pool.query(
    `SELECT s.*, u.id as user_id, u.name, u.email, u.avatar
     FROM sessions s
     JOIN users u ON s.user_id = u.id
     WHERE s.id = ? AND s.expires_at > NOW()`,
    [sessionId],
  );

  if (sessions.length === 0) {
    return c.json({ error: "Session expired" }, 401);
  }

  c.set("user", {
    id: sessions[0].user_id,
    name: sessions[0].name,
    email: sessions[0].email,
    avatar: sessions[0].avatar,
  });

  await next();
}
