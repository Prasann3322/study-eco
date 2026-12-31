import express from "express";
import { generateTextWithFallback, parseGeminiError } from "../lib/gemini";

const router = express.Router();

router.post("/", async (req, res) => {
  const { systemInstruction, chatHistory, userText } = req.body;

  if (typeof userText !== "string" || !userText.trim()) {
    return res.status(400).json({ error: "Please enter a message before sending." });
  }

  try {
    const cleanHistory = Array.isArray(chatHistory)
      ? chatHistory
          .filter(
            (msg: any) =>
              msg &&
              (msg.role === "user" || msg.role === "model") &&
              typeof msg.text === "string" &&
              msg.text.trim().length > 0 &&
              !msg.text.startsWith("Brain Fog:")
          )
          .slice(-8)
      : [];

    const historyTranscript = cleanHistory
      .map((msg: any) => `${msg.role === "user" ? "User" : "Assistant"}: ${msg.text.trim()}`)
      .join("\n\n");

    const promptInput = historyTranscript
      ? `Previous conversation:\n${historyTranscript}\n\nUser's new message:\n${userText.trim()}`
      : userText.trim();

    const text = await generateTextWithFallback({
      input: promptInput,
      systemInstruction:
        typeof systemInstruction === "string" && systemInstruction.trim()
          ? systemInstruction
          : "You are a helpful study assistant inside Study Eco. Respond clearly and concisely in Markdown without LaTeX.",
    });

    return res.json({ text });
  } catch (error: any) {
    console.error("Gemini API Error Detail:", error);
    const parsed = parseGeminiError(error);
    return res.status(parsed.status).json({ error: parsed.message });
  }
});

export default router;
