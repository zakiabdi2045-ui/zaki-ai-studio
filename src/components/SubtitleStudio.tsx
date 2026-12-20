import React, { useRef, useState } from 'react';
import { Download, Languages, Loader2, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { StudioProject, SubtitleCue } from '../types/studio';
import {
  exportToSrt,
  exportToVtt,
  formatSrtTime,
  getTimelineDuration,
  parseSrtOrVtt,
  uid,
} from '../utils/studioLogic';
import { triggerBlobDownload } from '../utils/exportHelpers';

interface SubtitleStudioProps {
  project: StudioProject;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onRecordExport: (filename: string, kind: 'subtitles', spec: string, sizeBytes: number) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export const SubtitleStudio: React.FC<SubtitleStudioProps> = ({
  project,
  onUpdateProject,
  onRecordExport,
  onNotify,
}) => {
  const [sourceText, setSourceText] = useState('');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [targetLang, setTargetLang] = useState<'so' | 'en' | 'ar' | 'sw' | 'fr' | 'es'>('so');
  const [genLang, setGenLang] = useState<'en' | 'so'>('en');
  const [loadingGen, setLoadingGen] = useState(false);
  const [loadingTrans, setLoadingTrans] = useState(false);

  const importRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);

  const handleGenerate = async () => {
    const defaultFromScript = project.script?.scenes
      .flatMap((s) => s.lines.map((l) => l.text))
      .join(' ');
    const textToUse = sourceText.trim() || defaultFromScript || '';

    if (!audioFile && !textToUse) {
      onNotify('Upload an audio file or paste narration text first.', 'info');
      return;
    }

    setLoadingGen(true);
    try {
      const formData = new FormData();
      formData.append('language', genLang);
      formData.append('durationSec', String(Math.round(getTimelineDuration(project.videoClips, project.audioClips))));
      if (audioFile) formData.append('audio', audioFile);
      if (textToUse) formData.append('sourceText', textToUse);

      const res = await fetch('/api/ai/subtitles', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Subtitle generation failed.');

      const cues: SubtitleCue[] = (data.cues || []).map(
        (c: { start: number; end: number; text: string }) => ({
          id: uid('sub'),
          start: Number(Number(c.start).toFixed(2)),
          end: Number(Math.max(Number(c.start) + 0.6, Number(c.end)).toFixed(2)),
          text: c.text,
          language: genLang,
        }),
      );
      onUpdateProject((prev) => ({ ...prev, subtitles: cues, showSubtitles: true }));
      onNotify(`Generated ${cues.length} timed subtitle cues.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Subtitle generation failed.', 'error');
    } finally {
      setLoadingGen(false);
    }
  };

  const handleTranslate = async () => {
    if (project.subtitles.length === 0) {
      onNotify('Generate or import subtitles before translating.', 'info');
      return;
    }
    setLoadingTrans(true);
    try {
      const res = await fetch('/api/ai/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cues: project.subtitles, targetLanguage: targetLang }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Translation failed.');

      if (Array.isArray(data.cues) && data.cues.length > 0) {
        onUpdateProject((prev) => ({
          ...prev,
          subtitles: data.cues.map((c: SubtitleCue) => ({ ...c, language: targetLang })),
        }));
        onNotify(`Translated ${data.cues.length} cues.`, 'success');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Translation failed.', 'error');
    } finally {
      setLoadingTrans(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const cues = parseSrtOrVtt(text);
    if (cues.length === 0) {
      onNotify('Could not read any valid subtitle cues from that file.', 'error');
      return;
    }
    onUpdateProject((prev) => ({ ...prev, subtitles: cues, showSubtitles: true }));
    onNotify(`Imported ${cues.length} cues from ${file.name}.`, 'success');
    e.target.value = '';
  };

  const handleDownload = (format: 'srt' | 'vtt') => {
    if (project.subtitles.length === 0) {
      onNotify('No subtitles to export.', 'info');
      return;
    }
    const content = format === 'srt' ? exportToSrt(project.subtitles) : exportToVtt(project.subtitles);
    const mime = format === 'srt' ? 'application/x-subrip' : 'text/vtt';
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const filename = `${project.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.${format}`;
    triggerBlobDownload(blob, filename);
    onRecordExport(filename, 'subtitles', `${format.toUpperCase()} captions`, blob.size);
    onNotify(`Downloaded ${filename}.`, 'success');
  };

  const updateCue = (id: string, patch: Partial<SubtitleCue>) => {
    onUpdateProject((prev) => ({
      ...prev,
      subtitles: prev.subtitles.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  };

  const addCue = () => {
    const lastEnd = project.subtitles.reduce((m, c) => Math.max(m, c.end), 0);
    onUpdateProject((prev) => ({
      ...prev,
      subtitles: [
        ...prev.subtitles,
        {
          id: uid('sub'),
          start: Number(lastEnd.toFixed(1)),
          end: Number((lastEnd + 3).toFixed(1)),
          text: 'New subtitle line',
        },
      ],
    }));
  };

  return (
    <div className="space-y-5">
      <input
        ref={importRef}
        type="file"
        accept=".srt,.vtt,.txt"
        className="hidden"
        onChange={handleImportFile}
      />
      <input
        ref={audioRef}
        type="file"
        accept="audio/*,video/*"
        className="hidden"
        onChange={(e) => setAudioFile(e.target.files?.[0] || null)}
      />

      {/* Generator & Translation Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#1C1C1E] border border-[#262A32] rounded-xl p-5 space-y-3.5">
          <div>
            <h2 className="text-base font-semibold text-white">Auto-Generate Subtitles</h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Transcribe uploaded audio with AI or convert your script into timed captions.
            </p>
          </div>

          <textarea
            rows={3}
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            placeholder="Paste narration or leave blank to use your active script…"
            className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-3 py-2 text-xs text-white placeholder-[#6B7280] resize-none"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => audioRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] text-xs text-white truncate max-w-[200px]"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              {audioFile ? audioFile.name : 'Upload Audio'}
            </button>
            <select
              value={genLang}
              onChange={(e) => setGenLang(e.target.value as 'en' | 'so')}
              aria-label="Subtitle source language"
              className="bg-[#262629] border border-[#34343B] rounded-lg px-2.5 py-2 text-xs text-white"
            >
              <option value="en">English</option>
              <option value="so">Somali</option>
            </select>
            <button
              type="button"
              disabled={loadingGen}
              onClick={handleGenerate}
              className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#22C9CE] hover:bg-[#38DCE1] disabled:opacity-50 text-[#0A0A0C] text-xs font-semibold whitespace-nowrap"
            >
              {loadingGen ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {loadingGen ? 'Generating…' : 'Generate Cues'}
            </button>
          </div>
        </div>

        <div className="bg-[#1C1C1E] border border-[#262A32] rounded-xl p-5 space-y-3.5 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">Translate & Import / Export</h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Translate all cues while preserving exact timecodes, or exchange standard SRT and VTT files.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={targetLang}
              onChange={(e) =>
                setTargetLang(e.target.value as 'so' | 'en' | 'ar' | 'sw' | 'fr' | 'es')
              }
              aria-label="Target translation language"
              className="bg-[#262629] border border-[#34343B] rounded-lg px-3 py-2 text-xs text-white"
            >
              <option value="so">Somali (Soomaali)</option>
              <option value="en">English</option>
              <option value="ar">Arabic (العربية)</option>
              <option value="sw">Swahili</option>
              <option value="fr">French</option>
              <option value="es">Spanish</option>
            </select>
            <button
              type="button"
              disabled={loadingTrans}
              onClick={handleTranslate}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] disabled:opacity-50 text-xs font-medium text-[#00D4DA] whitespace-nowrap"
            >
              {loadingTrans ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Languages className="w-3.5 h-3.5" />}
              Translate Cues
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#262A32]">
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#262629] hover:bg-[#242832] border border-[#34343B] text-xs text-white"
            >
              <Upload className="w-3.5 h-3.5" />
              Import SRT/VTT
            </button>
            <button
              type="button"
              onClick={() => handleDownload('srt')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#262629] hover:bg-[#242832] border border-[#34343B] text-xs text-white"
            >
              <Download className="w-3.5 h-3.5" />
              Download SRT
            </button>
            <button
              type="button"
              onClick={() => handleDownload('vtt')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#262629] hover:bg-[#242832] border border-[#34343B] text-xs text-white"
            >
              <Download className="w-3.5 h-3.5" />
              Download VTT
            </button>
          </div>
        </div>
      </div>

      {/* Inline Timing & Cue Editor Table */}
      <section className="bg-[#1C1C1E] border border-[#262A32] rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#262A32]">
          <span className="text-xs font-medium text-[#D1D5DB]">
            Subtitle Timeline ({project.subtitles.length} cues)
          </span>
          <button
            type="button"
            onClick={addCue}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] text-xs text-white"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Cue
          </button>
        </div>

        <div className="divide-y divide-[#262A32] max-h-[460px] overflow-y-auto">
          {project.subtitles.length === 0 ? (
            <p className="text-xs text-[#6B7280] p-8 text-center">
              No subtitle cues yet. Generate them above or import an SRT / VTT file.
            </p>
          ) : (
            project.subtitles.map((cue, idx) => (
              <div
                key={cue.id}
                className="p-3 grid grid-cols-1 md:grid-cols-[36px_110px_110px_minmax(0,1fr)_40px] gap-2.5 items-center hover:bg-[#171A1F] transition-colors"
              >
                <span className="font-mono text-xs tabular-nums text-[#6B7280]">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <label className="flex items-center gap-1 text-[10px] text-[#6B7280]">
                  <span className="sr-only">Start seconds</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={cue.start}
                    onChange={(e) =>
                      updateCue(cue.id, { start: Math.max(0, Number(e.target.value)) })
                    }
                    className="w-full bg-[#141416] border border-[#34343B] rounded px-2 py-1.5 font-mono text-xs text-white tabular-nums"
                  />
                </label>
                <label className="flex items-center gap-1 text-[10px] text-[#6B7280]">
                  <span className="sr-only">End seconds</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0.2}
                    value={cue.end}
                    onChange={(e) =>
                      updateCue(cue.id, { end: Math.max(cue.start + 0.3, Number(e.target.value)) })
                    }
                    className="w-full bg-[#141416] border border-[#34343B] rounded px-2 py-1.5 font-mono text-xs text-white tabular-nums"
                  />
                </label>
                <div className="space-y-0.5 min-w-0">
                  <input
                    type="text"
                    value={cue.text}
                    aria-label={`Subtitle cue ${idx + 1} text`}
                    onChange={(e) => updateCue(cue.id, { text: e.target.value })}
                    className="w-full bg-[#141416] border border-[#34343B] focus:border-[#22C9CE] rounded px-3 py-1.5 text-sm text-white"
                  />
                  <p className="font-mono text-[10px] tabular-nums text-[#6B7280] pl-1">
                    {formatSrtTime(cue.start)} → {formatSrtTime(cue.end)}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Delete cue ${idx + 1}`}
                  onClick={() =>
                    onUpdateProject((prev) => ({
                      ...prev,
                      subtitles: prev.subtitles.filter((c) => c.id !== cue.id),
                    }))
                  }
                  className="p-2 rounded text-[#6B7280] hover:text-red-400 justify-self-end"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
