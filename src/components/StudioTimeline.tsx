import React, { useRef, useState } from 'react';
import {
  Copy,
  Eye,
  Film,
  Lock,
  Merge,
  Minus,
  MousePointer2,
  Plus,
  Redo2,
  Scissors,
  Subtitles,
  Trash2,
  Type,
  Undo2,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { StudioProject, TimelineClip } from '../types/studio';
import {
  formatTimecode,
  getTimelineDuration,
  mergeAdjacentClips,
  reflowVideoTimeline,
  reorderVideoClips,
  splitVideoClipAt,
  uid,
} from '../utils/studioLogic';

interface StudioTimelineProps {
  project: StudioProject;
  playhead: number;
  selectedClipId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSelectClip: (id: string | null) => void;
  onSeek: (time: number) => void;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject, recordUndo?: boolean) => void;
  onAddMediaClick: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

function formatRulerSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const StudioTimeline: React.FC<StudioTimelineProps> = ({
  project,
  playhead,
  selectedClipId,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSelectClip,
  onSeek,
  onUpdateProject,
  onAddMediaClick,
  onNotify,
}) => {
  const [pxPerSec, setPxPerSec] = useState(56);
  const [dragClipId, setDragClipId] = useState<string | null>(null);
  const rulerRef = useRef<HTMLDivElement>(null);

  const totalDur = Math.max(16, getTimelineDuration(project.videoClips, project.audioClips) + 8);
  const timelineWidth = Math.max(960, Math.round(totalDur * pxPerSec));

  const activeClip =
    project.videoClips.find((c) => c.id === selectedClipId) ||
    project.videoClips.find((c) => playhead >= c.start && playhead < c.start + c.duration) ||
    project.videoClips[0] ||
    null;

  // Smooth CapCut pointer scrubbing on ruler
  const scrubToClientX = (clientX: number) => {
    const el = rulerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, clientX - rect.left);
    onSeek(Number((x / pxPerSec).toFixed(2)));
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    scrubToClientX(e.clientX);
    const onMove = (ev: PointerEvent) => scrubToClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // CapCut drag-to-trim right edge handle on video clips
  const handleTrimEdgeStart = (clip: TimelineClip, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const initialDur = clip.duration;
    onSelectClip(clip.id);

    const onMove = (ev: PointerEvent) => {
      const deltaSec = (ev.clientX - startX) / pxPerSec;
      const nextDur = Math.max(0.6, Math.min(Math.max(initialDur + 30, clip.sourceDuration || 120), initialDur + deltaSec));
      onUpdateProject(
        (p) => ({
          ...p,
          videoClips: reflowVideoTimeline(
            p.videoClips.map((c) =>
              c.id === clip.id ? { ...c, duration: Number(nextDur.toFixed(2)) } : c,
            ),
          ),
        }),
        false,
      );
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleSplit = () => {
    if (!activeClip) return;
    const next = splitVideoClipAt(project.videoClips, activeClip.id, playhead);
    if (next === project.videoClips) {
      onNotify('Move playhead inside the selected clip to split.', 'info');
      return;
    }
    onUpdateProject((p) => ({ ...p, videoClips: next }), true);
    onNotify('Clip split at playhead.', 'success');
  };

  const handleShorten = () => {
    if (!activeClip) return;
    if (activeClip.duration <= 1.2) {
      onNotify('Clip is already at minimum duration.', 'info');
      return;
    }
    onUpdateProject(
      (p) => ({
        ...p,
        videoClips: reflowVideoTimeline(
          p.videoClips.map((c) =>
            c.id === activeClip.id
              ? { ...c, duration: Number(Math.max(0.8, c.duration - 1).toFixed(2)) }
              : c,
          ),
        ),
      }),
      true,
    );
  };

  const handleMerge = () => {
    if (!activeClip) return;
    const next = mergeAdjacentClips(project.videoClips, activeClip.id);
    if (next === project.videoClips) {
      onNotify('Select a clip with another clip directly after it to merge.', 'info');
      return;
    }
    onUpdateProject((p) => ({ ...p, videoClips: next }), true);
    onNotify('Merged adjacent clips.', 'success');
  };

  const handleDuplicate = () => {
    if (!activeClip) return;
    const copy: TimelineClip = {
      ...activeClip,
      id: uid('vclip'),
      name: `${activeClip.name} Copy`,
    };
    const idx = project.videoClips.findIndex((c) => c.id === activeClip.id);
    const next = [...project.videoClips];
    next.splice(idx + 1, 0, copy);
    onUpdateProject((p) => ({ ...p, videoClips: reflowVideoTimeline(next) }), true);
    onSelectClip(copy.id);
  };

  const handleDelete = () => {
    if (!activeClip) return;
    onUpdateProject(
      (p) => ({
        ...p,
        videoClips: reflowVideoTimeline(p.videoClips.filter((c) => c.id !== activeClip.id)),
      }),
      true,
    );
    onSelectClip(null);
  };

  const handleAddQuickTitle = () => {
    onUpdateProject(
      (p) => ({
        ...p,
        textOverlays: [
          ...(p.textOverlays || []),
          {
            id: uid('txt'),
            text: 'NEW TITLE',
            start: Number(playhead.toFixed(2)),
            duration: 3.5,
            animation: 'slide_up',
            color: '#FFFFFF',
            fontSize: 40,
            yPercent: 50,
          },
        ],
      }),
      true,
    );
    onNotify('Added title overlay. Edit in the Animation/Text tab.', 'info');
  };

  const tickMarks = Array.from({ length: Math.ceil(totalDur) + 1 }, (_, i) => i);

  return (
    <section
      aria-label="Multitrack editing timeline"
      className="h-full flex flex-col bg-[#1C1C1E] rounded-lg border border-[#2A2A2E] select-none overflow-hidden"
    >
      {/* CapCut Desktop Timeline Toolbar */}
      <div className="h-9 px-3 border-b border-[#2A2A2E] bg-[#1C1C1E] flex items-center justify-between gap-2 overflow-x-auto shrink-0">
        <div className="flex items-center gap-0.5 shrink-0">
          <span className="p-1.5 rounded bg-[#2A2A2F] text-[#E4E4E7]" title="Select tool">
            <MousePointer2 className="w-3.5 h-3.5" />
          </span>

          <div className="w-px h-4 bg-[#323238] mx-1.5" />

          <button
            type="button"
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            onClick={onUndo}
            className="p-1.5 rounded hover:bg-[#2A2A2F] disabled:opacity-30 text-[#D4D4D8]"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            onClick={onRedo}
            className="p-1.5 rounded hover:bg-[#2A2A2F] disabled:opacity-30 text-[#D4D4D8]"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={!activeClip}
            onClick={handleSplit}
            title="Split clip at playhead"
            className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#2A2A2F] disabled:opacity-35 text-[11px] text-[#E4E4E7]"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Split</span>
          </button>
          <button
            type="button"
            disabled={!activeClip}
            onClick={handleShorten}
            title="Trim clip end by 1 second"
            className="flex items-center gap-1 px-1.5 py-1 rounded hover:bg-[#2A2A2F] disabled:opacity-35 text-[11px] text-[#E4E4E7]"
          >
            <Minus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Trim</span>
          </button>
          <button
            type="button"
            disabled={!activeClip}
            onClick={handleDelete}
            title="Delete selected clip"
            className="p-1.5 rounded hover:bg-red-950/60 disabled:opacity-35 text-[#E4E4E7] hover:text-red-300"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!activeClip}
            onClick={handleMerge}
            title="Merge with next clip"
            className="p-1.5 rounded hover:bg-[#2A2A2F] disabled:opacity-35 text-[#E4E4E7]"
          >
            <Merge className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!activeClip}
            onClick={handleDuplicate}
            title="Duplicate clip"
            className="p-1.5 rounded hover:bg-[#2A2A2F] disabled:opacity-35 text-[#E4E4E7]"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-[#323238] mx-1.5" />

          <button
            type="button"
            onClick={onAddMediaClick}
            className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#2A2A2F] text-[11px] text-[#E4E4E7]"
          >
            <Plus className="w-3 h-3 text-[#00D4DA]" />
            <span>Media</span>
          </button>
          <button
            type="button"
            onClick={handleAddQuickTitle}
            className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#2A2A2F] text-[11px] text-[#E4E4E7]"
          >
            <Type className="w-3 h-3 text-[#FB923C]" />
            <span>Text</span>
          </button>
        </div>

        {/* CapCut Zoom Slider */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            aria-label="Zoom out timeline"
            onClick={() => setPxPerSec((v) => Math.max(20, v - 10))}
            className="p-1 rounded text-[#A1A1AA] hover:text-white"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            aria-label="Timeline zoom"
            min={20}
            max={120}
            value={pxPerSec}
            onChange={(e) => setPxPerSec(Number(e.target.value))}
            className="studio-slider w-24 hidden sm:block"
          />
          <button
            type="button"
            aria-label="Zoom in timeline"
            onClick={() => setPxPerSec((v) => Math.min(120, v + 10))}
            className="p-1 rounded text-[#A1A1AA] hover:text-white"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tracks Viewport */}
      <div className="flex-1 min-h-0 flex overflow-y-auto overflow-x-hidden">
        {/* Track Controls Column (CapCut lock / eye / audio icons) */}
        <div className="w-24 sm:w-28 shrink-0 bg-[#1A1A1C] border-r border-[#26262B] flex flex-col h-fit min-h-full">
          <div className="h-6 border-b border-[#26262B]" />
          <div className="h-7 px-2 border-b border-[#222226] flex items-center gap-1.5 text-[10px] text-[#A1A1AA]">
            <Type className="w-3 h-3 text-[#FB923C] shrink-0" />
            <span className="truncate">Text</span>
          </div>
          <div className="h-14 px-2 border-b border-[#222226] flex items-center justify-between text-[10px] text-[#D4D4D8]">
            <span className="flex items-center gap-1 truncate">
              <Film className="w-3 h-3 text-[#00D4DA] shrink-0" />
              Main
            </span>
            <span className="hidden sm:flex items-center gap-1 text-[#71717A]">
              <Lock className="w-2.5 h-2.5" />
              <Eye className="w-2.5 h-2.5" />
            </span>
          </div>
          {project.audioTracks.map((tr) => (
            <div
              key={tr.id}
              className="h-8 px-2 border-b border-[#222226] flex items-center gap-1.5 text-[10px] text-[#A1A1AA]"
            >
              <Volume2 className="w-3 h-3 text-[#2DD4BF] shrink-0" />
              <span className={`truncate ${tr.muted ? 'line-through opacity-50' : ''}`}>
                {tr.name}
              </span>
            </div>
          ))}
          <div className="h-7 px-2 flex items-center gap-1.5 text-[10px] text-[#A1A1AA]">
            <Subtitles className="w-3 h-3 text-[#60A5FA] shrink-0" />
            <span className="truncate">Captions</span>
          </div>
        </div>

        {/* Scrollable Track Grid */}
        <div className="flex-1 overflow-auto relative bg-[#141416]">
          <div className="relative min-w-full" style={{ width: timelineWidth }}>
            {/* Draggable Time Ruler (00:00  |00:03  |00:06) */}
            <div
              ref={rulerRef}
              onPointerDown={handleRulerPointerDown}
              className="h-6 border-b border-[#26262B] bg-[#18181B] relative cursor-ew-resize touch-none"
            >
              {tickMarks.map((sec) => {
                const isMajor = sec % 3 === 0 || (pxPerSec >= 80 && sec % 2 === 0);
                return (
                  <div
                    key={sec}
                    className={`absolute bottom-0 border-l ${
                      isMajor ? 'top-1 border-[#52525B]' : 'top-3.5 border-[#2E2E34]'
                    }`}
                    style={{ left: sec * pxPerSec }}
                  >
                    {isMajor && (
                      <span className="pl-1 text-[9px] font-mono tabular-nums text-[#8E8E93]">
                        {formatRulerSec(sec)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Text / Titles Lane */}
            <div className="h-7 border-b border-[#202024] relative">
              {(project.textOverlays || []).map((ov) => (
                <div
                  key={ov.id}
                  onClick={() => onSeek(ov.start)}
                  className="absolute top-1 bottom-1 rounded px-2 flex items-center bg-[#9A3412]/75 border border-[#FB923C]/80 text-[10px] font-medium text-[#FFEDD5] truncate cursor-pointer"
                  style={{
                    left: ov.start * pxPerSec,
                    width: Math.max(28, ov.duration * pxPerSec),
                  }}
                >
                  {ov.text}
                </div>
              ))}
            </div>

            {/* Main Video Lane — CapCut teal clip header bar + crisp white selection frame */}
            <div className="h-14 border-b border-[#202024] relative bg-[#121214]">
              {project.videoClips.length === 0 ? (
                <div className="absolute inset-0 flex items-center px-4 text-[11px] text-[#52525B]">
                  Drag media here or click Import to build your edit
                </div>
              ) : (
                project.videoClips.map((clip) => {
                  const selected = selectedClipId === clip.id;
                  const widthPx = Math.max(64, clip.duration * pxPerSec - 2);
                  return (
                    <div
                      key={clip.id}
                      draggable
                      onDragStart={() => setDragClipId(clip.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragClipId && dragClipId !== clip.id) {
                          onUpdateProject(
                            (p) => ({
                              ...p,
                              videoClips: reorderVideoClips(p.videoClips, dragClipId, clip.id),
                            }),
                            true,
                          );
                        }
                        setDragClipId(null);
                      }}
                      onClick={() => {
                        onSelectClip(clip.id);
                        onSeek(clip.start);
                      }}
                      className={`group absolute top-1 bottom-1 rounded-[5px] overflow-hidden cursor-grab active:cursor-grabbing flex flex-col transition-shadow ${
                        selected
                          ? 'ring-[1.5px] ring-white shadow-lg'
                          : 'ring-1 ring-[#3A4A4D] hover:ring-[#00C4CC]/80'
                      }`}
                      style={{
                        left: clip.start * pxPerSec,
                        width: widthPx,
                      }}
                    >
                      {/* Authentic CapCut Teal Top Title Bar */}
                      <div className="h-4 px-1.5 bg-[#0D6E73] text-[9px] font-medium text-white flex items-center justify-between gap-2 shrink-0">
                        <span className="truncate">{clip.name}</span>
                        <span className="font-mono text-[#CCFBF1] shrink-0">
                          {formatTimecode(clip.duration, project.fps)}
                        </span>
                      </div>

                      {/* Filmstrip / Clip Body */}
                      <div className="relative flex-1 bg-[#18292B] flex overflow-hidden">
                        {clip.src && clip.mediaType === 'image' ? (
                          <div
                            className="w-full h-full bg-repeat-x bg-left bg-cover opacity-90"
                            style={{
                              backgroundImage: `url(${clip.src})`,
                              backgroundSize: 'auto 100%',
                            }}
                          />
                        ) : (
                          <div className="w-full h-full px-2 flex items-center text-[10px] text-[#A1E6E9]/80 font-mono">
                            {clip.duration.toFixed(1)}s{clip.speed !== 1 ? ` · ${clip.speed}x` : ''}
                            {clip.stabilize ? ' · STAB' : ''}
                          </div>
                        )}
                      </div>

                      {/* Right-edge drag-to-trim handle */}
                      <div
                        title="Drag to trim duration"
                        onPointerDown={(e) => handleTrimEdgeStart(clip, e)}
                        className={`absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize flex items-center justify-center ${
                          selected ? 'bg-white' : 'bg-white/25 opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        <div className="w-0.5 h-4 rounded-full bg-[#0E0E10]" />
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Per-Track Audio Lanes with mini waveform bars */}
            {project.audioTracks.map((tr) => (
              <div key={tr.id} className="h-8 border-b border-[#202024] relative">
                {project.audioClips
                  .filter((ac) => ac.trackId === tr.id)
                  .map((ac) => {
                    const widthPx = Math.max(32, ac.duration * pxPerSec - 2);
                    const bars = (ac.peaks && ac.peaks.length > 0 ? ac.peaks : [0.3, 0.7, 0.4, 0.8, 0.5]).slice(
                      0,
                      Math.max(6, Math.floor(widthPx / 5)),
                    );
                    return (
                      <div
                        key={ac.id}
                        onClick={() => onSeek(ac.start)}
                        className={`absolute top-1 bottom-1 rounded px-2 overflow-hidden flex items-center border cursor-pointer ${
                          tr.muted
                            ? 'bg-[#1D1D20] border-[#2E2E34] text-[#71717A]'
                            : 'bg-[#134E4A] border-[#2DD4BF]/70 text-[#CCFBF1]'
                        }`}
                        style={{ left: ac.start * pxPerSec, width: widthPx }}
                      >
                        <div className="pointer-events-none absolute inset-x-1 bottom-0.5 top-2 flex items-end gap-[2px] opacity-35">
                          {bars.map((pk, idx) => (
                            <span
                              key={idx}
                              className="flex-1 bg-[#5EEAD4] rounded-t-[1px]"
                              style={{ height: `${Math.max(18, Math.round(pk * 100))}%` }}
                            />
                          ))}
                        </div>
                        <span className="relative text-[10px] font-medium truncate drop-shadow">
                          {ac.name}
                        </span>
                      </div>
                    );
                  })}
              </div>
            ))}

            {/* Captions / Subtitle Lane */}
            <div className="h-7 relative">
              {project.subtitles.map((cue) => (
                <div
                  key={cue.id}
                  onClick={() => onSeek(cue.start)}
                  className="absolute top-1 bottom-1 rounded px-1.5 flex items-center bg-[#1E3A5F]/75 border border-[#60A5FA]/65 text-[10px] text-[#DBEAFE] truncate cursor-pointer"
                  style={{
                    left: cue.start * pxPerSec,
                    width: Math.max(22, (cue.end - cue.start) * pxPerSec - 1),
                  }}
                >
                  {cue.text}
                </div>
              ))}
            </div>

            {/* White CapCut Playhead with Shield Cap */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-[1.5px] bg-white shadow-[0_0_6px_rgba(255,255,255,0.6)] z-10"
              style={{ left: playhead * pxPerSec }}
            >
              <div className="w-2.5 h-3 -ml-[4.25px] bg-white rounded-t-[2px] rounded-b-[4px] -mt-0.5" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
