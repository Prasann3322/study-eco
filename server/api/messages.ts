import express from "express";
import { getGeminiClient } from "../lib/gemini";
import { db } from "../lib/firebase";
import { collection, addDoc, doc, setDoc, serverTimestamp } from "firebase/firestore";

const router = express.Router();

router.post("/solution-hero", async (req, res) => {
  const { roomId, channelId, text, imageUrl, replyTo } = req.body;

  if (!channelId || !text) {
    return res.status(400).json({ error: "channelId and text are required fields." });
  }

  // Define typing document reference
  const typingRef = doc(db, "rooms", roomId || "global", "channels", channelId, "typing", "bot-solution-hero");

  try {
    // 1. Immediately indicate that the bot is thinking/typing in Firestore
    await setDoc(typingRef, {
      isTyping: true,
      updatedAt: serverTimestamp()
    });

    console.log(`[BOT] Intercepted message for @solution hero in channel ${channelId} for room ${roomId}`);

    // Remove the bot tag to get a clean query for Gemini
    const cleanPrompt = text.replace(/@solution hero/gi, "").trim();

    const ai = getGeminiClient();
    let modelResponse;

    const systemInstruction = 
      "You are 'Solution Hero 🦸‍♂️', an automated expert chat companion bot that solves queries and explains concepts for users instantly with pristine, beautiful, and highly readable styling.\n\n" +
      "CRITICAL FORMATTING, CONTENT & RESPONSE STYLE DIRECTIVES:\n" +
      "1. BE SUMMARIZED & SHORT: Answer in a summarized, concise way. Keep your explanation extremely short, avoiding any fluff, filler text, or long introductions/conclusions. Get straight to the point.\n" +
      "2. SIMPLE WORDS: Explain concepts in very simple, plain, and easy-to-understand words. Avoid overly academic language.\n" +
      "3. HIGHLIGHT KEY POINTS: Bold (use **bolding**) key terms, main answers, crucial values, and core points so that the user can scan and identify the most important information instantly.\n" +
      "4. NO LATEX: You are STRICTLY FORBIDDEN from using any LaTeX form (do not write $$, \\[, \\], \\frac, \\times, \\alpha, \\beta, \\sum, \\prod, or any other LaTeX mathematical equation notations). They are unreadable in our chat view. Use simple, clear unicode/plain-text mathematical notation like 'x^2' or 'sqrt(x)' instead.\n" +
      "5. STRIP THEMATIC BREAKS: DO NOT use '---' or '***' horizontal dividers anywhere in your response. They cause cluttered lines.\n" +
      "6. STRUCTURE AND PARAGRAPHS: You must separate headings, steps, and paragraphs with a blank line (two newlines '\\n\\n'). Never write headings or steps inline with other text.\n" +
      "7. BULLET POINTS: Prefix bullet points with a single '*' and a space, and make sure each bullet is on its own separate line with clear, readable phrasing.";

    if (imageUrl) {
      console.log(`[BOT] Downloading image from: ${imageUrl}`);
      const imageRes = await fetch(imageUrl);
      if (!imageRes.ok) {
        throw new Error(`Failed to download staged image for Gemini processing. Status: ${imageRes.status}`);
      }
      const arrayBuffer = await imageRes.arrayBuffer();
      const base64Data = Buffer.from(arrayBuffer).toString("base64");
      const mimeType = imageRes.headers.get("content-type") || "image/png";

      console.log(`[BOT] Initializing multimodal Gemini request with image MIME: ${mimeType}`);
      modelResponse = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: {
          parts: [
            {
              inlineData: {
                data: base64Data,
                mimeType: mimeType
              }
            },
            {
              text: cleanPrompt || "Analyze this image and provide a helpful solution."
            }
          ]
        },
        config: {
          systemInstruction: systemInstruction,
        }
      });
    } else {
      console.log("[BOT] Initializing text-only Gemini request");
      modelResponse = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: cleanPrompt || "How can I help you today?",
        config: {
          systemInstruction: systemInstruction,
        }
      });
    }

    const replyText = modelResponse.text || "I was unable to formulate a solution at this time.";

    // 2. Create the response message in the channel's subcollection
    const messagesCollection = collection(db, "rooms", roomId || "global", "channels", channelId, "messages");
    await addDoc(messagesCollection, {
      content: replyText,
      type: "text",
      senderId: "bot-solution-hero",
      senderName: "Solution Hero 🦸‍♂️",
      senderPhotoURL: "https://api.dicebear.com/7.x/bottts/svg?seed=solution-hero",
      createdAt: serverTimestamp(),
      isBot: true,
      ...(replyTo && { replyTo: { id: replyTo.id, content: replyTo.content, senderName: replyTo.senderName } })
    });

    console.log("[BOT] Successfully created response message in Firestore");

    // 3. Clear typing state
    await setDoc(typingRef, {
      isTyping: false,
      updatedAt: serverTimestamp()
    });

    return res.json({ success: true, text: replyText });
  } catch (err: any) {
    console.error("[BOT] Error in @solution hero processing:", err);
    
    // Clear typing indicator on error so it doesn't get stuck typing
    try {
      await setDoc(typingRef, {
        isTyping: false,
        updatedAt: serverTimestamp()
      });
    } catch (dbErr) {
      console.error("[BOT] Failed to reset typing indicator:", dbErr);
    }

    return res.status(500).json({ error: err.message || "An error occurred while processing solution hero chat companion request." });
  }
});

import { getApps, initializeApp, getApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import firebaseConfig from "../../firebase-applet-config.json";

// Initialize admin messaging cleanly
const adminAppForMessaging = getApps().length === 0 
  ? initializeApp({ projectId: firebaseConfig.projectId }) 
  : getApp();

const messagingClient = getMessaging(adminAppForMessaging);

router.post("/send-push", async (req, res) => {
  const { tokens, title, body, url } = req.body;

  if (!tokens || !Array.isArray(tokens) || tokens.length === 0) {
    return res.json({ success: true, message: "No active push tokens specified." });
  }

  const cleanTokens = tokens.filter(t => typeof t === "string" && t.trim().length > 0);
  if (cleanTokens.length === 0) {
    return res.json({ success: true, message: "No valid, non-empty push tokens identified." });
  }

  console.log(`[PushAPI] Sending push notification via FCM to ${cleanTokens.length} tokens. Title: "${title}"`);

  const payload = {
    notification: {
      title: title || "New Notification",
      body: body || "",
    },
    data: {
      url: url || "/"
    },
    tokens: cleanTokens
  };

  try {
    const response = await messagingClient.sendEachForMulticast(payload);
    console.log(`[PushAPI] FCM Multicast Result: ${response.successCount} succeeded, ${response.failureCount} failed.`);
    return res.json({
      success: true,
      successCount: response.successCount,
      failureCount: response.failureCount
    });
  } catch (err: any) {
    console.error("[PushAPI] Error dispatching FCM multicast:", err);
    // Gracefully handle if push is disabled on the GCP project by returning success/failure indicators
    return res.json({
      success: false,
      error: err.message || String(err)
    });
  }
});

export default router;
