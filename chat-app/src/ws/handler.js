import { getCookie } from "hono/cookie";
import pool from "../db.js";

const activeConnections = new Map();

export function setupWebSocket(upgradeWebSocket) {
  return upgradeWebSocket(async (c) => {
    const sessionId = getCookie(c, "session_id");
    let currentUser = null;

    if (sessionId) {
      const [sessions] = await pool.query(
        `SELECT s.*, u.id as user_id, u.name, u.email, u.avatar
         FROM sessions s
         JOIN users u ON s.user_id = u.id
         WHERE s.id = ? AND s.expires_at > NOW()`,
        [sessionId],
      );

      if (sessions.length > 0) {
        currentUser = {
          id: sessions[0].user_id,
          name: sessions[0].name,
          email: sessions[0].email,
          avatar: sessions[0].avatar,
        };
      }
    }

    return {
      async onOpen(_, ws) {
        if (!currentUser) {
          ws.send(JSON.stringify({ type: "ERROR", message: "Unauthorized" }));
          ws.close();
          return;
        }

        activeConnections.set(currentUser.id, ws);
        console.log(`🟢 ${currentUser.name} terhubung (${currentUser.id})`);

        ws.send(
          JSON.stringify({
            type: "CONNECTED",
            user: currentUser,
            onlineUsers: Array.from(activeConnections.keys()),
          }),
        );

        broadcast(
          {
            type: "USER_ONLINE",
            userId: currentUser.id,
            name: currentUser.name,
          },
          currentUser.id,
        );
      },

      async onMessage(event, ws) {
        if (!currentUser) return;

        let data;
        try {
          data = JSON.parse(event.data);
        } catch {
          ws.send(JSON.stringify({ type: "ERROR", message: "Format invalid" }));
          return;
        }

        if (data.type === "SEND_MESSAGE") {
          const { receiverId, content } = data;

          if (!receiverId || !content || content.trim() === "") return;

          const [result] = await pool.query(
            "INSERT INTO messages (sender_id, receiver_id, content) VALUES (?, ?, ?)",
            [currentUser.id, receiverId, content.trim()],
          );

          const messagePayload = {
            type: "NEW_MESSAGE",
            message: {
              id: result.insertId,
              sender_id: currentUser.id,
              receiver_id: receiverId,
              content: content.trim(),
              sender_name: currentUser.name,
              sender_avatar: currentUser.avatar,
              created_at: new Date().toISOString(),
              is_read: 0,
            },
          };

          const receiverWs = activeConnections.get(receiverId);
          if (receiverWs) {
            receiverWs.send(JSON.stringify(messagePayload));
          }

          ws.send(JSON.stringify(messagePayload));
        }

        if (data.type === "TYPING") {
          const receiverWs = activeConnections.get(data.receiverId);
          if (receiverWs) {
            receiverWs.send(
              JSON.stringify({
                type: "TYPING",
                senderId: currentUser.id,
                senderName: currentUser.name,
              }),
            );
          }
        }

        if (data.type === "STOP_TYPING") {
          const receiverWs = activeConnections.get(data.receiverId);
          if (receiverWs) {
            receiverWs.send(
              JSON.stringify({
                type: "STOP_TYPING",
                senderId: currentUser.id,
              }),
            );
          }
        }
      },

      onClose(_, ws) {
        if (!currentUser) return;

        activeConnections.delete(currentUser.id);
        console.log(`🔴 ${currentUser.name} terputus (${currentUser.id})`);

        broadcast({
          type: "USER_OFFLINE",
          userId: currentUser.id,
          name: currentUser.name,
        });
      },
    };
  });
}

function broadcast(data, excludeUserId = null) {
  const payload = JSON.stringify(data);
  for (const [userId, ws] of activeConnections) {
    if (userId !== excludeUserId) {
      ws.send(payload);
    }
  }
}

export { activeConnections };