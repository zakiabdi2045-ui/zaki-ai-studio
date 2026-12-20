import {
  AudioClip,
  ColorAdjustments,
  ColorGradePreset,
  ScriptData,
  SubtitleCue,
  TextOverlay,
  TimelineClip,
} from '../types/studio';

export const COLOR_GRADE_LABELS: Record<ColorGradePreset, string> = {
  natural: 'Natural Rec.709',
  teal_amber: 'Cinema Teal / Amber',
  noir: 'Monochrome Noir',
  warm_film: 'Warm Kodak 35mm',
  vivid: 'Vivid Commercial',
  bleach: 'Bleach Bypass',
};

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

export function formatTimecode(seconds: number, fps = 30): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalFrames = Math.floor(safe * fps);
  const f = totalFrames % fps;
  const totalSec = Math.floor(safe);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}:${pad(f)}`;
}

export function formatShortTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const ms = Math.round((safe % 1) * 1000);
  const totalSec = Math.floor(safe) + (ms === 1000 ? 1 : 0);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms === 1000 ? 0 : ms, 3)}`;
}

export function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(',', '.');
}

export function parseTimestamp(ts: string): number {
  const cleaned = ts.trim().replace(',', '.');
  const parts = cleaned.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

export function exportToSrt(cues: SubtitleCue[]): string {
  const sorted = [...cues].sort((a, b) => a.start - b.start);
  return sorted
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.text.trim()}`,
    )
    .join('\n\n');
}

export function exportToVtt(cues: SubtitleCue[]): string {
  const sorted = [...cues].sort((a, b) => a.start - b.start);
  const body = sorted
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatVttTime(cue.start)} --> ${formatVttTime(cue.end)}\n${cue.text.trim()}`,
    )
    .join('\n\n');
  return `WEBVTT\n\n${body}`;
}

export function parseSrtOrVtt(raw: string): SubtitleCue[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/^WEBVTT.*?\n+/, '').trim();
  if (!normalized) return [];
  const blocks = normalized.split(/\n\s*\n/);
  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx === -1) continue;
    const [rawStart, rawEnd] = lines[arrowIdx].split('-->').map((p) => p.trim().split(' ')[0]);
    const text = lines.slice(arrowIdx + 1).join('\n').trim();
    if (!text) continue;
    const start = parseTimestamp(rawStart);
    const end = Math.max(start + 0.4, parseTimestamp(rawEnd));
    cues.push({ id: uid('cue'), start, end, text });
  }
  return cues;
}

export function reflowVideoTimeline(clips: TimelineClip[]): TimelineClip[] {
  let cursor = 0;
  return clips.map((clip) => {
    const next = { ...clip, start: Number(cursor.toFixed(2)) };
    cursor += Math.max(0.5, clip.duration);
    return next;
  });
}

export function splitVideoClipAt(
  clips: TimelineClip[],
  clipId: string,
  atTime: number,
): TimelineClip[] {
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx === -1) return clips;
  const clip = clips[idx];
  const localOffset = atTime - clip.start;
  if (localOffset <= 0.4 || localOffset >= clip.duration - 0.4) {
    return clips;
  }
  const first: TimelineClip = {
    ...clip,
    duration: Number(localOffset.toFixed(2)),
    name: clip.name.endsWith(' (A)') ? clip.name : `${clip.name} (A)`,
  };
  const second: TimelineClip = {
    ...clip,
    id: uid('vclip'),
    start: Number((clip.start + localOffset).toFixed(2)),
    duration: Number((clip.duration - localOffset).toFixed(2)),
    trimStart: Number((clip.trimStart + localOffset * clip.speed).toFixed(2)),
    name: `${clip.name.replace(/ \(A\)$/, '')} (B)`,
  };
  const next = [...clips];
  next.splice(idx, 1, first, second);
  return reflowVideoTimeline(next);
}

export function mergeAdjacentClips(clips: TimelineClip[], clipId: string): TimelineClip[] {
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx === -1 || idx === clips.length - 1) return clips;
  const curr = clips[idx];
  const nextClip = clips[idx + 1];
  const merged: TimelineClip = {
    ...curr,
    duration: Number((curr.duration + nextClip.duration).toFixed(2)),
    name: curr.name.replace(/ \([AB]\)$/, ''),
  };
  const next = [...clips];
  next.splice(idx, 2, merged);
  return reflowVideoTimeline(next);
}

export function splitAudioClipAt(
  clips: AudioClip[],
  clipId: string,
  atTime: number,
): AudioClip[] {
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx === -1) return clips;
  const clip = clips[idx];
  const offset = atTime - clip.start;
  if (offset <= 0.3 || offset >= clip.duration - 0.3) return clips;

  const ratio = offset / clip.duration;
  const splitPeakIdx = Math.max(1, Math.min(clip.peaks.length - 1, Math.floor(clip.peaks.length * ratio)));
  const first: AudioClip = {
    ...clip,
    duration: Number(offset.toFixed(2)),
    fadeOut: Math.min(clip.fadeOut, 0.2),
    peaks: clip.peaks.slice(0, splitPeakIdx),
  };
  const second: AudioClip = {
    ...clip,
    id: uid('aclip'),
    start: Number((clip.start + offset).toFixed(2)),
    duration: Number((clip.duration - offset).toFixed(2)),
    trimStart: Number((clip.trimStart + offset).toFixed(2)),
    fadeIn: Math.min(clip.fadeIn, 0.2),
    name: `${clip.name} (2)`,
    peaks: clip.peaks.slice(splitPeakIdx),
  };
  const next = [...clips];
  next.splice(idx, 1, first, second);
  return next;
}

export function getTimelineDuration(
  videoClips: TimelineClip[],
  audioClips: AudioClip[],
): number {
  const vEnd = videoClips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  const aEnd = audioClips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  return Math.max(4, Number(Math.max(vEnd, aEnd).toFixed(2)));
}

export function getActiveVideoClipAt(
  clips: TimelineClip[],
  time: number,
): { clip: TimelineClip | null; prevClip: TimelineClip | null; transitionProgress: number } {
  if (clips.length === 0) return { clip: null, prevClip: null, transitionProgress: 1 };
  const idx = clips.findIndex((c) => time >= c.start && time < c.start + c.duration);
  if (idx === -1) {
    const last = clips[clips.length - 1];
    return { clip: last, prevClip: null, transitionProgress: 1 };
  }
  const clip = clips[idx];
  const prevClip = idx > 0 ? clips[idx - 1] : null;
  const elapsed = time - clip.start;
  const transDur = prevClip && clip.transition !== 'cut' ? 0.65 : 0;
  const transitionProgress =
    transDur > 0 && elapsed < transDur ? clamp(elapsed / transDur, 0, 1) : 1;
  return { clip, prevClip, transitionProgress };
}

export function getActiveSubtitleAt(cues: SubtitleCue[], time: number): SubtitleCue | null {
  return cues.find((c) => time >= c.start && time <= c.end) ?? null;
}

export function getActiveTextOverlaysAt(overlays: TextOverlay[], time: number): Array<TextOverlay & { progress: number }> {
  return overlays
    .filter((o) => time >= o.start && time <= o.start + Math.max(0.5, o.duration))
    .map((o) => ({
      ...o,
      progress: clamp((time - o.start) / Math.max(0.5, o.duration), 0, 1),
    }));
}

export function reorderVideoClips(
  clips: TimelineClip[],
  fromId: string,
  toId: string,
): TimelineClip[] {
  if (fromId === toId) return clips;
  const fromIdx = clips.findIndex((c) => c.id === fromId);
  const toIdx = clips.findIndex((c) => c.id === toId);
  if (fromIdx === -1 || toIdx === -1) return clips;
  const next = [...clips];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return reflowVideoTimeline(next);
}

export function clampSummaryDuration(minutes: number | undefined | null): number {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return 9;
  return Math.round(clamp(minutes, 9, 25));
}

export function buildSubtitleCuesFromScript(
  script: ScriptData,
  targetDurationSec?: number,
): SubtitleCue[] {
  const rawLines = script.scenes.flatMap((s) =>
    s.lines.map((l) => ({
      text: l.text.trim(),
      weight: Math.max(2, l.text.trim().split(/\s+/).length),
    })),
  ).filter((l) => l.text.length > 0);
  if (rawLines.length === 0) return [];

  const totalWeight = rawLines.reduce((acc, l) => acc + l.weight, 0);
  const totalDur = Math.max(
    rawLines.length * 2.5,
    targetDurationSec && targetDurationSec > 0
      ? targetDurationSec
      : script.scenes.reduce((acc, s) => acc + Math.max(4, s.durationSec || 6), 0),
  );

  let cursor = 0;
  return rawLines.map((l, idx) => {
    const share = (l.weight / totalWeight) * totalDur;
    const dur = Math.max(1.6, Number(share.toFixed(2)));
    const start = Number(cursor.toFixed(2));
    const end = Number((cursor + dur - 0.1).toFixed(2));
    cursor += dur;
    return {
      id: `scue_${idx + 1}`,
      start,
      end: Math.max(start + 1.0, end),
      text: l.text.length > 110 ? `${l.text.slice(0, 107)}…` : l.text,
      language: script.language === 'en' ? 'en' : 'so',
    };
  });
}

export interface UndoRedoStack<T> {
  past: T[];
  present: T;
  future: T[];
}

export function pushHistory<T>(stack: UndoRedoStack<T>, next: T, limit = 30): UndoRedoStack<T> {
  const past = [...stack.past, stack.present].slice(-limit);
  return { past, present: next, future: [] };
}

export function undoState<T>(stack: UndoRedoStack<T>): UndoRedoStack<T> {
  if (stack.past.length === 0) return stack;
  const previous = stack.past[stack.past.length - 1];
  const past = stack.past.slice(0, -1);
  return {
    past,
    present: previous,
    future: [stack.present, ...stack.future].slice(0, 30),
  };
}

export function redoState<T>(stack: UndoRedoStack<T>): UndoRedoStack<T> {
  if (stack.future.length === 0) return stack;
  const next = stack.future[0];
  const future = stack.future.slice(1);
  return {
    past: [...stack.past, stack.present].slice(-30),
    present: next,
    future,
  };
}

export function getColorGradeFilterCss(
  preset: ColorGradePreset,
  adj: ColorAdjustments,
): string {
  const basePresets: Record<ColorGradePreset, string> = {
    natural: '',
    teal_amber: 'contrast(1.08) saturate(1.12) sepia(0.14) hue-rotate(-8deg)',
    noir: 'grayscale(1) contrast(1.22) brightness(0.96)',
    warm_film: 'sepia(0.24) contrast(1.04) saturate(1.08) brightness(1.02)',
    vivid: 'saturate(1.38) contrast(1.12) brightness(1.03)',
    bleach: 'saturate(0.55) contrast(1.28) brightness(0.98)',
  };
  const tempSepia = adj.temperature > 0 ? adj.temperature * 0.006 : 0;
  const tempHue = adj.temperature < 0 ? adj.temperature * 0.45 : 0;
  const parts = [
    basePresets[preset],
    `brightness(${adj.brightness / 100})`,
    `contrast(${adj.contrast / 100})`,
    `saturate(${adj.saturation / 100})`,
    tempSepia > 0 ? `sepia(${tempSepia.toFixed(3)})` : '',
    tempHue !== 0 ? `hue-rotate(${tempHue.toFixed(1)}deg)` : '',
  ].filter(Boolean);
  return parts.join(' ');
}

export function generateWaveformPeaks(seed: number, bars = 48): number[] {
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    const wave =
      Math.abs(Math.sin(i * 0.37 + seed * 1.7)) * 0.55 +
      Math.abs(Math.cos(i * 0.89 + seed * 3.1)) * 0.35 +
      0.1;
    out.push(Number(clamp(wave, 0.12, 0.98).toFixed(3)));
  }
  return out;
}

export function buildScriptPlainText(script: ScriptData): string {
  const lines: string[] = [];
  lines.push(script.title.toUpperCase());
  lines.push('='.repeat(Math.min(60, Math.max(12, script.title.length))));
  lines.push('');
  lines.push(`Logline: ${script.logline}`);
  lines.push(`Language: ${script.language === 'so' ? 'Somali' : script.language === 'both' ? 'English / Somali' : 'English'}`);
  lines.push('');
  if (script.characters.length > 0) {
    lines.push('CHARACTERS');
    lines.push('----------');
    for (const c of script.characters) {
      lines.push(`${c.name} (${c.role}) — ${c.description}`);
    }
    lines.push('');
  }
  let currentEp = -1;
  for (const scene of script.scenes) {
    if (scene.episodeNumber !== currentEp) {
      currentEp = scene.episodeNumber;
      lines.push(`EPISODE ${currentEp}`);
      lines.push('---------');
      lines.push('');
    }
    lines.push(`SCENE ${scene.sceneNumber}: ${scene.heading}  [${scene.durationSec}s]`);
    lines.push(scene.action);
    lines.push('');
    for (const l of scene.lines) {
      lines.push(`    ${l.speaker.toUpperCase()}`);
      if (l.direction) lines.push(`    (${l.direction})`);
      lines.push(`  ${l.text}`);
      lines.push('');
    }
  }
  return lines.join('\n');
}

/**
 * Pure PCM Float32 -> 16-bit signed RIFF WAV encoder.
 */
export function encodeAudioBufferToWav(
  channels: Float32Array[],
  sampleRate: number,
): Uint8Array {
  const numChannels = Math.max(1, channels.length);
  const numFrames = channels[0]?.length || 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // linear PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = clamp(channels[ch][i] ?? 0, -1, 1);
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Uint8Array(buffer);
}
