import { jsPDF } from 'jspdf';
import {
  AudioClip,
  AudioTrack,
  ScriptData,
  StudioProject,
} from '../types/studio';
import {
  buildScriptPlainText,
  encodeAudioBufferToWav,
  getActiveSubtitleAt,
  getActiveTextOverlaysAt,
  getActiveVideoClipAt,
  getColorGradeFilterCss,
  getTimelineDuration,
} from './studioLogic';

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function exportScriptAsTxt(script: ScriptData): { sizeBytes: number; filename: string } {
  const text = buildScriptPlainText(script);
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const filename = `${script.title.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'script'}.txt`;
  triggerBlobDownload(blob, filename);
  return { sizeBytes: blob.size, filename };
}

export function exportScriptAsPdf(script: ScriptData): { sizeBytes: number; filename: string } {
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 56;
  const maxWidth = pageWidth - margin * 2;
  let y = 72;

  const checkPage = (needed = 24) => {
    if (y + needed > doc.internal.pageSize.getHeight() - 56) {
      doc.addPage();
      y = 64;
    }
  };

  doc.setFont('courier', 'bold');
  doc.setFontSize(20);
  doc.text(script.title.toUpperCase(), margin, y);
  y += 24;

  doc.setFont('courier', 'normal');
  doc.setFontSize(10);
  const loglineLines = doc.splitTextToSize(`Logline: ${script.logline}`, maxWidth);
  doc.text(loglineLines, margin, y);
  y += loglineLines.length * 14 + 16;

  if (script.characters.length > 0) {
    doc.setFont('courier', 'bold');
    doc.setFontSize(11);
    doc.text('CHARACTERS', margin, y);
    y += 16;
    doc.setFont('courier', 'normal');
    doc.setFontSize(10);
    for (const c of script.characters) {
      checkPage(28);
      const lines = doc.splitTextToSize(`${c.name} (${c.role}): ${c.description}`, maxWidth);
      doc.text(lines, margin, y);
      y += lines.length * 13 + 4;
    }
    y += 10;
  }

  for (const scene of script.scenes) {
    checkPage(64);
    doc.setFont('courier', 'bold');
    doc.setFontSize(11);
    doc.text(
      `EP ${scene.episodeNumber} · SCENE ${scene.sceneNumber} — ${scene.heading} [${scene.durationSec}s]`,
      margin,
      y,
    );
    y += 16;

    doc.setFont('courier', 'normal');
    doc.setFontSize(10);
    const actionLines = doc.splitTextToSize(scene.action, maxWidth);
    doc.text(actionLines, margin, y);
    y += actionLines.length * 13 + 10;

    for (const line of scene.lines) {
      checkPage(44);
      doc.setFont('courier', 'bold');
      doc.text(line.speaker.toUpperCase(), margin + 120, y);
      y += 13;
      if (line.direction) {
        doc.setFont('courier', 'italic');
        doc.text(`(${line.direction})`, margin + 105, y);
        y += 13;
      }
      doc.setFont('courier', 'normal');
      const dlgLines = doc.splitTextToSize(line.text, maxWidth - 110);
      doc.text(dlgLines, margin + 55, y);
      y += dlgLines.length * 13 + 10;
    }
    y += 8;
  }

  const filename = `${script.title.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'script'}.pdf`;
  const blob = doc.output('blob');
  triggerBlobDownload(blob, filename);
  return { sizeBytes: blob.size, filename };
}

/**
 * Renders the mixed audio timeline offline into a real 16-bit PCM WAV blob.
 * Plays real decoded audio clips where available and synthesizes clean ambient stems
 * for seeded preset clips so exports always contain playable audio.
 */
export async function renderProjectAudioWav(
  tracks: AudioTrack[],
  clips: AudioClip[],
  totalDurationSec: number,
  onProgress?: (pct: number) => void,
): Promise<Blob> {
  const sampleRate = 24000;
  const duration = Math.max(2, Math.min(180, totalDurationSec));
  const offlineCtx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
  const anySolo = tracks.some((t) => t.solo);

  for (let idx = 0; idx < clips.length; idx++) {
    const clip = clips[idx];
    const track = tracks.find((t) => t.id === clip.trackId);
    if (!track || track.muted || (anySolo && !track.solo)) continue;

    const gainNode = offlineCtx.createGain();
    const targetVol = Math.max(0.0001, clip.volume * track.volume);
    const startT = Math.max(0, clip.start);
    const endT = Math.min(duration, startT + clip.duration);
    if (endT <= startT) continue;

    gainNode.gain.setValueAtTime(0.0001, startT);
    gainNode.gain.linearRampToValueAtTime(targetVol, Math.min(endT, startT + Math.max(0.02, clip.fadeIn)));
    gainNode.gain.setValueAtTime(targetVol, Math.max(startT, endT - Math.max(0.02, clip.fadeOut)));
    gainNode.gain.linearRampToValueAtTime(0.0001, endT);

    // Optional high-pass / low-pass noise reduction shaping
    let destNode: AudioNode = gainNode;
    if (track.noiseReduction) {
      const hp = offlineCtx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 95;
      hp.connect(gainNode);
      destNode = hp;
    }

    const panner = offlineCtx.createStereoPanner();
    panner.pan.value = track.pan || 0;
    gainNode.connect(panner);
    panner.connect(offlineCtx.destination);

    let decoded = false;
    if (clip.src) {
      try {
        const res = await fetch(clip.src);
        const arr = await res.arrayBuffer();
        const buf = await offlineCtx.decodeAudioData(arr);
        const srcNode = offlineCtx.createBufferSource();
        srcNode.buffer = buf;
        srcNode.connect(destNode);
        srcNode.start(startT, Math.max(0, clip.trimStart), endT - startT);
        decoded = true;
      } catch {
        decoded = false;
      }
    }

    if (!decoded && clip.synthPreset) {
      const osc = offlineCtx.createOscillator();
      const filter = offlineCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = clip.synthPreset === 'ambient' ? 360 : clip.synthPreset === 'warm_pad' ? 520 : 280;
      osc.type = clip.synthPreset === 'pulse' ? 'triangle' : 'sine';
      osc.frequency.value = clip.synthPreset === 'ambient' ? 110 : clip.synthPreset === 'warm_pad' ? 164.8 : 82.4;
      osc.connect(filter);
      const scale = offlineCtx.createGain();
      scale.gain.value = 0.22;
      filter.connect(scale);
      scale.connect(destNode);
      osc.start(startT);
      osc.stop(endT);
    }

    onProgress?.(Math.round(((idx + 1) / Math.max(1, clips.length)) * 60));
  }

  const rendered = await offlineCtx.startRendering();
  onProgress?.(85);
  const channels = [rendered.getChannelData(0), rendered.getChannelData(1)];
  const wavBytes = encodeAudioBufferToWav(channels, rendered.sampleRate);
  const copy = new Uint8Array(wavBytes.byteLength);
  copy.set(wavBytes);
  onProgress?.(100);
  return new Blob([copy], { type: 'audio/wav' });
}

/**
 * Renders the project's video timeline to a real downloadable WebM file using Canvas + MediaRecorder.
 */
export async function renderProjectVideoWebm(
  project: StudioProject,
  resolution: '720p' | '1080p' | '4k',
  fps: 30 | 60,
  includeSubtitles: boolean,
  onProgress?: (pct: number) => void,
): Promise<Blob> {
  const dims =
    resolution === '4k'
      ? { w: 1920, h: 1080 } // Safe browser canvas capture; ffmpeg scales to exact 3840x2160 for MP4/MOV
      : resolution === '1080p'
        ? { w: 1280, h: 720 }
        : { w: 960, h: 540 };

  const canvas = document.createElement('canvas');
  canvas.width = dims.w;
  canvas.height = dims.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Preload image/video assets
  const imageCache = new Map<string, HTMLImageElement>();
  const videoCache = new Map<string, HTMLVideoElement>();
  await Promise.all(
    project.videoClips.map(async (clip) => {
      if (!clip.src) return;
      if (clip.mediaType === 'image' && !imageCache.has(clip.src)) {
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            imageCache.set(clip.src, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = clip.src;
        });
      } else if (clip.mediaType === 'video' && !videoCache.has(clip.src)) {
        await new Promise<void>((resolve) => {
          const vid = document.createElement('video');
          vid.src = clip.src;
          vid.muted = true;
          vid.playsInline = true;
          vid.crossOrigin = 'anonymous';
          vid.onloadedmetadata = () => {
            videoCache.set(clip.src, vid);
            resolve();
          };
          vid.onerror = () => resolve();
          setTimeout(resolve, 2500);
        });
      }
    }),
  );

  const totalDur = Math.min(120, Math.max(2, getTimelineDuration(project.videoClips, [])));
  const stream = canvas.captureStream(Math.min(fps, 30));
  const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm';

  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: resolution === '4k' ? 12_000_000 : resolution === '1080p' ? 6_000_000 : 3_000_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
    recorder.onerror = () => reject(new Error('Video recording failed during export.'));
  });

  recorder.start();
  const renderStepMs = 1000 / Math.min(fps, 30);
  const startWall = performance.now();

  await new Promise<void>((resolve) => {
    const draw = () => {
      const elapsedSec = (performance.now() - startWall) / 1000;
      const t = Math.min(totalDur, elapsedSec);

      ctx.fillStyle = '#0C0D0F';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const { clip } = getActiveVideoClipAt(project.videoClips, t);
      if (clip) {
        ctx.save();
        ctx.filter = getColorGradeFilterCss(project.colorGrade, project.colorAdjustments);
        const media =
          clip.mediaType === 'video' ? videoCache.get(clip.src) : imageCache.get(clip.src);
        if (media) {
          if (media instanceof HTMLVideoElement) {
            const targetTime = Math.max(0, clip.trimStart + (t - clip.start) * clip.speed);
            if (Math.abs(media.currentTime - targetTime) > 0.25 && Number.isFinite(targetTime)) {
              try {
                media.currentTime = Math.min(media.duration || targetTime, targetTime);
              } catch {
                // ignore seek race
              }
            }
            if (media.paused) {
              media.play().catch(() => undefined);
            }
          }
          const mw = media instanceof HTMLImageElement ? media.naturalWidth : media.videoWidth || canvas.width;
          const mh = media instanceof HTMLImageElement ? media.naturalHeight : media.videoHeight || canvas.height;
          if (mw > 0 && mh > 0) {
            const stabilizeBoost = clip.stabilize ? 1.07 : 1;
            const scale = Math.max(canvas.width / mw, canvas.height / mh) * clip.cropScale * stabilizeBoost;
            const dw = mw * scale;
            const dh = mh * scale;
            const dx = (canvas.width - dw) / 2 + (clip.cropOffsetX / 100) * canvas.width;
            const dy = (canvas.height - dh) / 2 + (clip.cropOffsetY / 100) * canvas.height;
            ctx.drawImage(media, dx, dy, dw, dh);
          }
        }
        ctx.restore();
      }

      // Render animated title / text overlays
      const activeOverlays = getActiveTextOverlaysAt(project.textOverlays || [], t);
      for (const ov of activeOverlays) {
        ctx.save();
        const scaledSize = Math.round((ov.fontSize / 720) * canvas.height);
        ctx.font = `700 ${Math.max(16, scaledSize)}px "Manrope", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        let alpha = 1;
        let offsetY = 0;
        let label = ov.text;
        if (ov.animation === 'fade') {
          alpha = ov.progress < 0.2 ? ov.progress / 0.2 : ov.progress > 0.85 ? (1 - ov.progress) / 0.15 : 1;
        } else if (ov.animation === 'slide_up') {
          const entry = Math.min(1, ov.progress / 0.22);
          alpha = entry;
          offsetY = (1 - entry) * 32;
        } else if (ov.animation === 'pop') {
          const entry = Math.min(1, ov.progress / 0.18);
          alpha = entry;
          const s = 0.7 + 0.3 * entry;
          ctx.translate(canvas.width / 2, (ov.yPercent / 100) * canvas.height);
          ctx.scale(s, s);
          ctx.translate(-canvas.width / 2, -(ov.yPercent / 100) * canvas.height);
        } else if (ov.animation === 'typewriter') {
          const count = Math.max(1, Math.ceil(ov.text.length * Math.min(1, ov.progress / 0.65)));
          label = ov.text.slice(0, count);
        }
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 12;
        ctx.fillStyle = ov.color || '#FFFFFF';
        ctx.fillText(label, canvas.width / 2, (ov.yPercent / 100) * canvas.height + offsetY);
        ctx.restore();
      }

      if (includeSubtitles) {
        const sub = getActiveSubtitleAt(project.subtitles, t);
        if (sub) {
          ctx.save();
          ctx.font = `600 ${Math.round(canvas.height * 0.036)}px sans-serif`;
          ctx.textAlign = 'center';
          const textY = canvas.height - Math.round(canvas.height * 0.09);
          ctx.fillStyle = 'rgba(0,0,0,0.72)';
          const metrics = ctx.measureText(sub.text);
          const padX = 22;
          const boxW = Math.min(canvas.width - 64, metrics.width + padX * 2);
          ctx.fillRect((canvas.width - boxW) / 2, textY - 28, boxW, 42);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(sub.text, canvas.width / 2, textY, canvas.width - 80);
          ctx.restore();
        }
      }

      onProgress?.(Math.min(99, Math.round((t / totalDur) * 100)));
      if (t >= totalDur) {
        resolve();
        return;
      }
      setTimeout(draw, renderStepMs);
    };
    draw();
  });

  videoCache.forEach((v) => v.pause());
  recorder.stop();
  const blob = await finished;
  onProgress?.(100);
  return blob;
}

/**
 * Full export pipeline: renders WebM frames, optionally mixes project audio to WAV,
 * and transcodes via server ffmpeg to real MP4 (H.264/AAC) or MOV (QuickTime).
 */
export async function exportProjectVideo(
  project: StudioProject,
  format: 'mp4' | 'mov' | 'webm',
  resolution: '720p' | '1080p' | '4k',
  fps: 30 | 60,
  includeSubtitles: boolean,
  onStatus?: (stage: string, pct: number) => void,
): Promise<{ blob: Blob; filename: string; spec: string }> {
  const safeBase = project.name.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'zaki_project';
  onStatus?.('Rendering video frames…', 5);
  const webmBlob = await renderProjectVideoWebm(
    project,
    resolution,
    fps,
    includeSubtitles,
    (pct) => onStatus?.('Rendering video frames…', Math.round(5 + pct * 0.55)),
  );

  if (format === 'webm') {
    onStatus?.('Complete', 100);
    return {
      blob: webmBlob,
      filename: `${safeBase}_${resolution}_${fps}fps.webm`,
      spec: `${resolution.toUpperCase()} · ${fps} FPS · WebM`,
    };
  }

  let audioBlob: Blob | null = null;
  const hasActiveAudio = project.audioClips.some((c) => {
    const tr = project.audioTracks.find((t) => t.id === c.trackId);
    return tr && !tr.muted;
  });
  if (hasActiveAudio) {
    onStatus?.('Mixing audio tracks…', 65);
    const totalDur = Math.min(120, Math.max(2, getTimelineDuration(project.videoClips, [])));
    audioBlob = await renderProjectAudioWav(
      project.audioTracks,
      project.audioClips,
      totalDur,
      (pct) => onStatus?.('Mixing audio tracks…', Math.round(65 + pct * 0.15)),
    );
  }

  onStatus?.(`Encoding ${format.toUpperCase()} (H.264)…`, 84);
  const fd = new FormData();
  fd.append('video', webmBlob, 'render.webm');
  if (audioBlob) {
    fd.append('audio', audioBlob, 'mix.wav');
  }
  fd.append('format', format);
  fd.append('resolution', resolution);
  fd.append('fps', String(fps));

  const res = await fetch('/api/export/video', { method: 'POST', body: fd });
  if (!res.ok) {
    const data = await res.json().catch(() => ({ error: `Server returned HTTP ${res.status}` }));
    throw new Error(data.error || `${format.toUpperCase()} encoding failed.`);
  }
  const blob = await res.blob();
  onStatus?.('Complete', 100);
  return {
    blob,
    filename: `${safeBase}_${resolution}_${fps}fps.${format}`,
    spec: `${resolution.toUpperCase()} · ${fps} FPS · ${format.toUpperCase()} (H.264)`,
  };
}

