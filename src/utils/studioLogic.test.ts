import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScriptPlainText,
  buildSubtitleCuesFromScript,
  clampSummaryDuration,
  encodeAudioBufferToWav,
  exportToSrt,
  exportToVtt,
  formatSrtTime,
  formatTimecode,
  getActiveSubtitleAt,
  getActiveTextOverlaysAt,
  getActiveVideoClipAt,
  getColorGradeFilterCss,
  getTimelineDuration,
  mergeAdjacentClips,
  parseSrtOrVtt,
  pushHistory,
  redoState,
  reorderVideoClips,
  splitAudioClipAt,
  splitVideoClipAt,
  undoState,
} from './studioLogic';
import { AudioClip, SubtitleCue, TextOverlay, TimelineClip } from '../types/studio';

const sampleVideoClips: TimelineClip[] = [
  {
    id: 'v1',
    assetId: 'a1',
    name: 'Opening Coast',
    mediaType: 'image',
    src: '/coast.jpg',
    start: 0,
    duration: 6,
    trimStart: 0,
    sourceDuration: 10,
    speed: 1,
    cropScale: 1,
    cropOffsetX: 0,
    cropOffsetY: 0,
    transition: 'fade',
    opacity: 100,
    grade: 'teal_amber',
  },
  {
    id: 'v2',
    assetId: 'a2',
    name: 'City Rain',
    mediaType: 'image',
    src: '/city.jpg',
    start: 6,
    duration: 4,
    trimStart: 0,
    sourceDuration: 8,
    speed: 1,
    cropScale: 1,
    cropOffsetX: 0,
    cropOffsetY: 0,
    transition: 'dissolve',
    opacity: 100,
    grade: 'teal_amber',
  },
];

test('formatTimecode and formatSrtTime produce accurate padded outputs', () => {
  assert.equal(formatTimecode(0, 30), '00:00:00:00');
  assert.equal(formatTimecode(65.5, 30), '00:01:05:15');
  assert.equal(formatSrtTime(3661.25), '01:01:01,250');
});

test('SRT and VTT export/parse roundtrip preserves timing and bilingual text', () => {
  const cues: SubtitleCue[] = [
    { id: 'c1', start: 0, end: 3.2, text: 'Welcome to Mogadishu.' },
    { id: 'c2', start: 3.5, end: 7.0, text: 'Ku soo dhawoow Muqdisho.' },
  ];
  const srt = exportToSrt(cues);
  assert.match(srt, /00:00:00,000 --> 00:00:03,200/);
  const vtt = exportToVtt(cues);
  assert.ok(vtt.startsWith('WEBVTT'));

  const parsedSrt = parseSrtOrVtt(srt);
  assert.equal(parsedSrt.length, 2);
  assert.equal(parsedSrt[0].text, 'Welcome to Mogadishu.');
  assert.equal(parsedSrt[1].text, 'Ku soo dhawoow Muqdisho.');
  assert.equal(Math.round(parsedSrt[1].end), 7);
});

test('splitVideoClipAt and mergeAdjacentClips preserve total timeline duration', () => {
  const split = splitVideoClipAt(sampleVideoClips, 'v1', 2.5);
  assert.equal(split.length, 3);
  assert.equal(split[0].duration, 2.5);
  assert.equal(split[1].duration, 3.5);
  assert.equal(split[2].start, 6);

  const merged = mergeAdjacentClips(split, split[0].id);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].duration, 6);
  assert.equal(merged[1].start, 6);
});

test('splitAudioClipAt divides waveform peaks proportionally', () => {
  const clip: AudioClip = {
    id: 'ac1',
    trackId: 't1',
    name: 'VO',
    start: 0,
    duration: 10,
    trimStart: 0,
    sourceDuration: 10,
    volume: 1,
    fadeIn: 0.5,
    fadeOut: 0.5,
    peaks: Array.from({ length: 20 }, () => 0.5),
  };
  const result = splitAudioClipAt([clip], 'ac1', 5);
  assert.equal(result.length, 2);
  assert.equal(result[0].peaks.length, 10);
  assert.equal(result[1].peaks.length, 10);
  assert.equal(result[1].start, 5);
});

test('getActiveVideoClipAt computes transition progress and subtitle cue', () => {
  const atStart = getActiveVideoClipAt(sampleVideoClips, 0);
  assert.equal(atStart.clip?.id, 'v1');
  assert.equal(atStart.transitionProgress, 1);

  const atTransition = getActiveVideoClipAt(sampleVideoClips, 6.325);
  assert.equal(atTransition.clip?.id, 'v2');
  assert.ok(atTransition.transitionProgress > 0.4 && atTransition.transitionProgress < 0.6);

  const afterFade = getActiveVideoClipAt(sampleVideoClips, 2.0);
  assert.equal(afterFade.transitionProgress, 1);

  assert.equal(getTimelineDuration(sampleVideoClips, []), 10);
  assert.equal(
    getActiveSubtitleAt([{ id: 's1', start: 1, end: 3, text: 'Line' }], 2)?.text,
    'Line',
  );
  assert.equal(getActiveSubtitleAt([{ id: 's1', start: 1, end: 3, text: 'Line' }], 4), null);
});

test('color grade filter CSS and script plain text export include expected directives', () => {
  const css = getColorGradeFilterCss('noir', {
    brightness: 105,
    contrast: 110,
    saturation: 100,
    temperature: -10,
    vignette: 25,
    bgRemovalStrength: 0,
    bgRemovalColor: '#00ff00',
  });
  assert.match(css, /grayscale\(1\)/);
  assert.match(css, /brightness\(1\.05\)/);
  assert.match(css, /hue-rotate\(/);

  const text = buildScriptPlainText({
    title: 'Sea Wind',
    logline: 'A filmmaker follows coastal fishermen.',
    language: 'both',
    characters: [{ name: 'Amina', role: 'Lead', description: 'Documentary director' }],
    scenes: [
      {
        episodeNumber: 1,
        sceneNumber: 1,
        heading: 'EXT. SHORE - DAWN',
        durationSec: 30,
        action: 'Waves break gently.',
        lines: [{ speaker: 'Narrator', text: 'Badda ayaa hadlaysa.' }],
      },
    ],
    updatedAt: '2026-12-20T00:00:00Z',
  });
  assert.match(text, /SEA WIND/);
  assert.match(text, /EXT\. SHORE - DAWN/);
  assert.match(text, /Badda ayaa hadlaysa/);
});

test('encodeAudioBufferToWav writes a valid 44-byte RIFF WAVE header', () => {
  const mono = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const wav = encodeAudioBufferToWav([mono], 24000);
  assert.equal(wav.length, 44 + mono.length * 2);
  const riff = String.fromCharCode(wav[0], wav[1], wav[2], wav[3]);
  const wave = String.fromCharCode(wav[8], wav[9], wav[10], wav[11]);
  assert.equal(riff, 'RIFF');
  assert.equal(wave, 'WAVE');
});

test('reorderVideoClips swaps clip order and reflows timeline start times', () => {
  const reordered = reorderVideoClips(sampleVideoClips, 'v2', 'v1');
  assert.equal(reordered[0].id, 'v2');
  assert.equal(reordered[0].start, 0);
  assert.equal(reordered[1].id, 'v1');
  assert.equal(reordered[1].start, 4);
});

test('getActiveTextOverlaysAt returns overlays with normalized animation progress', () => {
  const overlays: TextOverlay[] = [
    { id: 't1', text: 'Title', start: 2, duration: 4, animation: 'fade', color: '#fff', fontSize: 36, yPercent: 50 },
  ];
  assert.equal(getActiveTextOverlaysAt(overlays, 1).length, 0);
  const active = getActiveTextOverlaysAt(overlays, 4);
  assert.equal(active.length, 1);
  assert.equal(active[0].progress, 0.5);
});

test('clampSummaryDuration defaults to 9 and clamps to 9-25 minutes', () => {
  assert.equal(clampSummaryDuration(undefined), 9);
  assert.equal(clampSummaryDuration(4), 9);
  assert.equal(clampSummaryDuration(15), 15);
  assert.equal(clampSummaryDuration(40), 25);
});

test('buildSubtitleCuesFromScript generates ordered non-overlapping cues', () => {
  const cues = buildSubtitleCuesFromScript({
    title: 'Test',
    logline: 'Logline',
    language: 'so',
    characters: [],
    scenes: [
      {
        episodeNumber: 1,
        sceneNumber: 1,
        heading: 'EXT. SEA',
        durationSec: 12,
        action: 'Waves',
        lines: [
          { speaker: 'Narrator', text: 'Badda ayaa hadlaysa subaxdii.' },
          { speaker: 'Aamina', text: 'Waxaan rabnaa inaan ogaano runta.' },
        ],
      },
    ],
    updatedAt: '2026-12-20T00:00:00Z',
  });
  assert.equal(cues.length, 2);
  assert.equal(cues[0].start, 0);
  assert.ok(cues[1].start > cues[0].end);
});

test('undo/redo history stack navigates past and future states cleanly', () => {
  let stack = { past: [] as number[], present: 1, future: [] as number[] };
  stack = pushHistory(stack, 2);
  stack = pushHistory(stack, 3);
  assert.equal(stack.present, 3);
  stack = undoState(stack);
  assert.equal(stack.present, 2);
  stack = redoState(stack);
  assert.equal(stack.present, 3);
  stack = undoState(stack);
  stack = pushHistory(stack, 99);
  assert.equal(stack.future.length, 0);
  assert.equal(stack.present, 99);
});

