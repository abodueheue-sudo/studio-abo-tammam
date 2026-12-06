import 'dotenv/config';
import http from 'http';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const PORT = 3000;
const app = express();

app.use(express.json({ limit: '25mb' }));

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function mapGeminiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('TIMEOUT') || raw.includes('AbortError')) {
    return {
      status: 504,
      message: 'انتهت مهلة الاتصال بمحرك الذكاء الاصطناعي. يمكنك المتابعة بالمحرك المحلي عالي الدقة.',
    };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'مفتاح Gemini API غير صالح أو لا يملك صلاحية الوصول. يرجى التحقق من إعدادات Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'تم تجاوز حد الاستخدام المتاح لخدمة Gemini AI مؤقتاً. يرجى المحاولة لاحقاً.',
    };
  }
  return {
    status: 500,
    message: `تعذر إتمام المعالجة عبر Gemini AI: ${raw}`,
  };
}

async function withTimeout<T>(promise: Promise<T>, ms = 22000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('TIMEOUT: Gemini request exceeded timeout')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

app.post('/api/ai/smart-blend', async (req, res) => {
  try {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'مفتاح Gemini API غير مهيأ على الخادم. يمكنك متابعة التعديل باستخدام الأدوات اليدوية.',
      });
      return;
    }

    const { personImageBase64, personMimeType, outfitImageBase64, outfitMimeType } = req.body as {
      personImageBase64?: string;
      personMimeType?: string;
      outfitImageBase64?: string;
      outfitMimeType?: string;
    };

    if (!personImageBase64 || !outfitImageBase64) {
      res.status(400).json({ error: 'يرجى توفير صورة الشخص وصورة الزي قبل تشغيل الدمج الذكي.' });
      return;
    }

    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: personMimeType || 'image/jpeg',
                data: personImageBase64,
              },
            },
            {
              inlineData: {
                mimeType: outfitMimeType || 'image/png',
                data: outfitImageBase64,
              },
            },
            {
              text: `You are a professional studio portrait compositor for official ID photography.
Image 1 is the person portrait. Image 2 is the transparent formal outfit layer.
Strict Studio Rules:
- Preserve 100% of the person's facial identity, eyes, nose, mouth, hair, head shape, neck, and natural skin tone with zero distortion.
- Keep Image 2 (the outfit) 100% unchanged in color, pattern, buttons, badges, stripes, and details.
- Output ONLY:
  1. Exact normalized coordinates in Image 1 for the neck base center (neckCenterXRatio, neckBaseYRatio), shoulder width (shoulderWidthRatio), and subtle tilt (headTiltDeg) so the outfit collar aligns seamlessly with the person's neck and shoulders.
  2. Gentle, balanced front-studio lighting adjustments for Image 1 ONLY (personBrightness 95..112, personContrast 96..108, personSaturation 95..106) so the face and neck have soft, even studio illumination without harsh shadows.
Return precise JSON values.`,
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              neckCenterXRatio: {
                type: Type.NUMBER,
                description: 'Normalized horizontal center of the person neck/shoulders in Image 1 (0.2 to 0.8).',
              },
              neckBaseYRatio: {
                type: Type.NUMBER,
                description: 'Normalized vertical position where the collar/neck base sits in Image 1 (0.25 to 0.85).',
              },
              shoulderWidthRatio: {
                type: Type.NUMBER,
                description: 'Normalized width of the person shoulders relative to Image 1 width (0.3 to 1.0).',
              },
              headTiltDeg: {
                type: Type.NUMBER,
                description: 'Estimated shoulder/head tilt angle in degrees (-10 to 10).',
              },
              personBrightness: {
                type: Type.NUMBER,
                description: 'Gentle studio front-light brightness for person layer (95 to 112, 100 is neutral).',
              },
              personContrast: {
                type: Type.NUMBER,
                description: 'Gentle balanced contrast for person layer (96 to 108, 100 is neutral).',
              },
              personSaturation: {
                type: Type.NUMBER,
                description: 'Natural skin-tone preserving saturation for person layer (95 to 106, 100 is neutral).',
              },
              summaryAr: {
                type: Type.STRING,
                description: 'Short Arabic summary (one sentence) explaining the studio alignment and lighting balance.',
              },
            },
            required: [
              'neckCenterXRatio',
              'neckBaseYRatio',
              'shoulderWidthRatio',
              'headTiltDeg',
              'personBrightness',
              'personContrast',
              'personSaturation',
              'summaryAr',
            ],
          },
        },
      }),
      22000
    );

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (error) {
    const mapped = mapGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/ai/remove-background', async (req, res) => {
  try {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'مفتاح Gemini API غير مهيأ على الخادم. يمكنك متابعة إزالة الخلفية بالمحرك المحلي المدمج.',
      });
      return;
    }

    const { imageBase64, mimeType } = req.body as {
      imageBase64?: string;
      mimeType?: string;
    };

    if (!imageBase64) {
      res.status(400).json({ error: 'لا توجد صورة صالحة لإزالة خلفيتها.' });
      return;
    }

    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: imageBase64,
              },
            },
            {
              text: `Analyze this portrait photo to generate an accurate foreground person segmentation plan without altering the person.
Locate the foreground person precisely using normalized 0..1000 coordinates:
- subjectBox: full silhouette covering head, hair, ears, neck, shoulders, clothing [ymin, xmin, ymax, xmax]
- faceBox: strict head/hair/ears/face core [ymin, xmin, ymax, xmax] that must NEVER be erased
- torsoBox: neck/shoulders/upper clothing core [ymin, xmin, ymax, xmax]
- bgColor: dominant RGB values (0..255) of the outer background
- colorTolerance: color separation tolerance (22..68)
- foregroundGrid16: a 256-integer array (row-major 16 rows x 16 cols) giving foreground probability 0..100 for each cell (100 = definitely person face/hair/ears/neck/shoulders/clothes, 0 = definitely background).
- summaryAr: short one-sentence Arabic note.`,
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              subjectYmin: { type: Type.INTEGER },
              subjectXmin: { type: Type.INTEGER },
              subjectYmax: { type: Type.INTEGER },
              subjectXmax: { type: Type.INTEGER },
              faceYmin: { type: Type.INTEGER },
              faceXmin: { type: Type.INTEGER },
              faceYmax: { type: Type.INTEGER },
              faceXmax: { type: Type.INTEGER },
              torsoYmin: { type: Type.INTEGER },
              torsoXmin: { type: Type.INTEGER },
              torsoYmax: { type: Type.INTEGER },
              torsoXmax: { type: Type.INTEGER },
              bgR: { type: Type.INTEGER },
              bgG: { type: Type.INTEGER },
              bgB: { type: Type.INTEGER },
              colorTolerance: { type: Type.INTEGER },
              foregroundGrid16: {
                type: Type.ARRAY,
                items: { type: Type.INTEGER },
              },
              summaryAr: { type: Type.STRING },
            },
            required: [
              'subjectYmin',
              'subjectXmin',
              'subjectYmax',
              'subjectXmax',
              'faceYmin',
              'faceXmin',
              'faceYmax',
              'faceXmax',
              'torsoYmin',
              'torsoXmin',
              'torsoYmax',
              'torsoXmax',
              'bgR',
              'bgG',
              'bgB',
              'colorTolerance',
              'foregroundGrid16',
              'summaryAr',
            ],
          },
        },
      }),
      22000
    );

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (error) {
    const mapped = mapGeminiError(error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

async function startServer() {
  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve('dist/index.html'));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Studio Abu Tammam server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
