import * as dotenv from "dotenv";
dotenv.config();

import { aiRateLimiter } from "./server/middleware/rateLimit";
import { requireAuth } from "./server/middleware/auth";
import express from "express";
import path from "path";
import geminiRouter from "./server/api/gemini";
import messagesRouter from "./server/api/messages";
import adminRouter from "./server/api/admin";
import { startNotificationBackgroundTriggers } from "./server/services/notificationTrigger";

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json());

  // Allow Capacitor native WebView origins to call hosted /api/* endpoints
  const allowedOrigins = new Set([
    "https://localhost",
    "http://localhost",
    "capacitor://localhost",
    "ionic://localhost",
  ]);
  if (process.env.APP_URL && process.env.APP_URL.startsWith("http")) {
    allowedOrigins.add(process.env.APP_URL.replace(/\/+$/, ""));
  }

  app.use("/api", (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Vary", "Origin");
      res.header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
      res.header("Access-Control-Allow-Headers", "Content-Type,Authorization");
    }
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    next();
  });

  // API Routes
  app.use("/api/gemini", requireAuth, aiRateLimiter, geminiRouter);
  app.use("/api/messages", requireAuth, messagesRouter);
  app.use("/api/admin", requireAuth, adminRouter);

  // Start background notification triggers for message and announcements collections
  startNotificationBackgroundTriggers();

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
