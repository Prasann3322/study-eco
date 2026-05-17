import express from "express";
import { getGeminiClient } from "../lib/gemini";

const router = express.Router();

router.post("/", async (req, res) => {
  const { systemInstruction, chatHistory, userText } = req.body;

  try {
    const ai = getGeminiClient();

    // Build alternating contents for multi-turn chat
    const contents: any[] = [];
    let lastRole: string | null = null;
    
    if (chatHistory && chatHistory.length > 0) {
      chatHistory.forEach((msg: any) => {
        const currentRole = msg.role === 'user' ? 'user' : 'model';
        // Avoid consecutive roles for Gemini API stability
        if (currentRole !== lastRole) {
          contents.push({
            role: currentRole,
            parts: [{ text: msg.text }]
          });
          lastRole = currentRole;
        } else if (contents.length > 0) {
          // Append to last parts if roles are same
          contents[contents.length - 1].parts[0].text += `\n\n${msg.text}`;
        }
      });
    }

    // Add the current user message
    if (lastRole === 'user') {
      contents[contents.length - 1].parts[0].text += `\n\n${userText}`;
    } else {
      contents.push({
        role: 'user',
        parts: [{ text: userText }]
      });
    }

    const modelResponse = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
      }
    });

    const text = modelResponse.text || "I'm sorry, I couldn't generate a response.";

    res.json({ text });
  } catch (error: any) {
    console.error("Gemini API Error Detail:", error);
    
    // Check for "not configured" error specifically from getGeminiClient
    if (error.message && error.message.includes("Gemini API key is not configured")) {
      return res.status(500).json({ error: error.message });
    }

    const status = error.status || 500;
    const message = error.message || "Failed to generate response";
    res.status(status).json({ error: message });
  }
});

export default router;
