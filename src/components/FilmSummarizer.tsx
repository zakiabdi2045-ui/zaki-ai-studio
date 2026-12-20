import React, { useRef, useState } from 'react';
import { ArrowRight, Clapperboard, FileVideo, Loader2, Upload } from 'lucide-react';
import { FilmSummary, ScriptData, StudioProject } from '../types/studio';
import { buildSubtitleCuesFromScript, clampSummaryDuration } from '../utils/studioLogic';

interface FilmSummarizerProps {
  project: StudioProject;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onOpenScript: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

const DURATION_OPTIONS = [9, 12, 15, 18, 20, 25];

export async function extractKeyframesFromVideo(file: File, count = 8): Promise<string[]> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    const frames: string[] = [];

    video.onloadedmetadata = async () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
      const samplePoints = Array.from({ length: count }, (_, i) => {
        const ratio = (i + 0.5) / count;
        return Math.min(Math.max(0, dur - 0.1), dur * ratio);
      });
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 270;
      const ctx = canvas.getContext('2d');

      for (const t of samplePoints) {
        await new Promise<void>((res) => {
          const timer = setTimeout(res, 1200);
          video.onseeked = () => {
            clearTimeout(timer);
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              frames.push(canvas.toDataURL('image/jpeg', 0.72));
            }
            res();
          };
          video.currentTime = Math.max(0, t);
        });
      }
      URL.revokeObjectURL(url);
      resolve(frames);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve([]);
    };
  });
}

export const FilmSummarizer: React.FC<FilmSummarizerProps> = ({
  project,
  onUpdateProject,
  onOpenScript,
  onNotify,
}) => {
  const [title, setTitle] = useState(project.summary?.title || '');
  const [genre, setGenre] = useState('Feature Film / Drama');
  const [language, setLanguage] = useState<'so' | 'both' | 'en'>('so');
  const [durationMinutes, setDurationMinutes] = useState<number>(
    clampSummaryDuration(project.summary?.durationMinutes),
  );
  const [isSeries, setIsSeries] = useState(false);
  const [syncSubtitles, setSyncSubtitles] = useState(true);
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [viewLang, setViewLang] = useState<'so' | 'en'>('so');
  const [loading, setLoading] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const summary = project.summary;

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !notes.trim() && !selectedFile) {
      onNotify('Upload a video/audio file or enter a film title and notes.', 'info');
      return;
    }

    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('title', title.trim());
      formData.append('genre', genre);
      formData.append('language', language);
      formData.append('durationMinutes', String(clampSummaryDuration(durationMinutes)));
      formData.append('isSeries', String(isSeries));
      formData.append('autoScript', 'true');
      formData.append('notes', notes.trim());

      if (selectedFile) {
        if (selectedFile.size <= 44 * 1024 * 1024) {
          formData.append('media', selectedFile);
        }
        if (selectedFile.type.startsWith('video/')) {
          const keyframes = await extractKeyframesFromVideo(selectedFile, 8);
          if (keyframes.length > 0) {
            formData.append('keyframes', JSON.stringify(keyframes));
          }
        }
      }

      const res = await fetch('/api/ai/summarize', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to analyze film.');

      const result: FilmSummary = {
        ...data.summary,
        durationMinutes: clampSummaryDuration(data.summary?.durationMinutes ?? durationMinutes),
        updatedAt: new Date().toISOString(),
      };

      const autoScript: ScriptData | null = data.script
        ? {
            ...data.script,
            language: language === 'en' ? 'en' : language === 'both' ? 'both' : 'so',
            updatedAt: new Date().toISOString(),
          }
        : null;

      onUpdateProject((prev) => ({
        ...prev,
        summary: result,
        script: autoScript || prev.script,
        subtitles:
          syncSubtitles && autoScript
            ? buildSubtitleCuesFromScript(autoScript)
            : prev.subtitles,
        showSubtitles: syncSubtitles && autoScript ? true : prev.showSubtitles,
      }));
      setViewLang(language === 'en' ? 'en' : 'so');
      onNotify(
        `Summarized (${result.durationMinutes} min)${autoScript ? ' & Somali narration script loaded into Script Editor!' : '.'}`,
        'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Analysis failed.', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-3.5 space-y-4">
      <form onSubmit={handleAnalyze} className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-white">AI Film Summarizer</h2>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            One command analyzes scenes & dialogue, writes a 9–25 min Somali summary, and loads the narration script into Script Editor & timeline.
          </p>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="video/*,audio/*,image/*"
          className="hidden"
          onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
        />

        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="w-full border border-dashed border-[#3F3F46] hover:border-[#22C9CE] rounded-lg p-3 flex flex-col items-center gap-1.5 text-center bg-[#141416]"
        >
          {selectedFile ? (
            <>
              <FileVideo className="w-5 h-5 text-[#22C9CE]" />
              <span className="text-xs font-medium text-white truncate max-w-full">
                {selectedFile.name}
              </span>
              <span className="text-[10px] text-[#9CA3AF]">
                {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Replace file
              </span>
            </>
          ) : (
            <>
              <Upload className="w-5 h-5 text-[#9CA3AF]" />
              <span className="text-xs font-medium text-[#E5E7EB]">Upload Film / Video / Audio</span>
              <span className="text-[10px] text-[#6B7280]">Up to 44 MB · Extracts 8 keyframes + speech</span>
            </>
          )}
        </button>

        <div className="space-y-1">
          <label htmlFor="sum-title" className="block text-[11px] font-medium text-[#D1D5DB]">
            Film or Series Title
          </label>
          <input
            id="sum-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Optional if video uploaded"
            className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-[#6B7280]"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="sum-dur" className="block text-[11px] font-medium text-[#D1D5DB]">
            Summary Duration (Default 9 min)
          </label>
          <div className="grid grid-cols-6 gap-1">
            {DURATION_OPTIONS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDurationMinutes(m)}
                className={`py-1.5 rounded text-[11px] font-mono border transition-colors ${
                  durationMinutes === m
                    ? 'bg-[#22C9CE]/20 border-[#22C9CE] text-[#67E8F9]'
                    : 'bg-[#141416] border-[#262A32] text-[#9CA3AF] hover:text-white'
                }`}
              >
                {m}m
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label htmlFor="sum-genre" className="block text-[11px] font-medium text-[#D1D5DB]">
              Genre
            </label>
            <input
              id="sum-genre"
              type="text"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="sum-lang" className="block text-[11px] font-medium text-[#D1D5DB]">
              Primary Language
            </label>
            <select
              id="sum-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'so' | 'both' | 'en')}
              className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-2 py-1.5 text-xs text-white"
            >
              <option value="so">Somali (Af-Soomaali)</option>
              <option value="both">Somali + English</option>
              <option value="en">English</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="flex items-center gap-2 text-[11px] text-[#D1D5DB] cursor-pointer">
            <input
              type="checkbox"
              checked={syncSubtitles}
              onChange={(e) => setSyncSubtitles(e.target.checked)}
              className="accent-[#22C9CE]"
            />
            Send narration script cues onto timeline subtitles
          </label>
          <label className="flex items-center gap-2 text-[11px] text-[#D1D5DB] cursor-pointer">
            <input
              type="checkbox"
              checked={isSeries}
              onChange={(e) => setIsSeries(e.target.checked)}
              className="accent-[#22C9CE]"
            />
            TV series episode breakdown mode
          </label>
        </div>

        <div className="space-y-1">
          <label htmlFor="sum-notes" className="block text-[11px] font-medium text-[#D1D5DB]">
            Notes / Context (Optional)
          </label>
          <textarea
            id="sum-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional dialogue or character hints…"
            className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-[#6B7280] resize-y"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#22C9CE] hover:bg-[#38DCE1] disabled:opacity-50 text-[#0A0A0C] text-xs font-semibold"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Clapperboard className="w-3.5 h-3.5" />}
          {loading ? `Summarizing (${durationMinutes} min)…` : `Summarize Film (${durationMinutes} min)`}
        </button>
      </form>

      {summary && (
        <section
          aria-label="Film summary results"
          className="pt-3 border-t border-[#262A32] space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate">{summary.title}</h3>
              <p className="text-[11px] font-mono text-[#00D4DA]">
                Target Recap: {summary.durationMinutes || 9} min
              </p>
            </div>
            <div className="flex items-center bg-[#141416] p-0.5 rounded border border-[#262A32] shrink-0">
              <button
                type="button"
                onClick={() => setViewLang('so')}
                className={`px-2 py-1 rounded text-[10px] font-medium ${
                  viewLang === 'so' ? 'bg-[#2C2C32] text-white' : 'text-[#9CA3AF]'
                }`}
              >
                SO
              </button>
              <button
                type="button"
                onClick={() => setViewLang('en')}
                className={`px-2 py-1 rounded text-[10px] font-medium ${
                  viewLang === 'en' ? 'bg-[#2C2C32] text-white' : 'text-[#9CA3AF]'
                }`}
              >
                EN
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenScript}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] border border-[#34343B] text-xs font-medium text-[#00D4DA]"
          >
            Open Auto-Generated Script Editor
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          <div className="space-y-1">
            <h4 className="text-[11px] font-semibold text-white">
              {viewLang === 'so' ? 'Soo Koobid' : 'Executive Summary'}
            </h4>
            <p className="text-xs text-[#D1D5DB] leading-relaxed">
              {viewLang === 'so' ? summary.shortSummarySo : summary.shortSummaryEn}
            </p>
          </div>

          <div className="space-y-1">
            <h4 className="text-[11px] font-semibold text-white">
              {viewLang === 'so' ? 'Faahfaahinta Sheekada' : 'Detailed Storyline'}
            </h4>
            <p className="text-xs text-[#D1D5DB] leading-relaxed whitespace-pre-wrap">
              {viewLang === 'so' ? summary.detailedSummarySo : summary.detailedSummaryEn}
            </p>
          </div>

          {summary.characters.length > 0 && (
            <div className="space-y-1.5">
              <h4 className="text-[11px] font-semibold text-white">
                {viewLang === 'so' ? 'Jilayaasha' : 'Characters'}
              </h4>
              {summary.characters.map((ch, idx) => (
                <div
                  key={`${ch.name}-${idx}`}
                  className="p-2 rounded bg-[#141416] border border-[#262A32] space-y-0.5"
                >
                  <div className="flex justify-between gap-2 text-xs">
                    <span className="font-semibold text-white">{ch.name}</span>
                    <span className="text-[#6B7280] text-[10px]">{ch.role}</span>
                  </div>
                  <p className="text-[11px] text-[#9CA3AF]">
                    {viewLang === 'so' ? ch.descriptionSo : ch.descriptionEn}
                  </p>
                </div>
              ))}
            </div>
          )}

          {summary.sections.length > 0 && (
            <div className="space-y-1.5">
              <h4 className="text-[11px] font-semibold text-white">
                {viewLang === 'so' ? 'Qaybaha Sheekada' : 'Chapters / Sections'}
              </h4>
              {summary.sections.map((sec, idx) => (
                <div
                  key={idx}
                  className="p-2 rounded bg-[#141416] border border-[#262A32] space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-white">
                      {viewLang === 'so' ? sec.titleSo : sec.titleEn}
                    </span>
                    <span className="font-mono text-[10px] text-[#00D4DA] shrink-0">
                      {sec.timestampRange}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#9CA3AF]">
                    {viewLang === 'so' ? sec.summarySo : sec.summaryEn}
                  </p>
                </div>
              ))}
            </div>
          )}

          {summary.transcriptExcerpt && (
            <div className="space-y-1">
              <h4 className="text-[11px] font-semibold text-[#9CA3AF]">Speech Transcript Excerpt</h4>
              <p className="text-[11px] font-mono text-[#9CA3AF] bg-[#141416] border border-[#262A32] rounded p-2 max-h-24 overflow-y-auto">
                {summary.transcriptExcerpt}
              </p>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

