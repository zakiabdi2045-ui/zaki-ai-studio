import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Shared Gemini client for text, multimodal JSON, reasoning, and image generation
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta audio client for transcription and TTS (Gemini 3.5 / 3.8 audio models)
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 45 * 1024 * 1024 },
});

function formatGeminiError(err: unknown): { status: number; message: string; needsPaidKey?: boolean } {
  const anyErr = err as { status?: number; message?: string };
  const raw = anyErr?.message || String(err);
  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 500,
      message:
        'All video, audio, timeline, Relight, text, subtitle, and export tools work 100% free without a key. For AI features, add a free GEMINI_API_KEY (from aistudio.google.com/apikey) to your .env file or AI Studio Secrets.',
    };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || anyErr?.status === 403) {
    return {
      status: 403,
      message: 'The configured API key was rejected. Please verify it in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || anyErr?.status === 429) {
    return {
      status: 429,
      message: 'API quota reached or this feature requires a billing-enabled API key in Settings > Secrets.',
      needsPaidKey: true,
    };
  }
  return {
    status: typeof anyErr?.status === 'number' && anyErr.status >= 400 && anyErr.status < 600 ? anyErr.status : 500,
    message: raw.length > 360 ? `${raw.slice(0, 360)}...` : raw,
  };
}

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  const stripped = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(stripped) as T;
  } catch {
    return fallback;
  }
}

function checkFfmpegAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn('ffmpeg', ['-version']);
    proc.on('error', () => resolve(false));
    proc.on('close', (code) => resolve(code === 0));
  });
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args);
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-260)}`));
    });
  });
}

/**
 * Extracts a compact MP3 audio track from an uploaded video buffer using ffmpeg
 * so gemini-3.5-transcribe can run reliable speech recognition on any MP4/MOV/WebM.
 */
async function extractAudioFromMediaBuffer(buffer: Buffer, originalName: string): Promise<Buffer | null> {
  const id = crypto.randomBytes(6).toString('hex');
  const ext = path.extname(originalName) || '.mp4';
  const inPath = path.join(os.tmpdir(), `zaki_ex_in_${id}${ext}`);
  const outPath = path.join(os.tmpdir(), `zaki_ex_out_${id}.mp3`);
  try {
    fs.writeFileSync(inPath, buffer);
    await runFfmpeg([
      '-y',
      '-i',
      inPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-b:a',
      '48k',
      '-t',
      '600',
      outPath,
    ]);
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 512) {
      return fs.readFileSync(outPath);
    }
    return null;
  } catch {
    return null;
  } finally {
    try {
      if (fs.existsSync(inPath)) fs.unlinkSync(inPath);
      if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
    } catch {
      // ignore
    }
  }
}

const ZAKI_MODEL_PROFILES: Record<
  string,
  { name: string; thinking: 'low' | 'medium' | 'high'; system: string }
> = {
  'zaki-4.3': {
    name: 'ZAKI AI 4.3',
    thinking: 'low',
    system: 'You are ZAKI AI 4.3, a fast, helpful bilingual Somali and English production assistant inside ZAKI AI STUDIO.',
  },
  'zaki-5.4': {
    name: 'ZAKI AI 5.4',
    thinking: 'high',
    system: 'You are ZAKI AI 5.4, an advanced reasoning and post-production director inside ZAKI AI STUDIO. Think deeply, give precise actionable film/editing plans, and support both Somali and English.',
  },
  'zaki-pro': {
    name: 'ZAKI AI PRO',
    thinking: 'medium',
    system: 'You are ZAKI AI PRO, an expert CapCut-style video editor inside ZAKI AI STUDIO. You execute timeline commands directly rather than merely explaining how.',
  },
  'zaki-script': {
    name: 'ZAKI AI SCRIPT',
    thinking: 'medium',
    system: 'You are ZAKI AI SCRIPT, an award-winning bilingual Somali and English screenwriter and documentary narrator.',
  },
  'zaki-design': {
    name: 'ZAKI AI DESIGN',
    thinking: 'low',
    system: 'You are ZAKI AI DESIGN, a professional graphic designer specializing in logos, film posters, YouTube thumbnails, banners, and video intro cards.',
  },
  'zaki-voice': {
    name: 'ZAKI AI VOICE',
    thinking: 'low',
    system: 'You are ZAKI AI VOICE, a Somali and English voice-over director preparing speakable narration and selecting voices (Warsame, Hodan, Farax, Liibaan, Aamina).',
  },
  'zaki-translate': {
    name: 'ZAKI AI TRANSLATE',
    thinking: 'medium',
    system: 'You are ZAKI AI TRANSLATE, a film localization specialist translating foreign-language dialogue and narration into natural, fluent Somali (Af-Soomaali) while preserving meaning and timing.',
  },
  'zaki-studio': {
    name: 'ZAKI AI STUDIO',
    thinking: 'high',
    system: 'You are ZAKI AI STUDIO, the complete autonomous production assistant. When the user issues a clear command, execute the full workflow immediately without asking unnecessary clarifying questions.',
  },
};

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  const hasFfmpeg = await checkFfmpegAvailable();

  // 1. Health & capabilities check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
      hasFfmpeg,
      models: Object.keys(ZAKI_MODEL_PROFILES),
    });
  });

  // 2. ChatGPT-style AI Assistant with Action Execution & Model Center routing
  app.post('/api/ai/chat', upload.single('attachment'), async (req: Request, res: Response) => {
    try {
      const modelId = String(req.body?.modelId || 'zaki-studio');
      const profile = ZAKI_MODEL_PROFILES[modelId] || ZAKI_MODEL_PROFILES['zaki-studio'];
      const message = String(req.body?.message || '').trim();
      const historyRaw = req.body?.history;
      const contextRaw = req.body?.projectContext;
      const file = req.file;

      if (!message && !file) {
        res.status(400).json({ error: 'Type a message or attach a file.' });
        return;
      }

      const history = safeJsonParse<Array<{ role: 'user' | 'assistant'; text: string }>>(
        typeof historyRaw === 'string' ? historyRaw : JSON.stringify(historyRaw || []),
        [],
      ).slice(-10);

      const ctx = safeJsonParse<Record<string, unknown>>(
        typeof contextRaw === 'string' ? contextRaw : JSON.stringify(contextRaw || {}),
        {},
      );

      const contentBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'audio'; mime_type: string; data: string }
      > = [];

      let attachmentNote = '';
      if (file) {
        const mime = file.mimetype || 'application/octet-stream';
        if (mime.startsWith('image/') && file.size <= 12 * 1024 * 1024) {
          contentBlocks.push({
            type: 'image',
            mime_type: mime,
            data: file.buffer.toString('base64'),
          });
        } else if (mime.startsWith('audio/') && file.size <= 15 * 1024 * 1024) {
          contentBlocks.push({
            type: 'audio',
            mime_type: mime,
            data: file.buffer.toString('base64'),
          });
        } else if (mime.startsWith('text/') || file.originalname.endsWith('.srt') || file.originalname.endsWith('.vtt')) {
          attachmentNote = `\nAttached file (${file.originalname}):\n${file.buffer.toString('utf-8').slice(0, 6000)}`;
        } else {
          attachmentNote = `\nAttached media file: ${file.originalname} (${mime}, ${Math.round(file.size / 1024)} KB)`;
        }
      }

      const historyText = history
        .map((h) => `${h.role === 'user' ? 'User' : profile.name}: ${h.text}`)
        .join('\n');

      const prompt = `Active Workspace Context:
${JSON.stringify(ctx)}

Recent Conversation:
${historyText || '(new conversation)'}

User message: ${message || 'Analyze the attached file.'}${attachmentNote}

You MUST return strictly valid JSON matching this schema:
{
  "reply": "Clear, concise, helpful answer in the same language as the user (Somali or English).",
  "action": {
    "type": "none" | "summarize_film" | "translate_film" | "write_script" | "generate_design" | "generate_voice" | "generate_subtitles" | "split_clip" | "set_color_grade" | "set_speed" | "add_title" | "toggle_bg_removal" | "toggle_stabilize" | "open_panel",
    "params": { ... }
  }
}

Action guidelines (execute IMMEDIATELY when user gives a clear command — do NOT ask unnecessary follow-up questions):
- "summarize this film / soo koob filimkan": type="summarize_film", params={ "durationMinutes": number (9-25, default 9), "language": "so" }
- "translate this film to somali / u turjun af soomaali": type="translate_film", params={ "mode": "both" | "subtitles" | "voiceover", "sourceLanguage": "auto" }
- "write a script ...": type="write_script", params={ "concept": string, "title": string, "language": "so" | "en" | "both", "mode": "narrator" | "screenplay" }
- "generate/create/design a logo/poster/thumbnail/banner/image ...": type="generate_design", params={ "prompt": string, "preset": "poster" | "thumbnail" | "logo" | "banner" | "image" | "intro", "aspectRatio": "16:9" | "1:1" | "2:3" | "9:16" }
- "generate somali voice / say ... / read ...": type="generate_voice", params={ "text": string, "language": "so" | "en", "voice": "Charon" | "Kore" | "Puck" | "Fenrir" | "Zephyr" }
- "generate subtitles": type="generate_subtitles", params={ "language": "so" | "en" }
- "split clip": type="split_clip", params={ "atSeconds": number | null }
- "change grade/filter to noir/warm/teal/vivid/bleach/natural": type="set_color_grade", params={ "preset": "noir" | "warm_film" | "teal_amber" | "vivid" | "bleach" | "natural" }
- "speed 1.5x / slow down": type="set_speed", params={ "speed": number }
- "add title/text ...": type="add_title", params={ "text": string, "animation": "fade" | "slide_up" | "pop" | "typewriter", "duration": number }
- "remove background": type="toggle_bg_removal", params={ "strength": 55 }
- "stabilize video": type="toggle_stabilize", params={ "enabled": true }
- "open audio/export/media/script/design/subtitles/voice/translator/summarizer": type="open_panel", params={ "panel": string }
- Otherwise: type="none", params={}`;

      contentBlocks.push({ type: 'text', text: prompt });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: contentBlocks,
        system_instruction: profile.system,
        generation_config: { thinking_level: profile.thinking },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: { type: 'string' },
              action: {
                type: 'object',
                properties: {
                  type: { type: 'string' },
                  params: {
                    type: 'object',
                    properties: {
                      durationMinutes: { type: 'integer' },
                      language: { type: 'string' },
                      mode: { type: 'string' },
                      sourceLanguage: { type: 'string' },
                      concept: { type: 'string' },
                      title: { type: 'string' },
                      prompt: { type: 'string' },
                      preset: { type: 'string' },
                      aspectRatio: { type: 'string' },
                      text: { type: 'string' },
                      voice: { type: 'string' },
                      atSeconds: { type: 'number' },
                      speed: { type: 'number' },
                      animation: { type: 'string' },
                      duration: { type: 'number' },
                      strength: { type: 'number' },
                      enabled: { type: 'boolean' },
                      panel: { type: 'string' },
                    },
                  },
                },
                required: ['type'],
              },
            },
            required: ['reply', 'action'],
          },
        },
        store: false,
      });

      const parsed = safeJsonParse<{ reply: string; action: { type: string; params?: Record<string, unknown> } } | null>(
        interaction.output_text,
        null,
      );

      if (!parsed) {
        res.json({
          modelName: profile.name,
          reply: interaction.output_text || 'I processed your request.',
          action: { type: 'none', params: {} },
        });
        return;
      }

      res.json({
        modelName: profile.name,
        reply: parsed.reply,
        action: parsed.action || { type: 'none', params: {} },
      });
    } catch (err) {
      const { status, message, needsPaidKey } = formatGeminiError(err);
      res.status(status).json({ error: message, needsPaidKey });
    }
  });

  // 3. Full Film Summarizer (9-25 min default 9 min) + Automatic Somali Narration Script
  app.post('/api/ai/summarize', upload.single('media'), async (req: Request, res: Response) => {
    try {
      const title = String(req.body?.title || '').trim();
      const notes = String(req.body?.notes || '').trim();
      const genre = String(req.body?.genre || 'Feature Film / Documentary').trim();
      const languageMode = String(req.body?.language || 'so'); // default Somali!
      const rawDurationMin = Number(req.body?.durationMinutes);
      const durationMinutes =
        Number.isFinite(rawDurationMin) && rawDurationMin >= 9 && rawDurationMin <= 25
          ? Math.round(rawDurationMin)
          : 9; // Default 9 minutes per spec
      const isSeries = req.body?.isSeries === 'true' || req.body?.isSeries === true;
      const autoScript = req.body?.autoScript !== 'false';
      const file = req.file;
      const keyframesRaw = req.body?.keyframes;

      if (!title && !notes && !file && !keyframesRaw) {
        res.status(400).json({ error: 'Upload a video or audio file, or provide a film title and plot notes.' });
        return;
      }

      // Step A: Speech recognition on actual uploaded media using gemini-3.5-transcribe
      let extractedTranscript = '';
      if (file) {
        try {
          let audioBuf: Buffer | null = null;
          let audioMime = file.mimetype || 'audio/mp3';
          if (file.mimetype.startsWith('audio/')) {
            audioBuf = file.buffer;
          } else if (file.mimetype.startsWith('video/') && hasFfmpeg) {
            audioBuf = await extractAudioFromMediaBuffer(file.buffer, file.originalname);
            audioMime = 'audio/mp3';
          }
          if (audioBuf && audioBuf.length > 0 && audioBuf.length <= 18 * 1024 * 1024) {
            const tr = await audioAi.interactions.create({
              model: 'gemini-3.5-transcribe',
              input: [
                { type: 'audio', data: audioBuf.toString('base64'), mime_type: audioMime },
                { type: 'text', text: 'Transcribe all spoken dialogue and narration accurately with chronological speaker changes when clear.' },
              ],
              store: false,
            });
            extractedTranscript = (tr.output_text || '').trim();
          }
        } catch {
          // Continue with visual keyframes / metadata if audio stream is absent or unsupported
        }
      }

      // Step B: Multimodal scene + transcript analysis
      const contentBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
      > = [];

      if (keyframesRaw) {
        const frames = safeJsonParse<string[]>(
          typeof keyframesRaw === 'string' ? keyframesRaw : JSON.stringify(keyframesRaw),
          [],
        );
        for (const dataUrl of frames.slice(0, 8)) {
          const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
          if (match) {
            contentBlocks.push({ type: 'image', mime_type: match[1], data: match[2] });
          }
        }
      }

      const targetWords = Math.round(durationMinutes * 115); // Comfortable ~115 WPM Somali narration pacing
      const prompt = `Analyze this ${isSeries ? 'TV series' : 'film / video'} thoroughly and produce:
1) A complete structured **summary** (primary language: ${
        languageMode === 'en' ? 'English with Somali fields included' : 'fluent, natural Standard Somali (Af-Soomaali) with English fields included'
      }), sized for a **${durationMinutes}-minute** narrated recap (~${targetWords} words total when read aloud across sections/script; write substantive, rich, chronological storytelling — NOT a short blurb).
2) ${autoScript ? 'A matching complete **narrationScript** in Somali with character names, narrator sections, identifiable dialogue, scene headings, chronological story progression, and timestamps.' : 'A concise narrationScript object.'}

Title: ${title || (file ? file.originalname.replace(/\.[^/.]+$/, '') : 'Uploaded Film')}
Genre: ${genre}
Target Summary Duration: ${durationMinutes} minutes
${file ? `Uploaded Media: ${file.originalname} (${file.mimetype}, ${(file.size / (1024 * 1024)).toFixed(2)} MB)` : ''}
${extractedTranscript ? `\nExtracted Speech Recognition Transcript:\n${extractedTranscript.slice(0, 12000)}` : ''}
${notes ? `\nUser Notes / Context:\n${notes}` : ''}
${isSeries ? 'Include 4-6 episode summaries.' : 'Leave episodes array empty unless clearly a TV series.'}`;

      contentBlocks.push({ type: 'text', text: prompt });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: contentBlocks,
        system_instruction:
          'You are a senior bilingual Somali/English film analyst and documentary script writer at ZAKI AI STUDIO. Use the provided video frames and speech transcript faithfully — do not invent unrelated plots. Return strictly valid JSON matching the schema.',
        generation_config: { thinking_level: 'medium' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  durationMinutes: { type: 'integer' },
                  taglineEn: { type: 'string' },
                  taglineSo: { type: 'string' },
                  shortSummaryEn: { type: 'string' },
                  shortSummarySo: { type: 'string' },
                  detailedSummaryEn: { type: 'string' },
                  detailedSummarySo: { type: 'string' },
                  storylineEn: { type: 'string' },
                  storylineSo: { type: 'string' },
                  characters: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        name: { type: 'string' },
                        role: { type: 'string' },
                        descriptionEn: { type: 'string' },
                        descriptionSo: { type: 'string' },
                      },
                      required: ['name', 'role', 'descriptionEn', 'descriptionSo'],
                    },
                  },
                  sections: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        titleEn: { type: 'string' },
                        titleSo: { type: 'string' },
                        timestampRange: { type: 'string' },
                        summaryEn: { type: 'string' },
                        summarySo: { type: 'string' },
                      },
                      required: ['titleEn', 'titleSo', 'timestampRange', 'summaryEn', 'summarySo'],
                    },
                  },
                  episodes: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        episodeNumber: { type: 'integer' },
                        titleEn: { type: 'string' },
                        titleSo: { type: 'string' },
                        summaryEn: { type: 'string' },
                        summarySo: { type: 'string' },
                      },
                      required: ['episodeNumber', 'titleEn', 'titleSo', 'summaryEn', 'summarySo'],
                    },
                  },
                },
                required: [
                  'title',
                  'shortSummaryEn',
                  'shortSummarySo',
                  'detailedSummaryEn',
                  'detailedSummarySo',
                  'storylineEn',
                  'storylineSo',
                  'characters',
                  'sections',
                  'episodes',
                ],
              },
              narrationScript: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  logline: { type: 'string' },
                  characters: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        name: { type: 'string' },
                        role: { type: 'string' },
                        description: { type: 'string' },
                      },
                      required: ['name', 'role', 'description'],
                    },
                  },
                  scenes: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        episodeNumber: { type: 'integer' },
                        sceneNumber: { type: 'integer' },
                        heading: { type: 'string' },
                        timestampRange: { type: 'string' },
                        durationSec: { type: 'integer' },
                        action: { type: 'string' },
                        lines: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              speaker: { type: 'string' },
                              direction: { type: 'string' },
                              text: { type: 'string' },
                            },
                            required: ['speaker', 'text'],
                          },
                        },
                      },
                      required: ['episodeNumber', 'sceneNumber', 'heading', 'durationSec', 'action', 'lines'],
                    },
                  },
                },
                required: ['title', 'logline', 'characters', 'scenes'],
              },
            },
            required: ['summary', 'narrationScript'],
          },
        },
        store: false,
      });

      const parsed = safeJsonParse<{ summary: Record<string, unknown>; narrationScript: Record<string, unknown> } | null>(
        interaction.output_text,
        null,
      );
      if (!parsed?.summary) {
        res.status(502).json({ error: 'Received an unexpected format from the AI model. Please try again.' });
        return;
      }

      res.json({
        summary: {
          ...parsed.summary,
          durationMinutes,
          transcriptExcerpt: extractedTranscript.slice(0, 1500),
        },
        script: parsed.narrationScript || null,
        hasTranscript: Boolean(extractedTranscript),
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 4. AI Film Translator (Any Language -> Somali subtitles + optional Somali voice-over)
  app.post('/api/ai/film-translate', upload.single('media'), async (req: Request, res: Response) => {
    try {
      const sourceLanguage = String(req.body?.sourceLanguage || 'auto');
      const outputMode = String(req.body?.outputMode || 'both'); // 'subtitles' | 'voiceover' | 'both'
      const voice = String(req.body?.voice || 'Charon');
      const rawText = String(req.body?.sourceText || '').trim();
      const durationSec = Math.max(5, Math.min(3600, Number(req.body?.durationSec) || 30));
      const file = req.file;

      let transcript = rawText;
      if (file) {
        let audioBuf: Buffer | null = null;
        let audioMime = file.mimetype || 'audio/mp3';
        if (file.mimetype.startsWith('audio/')) {
          audioBuf = file.buffer;
        } else if (file.mimetype.startsWith('video/') && hasFfmpeg) {
          audioBuf = await extractAudioFromMediaBuffer(file.buffer, file.originalname);
          audioMime = 'audio/mp3';
        }
        if (audioBuf && audioBuf.length > 0 && audioBuf.length <= 18 * 1024 * 1024) {
          const tr = await audioAi.interactions.create({
            model: 'gemini-3.5-transcribe',
            input: [
              { type: 'audio', data: audioBuf.toString('base64'), mime_type: audioMime },
              {
                type: 'text',
                text: `Transcribe all dialogue and narration faithfully in its original language (${sourceLanguage}).`,
              },
            ],
            store: false,
          });
          transcript = (tr.output_text || '').trim();
        }
      }

      if (!transcript) {
        res.status(400).json({ error: 'Upload a video/audio file with speech or paste dialogue text to translate.' });
        return;
      }

      const cueInteraction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Translate this ${sourceLanguage === 'auto' ? 'foreign-language' : sourceLanguage} film dialogue/narration into fluent, natural Standard Somali (Af-Soomaali), preserving the exact story meaning and emotional tone.
Split into synchronized subtitle cues spanning 0 to ${durationSec} seconds.
Transcript:\n${transcript}`,
        system_instruction: 'You are a Somali film dubbing and subtitle localization director. Return strictly valid JSON.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              detectedLanguage: { type: 'string' },
              somaliFullText: { type: 'string' },
              cues: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    start: { type: 'number' },
                    end: { type: 'number' },
                    text: { type: 'string' },
                  },
                  required: ['start', 'end', 'text'],
                },
              },
            },
            required: ['somaliFullText', 'cues'],
          },
        },
        store: false,
      });

      const parsed = safeJsonParse<{
        detectedLanguage?: string;
        somaliFullText: string;
        cues: Array<{ start: number; end: number; text: string }>;
      }>(cueInteraction.output_text, { somaliFullText: '', cues: [] });

      let voiceAudioBase64: string | null = null;
      let voiceMimeType = 'audio/wav';
      if ((outputMode === 'voiceover' || outputMode === 'both') && parsed.somaliFullText) {
        const validVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
        const chosenVoice = validVoices.includes(voice) ? voice : 'Charon';
        const ttsRes = await audioAi.interactions.create({
          model: 'gemini-3.8-flash-lite-tts',
          input: [
            {
              type: 'text',
              text: parsed.somaliFullText.slice(0, 1800),
              annotations: [
                {
                  type: 'speech_metadata',
                  style: 'Natural film dubbing narrator speaking fluent Standard Somali (Af-Soomaali) with accurate vowel length and clear pharyngeal consonants.',
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ language: 'so-SO', voice: chosenVoice }],
          },
          store: false,
        });
        if (ttsRes.output_audio?.data) {
          voiceAudioBase64 = ttsRes.output_audio.data;
          voiceMimeType = ttsRes.output_audio.mime_type || 'audio/wav';
        }
      }

      res.json({
        originalTranscript: transcript,
        detectedLanguage: parsed.detectedLanguage || sourceLanguage,
        somaliFullText: parsed.somaliFullText,
        cues: parsed.cues || [],
        voiceAudioBase64,
        voiceMimeType,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 5. AI Script Writer
  app.post('/api/ai/script', async (req: Request, res: Response) => {
    try {
      const {
        mode = 'screenplay',
        title = 'Untitled Script',
        concept = '',
        language = 'so',
        tone = 'Cinematic Drama',
        episodeCount = 1,
        characters = [],
        sourceSummary = null,
      } = req.body || {};

      if (!concept && !sourceSummary) {
        res.status(400).json({ error: 'Provide a story concept or a film summary to convert.' });
        return;
      }

      const charText =
        Array.isArray(characters) && characters.length > 0
          ? characters
              .map((c: { name?: string; role?: string; description?: string }) => `- ${c.name} (${c.role || 'Character'}): ${c.description || ''}`)
              .join('\n')
          : 'Create compelling characters appropriate for the story.';

      const summaryText = sourceSummary ? JSON.stringify(sourceSummary, null, 2) : '';

      const prompt = `Mode: ${mode}
Title: ${title}
Tone / Style: ${tone}
Output Language: ${language === 'so' ? 'Somali (Af-Soomaali)' : language === 'both' ? 'Bilingual (Somali and English)' : 'English'}
Target Episodes: ${Math.max(1, Math.min(6, Number(episodeCount) || 1))}
Characters:\n${charText}
${mode === 'from-summary' ? `Convert this film summary into a vivid, chronological, timed narration script:\n${summaryText}` : `Story concept:\n${concept}`}

Produce scenes with headings (INT./EXT.), timestamps, action lines, character dialogue (or NARRATOR lines), and durationSec.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: 'You are an award-winning screenwriter fluent in Somali and English. Return strictly valid JSON.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              logline: { type: 'string' },
              characters: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    role: { type: 'string' },
                    description: { type: 'string' },
                  },
                  required: ['name', 'role', 'description'],
                },
              },
              scenes: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    episodeNumber: { type: 'integer' },
                    sceneNumber: { type: 'integer' },
                    heading: { type: 'string' },
                    timestampRange: { type: 'string' },
                    durationSec: { type: 'integer' },
                    action: { type: 'string' },
                    lines: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          speaker: { type: 'string' },
                          direction: { type: 'string' },
                          text: { type: 'string' },
                        },
                        required: ['speaker', 'text'],
                      },
                    },
                  },
                  required: ['episodeNumber', 'sceneNumber', 'heading', 'durationSec', 'action', 'lines'],
                },
              },
            },
            required: ['title', 'logline', 'characters', 'scenes'],
          },
        },
        store: false,
      });

      const script = safeJsonParse<Record<string, unknown> | null>(interaction.output_text, null);
      if (!script) {
        res.status(502).json({ error: 'Could not parse generated script. Please try again.' });
        return;
      }

      res.json({ script });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 6. AI Auto-Edit
  app.post('/api/ai/auto-edit', async (req: Request, res: Response) => {
    try {
      const { style = 'cinematic', targetDurationSec = 24, clips = [] } = req.body || {};
      if (!Array.isArray(clips) || clips.length === 0) {
        res.status(400).json({ error: 'Add at least one clip to the timeline before running Auto-Edit.' });
        return;
      }

      const clipSummary = clips
        .map((c: { id: string; name: string; duration: number; type: string }, idx: number) => `${idx + 1}. id="${c.id}" name="${c.name}" duration=${c.duration}s type=${c.type}`)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `You are an automated film editor. Style: "${style}". Target duration: ${targetDurationSec}s.
Clips:\n${clipSummary}
Return clip trims, speed, transition, and colorGrade from ['natural', 'teal_amber', 'noir', 'warm_film', 'vivid', 'bleach'].`,
        system_instruction: 'Return strictly valid JSON describing the automated edit plan.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              colorGrade: { type: 'string' },
              edits: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    clipId: { type: 'string' },
                    trimStart: { type: 'number' },
                    trimEnd: { type: 'number' },
                    speed: { type: 'number' },
                    transition: { type: 'string' },
                    rationale: { type: 'string' },
                  },
                  required: ['clipId', 'trimStart', 'trimEnd', 'speed', 'transition', 'rationale'],
                },
              },
            },
            required: ['summary', 'colorGrade', 'edits'],
          },
        },
        store: false,
      });

      const plan = safeJsonParse<Record<string, unknown> | null>(interaction.output_text, null);
      res.json({ plan });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 7. AI Subtitle Generation
  app.post('/api/ai/subtitles', upload.single('audio'), async (req: Request, res: Response) => {
    try {
      const language = String(req.body?.language || 'so');
      const sourceText = String(req.body?.sourceText || '').trim();
      const durationSec = Math.max(4, Math.min(3600, Number(req.body?.durationSec) || 24));
      const file = req.file;

      let transcript = sourceText;
      if (file) {
        let audioBuf: Buffer | null = file.mimetype.startsWith('audio/') ? file.buffer : null;
        let audioMime = file.mimetype || 'audio/mp3';
        if (!audioBuf && file.mimetype.startsWith('video/') && hasFfmpeg) {
          audioBuf = await extractAudioFromMediaBuffer(file.buffer, file.originalname);
          audioMime = 'audio/mp3';
        }
        if (audioBuf) {
          const transcribeInteraction = await audioAi.interactions.create({
            model: 'gemini-3.5-transcribe',
            input: [
              { type: 'audio', data: audioBuf.toString('base64'), mime_type: audioMime },
              { type: 'text', text: 'Transcribe this audio accurately with clear sentence breaks.' },
            ],
            store: false,
          });
          transcript = (transcribeInteraction.output_text || '').trim();
        }
      }

      if (!transcript) {
        res.status(400).json({ error: 'Upload an audio/video file or paste narration text to generate subtitles.' });
        return;
      }

      const cueInteraction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Split into readable broadcast subtitles spanning 0 to ${durationSec} seconds.
Target language: ${language === 'so' ? 'Somali (Af-Soomaali)' : 'English'}.
Transcript:\n${transcript}`,
        system_instruction: 'Return strictly valid JSON with chronological non-overlapping cues.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              cues: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    start: { type: 'number' },
                    end: { type: 'number' },
                    text: { type: 'string' },
                  },
                  required: ['start', 'end', 'text'],
                },
              },
            },
            required: ['cues'],
          },
        },
        store: false,
      });

      const parsed = safeJsonParse<{ cues: Array<{ start: number; end: number; text: string }> }>(
        cueInteraction.output_text,
        { cues: [] },
      );
      res.json({ transcript, cues: parsed.cues || [] });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 8. Subtitle Translation
  app.post('/api/ai/translate', async (req: Request, res: Response) => {
    try {
      const { cues = [], targetLanguage = 'so' } = req.body || {};
      if (!Array.isArray(cues) || cues.length === 0) {
        res.status(400).json({ error: 'No subtitle cues to translate.' });
        return;
      }

      const langMap: Record<string, string> = {
        so: 'Somali (natural, idiomatic Af-Soomaali)',
        en: 'English',
        ar: 'Arabic',
        sw: 'Swahili',
        fr: 'French',
        es: 'Spanish',
      };
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Translate every subtitle cue text below into ${langMap[targetLanguage] || 'Somali'}. Keep id, start, and end EXACTLY identical.\n${JSON.stringify(cues)}`,
        system_instruction: 'Return strictly valid JSON preserving exact IDs and timestamps.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              cues: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    start: { type: 'number' },
                    end: { type: 'number' },
                    text: { type: 'string' },
                  },
                  required: ['id', 'start', 'end', 'text'],
                },
              },
            },
            required: ['cues'],
          },
        },
        store: false,
      });

      const parsed = safeJsonParse<{ cues: Array<{ id: string; start: number; end: number; text: string }> }>(
        interaction.output_text,
        { cues: [] },
      );
      res.json({ cues: parsed.cues || [] });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 9. Quick Narration Translation
  app.post('/api/ai/translate-text', async (req: Request, res: Response) => {
    try {
      const text = String(req.body?.text || '').trim();
      const targetLanguage = req.body?.targetLanguage === 'en' ? 'English' : 'fluent Standard Somali (Af-Soomaali)';
      if (!text) {
        res.status(400).json({ error: 'Enter text to translate.' });
        return;
      }
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Translate into ${targetLanguage}. Preserve speaker labels if present. Return ONLY the translated text.\n\n${text}`,
        system_instruction: 'Return only natural, speakable translation text.',
        store: false,
      });
      res.json({ translatedText: (interaction.output_text || '').trim() });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 10. Somali & English AI Voice Generation (TTS)
  app.post('/api/ai/tts', async (req: Request, res: Response) => {
    try {
      const {
        text = '',
        voice = 'Charon',
        style = 'Warm, measured documentary film narrator',
        language = 'so',
        dialogueMode = false,
        secondVoice = 'Kore',
        dialect = 'Standard Somali (Maxaa Tiri)',
      } = req.body || {};

      const cleanText = String(text).trim();
      if (!cleanText) {
        res.status(400).json({ error: 'Enter narration or dialogue text to synthesize.' });
        return;
      }

      const validVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
      const chosenVoice = validVoices.includes(voice) ? voice : 'Charon';
      const chosenSecond = validVoices.includes(secondVoice) ? secondVoice : 'Kore';
      const isSomali = language === 'so';
      const langCode = isSomali ? 'so-SO' : 'en-US';
      const somaliGuidance = isSomali
        ? `${style}. Speak fluent, natural ${dialect} (Af-Soomaali) with accurate long and short vowels, crisp pharyngeal consonants (c and x), rolled r, and authentic Horn of Africa storytelling cadence.`
        : style;

      if (dialogueMode && cleanText.includes(':')) {
        const lines = cleanText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 12);

        const speakerNames: string[] = [];
        const inputBlocks = lines.map((line) => {
          const idx = line.indexOf(':');
          const speaker = idx > 0 && idx < 24 ? line.slice(0, idx).trim() : 'Narrator';
          if (!speakerNames.includes(speaker)) speakerNames.push(speaker);
          return {
            type: 'text' as const,
            text: line,
            annotations: [{ type: 'speech_metadata' as const, speaker, style: somaliGuidance }],
          };
        });

        const interaction = await audioAi.interactions.create({
          model: 'gemini-3.8-flash-tts',
          input: inputBlocks,
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: {
              speakers: speakerNames.slice(0, 2).map((speaker, i) => ({
                speaker,
                voice: i === 0 ? chosenVoice : chosenSecond,
              })),
            },
          },
          store: false,
        });

        const audio = interaction.output_audio;
        if (!audio?.data) {
          res.status(502).json({ error: 'No audio data returned by the TTS model.' });
          return;
        }
        res.json({ audioBase64: audio.data, mimeType: audio.mime_type || 'audio/wav' });
        return;
      }

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: cleanText,
            annotations: [{ type: 'speech_metadata', style: somaliGuidance }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: langCode, voice: chosenVoice }],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'No audio data returned by the TTS model.' });
        return;
      }
      res.json({ audioBase64: audio.data, mimeType: audio.mime_type || 'audio/wav' });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 11. AI Design Assistant (Generate & Edit logos, posters, thumbnails, banners, intros)
  app.post('/api/ai/design', upload.single('sourceImage'), async (req: Request, res: Response) => {
    try {
      const prompt = String(req.body?.prompt || '').trim();
      const preset = String(req.body?.preset || 'poster');
      const aspectRatio = String(req.body?.aspectRatio || '16:9');
      const validRatios = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
      const ratio = validRatios.includes(aspectRatio) ? aspectRatio : '16:9';
      const file = req.file;

      if (!prompt) {
        res.status(400).json({ error: 'Describe the design, poster, logo, or edit you want to create.' });
        return;
      }

      const presetEnhancers: Record<string, string> = {
        logo: 'Clean vector-style professional brand logo mark, centered on a solid studio background, crisp typography and balanced negative space.',
        poster: 'Cinematic theatrical film poster composition, dramatic lighting, high dynamic range, bold editorial visual hierarchy.',
        thumbnail: 'High-impact YouTube thumbnail composition, crisp focal subject, dramatic contrast, clear uncluttered layout.',
        banner: 'Wide professional studio channel banner with balanced typography safe zone and cinematic depth.',
        intro: 'Clean widescreen motion-picture title card background with moody studio lighting and refined editorial minimalism.',
        edit: 'Edit the provided image faithfully according to the instructions while preserving lighting and realism.',
        image: 'High-resolution editorial photograph or graphic design, balanced lighting and sharp detail.',
      };

      const fullPrompt = `${prompt}\n\nDesign direction: ${presetEnhancers[preset] || presetEnhancers.image}`;

      const inputBlocks: Array<
        { type: 'text'; text: string } | { type: 'image'; mime_type: string; data: string }
      > = [];

      if (file && file.mimetype.startsWith('image/')) {
        inputBlocks.push({
          type: 'image',
          mime_type: file.mimetype,
          data: file.buffer.toString('base64'),
        });
      }
      inputBlocks.push({ type: 'text', text: fullPrompt });

      const interaction = await ai.interactions.create({
        model: 'gemini-3.1-flash-lite-image',
        input: inputBlocks,
        response_format: {
          type: 'image',
          aspect_ratio: ratio as '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '4:5' | '5:4' | '9:16' | '16:9' | '21:9',
        },
        store: false,
      });

      const img = interaction.output_image;
      if (!img?.data) {
        res.status(502).json({ error: 'The image model did not return an image. Please refine your prompt and try again.' });
        return;
      }
      res.json({
        imageBase64: img.data,
        mimeType: img.mime_type || 'image/png',
        aspectRatio: ratio,
        preset,
      });
    } catch (err) {
      const { status, message, needsPaidKey } = formatGeminiError(err);
      res.status(status).json({ error: message, needsPaidKey });
    }
  });

  // 12. Real Audio WAV -> MP3 Export (ffmpeg libmp3lame 192k)
  app.post('/api/export/mp3', upload.single('audio'), async (req: Request, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No audio file uploaded for MP3 conversion.' });
      return;
    }
    if (!hasFfmpeg) {
      res.status(501).json({ error: 'ffmpeg is not available on this server. Use WAV export instead.' });
      return;
    }
    const id = crypto.randomBytes(8).toString('hex');
    const inPath = path.join(os.tmpdir(), `zaki_in_${id}.wav`);
    const outPath = path.join(os.tmpdir(), `zaki_out_${id}.mp3`);
    try {
      fs.writeFileSync(inPath, file.buffer);
      await runFfmpeg(['-y', '-i', inPath, '-codec:a', 'libmp3lame', '-b:a', '192k', outPath]);
      const mp3Buffer = fs.readFileSync(outPath);
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Disposition', 'attachment; filename="zaki_mix.mp3"');
      res.send(mp3Buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'MP3 conversion failed.' });
    } finally {
      try {
        if (fs.existsSync(inPath)) fs.unlinkSync(inPath);
        if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
      } catch {
        // ignore
      }
    }
  });

  // 13. Real Video Export (WebM + optional WAV audio -> MP4 or MOV via ffmpeg)
  app.post(
    '/api/export/video',
    upload.fields([
      { name: 'video', maxCount: 1 },
      { name: 'audio', maxCount: 1 },
    ]),
    async (req: Request, res: Response) => {
      const files = req.files as { video?: Express.Multer.File[]; audio?: Express.Multer.File[] } | undefined;
      const videoFile = files?.video?.[0];
      const audioFile = files?.audio?.[0];
      const format = String(req.body?.format || 'mp4').toLowerCase() === 'mov' ? 'mov' : 'mp4';
      const resolution = String(req.body?.resolution || '1080p');
      const fps = Number(req.body?.fps) === 60 ? 60 : 30;

      if (!videoFile) {
        res.status(400).json({ error: 'No rendered video stream uploaded.' });
        return;
      }
      if (!hasFfmpeg) {
        res.status(501).json({ error: 'ffmpeg is not available on this server. Export as WebM instead.' });
        return;
      }

      const id = crypto.randomBytes(8).toString('hex');
      const inVid = path.join(os.tmpdir(), `zaki_v_in_${id}.webm`);
      const inAud = audioFile ? path.join(os.tmpdir(), `zaki_a_in_${id}.wav`) : null;
      const outVid = path.join(os.tmpdir(), `zaki_v_out_${id}.${format}`);

      const scaleFilter =
        resolution === '4k'
          ? 'scale=3840:2160:force_original_aspect_ratio=decrease,pad=3840:2160:(ow-iw)/2:(oh-ih)/2'
          : resolution === '1080p'
            ? 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2'
            : 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2';

      try {
        fs.writeFileSync(inVid, videoFile.buffer);
        const args = ['-y', '-i', inVid];
        if (inAud && audioFile) {
          fs.writeFileSync(inAud, audioFile.buffer);
          args.push('-i', inAud, '-shortest');
        }
        args.push(
          '-vf',
          scaleFilter,
          '-r',
          String(fps),
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-pix_fmt',
          'yuv420p',
          ...(inAud ? ['-c:a', 'aac', '-b:a', '192k'] : ['-an']),
          '-movflags',
          '+faststart',
          outVid,
        );
        await runFfmpeg(args);
        const outBuf = fs.readFileSync(outVid);
        res.setHeader('Content-Type', format === 'mov' ? 'video/quicktime' : 'video/mp4');
        res.setHeader('Content-Disposition', `attachment; filename="zaki_export.${format}"`);
        res.send(outBuf);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Video transcoding failed.' });
      } finally {
        try {
          if (fs.existsSync(inVid)) fs.unlinkSync(inVid);
          if (inAud && fs.existsSync(inAud)) fs.unlinkSync(inAud);
          if (fs.existsSync(outVid)) fs.unlinkSync(outVid);
        } catch {
          // ignore
        }
      }
    },
  );

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ZAKI AI STUDIO server running on http://localhost:${PORT} (ffmpeg=${hasFfmpeg})`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
