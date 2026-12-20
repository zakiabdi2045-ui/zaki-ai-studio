export type StudioTab =
  | 'video'
  | 'audio'
  | 'summarizer'
  | 'script'
  | 'subtitles'
  | 'voice'
  | 'media'
  | 'export';

export type LeftPanelTab =
  | 'media'
  | 'summarizer'
  | 'script'
  | 'translator'
  | 'audio'
  | 'design'
  | 'subtitles'
  | 'voice'
  | 'projects';

export type ZakiModelId =
  | 'zaki-4.3'
  | 'zaki-5.4'
  | 'zaki-pro'
  | 'zaki-script'
  | 'zaki-design'
  | 'zaki-voice'
  | 'zaki-translate'
  | 'zaki-studio';

export interface ZakiModelOption {
  id: ZakiModelId;
  name: string;
  role: string;
}

export const ZAKI_MODELS: ZakiModelOption[] = [
  { id: 'zaki-studio', name: 'ZAKI AI STUDIO', role: 'Complete Production Assistant' },
  { id: 'zaki-4.3', name: 'ZAKI AI 4.3', role: 'General Assistant' },
  { id: 'zaki-5.4', name: 'ZAKI AI 5.4', role: 'Advanced Reasoning' },
  { id: 'zaki-pro', name: 'ZAKI AI PRO', role: 'Video Editing' },
  { id: 'zaki-script', name: 'ZAKI AI SCRIPT', role: 'Script Writing' },
  { id: 'zaki-design', name: 'ZAKI AI DESIGN', role: 'Graphic Design' },
  { id: 'zaki-voice', name: 'ZAKI AI VOICE', role: 'Voice Generation' },
  { id: 'zaki-translate', name: 'ZAKI AI TRANSLATE', role: 'Translation' },
];

export type ColorGradePreset =
  | 'natural'
  | 'teal_amber'
  | 'noir'
  | 'warm_film'
  | 'vivid'
  | 'bleach';

export type TransitionType = 'cut' | 'fade' | 'dissolve' | 'wipe';

export type TextAnimation = 'none' | 'fade' | 'slide_up' | 'pop' | 'typewriter';

export type AspectRatioMode = '16:9' | '9:16' | '1:1' | '2.39:1';

export type RelightPresetId =
  | 'none'
  | 'neon_bicolor'
  | 'yellow_bicolor'
  | 'teal_backlight'
  | 'blue_spotlight'
  | 'green_sunlight'
  | 'red_pink_stroke'
  | 'mystic_purple';

export interface TextOverlay {
  id: string;
  text: string;
  start: number;
  duration: number;
  animation: TextAnimation;
  color: string;
  fontSize: number; // relative px baseline at 720p height
  yPercent: number; // 10 - 90
}

export interface GeneratedDesign {
  id: string;
  prompt: string;
  preset: 'logo' | 'poster' | 'thumbnail' | 'banner' | 'intro' | 'edit' | 'image';
  aspectRatio: string;
  mimeType: string;
  src: string;
  blobKey?: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  modelName?: string;
  actionExecuted?: string;
  attachmentName?: string;
  audioUrl?: string;
  imageUrl?: string;
  createdAt: string;
}

export interface ChatSession {
  id: string;
  title: string;
  modelId: ZakiModelId;
  messages: ChatMessage[];
  updatedAt: string;
}

export interface AiActionCommand {
  type: string;
  params?: Record<string, unknown>;
}

export interface ColorAdjustments {
  brightness: number; // 50 - 150
  contrast: number;   // 50 - 150
  saturation: number; // 0 - 200
  temperature: number; // -50 - 50
  vignette: number;   // 0 - 100
  bgRemovalStrength: number; // 0 - 100 (chroma / subject isolation)
  bgRemovalColor: string; // hex key color
}

export interface TimelineClip {
  id: string;
  assetId: string;
  name: string;
  mediaType: 'video' | 'image';
  src: string;
  start: number;       // position on timeline (sec)
  duration: number;    // visible duration on timeline (sec)
  trimStart: number;   // in-point inside source (sec)
  sourceDuration: number;
  speed: number;       // 0.25 - 4
  cropScale: number;   // 1.0 - 2.5
  cropOffsetX: number; // -50 - 50
  cropOffsetY: number; // -50 - 50
  transition: TransitionType;
  opacity: number;     // 0 - 100
  grade: ColorGradePreset;
  stabilize?: boolean;
  caption?: string;
}

export type AudioTrackKind = 'dialogue' | 'voiceover' | 'music' | 'sfx';

export interface AudioClip {
  id: string;
  trackId: string;
  assetId?: string;
  name: string;
  src?: string;        // blob URL or data URL
  blobKey?: string;    // IndexedDB key for persistence
  start: number;       // timeline start (sec)
  duration: number;    // duration (sec)
  trimStart: number;   // offset inside source (sec)
  sourceDuration: number;
  volume: number;      // 0 - 1.5
  fadeIn: number;      // sec
  fadeOut: number;     // sec
  peaks: number[];     // normalized waveform bars 0..1
  synthPreset?: 'ambient' | 'pulse' | 'warm_pad';
}

export interface AudioTrack {
  id: string;
  name: string;
  kind: AudioTrackKind;
  volume: number;      // 0 - 1.5
  muted: boolean;
  solo: boolean;
  noiseReduction: boolean;
  voiceEnhance: boolean;
  pan: number;         // -1..1
}

export interface SubtitleCue {
  id: string;
  start: number;
  end: number;
  text: string;
  language?: 'en' | 'so' | string;
}

export interface FilmCharacter {
  name: string;
  role: string;
  descriptionEn: string;
  descriptionSo: string;
}

export interface FilmSection {
  titleEn: string;
  titleSo: string;
  timestampRange: string;
  summaryEn: string;
  summarySo: string;
}

export interface EpisodeSummary {
  episodeNumber: number;
  titleEn: string;
  titleSo: string;
  summaryEn: string;
  summarySo: string;
}

export interface FilmSummary {
  title: string;
  durationMinutes?: number;
  transcriptExcerpt?: string;
  taglineEn?: string;
  taglineSo?: string;
  shortSummaryEn: string;
  shortSummarySo: string;
  detailedSummaryEn: string;
  detailedSummarySo: string;
  storylineEn: string;
  storylineSo: string;
  characters: FilmCharacter[];
  sections: FilmSection[];
  episodes: EpisodeSummary[];
  updatedAt: string;
}

export interface ScriptCharacter {
  name: string;
  role: string;
  description: string;
}

export interface ScriptLine {
  speaker: string;
  direction?: string;
  text: string;
}

export interface ScriptScene {
  episodeNumber: number;
  sceneNumber: number;
  heading: string;
  timestampRange?: string;
  durationSec: number;
  action: string;
  lines: ScriptLine[];
}

export interface ScriptData {
  title: string;
  logline: string;
  language: 'en' | 'so' | 'both';
  characters: ScriptCharacter[];
  scenes: ScriptScene[];
  updatedAt: string;
}

export interface MediaAsset {
  id: string;
  name: string;
  type: 'video' | 'image' | 'audio' | 'music';
  sizeBytes: number;
  duration: number;
  mimeType: string;
  src: string;         // object URL, static path, or data URL
  blobKey?: string;    // IndexedDB key if user uploaded
  thumbnail?: string;
  createdAt: string;
}

export interface ExportHistoryItem {
  id: string;
  filename: string;
  kind: 'video' | 'audio' | 'script' | 'subtitles' | 'design';
  spec: string;
  sizeBytes: number;
  createdAt: string;
  downloadUrl?: string;
}

export interface StudioProject {
  id: string;
  name: string;
  updatedAt: string;
  aspectRatio: AspectRatioMode;
  fps: 30 | 60;
  colorGrade: ColorGradePreset;
  colorAdjustments: ColorAdjustments;
  relightPreset?: RelightPresetId;
  relightIntensity?: number;
  showSubtitles: boolean;
  videoClips: TimelineClip[];
  textOverlays: TextOverlay[];
  audioTracks: AudioTrack[];
  audioClips: AudioClip[];
  subtitles: SubtitleCue[];
  summary: FilmSummary | null;
  script: ScriptData | null;
  mediaLibrary: MediaAsset[];
  generatedDesigns: GeneratedDesign[];
}

