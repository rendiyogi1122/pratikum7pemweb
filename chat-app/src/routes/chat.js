import { Hono } from "hono";
import { authMiddleware } from "../middleware/auth.js";
import pool from "../db.js";

const router = new Hono();

router.get("/users", authMiddleware, async (c) => {
  const currentUser = c.get("user");

  const [users] = await pool.query(
    "SELECT id, name, email, avatar FROM users WHERE id != ?",
    [currentUser.id],
  );

  return c.json({ users });
});

router.get("/messages/:userId", authMiddleware, async (c) => {
  const currentUser = c.get("user");
  const targetUserId = c.req.param("userId");

  const [messages] = await pool.query(
    `SELECT m.*, 
            u.name as sender_name, 
            u.avatar as sender_avatar
     FROM messages m
     JOIN users u ON m.sender_id = u.id
     WHERE (m.sender_id = ? AND m.receiver_id = ?)
        OR (m.sender_id = ? AND m.receiver_id = ?)
     ORDER BY m.created_at ASC`,
    [currentUser.id, targetUserId, targetUserId, currentUser.id],
  );

  await pool.query(
    `UPDATE messages SET is_read = 1
     WHERE sender_id = ? AND receiver_id = ? AND is_read = 0`,
    [targetUserId, currentUser.id],
  );

  return c.json({ messages });
});

export default router;
