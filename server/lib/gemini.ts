import { GoogleGenAI } from "@google/genai";

let aiInstance: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  if (aiInstance) return aiInstance;

  let apiKey =
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.API_KEY ||
    process.env.GOOGLE_GENAI_API_KEY ||
    process.env.GENAI_API_KEY;

  if (!apiKey) {
    const envKeys = Object.keys(process.env).sort();
    const backupKeyName = envKeys.find((k) => {
      const lowerK = k.toLowerCase();
      return (
        (lowerK.includes("gemini") || lowerK.includes("google_api")) &&
        k !== "GOOGLE_API_KEY"
      );
    });
    if (backupKeyName) {
      apiKey = process.env[backupKeyName];
    }
  }

  if (!apiKey) {
    const envKeys = Object.keys(process.env).sort();
    const keyMatches = envKeys.filter(
      (k) => k.includes("KEY") || k.includes("API") || k.includes("GEMINI")
    );
    const msg = `Gemini API key is not configured. (Available keys: ${keyMatches.join(", ") || "None"})`;
    console.error(msg);
    throw new Error(msg);
  }

  console.log("Gemini client initialized successfully.");
  aiInstance = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });

  return aiInstance;
}

const FALLBACK_MODELS = [
  { model: "gemini-3.5-flash-lite", thinkingLevel: undefined },
  { model: "gemini-helium", thinkingLevel: "minimal" as const },
];

const MAX_RETRIES_PER_MODEL = 1;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseGeminiError(error: any): {
  status: number;
  message: string;
  isTransient: boolean;
} {
  let status = Number(error?.status || error?.statusCode || error?.code || 500);
  let rawMessage =
    typeof error?.message === "string" ? error.message : String(error || "Unknown error");

  // Unwrap JSON error payloads returned as strings by the SDK/API
  try {
    const parsed = JSON.parse(rawMessage);
    if (parsed?.error) {
      if (parsed.error.code && Number.isFinite(Number(parsed.error.code))) {
        status = Number(parsed.error.code);
      }
      if (typeof parsed.error.message === "string") {
        rawMessage = parsed.error.message;
      }
    }
  } catch {
    // rawMessage is not JSON
  }

  const lower = rawMessage.toLowerCase();
  const isUnavailable =
    status === 503 ||
    status === 502 ||
    status === 504 ||
    status === 500 ||
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("overloaded") ||
    lower.includes("fetch failed") ||
    lower.includes("econnreset") ||
    lower.includes("timeout");
  const isRateLimited = status === 429 || lower.includes("resource_exhausted") || lower.includes("quota");
  const isTransient = isUnavailable || isRateLimited;

  if (!Number.isFinite(status) || status < 400 || status > 599) {
    status = 500;
  }

  let friendlyMessage = rawMessage;
  if (lower.includes("api key is not configured")) {
    friendlyMessage = rawMessage;
  } else if (status === 403 || status === 401 || lower.includes("api_key_invalid") || lower.includes("permission_denied")) {
    friendlyMessage = "The AI service could not verify access. Please check your Gemini API key in Settings > Secrets.";
  } else if (isRateLimited) {
    friendlyMessage = "The AI service is temporarily busy (rate limit reached). Please try again in a moment.";
  } else if (isUnavailable) {
    friendlyMessage = "The AI service is experiencing temporary high demand. Please try again in a few seconds.";
  }

  return { status, message: friendlyMessage, isTransient };
}

export type InteractionInput =
  | string
  | Array<
      | { type: "text"; text: string }
      | { type: "image"; mime_type: string; data: string }
    >;

function extractOutputText(interaction: any): string {
  if (typeof interaction?.output_text === "string" && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  if (Array.isArray(interaction?.steps)) {
    const combined = interaction.steps
      .filter((step: any) => step?.type === "model_output" && Array.isArray(step.content))
      .flatMap((step: any) => step.content)
      .filter((part: any) => part?.type === "text" && typeof part.text === "string")
      .map((part: any) => part.text)
      .join("")
      .trim();
    if (combined) return combined;
  }
  return "";
}

export async function generateTextWithFallback(params: {
  input: InteractionInput;
  systemInstruction?: string;
}): Promise<string> {
  const ai = getGeminiClient();
  let lastError: any = null;

  for (const candidate of FALLBACK_MODELS) {
    for (let attempt = 1; attempt <= MAX_RETRIES_PER_MODEL; attempt++) {
      try {
        const request: Record<string, any> = {
          model: candidate.model,
          input: params.input,
          store: false,
        };
        if (params.systemInstruction) {
          request.system_instruction = params.systemInstruction;
        }
        if (candidate.thinkingLevel) {
          request.generation_config = { thinking_level: candidate.thinkingLevel };
        }

        const interaction = await ai.interactions.create(request as any);
        const text = extractOutputText(interaction);
        if (text) {
          return text;
        }
        throw new Error(`Empty response received from ${candidate.model}.`);
      } catch (err: any) {
        lastError = err;
        const parsed = parseGeminiError(err);
        console.warn(
          `[Gemini] ${candidate.model} attempt ${attempt}/${MAX_RETRIES_PER_MODEL} failed (${parsed.status}): ${parsed.message}`
        );

        // Retry same model on transient error with short backoff
        if (parsed.isTransient && attempt < MAX_RETRIES_PER_MODEL) {
          await sleep(500 * attempt);
          continue;
        }

        // Fall through to next model on transient errors or 404 model unavailability
        if (parsed.isTransient || parsed.status === 404) {
          break;
        }

        // Non-transient client/auth errors fail immediately
        throw err;
      }
    }
  }

  throw lastError || new Error("Failed to generate AI response.");
}
