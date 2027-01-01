import express from "express";
import { generateTextWithFallback, parseGeminiError, type InteractionInput } from "../lib/gemini";
import { db } from "../lib/firebase";
import { FieldValue } from "firebase-admin/firestore";
import { aiRateLimiter } from "../middleware/rateLimit";

const router = express.Router();

function isAllowedImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);

    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "i.ibb.co" &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port
    );
  } catch {
    return false;
  }
}

router.post("/solution-hero", aiRateLimiter, async (req, res) => {
  const { roomId, channelId, text, imageUrl, replyTo } = req.body;

  if (!channelId || typeof text !== "string" || !text.trim()) {
    return res.status(400).json({ error: "channelId and text are required fields." });
  }

  const safeRoomId = typeof roomId === "string" && roomId.trim() ? roomId.trim() : "global";
  const requester = res.locals.firebaseUser;

const validId = /^[a-zA-Z0-9_-]{1,128}$/;

if (
  !validId.test(safeRoomId) ||
  typeof channelId !== "string" ||
  !validId.test(channelId)
) {
  return res.status(400).json({
    error: "Invalid room or channel ID."
  });
}

try {
  const [room, profile, channel] = await Promise.all([
    db.doc(`rooms/${safeRoomId}`).get(),
    db.doc(`users/${requester.uid}`).get(),
    db.doc(`rooms/${safeRoomId}/channels/${channelId}`).get()
  ]);

  const superAdminEmail =
    process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();

  const isSuperAdmin =
    requester.email_verified === true &&
    !!superAdminEmail &&
    requester.email?.toLowerCase() === superAdminEmail;

  if (!room.exists || !channel.exists) {
    return res.status(404).json({
      error: "Room or channel not found."
    });
  }

  const hasAccess =
    isSuperAdmin ||
    safeRoomId === "global" ||
    room.data()?.ownerId === requester.uid ||
    profile.data()?.roomId === safeRoomId;

  if (!hasAccess) {
    return res.status(403).json({
      error: "You do not have access to this room."
    });
  }
} catch (error) {
  console.error("Room access verification failed:", error);

  return res.status(500).json({
    error: "Could not verify room access."
  });
}
const typingRef = db.doc(
  `rooms/${safeRoomId}/channels/${channelId}/typing/bot-solution-hero`
);
  const setBotTyping = async (isTyping: boolean) => {
    try {
      await typingRef.set({
        isTyping,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } catch (dbErr) {
      console.warn(`[BOT] Failed to set typing state (${isTyping}):`, dbErr);
    }
  };

  try {
    // 1. Fire typing indicator immediately without blocking AI generation
    void setBotTyping(true);

    console.log(`[BOT] Intercepted message for @solution hero in channel ${channelId} for room ${safeRoomId}`);

    // Remove the bot tag to get a clean query for Gemini
    const cleanPrompt = text.replace(/@solution hero/gi, "").trim();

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

    let input: InteractionInput;

    if (typeof imageUrl === "string" && imageUrl.trim()) {
      if (!isAllowedImageUrl(imageUrl)) {
        throw new Error("Invalid image URL provided.");
      }
      console.log(`[BOT] Downloading image from: ${imageUrl}`);
      const imageRes = await fetch(imageUrl, {
  redirect: "error",
  signal: AbortSignal.timeout(15000)
});
      if (!imageRes.ok) {
        throw new Error(`Failed to download staged image. Status: ${imageRes.status}`);
      }
      const arrayBuffer = await imageRes.arrayBuffer();
      const base64Data = Buffer.from(arrayBuffer).toString("base64");
      const rawMime = imageRes.headers.get("content-type") || "image/png";
      const mimeType = rawMime.split(";")[0].trim();

      console.log(`[BOT] Initializing multimodal request with image MIME: ${mimeType}`);
      input = [
        {
          type: "image",
          mime_type: mimeType,
          data: base64Data,
        },
        {
          type: "text",
          text: cleanPrompt || "Analyze this image and provide a helpful solution.",
        },
      ];
    } else {
      console.log("[BOT] Initializing text-only request");
      input = cleanPrompt || "How can I help you today?";
    }

    const replyText = await generateTextWithFallback({
      input,
      systemInstruction,
    });

    // 2. Create the response message in the channel's subcollection
    const messagesCollection = db.collection(
  `rooms/${safeRoomId}/channels/${channelId}/messages`
);

const botMessageRef = await messagesCollection.add({
      content: replyText,
      type: "text",
      senderId: "bot-solution-hero",
      senderName: "Solution Hero 🦸‍♂️",
      senderPhotoURL: "https://api.dicebear.com/7.x/bottts/svg?seed=solution-hero",
      createdAt: FieldValue.serverTimestamp(),
      isBot: true,
      ...(replyTo && { replyTo: { id: replyTo.id, content: replyTo.content, senderName: replyTo.senderName } }),
    });

    console.log("[BOT] Successfully created response message in Firestore");

    // Server-generated replies also notify the room, even if the asker backgrounds the APK.
    // A notification failure must never fail an already saved AI response.
    void sendRoomPush(safeRoomId, "message", botMessageRef, null,
      "Solution Hero", replyText, `/channel/${channelId}`)
      .catch(pushError => console.warn("[BOT] Push delivery failed:", pushError));

    // 3. Clear typing state
    await setBotTyping(false);

    return res.json({ success: true, text: replyText });
  } catch (err: any) {
    console.error("[BOT] Error in @solution hero processing:", err);
    await setBotTyping(false);

    const parsed = parseGeminiError(err);
    return res.status(parsed.status).json({ error: parsed.message });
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

async function sendRoomPush(
  roomId: string,
  type: "message" | "announcement",
  eventRef: FirebaseFirestore.DocumentReference,
  excludeUid: string | null,
  title: string,
  body: string,
  url: string
) {
    const recipients =
      roomId === "global" && type === "announcement"
        ? await db.collection("users").get()
        : await db.collection("users")
            .where("roomId", "==", roomId).get();

    const tokens = new Set<string>();

const tokenDocRefs = recipients.docs
  .filter(userDoc =>
    userDoc.id !== excludeUid &&
    userDoc.data().notificationsEnabled !== false
  )
  .map(userDoc =>
    userDoc.ref.collection("private").doc("push")
  );

for (let i = 0; i < tokenDocRefs.length; i += 100) {
  const snapshots = await db.getAll(
    ...tokenDocRefs.slice(i, i + 100)
  );

  snapshots.forEach(snapshot => {
    const registeredTokens = snapshot.data()?.tokens;

    if (Array.isArray(registeredTokens)) {
      registeredTokens.forEach((token: unknown) => {
        if (typeof token === "string" && token.trim()) {
          tokens.add(token);
        }
      });
    }
  });
}

    if (tokens.size === 0) {
      console.info("[PushAPI] No registered devices for", roomId, type);
      return {
        success: true,
        message: "No registered devices."
      };
    }

    // Prevent repeated notification delivery for the same event.
    const dispatchRef = eventRef
      .collection("_push")
      .doc("dispatch");

    const claimed = await db.runTransaction(async tx => {
      const existing = await tx.get(dispatchRef);

      if (existing.exists) return false;

      tx.set(dispatchRef, {
        createdAt: FieldValue.serverTimestamp()
      });

      return true;
    });

    if (!claimed) {
      return {
        success: true,
        message: "Notification already processed."
      };
    }

    const tokenList = [...tokens];

    let successCount = 0;
    let failureCount = 0;

    for (let i = 0; i < tokenList.length; i += 500) {
      const result =
        await messagingClient.sendEachForMulticast({
          tokens: tokenList.slice(i, i + 500),
          notification: {
            title: title.slice(0, 150),
            body: body.slice(0, 500)
          },
          data: { url },
          android: {
            priority: "high",
            notification: {
              channelId: type === "message" ? "studyeco_messages_v2" : "studyeco_announcements_v2",
              sound: "default",
              defaultVibrateTimings: true,
              notificationCount: 1
            }
          }
        });

      successCount += result.successCount;
      failureCount += result.failureCount;
      for (const response of result.responses) {
        if (!response.success) console.warn("[PushAPI] FCM:", response.error?.code);
      }
    }

    if (successCount === 0 && failureCount > 0) await dispatchRef.delete();
    console.info("[PushAPI] Delivery:", { roomId, type, successCount, failureCount });
    return { success: successCount > 0, successCount, failureCount };

}


router.post("/send-push", async (req, res) => {
  try {
    const {
      roomId,
      type,
      channelId,
      messageId,
      announcementId
    } = req.body;

    const requester = res.locals.firebaseUser;
    const validId = /^[a-zA-Z0-9_-]{1,128}$/;

    const isValidId = (id: unknown): id is string =>
      typeof id === "string" && validId.test(id);

    if (
      !isValidId(roomId) ||
      (type !== "message" && type !== "announcement")
    ) {
      return res.status(400).json({
        error: "Invalid notification request."
      });
    }

    if (
      type === "message" &&
      (!isValidId(channelId) || !isValidId(messageId))
    ) {
      return res.status(400).json({
        error: "Invalid message or channel ID."
      });
    }

    if (
      type === "announcement" &&
      !isValidId(announcementId)
    ) {
      return res.status(400).json({
        error: "Invalid announcement ID."
      });
    }

    const eventRef = type === "message"
      ? db.doc(
          `rooms/${roomId}/channels/${channelId}/messages/${messageId}`
        )
      : db.doc(
          `rooms/${roomId}/announcements/${announcementId}`
        );

    const [room, profile, event] = await Promise.all([
      db.doc(`rooms/${roomId}`).get(),
      db.doc(`users/${requester.uid}`).get(),
      eventRef.get()
    ]);

    const superAdminEmail =
      process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();

    const isSuperAdmin =
      requester.email_verified === true &&
      !!superAdminEmail &&
      requester.email?.toLowerCase() === superAdminEmail;

    if (!room.exists || !event.exists || !profile.exists) {
      return res.status(404).json({
        error: "Notification source not found."
      });
    }

    const isRoomOwner =
      room.data()?.ownerId === requester.uid;

    const hasAccess =
      isSuperAdmin ||
      isRoomOwner ||
      roomId === "global" ||
      profile.data()?.roomId === roomId;

    if (!hasAccess) {
      return res.status(403).json({
        error: "Room access denied."
      });
    }

    const data = event.data()!;

    let title: string;
    let body: string;
    let url: string;

    if (type === "message") {
      if (data.senderId !== requester.uid) {
        return res.status(403).json({
          error: "Invalid message sender."
        });
      }

      const channel = await db.doc(
        `rooms/${roomId}/channels/${channelId}`
      ).get();

      if (!channel.exists) {
        return res.status(404).json({
          error: "Channel not found."
        });
      }

      const senderName =
        profile.data()?.displayName || "Student";

      const channelName =
        channel.data()?.name || "Chat";

      title = `${senderName} in #${channelName}`;

      body = data.type === "image"
        ? String(data.caption || "Sent an image")
        : String(data.content || "");

      url = `/channel/${channelId}`;
    } else {
      if (
        (!isSuperAdmin && (!isRoomOwner || roomId === "global")) ||
        data.authorId !== requester.uid
      ) {
        return res.status(403).json({
          error: "Announcement permission denied."
        });
      }

      title = `New Announcement: ${data.title || ""}`;
      body = String(data.content || "");
      url = "/?announcements=true";
    }

    const createdAt = data.createdAt?.toMillis?.();

    if (
      typeof createdAt !== "number" ||
      Math.abs(Date.now() - createdAt) > 5 * 60 * 1000
    ) {
      return res.status(400).json({
        error: "Notification event has expired."
      });
    }

    return res.json(await sendRoomPush(roomId, type, eventRef, requester.uid, title, body, url));
  } catch (error) {
    console.error("[PushAPI] Notification failed:", error);

    return res.status(500).json({
      success: false,
      error: "Notification delivery failed."
    });
  }
});

export default router;
