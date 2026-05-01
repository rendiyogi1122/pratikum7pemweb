import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { serveStatic } from "@hono/node-server/serve-static";
import dotenv from "dotenv";
import { testConnection } from "./db.js";
import authRouter from "./routes/auth.js";
import chatRouter from "./routes/chat.js";
import { setupWebSocket } from "./ws/handler.js";

dotenv.config();

const app = new Hono();

app.use(
  "*",
  cors({
    origin: process.env.APP_URL,
    credentials: true,
  }),
);

app.use("/public/*", serveStatic({ root: "./" }));

app.route("/auth", authRouter);
app.route("/api", chatRouter);

const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });
const wsHandler = setupWebSocket(upgradeWebSocket);
app.get("/ws", wsHandler);

app.get("/", async (c) => {
  const fs = await import("fs");
  const html = await fs.promises.readFile("public/index.html", "utf-8");
  return c.html(html);
});

testConnection().then(() => {
  const server = serve(
    {
      fetch: app.fetch,
      port: process.env.PORT || 3000,
    },
    (info) => {
      console.log(`Server berjalan di http://localhost:${info.port}`);
    },
  );

  injectWebSocket(server);
  console.log("WebSocket siap!");
});
