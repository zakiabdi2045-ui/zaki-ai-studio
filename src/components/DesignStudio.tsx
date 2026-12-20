import React, { useRef, useState } from 'react';
import { Download, Image as ImageIcon, Loader2, Plus, Sparkles, Upload } from 'lucide-react';
import { GeneratedDesign, MediaAsset, StudioProject } from '../types/studio';
import { uid } from '../utils/studioLogic';
import { saveMediaBlob } from '../utils/storage';

interface DesignStudioProps {
  project: StudioProject;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onAddToTimeline: (asset: MediaAsset) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
  onPaidKeyRequired?: () => void;
}

const PRESETS: Array<{ id: GeneratedDesign['preset']; label: string; ratio: string }> = [
  { id: 'poster', label: 'Poster', ratio: '2:3' },
  { id: 'thumbnail', label: 'Thumbnail', ratio: '16:9' },
  { id: 'logo', label: 'Logo', ratio: '1:1' },
  { id: 'banner', label: 'Banner', ratio: '21:9' },
  { id: 'intro', label: 'Intro Card', ratio: '16:9' },
  { id: 'image', label: 'Image', ratio: '16:9' },
  { id: 'edit', label: 'Edit Photo', ratio: '16:9' },
];

export const DesignStudio: React.FC<DesignStudioProps> = ({
  project,
  onUpdateProject,
  onAddToTimeline,
  onNotify,
  onPaidKeyRequired,
}) => {
  const [preset, setPreset] = useState<GeneratedDesign['preset']>('poster');
  const [aspectRatio, setAspectRatio] = useState('2:3');
  const [prompt, setPrompt] = useState('');
  const [sourceImage, setSourceImage] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsPaidKey, setNeedsPaidKey] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) {
      onNotify('Describe the logo, poster, thumbnail, or image edit first.', 'info');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setNeedsPaidKey(false);

    try {
      const fd = new FormData();
      fd.append('prompt', prompt.trim());
      fd.append('preset', preset);
      fd.append('aspectRatio', aspectRatio);
      if (sourceImage) {
        fd.append('sourceImage', sourceImage);
      }

      const res = await fetch('/api/ai/design', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) {
        if (data.needsPaidKey) setNeedsPaidKey(true);
        throw new Error(data.error || 'Image generation failed.');
      }

      const mimeType = data.mimeType || 'image/png';
      const bytes = Uint8Array.from(atob(data.imageBase64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: mimeType });
      const blobKey = uid('design_blob');
      await saveMediaBlob(blobKey, blob);
      const url = URL.createObjectURL(blob);

      const design: GeneratedDesign = {
        id: uid('des'),
        prompt: prompt.trim(),
        preset,
        aspectRatio,
        mimeType,
        src: url,
        blobKey,
        createdAt: new Date().toISOString(),
      };

      const asset: MediaAsset = {
        id: uid('asset'),
        name: `${preset.toUpperCase()} — ${prompt.trim().slice(0, 20)}`,
        type: 'image',
        sizeBytes: blob.size,
        duration: 5,
        mimeType,
        src: url,
        blobKey,
        createdAt: design.createdAt,
      };

      onUpdateProject((prev) => ({
        ...prev,
        generatedDesigns: [design, ...(prev.generatedDesigns || [])],
        mediaLibrary: [asset, ...prev.mediaLibrary],
      }));
      onNotify('Design generated and saved to Media Library.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Design generation failed.';
      setErrorMsg(msg);
      onNotify(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-3.5 space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-white">AI Design Studio</h2>
        <p className="text-xs text-[#9CA3AF] mt-0.5">
          Create logos, film posters, YouTube thumbnails, banners, intro cards, or edit photos.
        </p>
      </div>

      <form onSubmit={handleGenerate} className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setPreset(p.id);
                setAspectRatio(p.ratio);
              }}
              className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                preset === p.id
                  ? 'bg-[#22C9CE]/15 border-[#22C9CE] text-[#67E8F9]'
                  : 'bg-[#141416] border-[#262A32] text-[#9CA3AF] hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label htmlFor="des-ratio" className="text-[11px] font-medium text-[#D1D5DB]">
              Aspect Ratio
            </label>
            <select
              id="des-ratio"
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value)}
              className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-2 py-1.5 text-xs text-white"
            >
              <option value="16:9">16:9 Landscape</option>
              <option value="2:3">2:3 Film Poster</option>
              <option value="1:1">1:1 Square</option>
              <option value="9:16">9:16 Vertical</option>
              <option value="21:9">21:9 Banner</option>
              <option value="4:3">4:3 Classic</option>
              <option value="3:2">3:2 Photo</option>
            </select>
          </div>

          <div className="space-y-1">
            <span className="text-[11px] font-medium text-[#D1D5DB] block">Reference Image</span>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => setSourceImage(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full flex items-center justify-center gap-1.5 bg-[#262629] hover:bg-[#23272F] border border-[#34343B] rounded-lg px-2 py-1.5 text-[11px] text-[#E5E7EB] truncate"
            >
              <Upload className="w-3 h-3 shrink-0" />
              <span className="truncate">{sourceImage ? sourceImage.name : 'Optional Upload'}</span>
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="des-prompt" className="text-[11px] font-medium text-[#D1D5DB]">
            Design Instructions
          </label>
          <textarea
            id="des-prompt"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe exact style, lighting, colors, composition, and text…"
            className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-2.5 py-2 text-xs text-white placeholder-[#6B7280] resize-y"
          />
        </div>

        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-red-950/50 border border-red-800/70 text-[11px] text-red-200 space-y-1.5">
            <p>{errorMsg}</p>
            {needsPaidKey && onPaidKeyRequired && (
              <button
                type="button"
                onClick={onPaidKeyRequired}
                className="underline text-[#00D4DA] font-medium"
              >
                Enable Billing-Enabled API Key
              </button>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#22C9CE] hover:bg-[#38DCE1] disabled:opacity-50 text-[#0A0A0C] text-xs font-semibold"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          {loading ? 'Generating Design…' : 'Generate Design'}
        </button>
      </form>

      <div className="space-y-2.5 pt-3 border-t border-[#262A32]">
        <h3 className="text-xs font-semibold text-[#D1D5DB]">
          Saved Designs ({project.generatedDesigns?.length || 0})
        </h3>
        {!project.generatedDesigns || project.generatedDesigns.length === 0 ? (
          <div className="py-8 text-center text-[#6B7280] space-y-1.5">
            <ImageIcon className="w-6 h-6 mx-auto opacity-40" />
            <p className="text-[11px]">No generated designs yet.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {project.generatedDesigns.map((d) => (
              <div
                key={d.id}
                className="rounded-lg bg-[#141416] border border-[#262A32] overflow-hidden"
              >
                {d.src ? (
                  <img src={d.src} alt={d.prompt} className="w-full max-h-56 object-cover" />
                ) : (
                  <div className="h-24 flex items-center justify-center text-[11px] text-[#6B7280]">
                    Loading image…
                  </div>
                )}
                <div className="p-2.5 space-y-2">
                  <p className="text-[11px] text-[#D1D5DB] line-clamp-2">{d.prompt}</p>
                  <div className="flex gap-1.5">
                    {d.src && (
                      <a
                        href={d.src}
                        download={`${d.preset}_${d.id}.png`}
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded bg-[#2C2C32] hover:bg-[#2A303C] text-[11px] text-white"
                      >
                        <Download className="w-3 h-3" />
                        PNG
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onAddToTimeline({
                          id: d.id,
                          name: `${d.preset.toUpperCase()} Design`,
                          type: 'image',
                          sizeBytes: 0,
                          duration: 5,
                          mimeType: d.mimeType,
                          src: d.src,
                          blobKey: d.blobKey,
                          createdAt: d.createdAt,
                        })
                      }
                      className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded bg-[#22C9CE] hover:bg-[#38DCE1] text-[#0A0A0C] font-semibold text-[11px]"
                    >
                      <Plus className="w-3 h-3" />
                      Timeline
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
