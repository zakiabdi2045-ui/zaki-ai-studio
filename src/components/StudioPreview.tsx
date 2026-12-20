import React, { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Subtitles,
  Upload,
  X,
} from 'lucide-react';
import { AspectRatioMode, StudioProject } from '../types/studio';
import {
  formatTimecode,
  getActiveSubtitleAt,
  getActiveTextOverlaysAt,
  getActiveVideoClipAt,
  getColorGradeFilterCss,
  getTimelineDuration,
} from '../utils/studioLogic';
import { getRelightPreset } from '../utils/relightPresets';

interface StudioPreviewProps {
  project: StudioProject;
  playhead: number;
  isPlaying: boolean;
  onSeek: (time: number) => void;
  onTogglePlay: () => void;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject, recordUndo?: boolean) => void;
  onUploadMedia: (files: FileList | null) => void;
}

type PreviewRatioChoice = 'original' | AspectRatioMode;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0, 255, 0];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function ratioChoiceToNumber(
  choice: PreviewRatioChoice,
  naturalSize: { w: number; h: number } | null,
): number {
  if (choice === 'original' && naturalSize && naturalSize.w > 0 && naturalSize.h > 0) {
    return naturalSize.w / naturalSize.h;
  }
  if (choice === '9:16') return 9 / 16;
  if (choice === '1:1') return 1;
  if (choice === '2.39:1') return 2.39;
  return 16 / 9;
}

export const StudioPreview: React.FC<StudioPreviewProps> = ({
  project,
  playhead,
  isPlaying,
  onSeek,
  onTogglePlay,
  onUpdateProject,
  onUploadMedia,
}) => {
  // Always default to 'original' so uploaded videos keep their true native aspect ratio without distortion
  const [ratioChoice, setRatioChoice] = useState<PreviewRatioChoice>('original');
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [isTheaterFullscreen, setIsTheaterFullscreen] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const chromaCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const totalDur = getTimelineDuration(project.videoClips, project.audioClips);
  const { clip: activeClip, transitionProgress } = getActiveVideoClipAt(project.videoClips, playhead);
  const activeSubtitle = project.showSubtitles
    ? getActiveSubtitleAt(project.subtitles, playhead)
    : null;
  const activeOverlays = getActiveTextOverlaysAt(project.textOverlays || [], playhead);

  const filterCss = getColorGradeFilterCss(project.colorGrade, project.colorAdjustments);
  const bgStrength = project.colorAdjustments.bgRemovalStrength;
  const relight = getRelightPreset(project.relightPreset);
  const relightOpacity =
    relight.id === 'none' ? 0 : (relight.baseOpacity * (project.relightIntensity ?? 75)) / 100;

  // Reset native size when clip source changes so ratio recalculates cleanly for each clip
  useEffect(() => {
    setNaturalSize(null);
  }, [activeClip?.src]);

  // Measure actual available viewport space with ResizeObserver so preview expands to maximum crisp size
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setStageSize({ w: Math.max(0, rect.width), h: Math.max(0, rect.height) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [isTheaterFullscreen]);

  // Keep HTMLVideoElement synchronized with playhead & clip speed
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activeClip || activeClip.mediaType !== 'video') return;
    const localTime = Math.max(
      0,
      activeClip.trimStart + (playhead - activeClip.start) * activeClip.speed,
    );
    vid.playbackRate = Math.max(0.25, Math.min(4, activeClip.speed || 1));
    if (Math.abs(vid.currentTime - localTime) > 0.35 && Number.isFinite(localTime)) {
      try {
        vid.currentTime = localTime;
      } catch {
        // ignore seek before metadata
      }
    }
    if (isPlaying && vid.paused) {
      vid.play().catch(() => undefined);
    } else if (!isPlaying && !vid.paused) {
      vid.pause();
    }
  }, [playhead, isPlaying, activeClip]);

  // Real chroma-key / background removal canvas overlay preserving original aspect ratio
  useEffect(() => {
    if (!bgStrength || !activeClip?.src) return;
    const canvas = chromaCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const [kr, kg, kb] = hexToRgb(project.colorAdjustments.bgRemovalColor);
    const threshold = 24 + bgStrength * 1.9;

    const renderFrame = (source: HTMLImageElement | HTMLVideoElement, sw: number, sh: number) => {
      const w = sw || 640;
      const h = sh || 360;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.drawImage(source, 0, 0, w, h);
      const frame = ctx.getImageData(0, 0, w, h);
      const d = frame.data;
      for (let i = 0; i < d.length; i += 4) {
        const dist = Math.hypot(d[i] - kr, d[i + 1] - kg, d[i + 2] - kb);
        if (dist < threshold) d[i + 3] = 0;
      }
      ctx.putImageData(frame, 0, 0);
    };

    if (activeClip.mediaType === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => renderFrame(img, img.naturalWidth, img.naturalHeight);
      img.src = activeClip.src;
    } else if (videoRef.current && videoRef.current.readyState >= 2) {
      renderFrame(videoRef.current, videoRef.current.videoWidth, videoRef.current.videoHeight);
    }
  }, [bgStrength, project.colorAdjustments.bgRemovalColor, activeClip, playhead]);

  // Sync native Fullscreen API + Escape key exit with reliable in-app theater fullscreen fallback
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsTheaterFullscreen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isTheaterFullscreen) {
        setIsTheaterFullscreen(false);
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => undefined);
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [isTheaterFullscreen]);

  const toggleFullscreen = async () => {
    if (!isTheaterFullscreen) {
      setIsTheaterFullscreen(true);
      const el = stageRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
      if (el?.requestFullscreen) {
        el.requestFullscreen().catch(() => undefined);
      } else if (el?.webkitRequestFullscreen) {
        el.webkitRequestFullscreen().catch(() => undefined);
      }
    } else {
      setIsTheaterFullscreen(false);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => undefined);
      }
    }
  };

  // Exact maximum fitted pixel dimensions preserving aspect ratio without cropping or shrinking
  const targetRatio = ratioChoiceToNumber(ratioChoice, naturalSize);
  const padX = isTheaterFullscreen ? 8 : 12;
  const padY = isTheaterFullscreen ? 8 : 10;
  const availW = Math.max(0, stageSize.w - padX * 2);
  const availH = Math.max(0, stageSize.h - padY * 2);

  let fittedW = availW;
  let fittedH = availH;
  if (availW > 0 && availH > 0) {
    if (availW / availH > targetRatio) {
      fittedH = availH;
      fittedW = Math.floor(availH * targetRatio);
    } else {
      fittedW = availW;
      fittedH = Math.floor(availW / targetRatio);
    }
  }

  // Only apply transform when user explicitly zoomed/panned/stabilized so native pixel sharpness stays untouched
  const needsTransform =
    Boolean(activeClip) &&
    (activeClip!.cropScale !== 1 ||
      activeClip!.cropOffsetX !== 0 ||
      activeClip!.cropOffsetY !== 0 ||
      Boolean(activeClip!.stabilize));

  const stabilizeBoost = activeClip?.stabilize ? 1.07 : 1;
  const transformStyle = needsTransform && activeClip
    ? `scale(${activeClip.cropScale * stabilizeBoost}) translate(${activeClip.cropOffsetX}%, ${activeClip.cropOffsetY}%)`
    : undefined;

  const hasCustomFilter = filterCss !== 'none';

  const transitionStyle: React.CSSProperties =
    activeClip && transitionProgress < 1
      ? activeClip.transition === 'wipe'
        ? { clipPath: `inset(0 ${(1 - transitionProgress) * 100}% 0 0)` }
        : { opacity: transitionProgress }
      : { opacity: 1 };

  const handleRatioChange = (next: PreviewRatioChoice) => {
    setRatioChoice(next);
    if (next !== 'original') {
      onUpdateProject((p) => ({ ...p, aspectRatio: next }), true);
    }
  };

  return (
    <div
      ref={stageRef}
      className={
        isTheaterFullscreen
          ? 'fixed inset-0 z-[100] flex flex-col bg-black overflow-hidden'
          : 'relative flex-1 min-w-0 min-h-0 flex flex-col bg-[#1C1C1E] rounded-lg border border-[#2A2A2E] overflow-hidden'
      }
    >
      {/* Player Header */}
      <div
        className={`h-9 px-3 flex items-center justify-between gap-2 text-[11px] shrink-0 ${
          isTheaterFullscreen ? 'bg-[#0C0C0E]/95 border-b border-[#222226]' : ''
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-medium text-[#E4E4E7]">Player</span>
          {naturalSize && activeClip?.src && (
            <span className="font-mono text-[10px] text-[#00D4DA] bg-[#00C4CC]/10 px-1.5 py-0.5 rounded truncate">
              {naturalSize.w}×{naturalSize.h}
            </span>
          )}
          {relight.id !== 'none' && (
            <span className="hidden sm:inline text-[10px] text-[#00D4DA] font-medium truncate">
              Relight: {relight.label}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-[10px] text-[#71717A] hidden sm:inline">
            {project.fps}fps
          </span>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isTheaterFullscreen ? 'Exit fullscreen' : 'Fullscreen preview'}
            title={isTheaterFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen preview'}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#26262A] hover:bg-[#323238] text-[10px] font-medium text-[#E4E4E7] hover:text-white transition-colors"
          >
            {isTheaterFullscreen ? (
              <>
                <X className="w-3 h-3" />
                <span>Exit</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3 h-3 text-[#00D4DA]" />
                <span className="hidden sm:inline">Fullscreen</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Largest Possible Responsive Preview Stage */}
      <div
        ref={viewportRef}
        className="flex-1 min-h-0 min-w-0 flex items-center justify-center overflow-hidden bg-[#121214]"
      >
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="video/*,image/*,audio/*"
          className="hidden"
          onChange={(e) => {
            onUploadMedia(e.target.files);
            e.target.value = '';
          }}
        />

        <div
          className={`relative bg-black flex items-center justify-center ${
            activeClip?.src && !isTheaterFullscreen
              ? 'ring-[1.5px] ring-white/85'
              : activeClip?.src
                ? ''
                : 'border border-[#2E2E34]'
          }`}
          style={{
            width: fittedW > 0 ? `${fittedW}px` : '100%',
            height: fittedH > 0 ? `${fittedH}px` : '100%',
            backgroundImage:
              bgStrength > 0
                ? 'linear-gradient(45deg, #1b1f26 25%, transparent 25%), linear-gradient(-45deg, #1b1f26 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b1f26 75%), linear-gradient(-45deg, transparent 75%, #1b1f26 75%)'
                : undefined,
            backgroundSize: '20px 20px',
            backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
          }}
        >
          {/* CapCut white corner handles when clip is active and not fullscreen */}
          {activeClip?.src && !isTheaterFullscreen && (
            <>
              <span className="pointer-events-none absolute -top-1 -left-1 w-2 h-2 rounded-full bg-white border border-black/50 z-20" />
              <span className="pointer-events-none absolute -top-1 -right-1 w-2 h-2 rounded-full bg-white border border-black/50 z-20" />
              <span className="pointer-events-none absolute -bottom-1 -left-1 w-2 h-2 rounded-full bg-white border border-black/50 z-20" />
              <span className="pointer-events-none absolute -bottom-1 -right-1 w-2 h-2 rounded-full bg-white border border-black/50 z-20" />
            </>
          )}

          <div className="relative w-full h-full overflow-hidden flex items-center justify-center">
            {!activeClip?.src ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="w-full h-full flex flex-col items-center justify-center gap-3 p-4 text-center hover:bg-white/[0.03] transition-colors"
              >
                <div className="w-12 h-12 rounded-full bg-[#242428] border border-[#34343B] flex items-center justify-center">
                  <Upload className="w-5 h-5 text-[#00D4DA]" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-white">Drop video or click to import</p>
                  <p className="text-[11px] text-[#71717A]">
                    Original aspect ratio &amp; full quality preserved
                  </p>
                </div>
              </button>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center" style={transitionStyle}>
                {activeClip.mediaType === 'video' ? (
                  <video
                    ref={videoRef}
                    src={activeClip.src}
                    playsInline
                    muted
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        setNaturalSize({ w: v.videoWidth, h: v.videoHeight });
                      }
                    }}
                    className={`w-full h-full object-contain ${bgStrength > 0 ? 'opacity-0' : ''}`}
                    style={{
                      filter: hasCustomFilter ? filterCss : undefined,
                      transform: transformStyle,
                    }}
                  />
                ) : (
                  <img
                    src={activeClip.src}
                    alt={activeClip.name}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                        setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
                      }
                    }}
                    className={`w-full h-full object-contain ${bgStrength > 0 ? 'opacity-0' : ''}`}
                    style={{
                      filter: hasCustomFilter ? filterCss : undefined,
                      transform: transformStyle,
                    }}
                  />
                )}

                {bgStrength > 0 && (
                  <canvas
                    ref={chromaCanvasRef}
                    className="absolute inset-0 w-full h-full object-contain"
                    style={{
                      filter: hasCustomFilter ? filterCss : undefined,
                      transform: transformStyle,
                    }}
                  />
                )}
              </div>
            )}

            {/* Live Relight Studio Overlay */}
            {activeClip?.src && relight.id !== 'none' && (
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background: relight.overlayGradient,
                  mixBlendMode: relight.blendMode,
                  opacity: relightOpacity,
                }}
              />
            )}

            {/* Vignette */}
            {project.colorAdjustments.vignette > 0 && activeClip?.src && (
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background: `radial-gradient(circle, transparent ${100 - project.colorAdjustments.vignette * 0.65}%, rgba(0,0,0,0.85) 100%)`,
                }}
              />
            )}

            {/* Animated Text & Title Overlays */}
            {activeOverlays.map((ov) => {
              let opacity = 1;
              let translateY = 0;
              let scale = 1;
              let label = ov.text;
              if (isPlaying) {
                if (ov.animation === 'fade') {
                  opacity =
                    ov.progress < 0.2 ? ov.progress / 0.2 : ov.progress > 0.85 ? (1 - ov.progress) / 0.15 : 1;
                } else if (ov.animation === 'slide_up') {
                  const e = Math.min(1, ov.progress / 0.22);
                  opacity = e;
                  translateY = (1 - e) * 24;
                } else if (ov.animation === 'pop') {
                  const e = Math.min(1, ov.progress / 0.18);
                  opacity = e;
                  scale = 0.72 + 0.28 * e;
                } else if (ov.animation === 'typewriter') {
                  const count = Math.max(1, Math.ceil(ov.text.length * Math.min(1, ov.progress / 0.65)));
                  label = ov.text.slice(0, count);
                }
              }
              return (
                <div
                  key={ov.id}
                  className="pointer-events-none absolute inset-x-4 text-center font-bold tracking-tight drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]"
                  style={{
                    top: `${ov.yPercent}%`,
                    color: ov.color || '#FFFFFF',
                    fontSize: `clamp(16px, ${Math.max(2.2, ov.fontSize / 16)}vw, ${ov.fontSize}px)`,
                    opacity,
                    transform: `translateY(calc(-50% + ${translateY}px)) scale(${scale})`,
                  }}
                >
                  {label}
                </div>
              );
            })}

            {/* Subtitles */}
            {activeSubtitle && (
              <div className="pointer-events-none absolute bottom-5 inset-x-4 flex justify-center">
                <span className="px-3.5 py-1.5 rounded bg-black/75 text-white text-xs sm:text-sm font-medium text-center max-w-[90%] leading-snug">
                  {activeSubtitle.text}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Slim Fullscreen Seek Bar (visible in fullscreen mode for effortless scrubbing) */}
      {isTheaterFullscreen && (
        <div className="px-4 py-1.5 bg-[#0C0C0E]/95 border-t border-[#1F1F23] flex items-center gap-3 shrink-0">
          <input
            type="range"
            aria-label="Seek video"
            min={0}
            max={Math.max(0.1, totalDur)}
            step={0.05}
            value={Math.min(playhead, totalDur)}
            onChange={(e) => onSeek(Number(e.target.value))}
            className="studio-slider flex-1"
          />
        </div>
      )}

      {/* Slim Responsive Player Transport Bar */}
      <div
        className={`h-10 px-2.5 sm:px-3.5 border-t border-[#26262B] flex items-center justify-between gap-2 shrink-0 ${
          isTheaterFullscreen ? 'bg-[#0C0C0E]' : 'bg-[#1C1C1E]'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 font-mono text-[10px] sm:text-[11px] tabular-nums shrink-0">
          <span className="text-[#00D4DA] font-medium">{formatTimecode(playhead, project.fps)}</span>
          <span className="hidden sm:inline text-[#52525B]">/</span>
          <span className="hidden sm:inline text-[#A1A1AA]">{formatTimecode(totalDur, project.fps)}</span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            title="Jump to start"
            aria-label="Jump to start"
            onClick={() => onSeek(0)}
            className="p-1 text-[#A1A1AA] hover:text-white transition-colors"
          >
            <SkipBack className="w-3.5 h-3.5 fill-current" />
          </button>

          <button
            type="button"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            onClick={() => {
              if (playhead >= totalDur - 0.1) onSeek(0);
              onTogglePlay();
            }}
            className="w-7 h-7 rounded-full flex items-center justify-center text-white hover:text-[#00E0E8] transition-colors"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            title="Jump to end"
            aria-label="Jump to end"
            onClick={() => onSeek(totalDur)}
            className="p-1 text-[#A1A1AA] hover:text-white transition-colors"
          >
            <SkipForward className="w-3.5 h-3.5 fill-current" />
          </button>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <select
            aria-label="Aspect Ratio"
            value={ratioChoice}
            onChange={(e) => handleRatioChange(e.target.value as PreviewRatioChoice)}
            className="bg-transparent hover:bg-[#2A2A2F] border border-[#3A3A42] rounded px-1.5 py-0.5 text-[10px] sm:text-[11px] font-medium text-[#E4E4E7]"
          >
            <option value="original" className="bg-[#1C1C1E]">Original</option>
            <option value="16:9" className="bg-[#1C1C1E]">16:9</option>
            <option value="9:16" className="bg-[#1C1C1E]">9:16</option>
            <option value="1:1" className="bg-[#1C1C1E]">1:1</option>
            <option value="2.39:1" className="bg-[#1C1C1E]">2.39:1</option>
          </select>

          <button
            type="button"
            title="Toggle subtitles"
            aria-label="Toggle subtitles"
            onClick={() => onUpdateProject((p) => ({ ...p, showSubtitles: !p.showSubtitles }))}
            className={`p-1 rounded transition-colors ${
              project.showSubtitles ? 'text-[#00D4DA] bg-[#00C4CC]/15' : 'text-[#8E8E93] hover:text-white'
            }`}
          >
            <Subtitles className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title={isTheaterFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen preview'}
            aria-label={isTheaterFullscreen ? 'Exit fullscreen preview' : 'Toggle fullscreen preview'}
            onClick={toggleFullscreen}
            className="p-1 rounded text-[#E4E4E7] hover:text-[#00D4DA] transition-colors"
          >
            {isTheaterFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
