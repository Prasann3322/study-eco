import * as dotenv from "dotenv";
dotenv.config();

import express from "express";
import path from "path";
import geminiRouter from "./server/api/gemini";
import messagesRouter from "./server/api/messages";
import adminRouter from "./server/api/admin";
import { startNotificationBackgroundTriggers } from "./server/services/notificationTrigger";

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  app.use("/api/gemini", geminiRouter);
  app.use("/api/messages", messagesRouter);
  app.use("/api/admin", adminRouter);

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
