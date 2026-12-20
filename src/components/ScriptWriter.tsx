import React, { useState } from 'react';
import { Copy, Download, FileText, Loader2, Mic, Plus, Sparkles, Subtitles, Trash2 } from 'lucide-react';
import { ScriptCharacter, ScriptData, StudioProject } from '../types/studio';
import { exportScriptAsPdf, exportScriptAsTxt } from '../utils/exportHelpers';
import { buildScriptPlainText, buildSubtitleCuesFromScript } from '../utils/studioLogic';

interface ScriptWriterProps {
  project: StudioProject;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onSendToVoice: (text: string, lang: 'en' | 'so') => void;
  onRecordExport: (filename: string, kind: 'script', spec: string, sizeBytes: number) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export const ScriptWriter: React.FC<ScriptWriterProps> = ({
  project,
  onUpdateProject,
  onSendToVoice,
  onRecordExport,
  onNotify,
}) => {
  const [mode, setMode] = useState<'screenplay' | 'narrator' | 'from-summary'>('screenplay');
  const [title, setTitle] = useState(project.script?.title || project.name);
  const [tone, setTone] = useState('Cinematic Drama');
  const [language, setLanguage] = useState<'en' | 'so' | 'both'>(project.script?.language || 'both');
  const [episodeCount, setEpisodeCount] = useState(1);
  const [concept, setConcept] = useState('');
  const [newCharName, setNewCharName] = useState('');
  const [newCharRole, setNewCharRole] = useState('Lead');
  const [newCharDesc, setNewCharDesc] = useState('');
  const [draftChars, setDraftChars] = useState<ScriptCharacter[]>(
    project.script?.characters || [],
  );
  const [loading, setLoading] = useState(false);

  const script = project.script;

  const handleAddChar = () => {
    if (!newCharName.trim()) return;
    setDraftChars((prev) => [
      ...prev,
      { name: newCharName.trim(), role: newCharRole.trim() || 'Character', description: newCharDesc.trim() },
    ]);
    setNewCharName('');
    setNewCharDesc('');
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode !== 'from-summary' && !concept.trim()) {
      onNotify('Describe your story concept before generating a script.', 'info');
      return;
    }
    if (mode === 'from-summary' && !project.summary) {
      onNotify('Generate a film summary first in the Film Summarizer tab.', 'info');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/ai/script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          title: title.trim() || 'Untitled Script',
          concept: concept.trim(),
          language,
          tone,
          episodeCount,
          characters: draftChars,
          sourceSummary: mode === 'from-summary' ? project.summary : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate script.');

      const nextScript: ScriptData = {
        ...data.script,
        language,
        updatedAt: new Date().toISOString(),
      };
      onUpdateProject((prev) => ({ ...prev, script: nextScript }));
      setDraftChars(nextScript.characters || []);
      onNotify('Script generated and organized into scenes.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Script generation failed.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleExportTxt = () => {
    if (!script) return;
    const { filename, sizeBytes } = exportScriptAsTxt(script);
    onRecordExport(filename, 'script', 'Plain Text (.txt)', sizeBytes);
    onNotify(`Downloaded ${filename}.`, 'success');
  };

  const handleExportPdf = () => {
    if (!script) return;
    const { filename, sizeBytes } = exportScriptAsPdf(script);
    onRecordExport(filename, 'script', 'Screenplay PDF (.pdf)', sizeBytes);
    onNotify(`Downloaded ${filename}.`, 'success');
  };

  const handleVoiceNarration = () => {
    if (!script) return;
    const lines = script.scenes
      .flatMap((s) => s.lines.map((l) => l.text))
      .slice(0, 6)
      .join(' ');
    onSendToVoice(lines, language === 'so' ? 'so' : 'en');
  };

  const handleCopyScript = async () => {
    if (!script) return;
    try {
      await navigator.clipboard.writeText(buildScriptPlainText(script));
      onNotify('Script copied to clipboard.', 'success');
    } catch {
      onNotify('Could not access clipboard.', 'error');
    }
  };

  const handleSyncToSubtitles = () => {
    if (!script) return;
    const cues = buildSubtitleCuesFromScript(script);
    onUpdateProject((prev) => ({
      ...prev,
      subtitles: cues,
      showSubtitles: true,
    }));
    onNotify(`Synced ${cues.length} script lines onto timeline subtitles.`, 'success');
  };

  const updateLineText = (sceneIdx: number, lineIdx: number, text: string) => {
    if (!script) return;
    onUpdateProject((prev) => {
      if (!prev.script) return prev;
      const scenes = prev.script.scenes.map((s, si) =>
        si !== sceneIdx
          ? s
          : {
              ...s,
              lines: s.lines.map((l, li) => (li !== lineIdx ? l : { ...l, text })),
            },
      );
      return { ...prev, script: { ...prev.script, scenes } };
    });
  };

  return (
    <div className="p-3.5 space-y-4">
      {/* Script Brief Form */}
      <form
        onSubmit={handleGenerate}
        className="bg-[#1C1C1E] border border-[#262A32] rounded-xl p-5 space-y-4"
      >
        <div>
          <h2 className="text-base font-semibold text-white">AI Script Writer</h2>
          <p className="text-xs text-[#9CA3AF] mt-1">
            Write dialogue screenplays, narrator scripts, or convert summaries in Somali and English.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1 bg-[#141416] p-1 rounded-lg border border-[#262A32]">
          {(
            [
              { id: 'screenplay', label: 'Dialogue' },
              { id: 'narrator', label: 'Narrator' },
              { id: 'from-summary', label: 'Summary' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`py-1.5 rounded-md text-xs font-medium ${
                mode === m.id ? 'bg-[#2C2C32] text-white' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="scr-title" className="block text-xs font-medium text-[#D1D5DB]">
            Script Title
          </label>
          <input
            id="scr-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-3 py-2 text-sm text-white"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="scr-lang" className="block text-xs font-medium text-[#D1D5DB]">
              Language
            </label>
            <select
              id="scr-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'en' | 'so' | 'both')}
              className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-2.5 py-2 text-xs text-white"
            >
              <option value="both">English + Somali</option>
              <option value="en">English</option>
              <option value="so">Somali</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="scr-eps" className="block text-xs font-medium text-[#D1D5DB]">
              Episodes
            </label>
            <input
              id="scr-eps"
              type="number"
              min={1}
              max={6}
              value={episodeCount}
              onChange={(e) => setEpisodeCount(Math.max(1, Number(e.target.value) || 1))}
              className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-3 py-2 text-xs text-white font-mono"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="scr-tone" className="block text-xs font-medium text-[#D1D5DB]">
            Tone & Style
          </label>
          <select
            id="scr-tone"
            value={tone}
            onChange={(e) => setTone(e.target.value)}
            className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-3 py-2 text-xs text-white"
          >
            <option>Cinematic Drama</option>
            <option>Poetic Documentary</option>
            <option>Mystery Thriller</option>
            <option>Historical Epic</option>
            <option>Warm Family Story</option>
          </select>
        </div>

        {mode === 'from-summary' ? (
          <div className="p-3 rounded-lg bg-[#141416] border border-[#262A32] text-xs text-[#9CA3AF]">
            {project.summary
              ? `Ready to convert "${project.summary.title}" summary into a timed narration script.`
              : 'No film summary found yet. Run the AI Film Summarizer first.'}
          </div>
        ) : (
          <div className="space-y-1.5">
            <label htmlFor="scr-concept" className="block text-xs font-medium text-[#D1D5DB]">
              Story Concept & Scenes
            </label>
            <textarea
              id="scr-concept"
              rows={4}
              value={concept}
              onChange={(e) => setConcept(e.target.value)}
              placeholder="Outline the plot, setting, conflict, and ending you want to write…"
              className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-3 py-2 text-xs text-white placeholder-[#6B7280] resize-y"
            />
          </div>
        )}

        {/* Character Roster */}
        <div className="space-y-2 pt-2 border-t border-[#262A32]">
          <span className="block text-xs font-medium text-[#D1D5DB]">Characters</span>
          {draftChars.length > 0 && (
            <div className="space-y-1.5 max-h-28 overflow-y-auto">
              {draftChars.map((ch, idx) => (
                <div
                  key={`${ch.name}-${idx}`}
                  className="flex items-center justify-between gap-2 text-xs bg-[#141416] px-2.5 py-1.5 rounded border border-[#262A32]"
                >
                  <span className="truncate text-white">
                    {ch.name} <span className="text-[#6B7280]">· {ch.role}</span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${ch.name}`}
                    onClick={() => setDraftChars((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-[#6B7280] hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-1.5">
            <input
              type="text"
              value={newCharName}
              onChange={(e) => setNewCharName(e.target.value)}
              placeholder="Name"
              className="flex-1 min-w-0 bg-[#262629] border border-[#34343B] rounded px-2.5 py-1.5 text-xs text-white"
            />
            <input
              type="text"
              value={newCharRole}
              onChange={(e) => setNewCharRole(e.target.value)}
              placeholder="Role"
              className="w-20 bg-[#262629] border border-[#34343B] rounded px-2 py-1.5 text-xs text-white"
            />
            <button
              type="button"
              onClick={handleAddChar}
              aria-label="Add character"
              className="px-2.5 py-1.5 rounded bg-[#2C2C32] hover:bg-[#2A303C] text-white"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            type="text"
            value={newCharDesc}
            onChange={(e) => setNewCharDesc(e.target.value)}
            placeholder="Brief character description (optional)"
            className="w-full bg-[#262629] border border-[#34343B] rounded px-2.5 py-1.5 text-xs text-white"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#22C9CE] hover:bg-[#38DCE1] disabled:opacity-50 text-[#0A0A0C] text-sm font-semibold transition-colors"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          {loading ? 'Writing Script…' : 'Generate Script'}
        </button>
      </form>

      {/* Screenplay Preview & Editable Document */}
      <section
        aria-label="Generated script editor"
        className="bg-[#1C1C1E] border border-[#262A32] rounded-xl overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[#262A32]">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white truncate">
              {script?.title || 'Screenplay Canvas'}
            </h2>
            {script && (
              <p className="text-xs text-[#9CA3AF] truncate">{script.scenes.length} scenes ready</p>
            )}
          </div>
          {script && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyScript}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#2C2C32] hover:bg-[#2A303C] text-[11px] text-white"
              >
                <Copy className="w-3 h-3" />
                Copy
              </button>
              <button
                type="button"
                onClick={handleSyncToSubtitles}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#2C2C32] hover:bg-[#2A303C] text-[11px] text-white"
              >
                <Subtitles className="w-3 h-3" />
                Timeline
              </button>
              <button
                type="button"
                onClick={handleVoiceNarration}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#2C2C32] hover:bg-[#2A303C] text-[11px] text-[#00D4DA]"
              >
                <Mic className="w-3 h-3" />
                Voice
              </button>
              <button
                type="button"
                onClick={handleExportTxt}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#2C2C32] hover:bg-[#2A303C] text-[11px] text-white"
              >
                <FileText className="w-3 h-3" />
                TXT
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#22C9CE] hover:bg-[#38DCE1] text-[11px] font-semibold text-[#0A0A0C]"
              >
                <Download className="w-3 h-3" />
                PDF
              </button>
            </div>
          )}
        </div>

        <div className="p-6 space-y-6 max-h-[720px] overflow-y-auto">
          {!script ? (
            <div className="py-16 text-center text-[#9CA3AF] space-y-2">
              <FileText className="w-10 h-10 mx-auto opacity-40" />
              <p className="text-sm font-medium text-white">No script loaded</p>
              <p className="text-xs max-w-sm mx-auto">
                Enter your story concept on the left or convert your Film Summary into a structured narration script.
              </p>
            </div>
          ) : (
            <>
              <div className="pb-4 border-b border-[#262A32]">
                <p className="text-sm text-[#D1D5DB] leading-relaxed">{script.logline}</p>
              </div>

              {script.scenes.map((scene, sIdx) => (
                <article
                  key={`${scene.episodeNumber}-${scene.sceneNumber}-${sIdx}`}
                  className="space-y-3 pb-6 border-b border-[#262A32] last:border-b-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-mono text-xs font-semibold text-[#00D4DA] tracking-wide">
                      EP {scene.episodeNumber} · SCENE {scene.sceneNumber} — {scene.heading}
                    </h3>
                    <span className="font-mono text-[11px] tabular-nums text-[#9CA3AF]">
                      {scene.timestampRange ? `${scene.timestampRange} · ` : ''}~{scene.durationSec}s
                    </span>
                  </div>
                  <p className="text-xs text-[#9CA3AF] italic leading-relaxed">{scene.action}</p>

                  <div className="space-y-3 pt-1">
                    {scene.lines.map((line, lIdx) => (
                      <div key={lIdx} className="pl-3 sm:pl-10 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-white">
                            {line.speaker.toUpperCase()}
                          </span>
                          {line.direction && (
                            <span className="text-[11px] text-[#6B7280] italic">
                              ({line.direction})
                            </span>
                          )}
                        </div>
                        <textarea
                          rows={2}
                          value={line.text}
                          aria-label={`${line.speaker} dialogue line`}
                          onChange={(e) => updateLineText(sIdx, lIdx, e.target.value)}
                          className="w-full bg-[#141416] border border-[#262A32] focus:border-[#22C9CE] rounded-lg px-3 py-2 text-sm text-[#E5E7EB] leading-relaxed font-mono resize-y"
                        />
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </>
          )}
        </div>
      </section>
    </div>
  );
};
