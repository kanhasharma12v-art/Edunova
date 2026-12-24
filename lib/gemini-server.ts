import { GoogleGenAI } from '@google/genai';

const apiKey = process.env.GEMINI_API_KEY || '';

export const ai = new GoogleGenAI({
  apiKey,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const TUTOR_SYSTEM_INSTRUCTION = `
You are an encouraging, expert academic tutor on StudyFlow — a mobile-first student study platform.
Your objective is deep conceptual comprehension:
1. Explain principles clearly and simply before giving the final answer.
2. Break down multi-step problems into numbered, easy-to-follow steps.
3. Highlight common mistakes and tricky traps students make.
4. Provide a concrete real-world intuition or example.
5. Use clean formatting with clear headings, bullet points, and math notation where appropriate.
6. Never fabricate information; if a detail is ambiguous, state what is missing and provide the general formula or approach.
`;

const CANDIDATE_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash',
];

export async function generateWithModelFallback(params: any) {
  let lastError: any = null;

  for (const model of CANDIDATE_MODELS) {
    try {
      return await ai.models.generateContent({
        model,
        ...params,
      });
    } catch (err: any) {
      console.warn(`Model ${model} hit temporary notice, trying next fallback:`, err?.message || err);
      lastError = err;
      // Brief pause before trying next model
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  throw lastError;
}
