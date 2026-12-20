import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Crop,
  Film,
  Layers,
  Merge,
  Pause,
  Play,
  Scissors,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  AspectRatioMode,
  ColorAdjustments,
  ColorGradePreset,
  StudioProject,
  TimelineClip,
  TransitionType,
} from '../types/studio';
import {
  COLOR_GRADE_LABELS,
  clamp,
  formatShortTime,
  formatTimecode,
  getActiveSubtitleAt,
  getActiveVideoClipAt,
  getColorGradeFilterCss,
  getTimelineDuration,
  mergeAdjacentClips,
  reflowVideoTimeline,
  splitVideoClipAt,
  uid,
} from '../utils/studioLogic';

interface VideoEditorProps {
  project: StudioProject;
  playhead: number;
  isPlaying: boolean;
  onPlayheadChange: (t: number) => void;
  onTogglePlay: () => void;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onUploadMedia: (files: FileList) => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

type InspectorTab = 'color' | 'transform' | 'auto';

const ASPECT_CLASSES: Record<AspectRatioMode, string> = {
  '16:9': 'aspect-video max-h-[420px]',
  '9:16': 'aspect-[9/16] max-h-[420px]',
  '1:1': 'aspect-square max-h-[400px]',
  '2.39:1': 'aspect-[21/9] max-h-[380px]',
};

export const VideoEditor: React.FC<VideoEditorProps> = ({
  project,
  playhead,
  isPlaying,
  onPlayheadChange,
  onTogglePlay,
  onUpdateProject,
  onUploadMedia,
  onNotify,
}) => {
  const [selectedClipId, setSelectedClipId] = useState<string | null>(
    project.videoClips[0]?.id ?? null,
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('color');
  const [timelineZoom, setTimelineZoom] = useState<number>(36); // px per second
  const [autoStyle, setAutoStyle] = useState('cinematic documentary');
  const [autoLoading, setAutoLoading] = useState(false);
  const [autoSummary, setAutoSummary] = useState<string | null>(null);
  const [bgCanvasReady, setBgCanvasReady] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);

  const totalDuration = useMemo(
    () => getTimelineDuration(project.videoClips, project.audioClips),
    [project.videoClips, project.audioClips],
  );

  const activeState = useMemo(
    () => getActiveVideoClipAt(project.videoClips, playhead),
    [project.videoClips, playhead],
  );

  const activeClip = activeState.clip;
  const activeSubtitle = useMemo(
    () => (project.showSubtitles ? getActiveSubtitleAt(project.subtitles, playhead) : null),
    [project.showSubtitles, project.subtitles, playhead],
  );

  const selectedClip = useMemo(
    () => project.videoClips.find((c) => c.id === selectedClipId) ?? activeClip,
    [project.videoClips, selectedClipId, activeClip],
  );

  // Sync HTMLVideoElement position when scrubbing or playing a video clip
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activeClip || activeClip.mediaType !== 'video') return;
    const localTime = clamp(
      activeClip.trimStart + (playhead - activeClip.start) * activeClip.speed,
      0,
      Math.max(0.1, activeClip.sourceDuration),
    );
    if (Math.abs(vid.currentTime - localTime) > 0.35) {
      try {
        vid.currentTime = localTime;
      } catch {
        // ignore seek before ready
      }
    }
    vid.playbackRate = clamp(activeClip.speed, 0.25, 4);
    if (isPlaying) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [activeClip, playhead, isPlaying]);

  // Real-time chroma / background removal preview canvas when strength > 0
  useEffect(() => {
    const strength = project.colorAdjustments.bgRemovalStrength;
    const canvas = bgCanvasRef.current;
    if (!canvas || !activeClip || strength <= 0 || !activeClip.src) {
      setBgCanvasReady(false);
      return;
    }

    const keyHex = project.colorAdjustments.bgRemovalColor.replace('#', '');
    const kr = parseInt(keyHex.slice(0, 2), 16) || 0;
    const kg = parseInt(keyHex.slice(2, 4), 16) || 255;
    const kb = parseInt(keyHex.slice(4, 6), 16) || 0;
    const threshold = strength * 2.4;

    const drawKeyed = (source: CanvasImageSource, w: number, h: number) => {
      canvas.width = Math.min(640, w || 640);
      canvas.height = Math.min(360, h || 360);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const dr = d[i] - kr;
        const dg = d[i + 1] - kg;
        const db = d[i + 2] - kb;
        const dist = Math.sqrt(dr * dr + dg * dg + db * db);
        if (dist < threshold) {
          d[i + 3] = 0;
        } else if (dist < threshold + 38) {
          d[i + 3] = Math.round(((dist - threshold) / 38) * 255);
        }
      }
      ctx.putImageData(imgData, 0, 0);
      setBgCanvasReady(true);
    };

    if (activeClip.mediaType === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => drawKeyed(img, img.naturalWidth, img.naturalHeight);
      img.src = activeClip.src;
    } else if (videoRef.current && videoRef.current.readyState >= 2) {
      drawKeyed(videoRef.current, videoRef.current.videoWidth, videoRef.current.videoHeight);
    }
  }, [activeClip, project.colorAdjustments.bgRemovalStrength, project.colorAdjustments.bgRemovalColor, playhead]);

  const filterCss = useMemo(
    () => getColorGradeFilterCss(project.colorGrade, project.colorAdjustments),
    [project.colorGrade, project.colorAdjustments],
  );

  const transitionStyle: React.CSSProperties = useMemo(() => {
    if (!activeClip || activeState.transitionProgress >= 1) return { opacity: 1 };
    const p = activeState.transitionProgress;
    if (activeClip.transition === 'fade' || activeClip.transition === 'dissolve') {
      return { opacity: p };
    }
    if (activeClip.transition === 'wipe') {
      return { clipPath: `inset(0 ${(1 - p) * 100}% 0 0)` };
    }
    return { opacity: 1 };
  }, [activeClip, activeState.transitionProgress]);

  const updateSelectedClip = (patch: Partial<TimelineClip>) => {
    if (!selectedClip) return;
    onUpdateProject((prev) => ({
      ...prev,
      videoClips: reflowVideoTimeline(
        prev.videoClips.map((c) => (c.id === selectedClip.id ? { ...c, ...patch } : c)),
      ),
    }));
  };

  const updateAdjustments = (patch: Partial<ColorAdjustments>) => {
    onUpdateProject((prev) => ({
      ...prev,
      colorAdjustments: { ...prev.colorAdjustments, ...patch },
    }));
  };

  const handleSplit = () => {
    const target = activeClip;
    if (!target) return;
    const next = splitVideoClipAt(project.videoClips, target.id, playhead);
    if (next.length === project.videoClips.length) {
      onNotify('Move the playhead inside a clip (at least 0.5s from its edges) to split.', 'info');
      return;
    }
    onUpdateProject((prev) => ({ ...prev, videoClips: next }));
    onNotify(`Split "${target.name}" at ${formatShortTime(playhead)}.`, 'success');
  };

  const handleMerge = () => {
    if (!selectedClip) return;
    const next = mergeAdjacentClips(project.videoClips, selectedClip.id);
    if (next.length === project.videoClips.length) {
      onNotify('Select a clip that has another clip immediately after it to merge.', 'info');
      return;
    }
    onUpdateProject((prev) => ({ ...prev, videoClips: next }));
    onNotify('Merged adjacent clips cleanly.', 'success');
  };

  const handleDuplicate = () => {
    if (!selectedClip) return;
    const clone: TimelineClip = {
      ...selectedClip,
      id: uid('vclip'),
      name: `${selectedClip.name} Copy`,
    };
    const idx = project.videoClips.findIndex((c) => c.id === selectedClip.id);
    const next = [...project.videoClips];
    next.splice(idx + 1, 0, clone);
    onUpdateProject((prev) => ({ ...prev, videoClips: reflowVideoTimeline(next) }));
    setSelectedClipId(clone.id);
    onNotify('Duplicated selected clip.', 'success');
  };

  const handleDeleteClip = () => {
    if (!selectedClip) return;
    if (project.videoClips.length <= 1) {
      onNotify('Keep at least one clip on the timeline.', 'info');
      return;
    }
    const next = reflowVideoTimeline(project.videoClips.filter((c) => c.id !== selectedClip.id));
    onUpdateProject((prev) => ({ ...prev, videoClips: next }));
    setSelectedClipId(next[0]?.id ?? null);
    onNotify(`Removed "${selectedClip.name}".`, 'info');
  };

  const handleAutoEdit = async () => {
    setAutoLoading(true);
    setAutoSummary(null);
    try {
      const res = await fetch('/api/ai/auto-edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          style: autoStyle,
          targetDurationSec: Math.round(totalDuration),
          clips: project.videoClips.map((c) => ({
            id: c.id,
            name: c.name,
            duration: c.duration,
            type: c.mediaType,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Auto-Edit failed.');

      const plan = data.plan as {
        summary?: string;
        colorGrade?: ColorGradePreset;
        edits?: Array<{
          clipId: string;
          trimStart: number;
          trimEnd: number;
          speed: number;
          transition: TransitionType;
          rationale: string;
        }>;
      };

      const validGrades: ColorGradePreset[] = [
        'natural',
        'teal_amber',
        'noir',
        'warm_film',
        'vivid',
        'bleach',
      ];
      const nextGrade =
        plan.colorGrade && validGrades.includes(plan.colorGrade)
          ? plan.colorGrade
          : project.colorGrade;

      onUpdateProject((prev) => {
        const editsMap = new Map((plan.edits || []).map((e) => [e.clipId, e]));
        const updatedClips = prev.videoClips.map((clip) => {
          const edit = editsMap.get(clip.id);
          if (!edit) return clip;
          const nextDur = clamp((edit.trimEnd || clip.duration) - (edit.trimStart || 0), 2, 20);
          const validTrans: TransitionType[] = ['cut', 'fade', 'dissolve', 'wipe'];
          return {
            ...clip,
            duration: Number(nextDur.toFixed(2)),
            speed: clamp(edit.speed || 1, 0.5, 2),
            transition: validTrans.includes(edit.transition) ? edit.transition : clip.transition,
            grade: nextGrade,
          };
        });
        return {
          ...prev,
          colorGrade: nextGrade,
          videoClips: reflowVideoTimeline(updatedClips),
        };
      });

      setAutoSummary(plan.summary || 'Applied pacing, transitions, and color grade.');
      onNotify('Smart Auto-Edit applied to your timeline.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Auto-Edit failed.', 'error');
    } finally {
      setAutoLoading(false);
    }
  };

  const handleRulerSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const t = clamp(x / timelineZoom, 0, totalDuration);
    onPlayheadChange(Number(t.toFixed(2)));
  };

  const timelineWidthPx = Math.max(760, Math.ceil(totalDuration + 2) * timelineZoom);

  return (
    <div className="flex flex-col h-full min-h-0 gap-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) onUploadMedia(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Upper workspace: Program Monitor + Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-4 min-h-0">
        {/* Program Monitor */}
        <section
          aria-label="Video program monitor"
          className="bg-[#131518] border border-[#262A32] rounded-xl flex flex-col overflow-hidden"
        >
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[#262A32]">
            <div className="flex items-center gap-2 text-xs text-[#9CA3AF] min-w-0">
              <span className="font-medium text-[#F3F4F6] truncate">
                {activeClip ? activeClip.name : 'Program Monitor'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums whitespace-nowrap">
                {project.fps} FPS
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="aspect-select" className="sr-only">
                Aspect Ratio
              </label>
              <select
                id="aspect-select"
                value={project.aspectRatio}
                onChange={(e) =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    aspectRatio: e.target.value as AspectRatioMode,
                  }))
                }
                className="bg-[#1A1D22] border border-[#2C313C] rounded-md px-2 py-1 text-xs text-[#E5E7EB] font-mono"
              >
                <option value="16:9">16:9</option>
                <option value="9:16">9:16</option>
                <option value="1:1">1:1</option>
                <option value="2.39:1">2.39:1</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  onUpdateProject((prev) => ({ ...prev, showSubtitles: !prev.showSubtitles }))
                }
                aria-pressed={project.showSubtitles}
                aria-label="Toggle subtitle overlay"
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  project.showSubtitles
                    ? 'bg-[#E59500]/20 text-[#F5B041] border border-[#E59500]/40'
                    : 'bg-[#1A1D22] text-[#9CA3AF] border border-[#2C313C] hover:text-white'
                }`}
              >
                <Subtitles className="w-3.5 h-3.5" />
                CC
              </button>
            </div>
          </div>

          {/* Canvas Frame Area */}
          <div className="flex-1 bg-[#090A0C] flex items-center justify-center p-4 min-h-[260px]">
            <div
              data-testid="program-monitor"
              className={`relative w-full mx-auto overflow-hidden rounded-lg bg-[#050506] flex items-center justify-center ${
                ASPECT_CLASSES[project.aspectRatio]
              }`}
              style={{
                backgroundImage:
                  project.colorAdjustments.bgRemovalStrength > 0
                    ? 'linear-gradient(45deg, #1b1e24 25%, transparent 25%), linear-gradient(-45deg, #1b1e24 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b1e24 75%), linear-gradient(-45deg, transparent 75%, #1b1e24 75%)'
                    : undefined,
                backgroundSize: '20px 20px',
                backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
              }}
            >
              {activeClip?.src ? (
                <div
                  className="w-full h-full flex items-center justify-center relative"
                  style={{ ...transitionStyle, opacity: (activeClip.opacity / 100) * (typeof transitionStyle.opacity === 'number' ? transitionStyle.opacity : 1) }}
                >
                  {activeClip.mediaType === 'video' ? (
                    <video
                      ref={videoRef}
                      src={activeClip.src}
                      muted
                      playsInline
                      className={`w-full h-full object-cover ${
                        project.colorAdjustments.bgRemovalStrength > 0 && bgCanvasReady
                          ? 'opacity-0'
                          : 'opacity-100'
                      }`}
                      style={{
                        filter: filterCss,
                        transform: `scale(${activeClip.cropScale}) translate(${activeClip.cropOffsetX}%, ${activeClip.cropOffsetY}%)`,
                      }}
                    />
                  ) : (
                    <img
                      src={activeClip.src}
                      alt={activeClip.name}
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-cover select-none ${
                        project.colorAdjustments.bgRemovalStrength > 0 && bgCanvasReady
                          ? 'opacity-0'
                          : 'opacity-100'
                      }`}
                      style={{
                        filter: filterCss,
                        transform: `scale(${activeClip.cropScale}) translate(${activeClip.cropOffsetX}%, ${activeClip.cropOffsetY}%)`,
                      }}
                    />
                  )}

                  {project.colorAdjustments.bgRemovalStrength > 0 && (
                    <canvas
                      ref={bgCanvasRef}
                      className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                      style={{
                        filter: filterCss,
                        transform: `scale(${activeClip.cropScale}) translate(${activeClip.cropOffsetX}%, ${activeClip.cropOffsetY}%)`,
                      }}
                    />
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 text-[#9CA3AF] p-6 text-center">
                  <Film className="w-10 h-10 opacity-45" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-white">Start your project</p>
                    <p className="text-xs text-[#6B7280]">Upload a video or image to begin editing.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2 rounded-lg bg-[#E59500] text-[#0C0D0F] text-xs font-semibold hover:bg-[#F5A623] transition-colors"
                  >
                    Upload Video or Image
                  </button>
                </div>
              )}

              {/* Subtle Cinematic Vignette */}
              {project.colorAdjustments.vignette > 0 && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: `radial-gradient(circle, transparent 48%, rgba(0,0,0,${
                      project.colorAdjustments.vignette / 115
                    }) 100%)`,
                  }}
                />
              )}

              {/* Active Subtitle Overlay */}
              {activeSubtitle && (
                <div className="pointer-events-none absolute bottom-5 inset-x-6 flex justify-center">
                  <p className="bg-black/75 backdrop-blur-sm text-white text-xs sm:text-sm md:text-base font-medium px-4 py-1.5 rounded-md text-center max-w-[90%] leading-snug shadow-lg">
                    {activeSubtitle.text}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Transport Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t border-[#262A32] bg-[#131518]">
            <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
              <span className="text-[#F3F4F6] font-medium" data-testid="timecode-display">
                {formatTimecode(playhead, project.fps)}
              </span>
              <span className="text-[#6B7280]">/</span>
              <span className="text-[#9CA3AF]">{formatTimecode(totalDuration, project.fps)}</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Skip to start"
                onClick={() => onPlayheadChange(0)}
                className="p-2 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-[#1A1D22] transition-colors"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label={isPlaying ? 'Pause playback' : 'Play timeline'}
                onClick={onTogglePlay}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#E59500] hover:bg-[#F5A623] text-[#0C0D0F] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                aria-label="Skip to end"
                onClick={() => onPlayheadChange(totalDuration)}
                className="p-2 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-[#1A1D22] transition-colors"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-[#9CA3AF] hidden sm:block">
              Grade: <span className="text-[#E5E7EB]">{COLOR_GRADE_LABELS[project.colorGrade]}</span>
            </div>
          </div>
        </section>

        {/* Right Inspector Panel */}
        <aside
          aria-label="Clip and color inspector"
          className="bg-[#131518] border border-[#262A32] rounded-xl flex flex-col overflow-hidden"
        >
          <div className="flex items-center gap-1 p-1.5 border-b border-[#262A32] bg-[#101215]">
            {(
              [
                { id: 'color', label: 'Color & BG', icon: SlidersHorizontal },
                { id: 'transform', label: 'Transform', icon: Crop },
                { id: 'auto', label: 'Auto-Edit', icon: Wand2 },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setInspectorTab(id)}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  inspectorTab === id
                    ? 'bg-[#1F232B] text-white'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          <div className="p-3.5 flex-1 overflow-y-auto space-y-3.5 max-h-[540px]">
            {inspectorTab === 'color' && (
              <>
                <div className="space-y-2">
                  <label htmlFor="color-grade-select" className="block text-xs font-medium text-[#9CA3AF]">
                    Cinematic Color Grade
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(Object.keys(COLOR_GRADE_LABELS) as ColorGradePreset[]).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          onUpdateProject((prev) => ({ ...prev, colorGrade: preset }))
                        }
                        className={`px-2.5 py-2 rounded-lg text-left text-xs border transition-colors truncate ${
                          project.colorGrade === preset
                            ? 'bg-[#E59500]/15 border-[#E59500] text-[#FDE68A]'
                            : 'bg-[#1A1D22] border-[#262A32] text-[#D1D5DB] hover:border-[#3F4656]'
                        }`}
                      >
                        {COLOR_GRADE_LABELS[preset]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 pt-2 border-t border-[#262A32]">
                  {(
                    [
                      { key: 'brightness', label: 'Brightness', min: 50, max: 150, unit: '%' },
                      { key: 'contrast', label: 'Contrast', min: 50, max: 150, unit: '%' },
                      { key: 'saturation', label: 'Saturation', min: 0, max: 200, unit: '%' },
                      { key: 'temperature', label: 'Temperature', min: -50, max: 50, unit: '' },
                      { key: 'vignette', label: 'Vignette', min: 0, max: 100, unit: '%' },
                    ] as const
                  ).map(({ key, label, min, max, unit }) => (
                    <div key={key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <label htmlFor={`adj-${key}`} className="text-[#D1D5DB]">
                          {label}
                        </label>
                        <span className="font-mono tabular-nums text-[#9CA3AF]">
                          {project.colorAdjustments[key]}
                          {unit}
                        </span>
                      </div>
                      <input
                        id={`adj-${key}`}
                        type="range"
                        min={min}
                        max={max}
                        value={project.colorAdjustments[key]}
                        onChange={(e) => updateAdjustments({ [key]: Number(e.target.value) })}
                        className="studio-slider w-full"
                      />
                    </div>
                  ))}
                </div>

                <div className="space-y-3 pt-3 border-t border-[#262A32]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#E5E7EB]">
                      Background Removal (Chroma Key)
                    </span>
                    <input
                      type="color"
                      aria-label="Key background color"
                      value={project.colorAdjustments.bgRemovalColor}
                      onChange={(e) => updateAdjustments({ bgRemovalColor: e.target.value })}
                      className="w-6 h-6 rounded border border-[#2C313C] bg-transparent cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="bg-strength" className="text-[#9CA3AF]">
                        Key Strength
                      </label>
                      <span className="font-mono tabular-nums text-[#9CA3AF]">
                        {project.colorAdjustments.bgRemovalStrength}%
                      </span>
                    </div>
                    <input
                      id="bg-strength"
                      type="range"
                      min={0}
                      max={100}
                      value={project.colorAdjustments.bgRemovalStrength}
                      onChange={(e) =>
                        updateAdjustments({ bgRemovalStrength: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                </div>
              </>
            )}

            {inspectorTab === 'transform' && selectedClip && (
              <div className="space-y-4">
                <div>
                  <p className="text-xs text-[#9CA3AF]">Selected Clip</p>
                  <p className="text-sm font-medium text-[#F3F4F6] truncate mt-0.5">
                    {selectedClip.name}
                  </p>
                </div>

                <div className="space-y-3 pt-2 border-t border-[#262A32]">
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor="clip-dur" className="text-[#D1D5DB]">
                        Duration
                      </label>
                      <span className="font-mono tabular-nums text-[#9CA3AF]">
                        {selectedClip.duration.toFixed(1)}s
                      </span>
                    </div>
                    <input
                      id="clip-dur"
                      type="range"
                      min={1}
                      max={20}
                      step={0.5}
                      value={selectedClip.duration}
                      onChange={(e) => updateSelectedClip({ duration: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor="clip-speed" className="text-[#D1D5DB]">
                        Speed
                      </label>
                      <span className="font-mono tabular-nums text-[#9CA3AF]">
                        {selectedClip.speed.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      id="clip-speed"
                      type="range"
                      min={0.5}
                      max={2.5}
                      step={0.25}
                      value={selectedClip.speed}
                      onChange={(e) => updateSelectedClip({ speed: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor="clip-crop" className="text-[#D1D5DB]">
                        Crop / Zoom
                      </label>
                      <span className="font-mono tabular-nums text-[#9CA3AF]">
                        {selectedClip.cropScale.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      id="clip-crop"
                      type="range"
                      min={1}
                      max={2.2}
                      step={0.02}
                      value={selectedClip.cropScale}
                      onChange={(e) => updateSelectedClip({ cropScale: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor="clip-pan-x" className="text-[#D1D5DB]">
                        Pan X
                      </label>
                      <span className="font-mono tabular-nums text-[#9CA3AF]">
                        {selectedClip.cropOffsetX}%
                      </span>
                    </div>
                    <input
                      id="clip-pan-x"
                      type="range"
                      min={-30}
                      max={30}
                      value={selectedClip.cropOffsetX}
                      onChange={(e) => updateSelectedClip({ cropOffsetX: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor="clip-opacity" className="text-[#D1D5DB]">
                        Opacity
                      </label>
                      <span className="font-mono tabular-nums text-[#9CA3AF]">
                        {selectedClip.opacity}%
                      </span>
                    </div>
                    <input
                      id="clip-opacity"
                      type="range"
                      min={10}
                      max={100}
                      value={selectedClip.opacity}
                      onChange={(e) => updateSelectedClip({ opacity: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                  </div>

                  <div className="space-y-1.5 pt-2">
                    <label htmlFor="clip-transition" className="block text-xs text-[#D1D5DB]">
                      Incoming Transition
                    </label>
                    <select
                      id="clip-transition"
                      value={selectedClip.transition}
                      onChange={(e) =>
                        updateSelectedClip({ transition: e.target.value as TransitionType })
                      }
                      className="w-full bg-[#1A1D22] border border-[#2C313C] rounded-lg px-3 py-2 text-xs text-white"
                    >
                      <option value="cut">Hard Cut</option>
                      <option value="fade">Dip / Fade</option>
                      <option value="dissolve">Cross Dissolve</option>
                      <option value="wipe">Directional Wipe</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {inspectorTab === 'auto' && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <h3 className="text-sm font-semibold text-white">Automatic Video Editing</h3>
                  <p className="text-xs text-[#9CA3AF] leading-relaxed">
                    Let AI evaluate your timeline clips and apply balanced pacing, transitions, and color grading in one step.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auto-style" className="block text-xs text-[#D1D5DB]">
                    Editing Style
                  </label>
                  <select
                    id="auto-style"
                    value={autoStyle}
                    onChange={(e) => setAutoStyle(e.target.value)}
                    className="w-full bg-[#1A1D22] border border-[#2C313C] rounded-lg px-3 py-2 text-xs text-white"
                  >
                    <option value="cinematic documentary">Cinematic Documentary</option>
                    <option value="fast-paced social trailer">Fast-Paced Social Trailer</option>
                    <option value="dramatic noir film">Dramatic Noir Film</option>
                    <option value="warm commercial montage">Warm Commercial Montage</option>
                  </select>
                </div>

                <button
                  type="button"
                  disabled={autoLoading || project.videoClips.length === 0}
                  onClick={handleAutoEdit}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#E59500] hover:bg-[#F5A623] disabled:opacity-50 text-[#0C0D0F] text-xs font-semibold transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  {autoLoading ? 'Analyzing Timeline…' : 'Apply AI Auto-Edit'}
                </button>

                {autoSummary && (
                  <div className="p-3 rounded-lg bg-[#1A1D22] border border-[#2C313C] text-xs text-[#D1D5DB] leading-relaxed">
                    {autoSummary}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Bottom Smart Multi-Track Timeline */}
      <section
        aria-label="Multi-track video timeline"
        className="bg-[#131518] border border-[#262A32] rounded-xl flex flex-col overflow-hidden shrink-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[#262A32]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1F232B] hover:bg-[#2A303C] text-xs font-medium text-white whitespace-nowrap transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              Add Media
            </button>
            <button
              type="button"
              onClick={handleSplit}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-[#1A1D22] text-xs text-[#D1D5DB] hover:text-white whitespace-nowrap transition-colors"
            >
              <Scissors className="w-3.5 h-3.5" />
              Split
            </button>
            <button
              type="button"
              onClick={handleMerge}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-[#1A1D22] text-xs text-[#D1D5DB] hover:text-white whitespace-nowrap transition-colors"
            >
              <Merge className="w-3.5 h-3.5" />
              Merge
            </button>
            <button
              type="button"
              onClick={handleDuplicate}
              aria-label="Duplicate selected clip"
              className="p-1.5 rounded-lg hover:bg-[#1A1D22] text-[#9CA3AF] hover:text-white transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleDeleteClip}
              aria-label="Delete selected clip"
              className="p-1.5 rounded-lg hover:bg-red-500/15 text-[#9CA3AF] hover:text-red-400 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#9CA3AF]">
            <Layers className="w-3.5 h-3.5" />
            <label htmlFor="timeline-zoom">Zoom</label>
            <input
              id="timeline-zoom"
              type="range"
              min={18}
              max={80}
              value={timelineZoom}
              onChange={(e) => setTimelineZoom(Number(e.target.value))}
              className="studio-slider w-20"
            />
          </div>
        </div>

        {/* Scrollable Lanes */}
        <div className="overflow-x-auto px-4 pb-3 pt-1">
          <div className="relative" style={{ width: `${timelineWidthPx}px` }}>
            {/* Timecode Ruler */}
            <div
              onClick={handleRulerSeek}
              role="slider"
              tabIndex={0}
              aria-label="Timeline playhead scrubber"
              aria-valuemin={0}
              aria-valuemax={totalDuration}
              aria-valuenow={playhead}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') onPlayheadChange(clamp(playhead + 1, 0, totalDuration));
                if (e.key === 'ArrowLeft') onPlayheadChange(clamp(playhead - 1, 0, totalDuration));
              }}
              className="h-6 border-b border-[#262A32] relative cursor-ew-resize select-none"
            >
              {Array.from({ length: Math.ceil(totalDuration) + 2 }).map((_, sec) => (
                <div
                  key={sec}
                  className="absolute top-0 h-full border-l border-[#262A32] pl-1 text-[10px] font-mono tabular-nums text-[#6B7280]"
                  style={{ left: `${sec * timelineZoom}px` }}
                >
                  {sec % 2 === 0 ? `${sec}s` : ''}
                </div>
              ))}
            </div>

            {/* Video Lane */}
            <div className="flex flex-col gap-1.5 py-2">
              <div className="relative h-14 bg-[#0E1013] rounded-lg border border-[#1E222A] flex items-center">
                {project.videoClips.length === 0 ? (
                  <span className="text-xs text-[#6B7280] px-4">
                    Timeline is empty — click Add Media to upload videos or images.
                  </span>
                ) : null}
                {project.videoClips.map((clip) => {
                  const isSel = selectedClip?.id === clip.id;
                  return (
                    <button
                      key={clip.id}
                      type="button"
                      onClick={() => {
                        setSelectedClipId(clip.id);
                        onPlayheadChange(clip.start + 0.1);
                      }}
                      className={`absolute top-1 bottom-1 rounded-md overflow-hidden border text-left transition-colors group ${
                        isSel
                          ? 'border-[#E59500] ring-1 ring-[#E59500]/50'
                          : 'border-[#334155] hover:border-[#60A5FA]'
                      }`}
                      style={{
                        left: `${clip.start * timelineZoom}px`,
                        width: `${Math.max(44, clip.duration * timelineZoom - 2)}px`,
                      }}
                    >
                      {clip.mediaType === 'image' && clip.src ? (
                        <img
                          src={clip.src}
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:opacity-70 transition-opacity"
                        />
                      ) : (
                        <div className="absolute inset-0 bg-[#1E3A5F]" />
                      )}
                      <div className="relative z-10 h-full flex flex-col justify-between p-1.5 bg-gradient-to-r from-black/75 via-black/40 to-transparent">
                        <span className="text-[11px] font-medium text-white truncate leading-tight">
                          {clip.name}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums text-[#E5E7EB]/85">
                          {clip.duration.toFixed(1)}s · {clip.transition}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Separate Audio Track Lanes (prevents overlapping clips) */}
              {project.audioTracks.map((trk) => {
                const clips = project.audioClips.filter((ac) => ac.trackId === trk.id);
                if (clips.length === 0) return null;
                const styleClass =
                  trk.kind === 'music'
                    ? 'bg-[#0F2922] border-[#10B981]/40 text-[#6EE7B7]'
                    : trk.kind === 'voiceover'
                      ? 'bg-[#2B2012] border-[#E59500]/45 text-[#FCD34D]'
                      : 'bg-[#122030] border-[#38BDF8]/40 text-[#7DD3FC]';
                return (
                  <div
                    key={trk.id}
                    className="relative h-6 bg-[#0E1013] rounded-md border border-[#1E222A]"
                  >
                    {clips.map((ac) => (
                      <div
                        key={ac.id}
                        className={`absolute top-0.5 bottom-0.5 rounded border px-2 flex items-center overflow-hidden ${styleClass}`}
                        style={{
                          left: `${ac.start * timelineZoom}px`,
                          width: `${Math.max(40, ac.duration * timelineZoom - 2)}px`,
                        }}
                      >
                        <span className="text-[10px] font-medium truncate">{ac.name}</span>
                      </div>
                    ))}
                  </div>
                );
              })}

              {/* Subtitle Strip */}
              <div className="relative h-6 bg-[#0E1013] rounded-lg border border-[#1E222A]">
                {project.subtitles.map((sub) => (
                  <div
                    key={sub.id}
                    className="absolute top-0.5 bottom-0.5 rounded bg-[#2B2418] border border-[#E59500]/40 px-1.5 flex items-center overflow-hidden"
                    style={{
                      left: `${sub.start * timelineZoom}px`,
                      width: `${Math.max(28, (sub.end - sub.start) * timelineZoom - 2)}px`,
                    }}
                  >
                    <span className="text-[10px] text-[#FCD34D] truncate">{sub.text}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Playhead Needle */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#E59500] z-20"
              style={{ left: `${playhead * timelineZoom}px` }}
            >
              <div className="w-2.5 h-2.5 -ml-[4.5px] rounded-b-sm bg-[#E59500]" />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
