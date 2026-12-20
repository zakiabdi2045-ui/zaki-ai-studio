import React, { useMemo, useRef, useState } from 'react';
import {
  Film,
  FolderOpen,
  Image as ImageIcon,
  Music,
  Plus,
  Search,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { MediaAsset, StudioProject } from '../types/studio';
import { formatFileSize } from '../utils/studioLogic';

interface MediaLibraryProps {
  projects: StudioProject[];
  activeProject: StudioProject;
  onSelectProject: (id: string) => void;
  onCreateProject: (name: string) => void;
  onDeleteProject: (id: string) => void;
  onUploadMedia: (files: FileList) => Promise<void>;
  onAddAssetToTimeline: (asset: MediaAsset) => void;
  onDeleteAsset: (assetId: string) => void;
}

export const MediaLibrary: React.FC<MediaLibraryProps> = ({
  projects,
  activeProject,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onUploadMedia,
  onAddAssetToTimeline,
  onDeleteAsset,
}) => {
  const [filter, setFilter] = useState<'all' | 'video' | 'image' | 'audio' | 'music'>('all');
  const [query, setQuery] = useState('');
  const [newProjectName, setNewProjectName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const filteredAssets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeProject.mediaLibrary.filter((a) => {
      if (filter !== 'all' && a.type !== filter) return false;
      if (q && !a.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [activeProject.mediaLibrary, filter, query]);

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newProjectName.trim();
    if (!trimmed) return;
    onCreateProject(trimmed);
    setNewProjectName('');
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileRef}
        type="file"
        multiple
        accept="video/*,image/*,audio/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) onUploadMedia(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Primary Upload Trigger */}
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[#22C9CE] hover:bg-[#38DCE1] text-[#0A0A0C] text-xs font-bold transition-colors"
      >
        <Upload className="w-3.5 h-3.5" />
        Import Media (Video / Audio / Image)
      </button>

      {/* Media Bin */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
            Media Bin ({filteredAssets.length})
          </h2>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search media…"
            aria-label="Search media library"
            className="w-full bg-[#262629] border border-[#34343B] rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#6B7280]"
          />
        </div>

        <div className="flex flex-wrap gap-1 bg-[#141416] p-1 rounded-lg border border-[#262A32]">
          {(['all', 'video', 'image', 'audio', 'music'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilter(t)}
              className={`flex-1 min-w-[44px] px-1.5 py-1 rounded text-[11px] font-medium capitalize transition-colors ${
                filter === t ? 'bg-[#2C2C32] text-white' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {filteredAssets.length === 0 ? (
          <div className="py-6 px-3 text-center text-[11px] text-[#6B7280] rounded-lg border border-dashed border-[#262A32] bg-[#141416]">
            No media files yet. Upload videos, images, music, or voice-overs above.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5">
            {filteredAssets.map((asset) => {
              const Icon =
                asset.type === 'video'
                  ? Film
                  : asset.type === 'image'
                    ? ImageIcon
                    : asset.type === 'music'
                      ? Music
                      : Volume2;
              return (
                <div
                  key={asset.id}
                  className="bg-[#141416] border border-[#262A32] rounded-lg overflow-hidden"
                >
                  <div className="flex items-center gap-2.5 p-2">
                    <div className="w-14 h-10 bg-[#161920] rounded overflow-hidden flex items-center justify-center shrink-0">
                      {asset.type === 'image' && asset.src ? (
                        <img
                          src={asset.src}
                          alt={asset.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : asset.type === 'video' && asset.src ? (
                        <video src={asset.src} muted className="w-full h-full object-cover" />
                      ) : (
                        <Icon className="w-4 h-4 text-[#6B7280]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-white truncate">{asset.name}</p>
                      <p className="text-[10px] font-mono tabular-nums text-[#6B7280] truncate">
                        {asset.type} · {formatFileSize(asset.sizeBytes)} · {asset.duration.toFixed(1)}s
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 px-2 pb-2">
                    <button
                      type="button"
                      onClick={() => onAddAssetToTimeline(asset)}
                      className="flex-1 py-1 px-2 rounded bg-[#2C2C32] hover:bg-[#2A303C] text-[11px] font-medium text-white"
                    >
                      + Timeline
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${asset.name}`}
                      onClick={() => onDeleteAsset(asset.id)}
                      className="p-1 rounded bg-[#2C2C32] hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Saved Studio Projects */}
      <section className="pt-3 border-t border-[#2A2A2E] space-y-2.5">
        <div>
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
            Projects ({projects.length})
          </h2>
        </div>

        <form onSubmit={handleCreateProject} className="flex items-center gap-1.5">
          <input
            type="text"
            value={newProjectName}
            onChange={(e) => setNewProjectName(e.target.value)}
            placeholder="New project name…"
            aria-label="New project name"
            className="flex-1 min-w-0 bg-[#262629] border border-[#34343B] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-[#6B7280]"
          />
          <button
            type="submit"
            aria-label="Create project"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] border border-[#34343B] text-white text-xs font-medium shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
        </form>

        <div className="space-y-1.5">
          {projects.map((p) => {
            const isActive = p.id === activeProject.id;
            return (
              <div
                key={p.id}
                className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                  isActive
                    ? 'bg-[#262629] border-[#22C9CE]/70'
                    : 'bg-[#141416] border-[#262A32] hover:border-[#3F4656]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectProject(p.id)}
                  className="flex-1 min-w-0 text-left flex items-center gap-2"
                >
                  <FolderOpen
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#22C9CE]' : 'text-[#6B7280]'}`}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-white truncate">{p.name}</p>
                    <p className="text-[10px] text-[#9CA3AF] font-mono tabular-nums truncate">
                      {p.videoClips.length}v · {p.audioClips.length}a · {p.subtitles.length} sub
                    </p>
                  </div>
                </button>
                {projects.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Delete project ${p.name}`}
                    onClick={() => onDeleteProject(p.id)}
                    className="p-1 rounded text-[#6B7280] hover:text-red-400 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

