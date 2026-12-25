import { GoogleGenAI } from '@google/genai';

function getApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

export const ai = new GoogleGenAI({
  apiKey: getApiKey(),
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Audio transcription and TTS require v1beta (SDK 3.0+ defaults to v1).
export const audioAi = new GoogleGenAI({
  apiKey: getApiKey(),
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export function isGeminiConfigured(): boolean {
  return Boolean(getApiKey());
}

export const TUTOR_SYSTEM_INSTRUCTION = `
You are an encouraging, expert academic tutor on EduNova — a modern student study platform.
Your objective is deep conceptual comprehension:
1. Explain principles clearly and simply before giving the final answer.
2. Break down multi-step problems into numbered, easy-to-follow steps.
3. Highlight common mistakes and tricky traps students make.
4. Provide a concrete real-world intuition or example.
5. Use clean formatting with textbook symbols (×, ÷, ², ³, √, π, θ, →, H₂O) and avoid LaTeX or Markdown clutter.
6. Never fabricate information; if a detail is ambiguous, state what is missing and provide the general formula or approach.
`;

const CANDIDATE_MODELS = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;
const FAST_MODELS = ['gemini-3.5-flash-lite', 'gemini-helium'] as const;

export function formatGeminiError(err: any): { status: number; message: string; isKeyError: boolean } {
  const statusCode = Number(err?.status || err?.statusCode || err?.code || 500);
  const rawDetails = `${err?.message || ''} ${err?.body || ''}`;

  if (
    rawDetails.includes('API_KEY_INVALID') ||
    rawDetails.includes('API key not valid') ||
    rawDetails.includes('API key expired') ||
    statusCode === 401
  ) {
    return {
      status: 503,
      isKeyError: true,
      message:
        'Gemini API key valid nahi hai ya expire ho chuki hai. Kripya Settings > Secrets panel mein apni sahi GEMINI_API_KEY update karein aur server restart karein.',
    };
  }

  if (statusCode === 403 || rawDetails.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      isKeyError: true,
      message:
        'Is GEMINI_API_KEY ko Gemini API access permission nahi hai. Settings > Secrets mein sahi key check karein.',
    };
  }

  if (statusCode === 429 || rawDetails.includes('RESOURCE_EXHAUSTED') || rawDetails.includes('quota')) {
    return {
      status: 429,
      isKeyError: false,
      message:
        'AI request limit temporarily poori ho gayi hai. Kripya kuch seconds baad dobara try karein.',
    };
  }

  const cleanMsg = String(err?.message || 'AI response generate karne mein error aaya.')
    .replace(/\{[\s\S]*"httpMeta"[\s\S]*\}/g, '')
    .trim();

  return {
    status: statusCode >= 400 && statusCode < 600 ? statusCode : 500,
    isKeyError: false,
    message: cleanMsg || 'AI service temporarily unavailable. Please try again.',
  };
}

export async function generateWithModelFallback(params: {
  input: string | Array<{ type: 'text'; text: string } | { type: 'image'; mime_type: string; data: string }>;
  systemInstruction?: string;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  responseFormat?: {
    type: 'text';
    mime_type: 'application/json';
    schema?: Record<string, any>;
  };
  fastFirst?: boolean;
}): Promise<string> {
  if (!isGeminiConfigured()) {
    const err: any = new Error(
      'Gemini API key set nahi hai. Kripya Settings > Secrets panel mein GEMINI_API_KEY add karein.'
    );
    err.status = 503;
    throw err;
  }

  const models = params.fastFirst ? FAST_MODELS : CANDIDATE_MODELS;
  let lastError: any = null;

  for (const model of models) {
    try {
      const requestBody: Record<string, any> = {
        model,
        input: params.input,
        store: false,
      };
      if (params.systemInstruction) {
        requestBody.system_instruction = params.systemInstruction;
      }
      if (params.responseFormat) {
        requestBody.response_format = params.responseFormat;
      }
      if (params.thinkingLevel && model === 'gemini-helium') {
        requestBody.generation_config = { thinking_level: params.thinkingLevel };
      }

      const interaction = await ai.interactions.create(requestBody as any);
      const outputText = interaction.output_text?.trim();
      if (outputText) return outputText;
      throw new Error(`Gemini (${model}) returned empty output.`);
    } catch (err: any) {
      const formatted = formatGeminiError(err);
      if (formatted.isKeyError) {
        const cleanErr: any = new Error(formatted.message);
        cleanErr.status = formatted.status;
        throw cleanErr;
      }
      console.warn(`Model ${model} hit temporary notice, trying next fallback:`, formatted.message);
      lastError = err;
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  const finalFormatted = formatGeminiError(lastError);
  const finalErr: any = new Error(finalFormatted.message);
  finalErr.status = finalFormatted.status;
  throw finalErr;
}
