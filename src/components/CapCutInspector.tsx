import React, { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  AiActionCommand,
  ChatSession,
  ColorGradePreset,
  StudioProject,
  TextAnimation,
  TextOverlay,
  TimelineClip,
  TransitionType,
} from '../types/studio';
import { COLOR_GRADE_LABELS, getTimelineDuration, uid } from '../utils/studioLogic';
import { RELIGHT_PRESETS, RelightCategory } from '../utils/relightPresets';
import { AiChatPanel } from './AiChatPanel';

export type InspectorTab = 'video' | 'animation' | 'adjustment' | 'audio' | 'ai';
export type VideoSubTab = 'basic' | 'cutout' | 'relight';

interface CapCutInspectorProps {
  activeTab: InspectorTab;
  videoSubTab: VideoSubTab;
  onTabChange: (tab: InspectorTab) => void;
  onVideoSubTabChange: (sub: VideoSubTab) => void;
  project: StudioProject;
  playhead: number;
  selectedClipId: string | null;
  chatSessions: ChatSession[];
  activeChatId: string;
  onChatSessionsChange: (sessions: ChatSession[], id: string) => void;
  onExecuteAiAction: (
    action: AiActionCommand,
    file: File | null,
  ) => Promise<{ note?: string; audioUrl?: string; imageUrl?: string }>;
  onAddImageToTimeline: (url: string, name: string) => void;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject, recordUndo?: boolean) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
  onCloseMobile?: () => void;
}

const FILTER_SWATCHES: Array<{ id: ColorGradePreset; gradient: string }> = [
  { id: 'natural', gradient: 'from-neutral-600 via-neutral-500 to-neutral-700' },
  { id: 'teal_amber', gradient: 'from-teal-700 via-cyan-600 to-amber-500' },
  { id: 'noir', gradient: 'from-zinc-900 via-zinc-500 to-zinc-200' },
  { id: 'warm_film', gradient: 'from-amber-800 via-orange-600 to-yellow-500' },
  { id: 'vivid', gradient: 'from-sky-500 via-emerald-500 to-rose-500' },
  { id: 'bleach', gradient: 'from-slate-700 via-slate-500 to-stone-400' },
];

const RELIGHT_CATEGORIES: RelightCategory[] = ['Facial', 'Ambient', 'Creative'];

export const CapCutInspector: React.FC<CapCutInspectorProps> = ({
  activeTab,
  videoSubTab,
  onTabChange,
  onVideoSubTabChange,
  project,
  playhead,
  selectedClipId,
  chatSessions,
  activeChatId,
  onChatSessionsChange,
  onExecuteAiAction,
  onAddImageToTimeline,
  onUpdateProject,
  onNotify,
  onCloseMobile,
}) => {
  const [relightCategory, setRelightCategory] = useState<RelightCategory | 'All'>('Ambient');
  const [newTitleText, setNewTitleText] = useState('');
  const [newTitleAnim, setNewTitleAnim] = useState<TextAnimation>('slide_up');
  const [newTitleColor, setNewTitleColor] = useState('#FFFFFF');
  const [newTitleDur, setNewTitleDur] = useState(4);
  const [newTitleY, setNewTitleY] = useState(50);
  const [autoStyle, setAutoStyle] = useState('cinematic');
  const [autoLoading, setAutoLoading] = useState(false);

  const selectedClip =
    project.videoClips.find((c) => c.id === selectedClipId) ||
    project.videoClips.find((c) => playhead >= c.start && playhead < c.start + c.duration) ||
    project.videoClips[0] ||
    null;

  const totalDur = getTimelineDuration(project.videoClips, project.audioClips);
  const activeRelightId = project.relightPreset || 'none';
  const relightIntensity = project.relightIntensity ?? 75;

  const updateSelectedClip = (patch: Partial<TimelineClip>) => {
    if (!selectedClip) return;
    onUpdateProject(
      (prev) => ({
        ...prev,
        videoClips: prev.videoClips.map((c) => (c.id === selectedClip.id ? { ...c, ...patch } : c)),
      }),
      true,
    );
  };

  const resetColorAdjustments = () => {
    onUpdateProject(
      (p) => ({
        ...p,
        colorGrade: 'natural',
        relightPreset: 'none',
        colorAdjustments: {
          brightness: 100,
          contrast: 100,
          saturation: 100,
          temperature: 0,
          vignette: 0,
          bgRemovalStrength: 0,
          bgRemovalColor: '#00ff00',
        },
      }),
      true,
    );
  };

  const handleAddTitle = () => {
    const text = newTitleText.trim();
    if (!text) return;
    const overlay: TextOverlay = {
      id: uid('txt'),
      text,
      start: Number(playhead.toFixed(2)),
      duration: Math.max(1, Number(newTitleDur) || 4),
      animation: newTitleAnim,
      color: newTitleColor,
      fontSize: 42,
      yPercent: newTitleY,
    };
    onUpdateProject(
      (prev) => ({ ...prev, textOverlays: [...(prev.textOverlays || []), overlay] }),
      true,
    );
    setNewTitleText('');
    onNotify(`Added "${text}" to timeline.`, 'success');
  };

  const handleAutoEdit = async () => {
    if (project.videoClips.length === 0) {
      onNotify('Import a video or image onto the timeline first.', 'info');
      return;
    }
    setAutoLoading(true);
    try {
      const res = await fetch('/api/ai/auto-edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          style: autoStyle,
          targetDurationSec: Math.round(totalDur),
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
      const plan = data.plan;
      if (!plan) throw new Error('Invalid Auto-Edit plan.');

      onUpdateProject((prev) => {
        const editsMap = new Map<
          string,
          { speed?: number; transition?: TransitionType; trimStart?: number; trimEnd?: number }
        >(
          (plan.edits || []).map(
            (e: { clipId: string; speed?: number; transition?: TransitionType; trimStart?: number; trimEnd?: number }) => [
              e.clipId,
              e,
            ],
          ),
        );
        let cursor = 0;
        const nextClips = prev.videoClips.map((c) => {
          const edit = editsMap.get(c.id);
          if (!edit) {
            const kept = { ...c, start: Number(cursor.toFixed(2)) };
            cursor += kept.duration;
            return kept;
          }
          const nextDur = Math.max(
            1.5,
            edit.trimEnd && edit.trimEnd > (edit.trimStart || 0)
              ? edit.trimEnd - (edit.trimStart || 0)
              : c.duration,
          );
          const updated: TimelineClip = {
            ...c,
            start: Number(cursor.toFixed(2)),
            duration: Number(nextDur.toFixed(2)),
            speed: edit.speed && edit.speed >= 0.5 && edit.speed <= 2.5 ? edit.speed : c.speed,
            transition: (['cut', 'fade', 'dissolve', 'wipe'].includes(edit.transition || '')
              ? edit.transition
              : c.transition) as TransitionType,
          };
          cursor += updated.duration;
          return updated;
        });
        const nextGrade = (['natural', 'teal_amber', 'noir', 'warm_film', 'vivid', 'bleach'].includes(plan.colorGrade)
          ? plan.colorGrade
          : prev.colorGrade) as ColorGradePreset;
        return { ...prev, videoClips: nextClips, colorGrade: nextGrade };
      }, true);
      onNotify(plan.summary || 'Smart Auto-Edit applied.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Auto-Edit failed.', 'error');
    } finally {
      setAutoLoading(false);
    }
  };

  const TABS: Array<{ id: InspectorTab; label: string }> = [
    { id: 'video', label: 'Video' },
    { id: 'animation', label: 'Animation' },
    { id: 'adjustment', label: 'Adjustment' },
    { id: 'audio', label: 'Audio' },
    { id: 'ai', label: 'AI' },
  ];

  // Show all 8 Relight swatches so the 4x2 CapCut grid always looks complete and balanced
  const orderedRelight =
    relightCategory === 'All'
      ? RELIGHT_PRESETS
      : [
          RELIGHT_PRESETS[0],
          ...RELIGHT_PRESETS.slice(1).sort((a, b) =>
            a.category === relightCategory && b.category !== relightCategory
              ? -1
              : b.category === relightCategory && a.category !== relightCategory
                ? 1
                : 0,
          ),
        ];

  return (
    <aside
      aria-label="Details and AI Assistant"
      className="h-full flex flex-col bg-[#1C1C1E] rounded-lg border border-[#2A2A2E] min-w-0 overflow-hidden"
    >
      {/* CapCut Desktop Top Inspector Tabs with Cyan Underline */}
      <div className="h-10 px-3 border-b border-[#2A2A2E] flex items-center gap-4 shrink-0 overflow-x-auto">
        {TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`relative h-full flex items-center gap-1 text-[12px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                active ? 'text-[#00D4DA]' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {t.id === 'ai' && <Sparkles className="w-3 h-3 text-[#00D4DA]" />}
              <span>{t.label}</span>
              {active && (
                <span className="absolute bottom-0 inset-x-0 h-[2px] rounded-full bg-[#00D4DA]" />
              )}
            </button>
          );
        })}
      </div>

      {/* Body */}
      {activeTab === 'ai' ? (
        <div className="flex-1 min-h-0">
          <AiChatPanel
            project={project}
            sessions={chatSessions}
            activeSessionId={activeChatId}
            onSessionsChange={onChatSessionsChange}
            onExecuteAction={onExecuteAiAction}
            onAddImageToTimeline={onAddImageToTimeline}
            onNotify={onNotify}
            onClose={onCloseMobile}
          />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-3.5 text-xs">
          {/* VIDEO TAB — Segmented Sub-tabs: Basic | Cutout | Relight */}
          {activeTab === 'video' && (
            <>
              <div className="grid grid-cols-3 p-0.5 rounded-md bg-[#262629] border border-[#323236]">
                {(
                  [
                    { id: 'basic', label: 'Basic' },
                    { id: 'cutout', label: 'Cutout' },
                    { id: 'relight', label: 'Relight' },
                  ] as const
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => onVideoSubTabChange(sub.id)}
                    className={`py-1 rounded text-[11px] font-medium transition-colors ${
                      videoSubTab === sub.id
                        ? 'bg-[#38383E] text-white'
                        : 'text-[#8E8E93] hover:text-[#D4D4D8]'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {/* RELIGHT SUB-TAB (Matches User Screenshot!) */}
              {videoSubTab === 'relight' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#00D4DA]" />
                      <span className="text-[12px] font-semibold text-white">Relight</span>
                      <span className="px-1.5 py-0.5 rounded bg-[#2C2C30] text-[9px] font-semibold text-[#D4D4D8]">
                        Studio
                      </span>
                    </div>
                    {activeRelightId !== 'none' && (
                      <button
                        type="button"
                        onClick={() => onUpdateProject((p) => ({ ...p, relightPreset: 'none' }), true)}
                        className="text-[10px] text-[#00D4DA] hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  {/* Category Pills: Facial | Ambient | Creative */}
                  <div className="flex items-center gap-1.5">
                    {RELIGHT_CATEGORIES.map((cat) => {
                      const active = relightCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setRelightCategory(cat)}
                          className={`px-3 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                            active
                              ? 'border-[#00C4CC] bg-[#00C4CC]/10 text-[#00D4DA]'
                              : 'border-transparent bg-[#2A2A2E] text-[#D4D4D8] hover:text-white'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>

                  {/* 4-Column CapCut Relight Swatch Grid */}
                  <div className="grid grid-cols-4 gap-2">
                    {orderedRelight.map((preset) => {
                      const selected = activeRelightId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            onUpdateProject(
                              (p) => ({
                                ...p,
                                relightPreset: preset.id,
                                relightIntensity: p.relightIntensity ?? 75,
                              }),
                              true,
                            );
                            if (preset.id !== 'none') {
                              onNotify(`Applied Relight: ${preset.label}`, 'success');
                            }
                          }}
                          className="group flex flex-col items-center gap-1 min-w-0"
                        >
                          <div
                            className={`relative w-full aspect-square rounded-md overflow-hidden flex items-center justify-center transition-all ${
                              selected
                                ? 'ring-[1.5px] ring-[#00D4DA] ring-offset-1 ring-offset-[#1C1C1E]'
                                : 'border border-[#323238] group-hover:border-[#52525B]'
                            }`}
                            style={{ background: preset.swatchGradient }}
                          >
                            {preset.id === 'none' ? (
                              <Ban className="w-5 h-5 text-[#A1A1AA]" />
                            ) : (
                              <>
                                <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(255,255,255,0.45),transparent_62%)]" />
                                <div className="w-5 h-8 rounded-full bg-black/35 border border-white/25" />
                              </>
                            )}
                          </div>
                          <span
                            className={`text-[10px] leading-tight text-center truncate w-full ${
                              selected ? 'text-[#00D4DA] font-medium' : 'text-[#A1A1AA]'
                            }`}
                          >
                            {preset.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Live Relight Intensity Slider */}
                  {activeRelightId !== 'none' && (
                    <div className="pt-2 border-t border-[#2A2A2E] space-y-1.5">
                      <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                        <span>Intensity</span>
                        <span className="font-mono tabular-nums text-[#00D4DA]">
                          {relightIntensity}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        value={relightIntensity}
                        onChange={(e) =>
                          onUpdateProject((p) => ({
                            ...p,
                            relightIntensity: Number(e.target.value),
                          }))
                        }
                        className="studio-slider w-full"
                      />
                    </div>
                  )}

                  {!selectedClip && (
                    <p className="text-[10px] text-[#71717A] leading-relaxed pt-1">
                      Import a video or photo to preview live studio lighting on the Player.
                    </p>
                  )}
                </div>
              )}

              {/* BASIC SUB-TAB */}
              {videoSubTab === 'basic' && (
                <>
                  {!selectedClip ? (
                    <div className="py-6 px-3 text-center text-[11px] text-[#71717A] rounded-lg border border-dashed border-[#323238]">
                      Select or import a clip to adjust scale, position, speed, and transitions.
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-[#D4D4D8]">Transform</span>
                        <span className="text-[10px] text-[#00D4DA] truncate max-w-[140px]">
                          {selectedClip.name}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-[11px] text-[#A1A1AA]">
                          <span>Scale</span>
                          <span className="font-mono text-[#00D4DA]">
                            {Math.round(selectedClip.cropScale * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={2.5}
                          step={0.05}
                          value={selectedClip.cropScale}
                          onChange={(e) => updateSelectedClip({ cropScale: Number(e.target.value) })}
                          className="studio-slider w-full"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-[#A1A1AA]">
                            <span>Pos X</span>
                            <span className="font-mono text-white">{selectedClip.cropOffsetX}</span>
                          </div>
                          <input
                            type="range"
                            min={-40}
                            max={40}
                            step={1}
                            value={selectedClip.cropOffsetX}
                            onChange={(e) => updateSelectedClip({ cropOffsetX: Number(e.target.value) })}
                            className="studio-slider w-full"
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-[#A1A1AA]">
                            <span>Pos Y</span>
                            <span className="font-mono text-white">{selectedClip.cropOffsetY}</span>
                          </div>
                          <input
                            type="range"
                            min={-40}
                            max={40}
                            step={1}
                            value={selectedClip.cropOffsetY}
                            onChange={(e) => updateSelectedClip({ cropOffsetY: Number(e.target.value) })}
                            className="studio-slider w-full"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-[#2A2A2E]">
                        <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                          <span>Speed</span>
                          <span className="font-mono text-[#00D4DA]">{selectedClip.speed}x</span>
                        </div>
                        <input
                          type="range"
                          min={0.25}
                          max={4}
                          step={0.25}
                          value={selectedClip.speed}
                          onChange={(e) => updateSelectedClip({ speed: Number(e.target.value) })}
                          className="studio-slider w-full"
                        />
                        <div className="grid grid-cols-5 gap-1">
                          {[0.5, 1, 1.5, 2, 3].map((spd) => (
                            <button
                              key={spd}
                              type="button"
                              onClick={() => updateSelectedClip({ speed: spd })}
                              className={`py-1 rounded text-[10px] font-mono border ${
                                selectedClip.speed === spd
                                  ? 'bg-[#00C4CC]/20 border-[#00C4CC] text-[#00E0E8]'
                                  : 'bg-[#262629] border-[#323238] text-[#A1A1AA] hover:text-white'
                              }`}
                            >
                              {spd}x
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-[#2A2A2E]">
                        <span className="text-[11px] text-[#D4D4D8] block">Transition In</span>
                        <div className="grid grid-cols-4 gap-1">
                          {(['cut', 'fade', 'dissolve', 'wipe'] as TransitionType[]).map((tr) => (
                            <button
                              key={tr}
                              type="button"
                              onClick={() => updateSelectedClip({ transition: tr })}
                              className={`py-1.5 rounded text-[10px] capitalize border ${
                                selectedClip.transition === tr
                                  ? 'bg-[#00C4CC]/20 border-[#00C4CC] text-[#00E0E8]'
                                  : 'bg-[#262629] border-[#323238] text-[#A1A1AA] hover:text-white'
                              }`}
                            >
                              {tr}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="pt-3 border-t border-[#2A2A2E] space-y-2">
                    <span className="text-[11px] font-medium text-[#D4D4D8] block">Smart Auto-Edit</span>
                    <select
                      value={autoStyle}
                      onChange={(e) => setAutoStyle(e.target.value)}
                      className="w-full bg-[#262629] border border-[#34343B] rounded-md px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="cinematic">Cinematic Drama</option>
                      <option value="trailer">Fast Trailer</option>
                      <option value="documentary">Calm Documentary</option>
                      <option value="social">Viral Reel</option>
                    </select>
                    <button
                      type="button"
                      disabled={autoLoading}
                      onClick={handleAutoEdit}
                      className="w-full flex items-center justify-center gap-1.5 py-2 rounded-md bg-[#22C9CE] hover:bg-[#38DCE1] disabled:opacity-50 text-[#0A0A0C] text-xs font-bold"
                    >
                      {autoLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                      {autoLoading ? 'Auto-Editing…' : 'Apply Smart Edit'}
                    </button>
                  </div>
                </>
              )}

              {/* CUTOUT SUB-TAB */}
              {videoSubTab === 'cutout' && (
                <div className="space-y-3">
                  <label className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-[#262629] border border-[#323238] cursor-pointer">
                    <div>
                      <p className="text-[11px] text-white font-medium">Video Stabilization</p>
                      <p className="text-[10px] text-[#8E8E93]">Smooth handheld camera shake</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(selectedClip?.stabilize)}
                      onChange={(e) => {
                        if (!selectedClip) return;
                        updateSelectedClip({ stabilize: e.target.checked });
                      }}
                      disabled={!selectedClip}
                      className="accent-[#00C4CC]"
                    />
                  </label>

                  <div className="p-3 rounded-lg bg-[#262629] border border-[#323238] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[11px] text-white font-medium">Chroma Key Cutout</p>
                        <p className="text-[10px] text-[#8E8E93]">Remove solid screen background</p>
                      </div>
                      <input
                        type="color"
                        value={project.colorAdjustments.bgRemovalColor}
                        onChange={(e) =>
                          onUpdateProject((p) => ({
                            ...p,
                            colorAdjustments: { ...p.colorAdjustments, bgRemovalColor: e.target.value },
                          }))
                        }
                        className="w-7 h-5 rounded border border-[#3F3F46] bg-transparent cursor-pointer"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                        <span>Strength</span>
                        <span className="font-mono text-[#00D4DA]">
                          {project.colorAdjustments.bgRemovalStrength}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={project.colorAdjustments.bgRemovalStrength}
                        onChange={(e) =>
                          onUpdateProject((p) => ({
                            ...p,
                            colorAdjustments: {
                              ...p.colorAdjustments,
                              bgRemovalStrength: Number(e.target.value),
                            },
                          }))
                        }
                        className="studio-slider w-full"
                      />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* ANIMATION / TEXT TAB */}
          {activeTab === 'animation' && (
            <>
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Animated Titles
              </h3>
              <div className="space-y-2.5">
                <input
                  type="text"
                  value={newTitleText}
                  onChange={(e) => setNewTitleText(e.target.value)}
                  placeholder="Enter title text…"
                  className="w-full bg-[#262629] border border-[#34343B] rounded-md px-2.5 py-2 text-xs text-white placeholder-[#71717A]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newTitleAnim}
                    onChange={(e) => setNewTitleAnim(e.target.value as TextAnimation)}
                    className="bg-[#262629] border border-[#34343B] rounded-md px-2 py-1.5 text-xs text-white"
                  >
                    <option value="slide_up">Slide Up</option>
                    <option value="fade">Fade</option>
                    <option value="pop">Pop Scale</option>
                    <option value="typewriter">Typewriter</option>
                    <option value="none">Static</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={newTitleDur}
                    onChange={(e) => setNewTitleDur(Number(e.target.value) || 4)}
                    aria-label="Duration seconds"
                    className="bg-[#262629] border border-[#34343B] rounded-md px-2 py-1.5 text-xs text-white font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-[#A1A1AA]">
                    <span>Vertical Position</span>
                    <span className="font-mono text-white">{newTitleY}%</span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={88}
                    value={newTitleY}
                    onChange={(e) => setNewTitleY(Number(e.target.value))}
                    className="studio-slider w-full"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#A1A1AA]">Color</span>
                  <input
                    type="color"
                    value={newTitleColor}
                    onChange={(e) => setNewTitleColor(e.target.value)}
                    className="w-8 h-6 rounded border border-[#3F3F46] bg-transparent cursor-pointer"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddTitle}
                  className="w-full py-2 rounded-md bg-[#22C9CE] hover:bg-[#38DCE1] text-[#0A0A0C] text-xs font-bold"
                >
                  Add Title at {playhead.toFixed(1)}s
                </button>
              </div>

              {(project.textOverlays || []).length > 0 && (
                <div className="space-y-1.5 pt-3 border-t border-[#2A2A2E]">
                  <h4 className="text-[11px] font-medium text-[#A1A1AA]">
                    Active Titles ({project.textOverlays.length})
                  </h4>
                  {project.textOverlays.map((ov) => (
                    <div
                      key={ov.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[#262629] border border-[#323238]"
                    >
                      <div className="min-w-0">
                        <p className="text-xs text-white truncate">{ov.text}</p>
                        <p className="text-[10px] font-mono text-[#71717A]">
                          {ov.start.toFixed(1)}s · {ov.animation}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete title ${ov.text}`}
                        onClick={() =>
                          onUpdateProject(
                            (p) => ({ ...p, textOverlays: p.textOverlays.filter((t) => t.id !== ov.id) }),
                            true,
                          )
                        }
                        className="text-[#71717A] hover:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* ADJUSTMENT TAB */}
          {activeTab === 'adjustment' && (
            <>
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                  Color & Filters
                </h3>
                <button
                  type="button"
                  onClick={resetColorAdjustments}
                  className="flex items-center gap-1 text-[11px] text-[#00D4DA] hover:underline"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {FILTER_SWATCHES.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => onUpdateProject((p) => ({ ...p, colorGrade: sw.id }), true)}
                    className={`rounded-lg overflow-hidden border text-left transition-colors ${
                      project.colorGrade === sw.id
                        ? 'border-[#00C4CC] ring-1 ring-[#00C4CC]/60'
                        : 'border-[#323238] hover:border-[#52525B]'
                    }`}
                  >
                    <div className={`h-8 bg-gradient-to-r ${sw.gradient}`} />
                    <div className="px-2 py-1 bg-[#262629] text-[10px] font-medium text-white truncate">
                      {COLOR_GRADE_LABELS[sw.id]}
                    </div>
                  </button>
                ))}
              </div>

              <div className="space-y-3 pt-2 border-t border-[#2A2A2E]">
                {(
                  [
                    { key: 'brightness', label: 'Brightness', min: 50, max: 150 },
                    { key: 'contrast', label: 'Contrast', min: 50, max: 150 },
                    { key: 'saturation', label: 'Saturation', min: 0, max: 200 },
                    { key: 'temperature', label: 'Temperature', min: -50, max: 50 },
                    { key: 'vignette', label: 'Vignette', min: 0, max: 100 },
                  ] as const
                ).map((item) => (
                  <div key={item.key} className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                      <span>{item.label}</span>
                      <span className="font-mono tabular-nums text-[#00D4DA]">
                        {project.colorAdjustments[item.key]}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={item.min}
                      max={item.max}
                      value={project.colorAdjustments[item.key]}
                      onChange={(e) =>
                        onUpdateProject((p) => ({
                          ...p,
                          colorAdjustments: { ...p.colorAdjustments, [item.key]: Number(e.target.value) },
                        }))
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                ))}
              </div>
            </>
          )}

          {/* AUDIO TAB */}
          {activeTab === 'audio' && (
            <>
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Audio Tracks
              </h3>
              <div className="space-y-2.5">
                {project.audioTracks.map((tr) => (
                  <div
                    key={tr.id}
                    className="p-2.5 rounded-lg bg-[#262629] border border-[#323238] space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-white">{tr.name}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateProject((p) => ({
                              ...p,
                              audioTracks: p.audioTracks.map((t) =>
                                t.id === tr.id ? { ...t, muted: !t.muted } : t,
                              ),
                            }))
                          }
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            tr.muted ? 'bg-red-600 text-white' : 'bg-[#34343B] text-[#A1A1AA]'
                          }`}
                        >
                          M
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateProject((p) => ({
                              ...p,
                              audioTracks: p.audioTracks.map((t) =>
                                t.id === tr.id ? { ...t, solo: !t.solo } : t,
                              ),
                            }))
                          }
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            tr.solo ? 'bg-[#22C9CE] text-[#0A0A0C]' : 'bg-[#34343B] text-[#A1A1AA]'
                          }`}
                        >
                          S
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                        <span>Volume</span>
                        <span className="font-mono text-white">{Math.round(tr.volume * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1.5}
                        step={0.05}
                        value={tr.volume}
                        onChange={(e) =>
                          onUpdateProject((p) => ({
                            ...p,
                            audioTracks: p.audioTracks.map((t) =>
                              t.id === tr.id ? { ...t, volume: Number(e.target.value) } : t,
                            ),
                          }))
                        }
                        className="studio-slider w-full"
                      />
                    </div>
                    <div className="flex items-center gap-3 text-[10px] text-[#D4D4D8]">
                      <label className="flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tr.noiseReduction}
                          onChange={(e) =>
                            onUpdateProject((p) => ({
                              ...p,
                              audioTracks: p.audioTracks.map((t) =>
                                t.id === tr.id ? { ...t, noiseReduction: e.target.checked } : t,
                              ),
                            }))
                          }
                          className="accent-[#00C4CC]"
                        />
                        Denoise
                      </label>
                      <label className="flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tr.voiceEnhance}
                          onChange={(e) =>
                            onUpdateProject((p) => ({
                              ...p,
                              audioTracks: p.audioTracks.map((t) =>
                                t.id === tr.id ? { ...t, voiceEnhance: e.target.checked } : t,
                              ),
                            }))
                          }
                          className="accent-[#00C4CC]"
                        />
                        Enhance Voice
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
};
