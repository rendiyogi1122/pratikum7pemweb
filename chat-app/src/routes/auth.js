import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { OAuth2Client } from "google-auth-library";
import { v4 as uuidv4 } from "uuid";
import pool from "../db.js";
import dotenv from "dotenv";

dotenv.config();

const router = new Hono();

const oauth2Client = new OAuth2Client(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.OAUTH_CALLBACK_URL,
);

const SCOPES = [
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/userinfo.email",
  "openid",
];

router.get("/google", (c) => {
  const state = uuidv4();

  setCookie(c, "oauth_state", state, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    maxAge: 60 * 10,
    path: "/",
  });

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    state: state,
  });

  return c.redirect(authUrl);
});

router.get("/google/callback", async (c) => {
  const { code, state } = c.req.query();
  const storedState = getCookie(c, "oauth_state");

  if (!state || state !== storedState) {
    return c.json({ error: "Invalid state parameter" }, 400);
  }

  deleteCookie(c, "oauth_state");

  try {
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    const userInfoRes = await fetch(
      "https://www.googleapis.com/oauth2/v2/userinfo",
      {
        headers: {
          Authorization: `Bearer ${tokens.access_token}`,
        },
      },
    );
    const googleUser = await userInfoRes.json();

    const [existing] = await pool.query(
      "SELECT * FROM users WHERE google_id = ?",
      [googleUser.id],
    );

    let userId;

    if (existing.length > 0) {
      userId = existing[0].id;

      await pool.query("UPDATE users SET name = ?, avatar = ? WHERE id = ?", [
        googleUser.name,
        googleUser.picture,
        userId,
      ]);
    } else {
      userId = uuidv4();
      await pool.query(
        "INSERT INTO users (id, google_id, name, email, avatar) VALUES (?, ?, ?, ?, ?)",
        [
          userId,
          googleUser.id,
          googleUser.name,
          googleUser.email,
          googleUser.picture,
        ],
      );
    }

    const sessionId = uuidv4();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7);

    await pool.query(
      "INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)",
      [sessionId, userId, expiresAt],
    );

    setCookie(c, "session_id", sessionId, {
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      maxAge: 60 * 60 * 24 * 7,
      path: "/",
    });

    return c.redirect("/");
  } catch (err) {
    console.error("OAuth error:", err);
    return c.json({ error: "OAuth gagal", detail: err.message }, 500);
  }
});

router.get("/logout", async (c) => {
  const sessionId = getCookie(c, "session_id");

  if (sessionId) {
    await pool.query("DELETE FROM sessions WHERE id = ?", [sessionId]);
    deleteCookie(c, "session_id");
  }

  return c.redirect("/");
});

router.get("/me", async (c) => {
  const sessionId = getCookie(c, "session_id");

  if (!sessionId) {
    return c.json({ user: null });
  }

  const [sessions] = await pool.query(
    `SELECT s.*, u.id as user_id, u.name, u.email, u.avatar
     FROM sessions s
     JOIN users u ON s.user_id = u.id
     WHERE s.id = ? AND s.expires_at > NOW()`,
    [sessionId],
  );

  if (sessions.length === 0) {
    deleteCookie(c, "session_id");
    return c.json({ user: null });
  }

  const session = sessions[0];
  return c.json({
    user: {
      id: session.user_id,
      name: session.name,
      email: session.email,
      avatar: session.avatar,
    },
  });
});

export default router;
