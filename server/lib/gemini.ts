import { GoogleGenAI } from "@google/genai";

let aiInstance: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  if (aiInstance) return aiInstance;

  // AI Studio and Google Cloud standard keys
  let apiKey = process.env.GEMINI_API_KEY || 
               process.env.GOOGLE_API_KEY || 
               process.env.API_KEY || 
               process.env.GOOGLE_GENAI_API_KEY ||
               process.env.GENAI_API_KEY;

  if (!apiKey) {
    const envKeys = Object.keys(process.env).sort();
    
    const backupKeyName = envKeys.find(k => {
      const lowerK = k.toLowerCase();
      return (lowerK.includes('gemini') || lowerK.includes('google_api')) && k !== 'GOOGLE_API_KEY';
    });
    
    if (backupKeyName) {
      apiKey = process.env[backupKeyName];
    }
  }

  if (!apiKey) {
    const envKeys = Object.keys(process.env).sort();
    const keyMatches = envKeys.filter(k => k.includes('KEY') || k.includes('API') || k.includes('GEMINI'));
    const msg = `Gemini API key is not configured. (Available keys: ${keyMatches.join(', ') || 'None'})`;
    console.error(msg);
    throw new Error(msg);
  }

  console.log("Gemini client initialized successfully.");
  aiInstance = new GoogleGenAI({
    apiKey: apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      }
    }
  });

  return aiInstance;
}
