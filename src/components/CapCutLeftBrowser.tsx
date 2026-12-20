import React from 'react';
import {
  AudioLines,
  Clapperboard,
  FileText,
  FolderOpen,
  GitCompareArrows,
  Image as ImageIcon,
  Languages,
  Palette,
  Plus,
  Sparkles,
  Subtitles,
  Type,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  ColorGradePreset,
  MediaAsset,
  StudioProject,
  TextAnimation,
  TransitionType,
} from '../types/studio';
import { COLOR_GRADE_LABELS, uid } from '../utils/studioLogic';
import { MediaLibrary } from './MediaLibrary';
import { AudioStudio } from './AudioStudio';
import { FilmSummarizer } from './FilmSummarizer';
import { ScriptWriter } from './ScriptWriter';
import { FilmTranslator } from './FilmTranslator';
import { DesignStudio } from './DesignStudio';
import { SubtitleStudio } from './SubtitleStudio';
import { VoiceStudio } from './VoiceStudio';

export type CapCutTopTab = 'media' | 'audio' | 'text' | 'effects' | 'transitions' | 'filters' | 'ai';
export type CapCutAiSubTab = 'summarize' | 'script' | 'translate' | 'design' | 'subtitles' | 'voice';

interface CapCutLeftBrowserProps {
  topTab: CapCutTopTab;
  aiSubTab: CapCutAiSubTab;
  onTopTabChange: (tab: CapCutTopTab) => void;
  onAiSubTabChange: (sub: CapCutAiSubTab) => void;
  projects: StudioProject[];
  activeProject: StudioProject;
  playhead: number;
  isPlaying: boolean;
  voiceSeedText: string;
  voiceSeedLang: 'en' | 'so';
  onSelectProject: (id: string) => void;
  onCreateProject: (name: string) => void;
  onDeleteProject: (id: string) => void;
  onUploadMedia: (files: FileList) => Promise<void>;
  onAddAssetToTimeline: (asset: MediaAsset) => void;
  onDeleteAsset: (assetId: string) => void;
  onPlayheadChange: (t: number) => void;
  onTogglePlay: () => void;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject, recordUndo?: boolean) => void;
  onSendToVoice: (text: string, lang: 'en' | 'so') => void;
  onRecordExport: (filename: string, kind: 'script' | 'subtitles', spec: string, sizeBytes: number) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

const TEXT_PRESETS: Array<{ label: string; sample: string; animation: TextAnimation; color: string; yPercent: number }> = [
  { label: 'Default Title', sample: 'YOUR TITLE', animation: 'fade', color: '#FFFFFF', yPercent: 50 },
  { label: 'Slide Up Intro', sample: 'CHAPTER ONE', animation: 'slide_up', color: '#00E0E8', yPercent: 50 },
  { label: 'Lower Third', sample: 'Muqdisho · 2026', animation: 'slide_up', color: '#FFFFFF', yPercent: 80 },
  { label: 'Bold Pop', sample: 'SUBSCRIBE', animation: 'pop', color: '#FFE55C', yPercent: 45 },
  { label: 'Typewriter', sample: 'Sheekada Qaybta 1aad', animation: 'typewriter', color: '#FFFFFF', yPercent: 55 },
  { label: 'Somali Intro', sample: 'KU SOO DHAWOOW', animation: 'pop', color: '#00E0E8', yPercent: 50 },
];

const FILTER_SWATCHES: Array<{ id: ColorGradePreset; gradient: string }> = [
  { id: 'natural', gradient: 'from-neutral-600 via-neutral-500 to-neutral-700' },
  { id: 'teal_amber', gradient: 'from-teal-700 via-cyan-600 to-amber-500' },
  { id: 'noir', gradient: 'from-zinc-900 via-zinc-500 to-zinc-200' },
  { id: 'warm_film', gradient: 'from-amber-800 via-orange-600 to-yellow-500' },
  { id: 'vivid', gradient: 'from-sky-500 via-emerald-500 to-rose-500' },
  { id: 'bleach', gradient: 'from-slate-700 via-slate-500 to-stone-400' },
];

const TOP_TABS: Array<{ id: CapCutTopTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'media', label: 'Media', icon: FolderOpen },
  { id: 'audio', label: 'Audio', icon: Volume2 },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'effects', label: 'Effects', icon: Wand2 },
  { id: 'transitions', label: 'Transitions', icon: GitCompareArrows },
  { id: 'filters', label: 'Filters', icon: Palette },
  { id: 'ai', label: 'AI Tools', icon: Sparkles },
];

const AI_SUB_TABS: Array<{ id: CapCutAiSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'summarize', label: 'Summarize', icon: Clapperboard },
  { id: 'script', label: 'Script', icon: FileText },
  { id: 'translate', label: 'Translate', icon: Languages },
  { id: 'design', label: 'Design', icon: ImageIcon },
  { id: 'subtitles', label: 'Subs', icon: Subtitles },
  { id: 'voice', label: 'Voice', icon: AudioLines },
];

export const CapCutLeftBrowser: React.FC<CapCutLeftBrowserProps> = ({
  topTab,
  aiSubTab,
  onTopTabChange,
  onAiSubTabChange,
  projects,
  activeProject,
  playhead,
  isPlaying,
  voiceSeedText,
  voiceSeedLang,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onUploadMedia,
  onAddAssetToTimeline,
  onDeleteAsset,
  onPlayheadChange,
  onTogglePlay,
  onUpdateProject,
  onSendToVoice,
  onRecordExport,
  onNotify,
}) => {
  const applyTransitionToAll = (transition: TransitionType) => {
    if (activeProject.videoClips.length === 0) {
      onNotify('Import media onto the timeline first.', 'info');
      return;
    }
    onUpdateProject(
      (p) => ({ ...p, videoClips: p.videoClips.map((c) => ({ ...c, transition })) }),
      true,
    );
    onNotify(`Applied "${transition}" transition to timeline.`, 'success');
  };

  return (
    <aside className="h-full flex flex-col bg-[#1C1C1E] rounded-lg border border-[#2A2A2E] min-w-0 overflow-hidden">
      {/* Authentic CapCut Icon-Above-Label Top Category Strip */}
      <nav
        aria-label="Media and editing browser"
        className="px-1 py-1.5 border-b border-[#2A2A2E] flex items-center justify-between gap-0.5 shrink-0 overflow-x-auto"
      >
        {TOP_TABS.map((t) => {
          const Icon = t.icon;
          const active = topTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTopTabChange(t.id)}
              className={`flex-1 min-w-[42px] px-1 py-1 rounded-md flex flex-col items-center gap-0.5 text-[9px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                active
                  ? 'text-[#00D4DA] bg-[#26262B]'
                  : 'text-[#9CA3AF] hover:text-white hover:bg-[#232327]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.id === 'transitions' ? 'Trans' : t.id === 'ai' ? 'AI' : t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* AI Tools Sub-Tab Strip */}
      {topTab === 'ai' && (
        <div className="px-2 py-1.5 border-b border-[#26262B] bg-[#161618] flex items-center gap-1 overflow-x-auto shrink-0">
          {AI_SUB_TABS.map((s) => {
            const Icon = s.icon;
            const active = aiSubTab === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onAiSubTabChange(s.id)}
                className={`px-2 py-1 rounded flex items-center gap-1 text-[10px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                  active
                    ? 'bg-[#00C4CC]/20 text-[#00E0E8] border border-[#00C4CC]/50'
                    : 'text-[#A1A1AA] hover:text-white bg-[#232327] border border-transparent'
                }`}
              >
                <Icon className="w-3 h-3" />
                {s.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Scrollable Browser Content */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden">
        {topTab === 'media' && (
          <div className="p-3">
            <MediaLibrary
              projects={projects}
              activeProject={activeProject}
              onSelectProject={onSelectProject}
              onCreateProject={onCreateProject}
              onDeleteProject={onDeleteProject}
              onUploadMedia={onUploadMedia}
              onAddAssetToTimeline={onAddAssetToTimeline}
              onDeleteAsset={onDeleteAsset}
            />
          </div>
        )}

        {topTab === 'audio' && (
          <div className="p-3">
            <AudioStudio
              project={activeProject}
              playhead={playhead}
              isPlaying={isPlaying}
              onPlayheadChange={onPlayheadChange}
              onTogglePlay={onTogglePlay}
              onUpdateProject={(u) => onUpdateProject(u, true)}
              onUploadMedia={onUploadMedia}
              onNotify={onNotify}
              onOpenVoiceStudio={() => {
                onTopTabChange('ai');
                onAiSubTabChange('voice');
              }}
            />
          </div>
        )}

        {topTab === 'text' && (
          <div className="p-3 space-y-3">
            <div>
              <h2 className="text-xs font-semibold text-white">Text & Title Presets</h2>
              <p className="text-[11px] text-[#8E8E93]">Click any preset to add it at the playhead.</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {TEXT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    onUpdateProject(
                      (p) => ({
                        ...p,
                        textOverlays: [
                          ...(p.textOverlays || []),
                          {
                            id: uid('txt'),
                            text: preset.sample,
                            start: Number(playhead.toFixed(2)),
                            duration: 3.5,
                            animation: preset.animation,
                            color: preset.color,
                            fontSize: 40,
                            yPercent: preset.yPercent,
                          },
                        ],
                      }),
                      true,
                    );
                    onNotify(`Added "${preset.label}" to timeline.`, 'success');
                  }}
                  className="group relative rounded-lg bg-[#262629] hover:bg-[#2F2F35] border border-[#34343B] hover:border-[#00C4CC] p-3 text-center space-y-1.5 transition-colors"
                >
                  <div className="text-sm font-bold tracking-tight truncate" style={{ color: preset.color }}>
                    Aa
                  </div>
                  <p className="text-[10px] font-medium text-[#D4D4D8] truncate">{preset.label}</p>
                  <span className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 w-4 h-4 rounded-full bg-[#22C9CE] text-[#0A0A0C] flex items-center justify-center transition-opacity">
                    <Plus className="w-2.5 h-2.5" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {topTab === 'effects' && (
          <div className="p-3 space-y-3">
            <h2 className="text-xs font-semibold text-white">Smart Enhancements</h2>
            <button
              type="button"
              onClick={() => {
                onUpdateProject(
                  (p) => ({
                    ...p,
                    videoClips: p.videoClips.map((c) => ({ ...c, stabilize: !c.stabilize })),
                  }),
                  true,
                );
                onNotify('Toggled stabilization on timeline clips.', 'success');
              }}
              className="w-full p-2.5 rounded-lg bg-[#262629] hover:bg-[#2F2F35] border border-[#34343B] hover:border-[#00C4CC] flex items-center justify-between text-xs text-white"
            >
              <span>Video Stabilization</span>
              <span className="text-[10px] font-mono text-[#00D4DA]">Toggle</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onUpdateProject(
                  (p) => ({
                    ...p,
                    colorAdjustments: {
                      ...p.colorAdjustments,
                      bgRemovalStrength: p.colorAdjustments.bgRemovalStrength > 0 ? 0 : 55,
                    },
                  }),
                  true,
                );
                onNotify('Toggled background removal.', 'success');
              }}
              className="w-full p-2.5 rounded-lg bg-[#262629] hover:bg-[#2F2F35] border border-[#34343B] hover:border-[#00C4CC] flex items-center justify-between text-xs text-white"
            >
              <span>Chroma Key Cutout</span>
              <span className="text-[10px] font-mono text-[#00D4DA]">
                {activeProject.colorAdjustments.bgRemovalStrength > 0
                  ? `${activeProject.colorAdjustments.bgRemovalStrength}%`
                  : 'Off'}
              </span>
            </button>
          </div>
        )}

        {topTab === 'transitions' && (
          <div className="p-3 space-y-3">
            <div>
              <h2 className="text-xs font-semibold text-white">Video Transitions</h2>
              <p className="text-[11px] text-[#8E8E93]">Apply a transition style to all clips.</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'cut', label: 'Hard Cut', desc: 'Instant switch' },
                  { id: 'fade', label: 'Fade', desc: 'Smooth dark fade' },
                  { id: 'dissolve', label: 'Mix Dissolve', desc: 'Cross opacity' },
                  { id: 'wipe', label: 'Wipe', desc: 'Edge sweep' },
                ] as const
              ).map((tr) => (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => applyTransitionToAll(tr.id)}
                  className="p-3 rounded-lg bg-[#262629] hover:bg-[#2F2F35] border border-[#34343B] hover:border-[#00C4CC] text-left space-y-0.5 transition-colors"
                >
                  <p className="text-xs font-medium text-white">{tr.label}</p>
                  <p className="text-[10px] text-[#8E8E93]">{tr.desc}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {topTab === 'filters' && (
          <div className="p-3 space-y-3">
            <div>
              <h2 className="text-xs font-semibold text-white">Color Filters</h2>
              <p className="text-[11px] text-[#8E8E93]">Tap a look to grade your entire timeline.</p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {FILTER_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() => {
                    onUpdateProject((p) => ({ ...p, colorGrade: sw.id }), true);
                    onNotify(`Applied filter: ${COLOR_GRADE_LABELS[sw.id]}`, 'success');
                  }}
                  className={`rounded-lg overflow-hidden border text-left transition-colors ${
                    activeProject.colorGrade === sw.id
                      ? 'border-[#00C4CC] ring-1 ring-[#00C4CC]/60'
                      : 'border-[#34343B] hover:border-[#52525B]'
                  }`}
                >
                  <div className={`h-14 bg-gradient-to-br ${sw.gradient}`} />
                  <div className="px-2 py-1.5 bg-[#262629] text-[11px] font-medium text-white truncate">
                    {COLOR_GRADE_LABELS[sw.id]}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {topTab === 'ai' && aiSubTab === 'summarize' && (
          <FilmSummarizer
            project={activeProject}
            onUpdateProject={(u) => onUpdateProject(u, true)}
            onOpenScript={() => onAiSubTabChange('script')}
            onNotify={onNotify}
          />
        )}

        {topTab === 'ai' && aiSubTab === 'script' && (
          <ScriptWriter
            project={activeProject}
            onUpdateProject={(u) => onUpdateProject(u, true)}
            onSendToVoice={onSendToVoice}
            onRecordExport={(filename, kind, spec, sizeBytes) =>
              onRecordExport(filename, kind, spec, sizeBytes)
            }
            onNotify={onNotify}
          />
        )}

        {topTab === 'ai' && aiSubTab === 'translate' && (
          <FilmTranslator
            project={activeProject}
            onUpdateProject={(u) => onUpdateProject(u, true)}
            onNotify={onNotify}
          />
        )}

        {topTab === 'ai' && aiSubTab === 'design' && (
          <DesignStudio
            project={activeProject}
            onUpdateProject={(u) => onUpdateProject(u, true)}
            onAddToTimeline={onAddAssetToTimeline}
            onNotify={onNotify}
          />
        )}

        {topTab === 'ai' && aiSubTab === 'subtitles' && (
          <div className="p-3">
            <SubtitleStudio
              project={activeProject}
              onUpdateProject={(u) => onUpdateProject(u, true)}
              onRecordExport={(filename, kind, spec, sizeBytes) =>
                onRecordExport(filename, kind, spec, sizeBytes)
              }
              onNotify={onNotify}
            />
          </div>
        )}

        {topTab === 'ai' && aiSubTab === 'voice' && (
          <div className="p-3">
            <VoiceStudio
              project={activeProject}
              initialText={voiceSeedText}
              initialLang={voiceSeedLang}
              onUpdateProject={(u) => onUpdateProject(u, true)}
              onNotify={onNotify}
              onOpenAudioStudio={() => onTopTabChange('audio')}
            />
          </div>
        )}
      </div>
    </aside>
  );
};
