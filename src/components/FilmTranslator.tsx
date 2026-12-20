import React, { useRef, useState } from 'react';
import { Download, Languages, Loader2, Upload, Volume2 } from 'lucide-react';
import { AudioClip, SubtitleCue, StudioProject } from '../types/studio';
import { exportToSrt, exportToVtt, generateWaveformPeaks, getTimelineDuration, uid } from '../utils/studioLogic';
import { saveMediaBlob } from '../utils/storage';
import { triggerBlobDownload } from '../utils/exportHelpers';

interface FilmTranslatorProps {
  project: StudioProject;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

const SOMALI_VOICE_OPTIONS = [
  { id: 'Charon', label: 'Warsame (Male Narrator)' },
  { id: 'Kore', label: 'Hodan (Female Warm)' },
  { id: 'Puck', label: 'Farax (Male Storyteller)' },
  { id: 'Fenrir', label: 'Liibaan (Deep Cinema)' },
  { id: 'Zephyr', label: 'Aamina (Bright Clear)' },
];

export const FilmTranslator: React.FC<FilmTranslatorProps> = ({
  project,
  onUpdateProject,
  onNotify,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [sourceLanguage, setSourceLanguage] = useState('auto');
  const [outputMode, setOutputMode] = useState<'both' | 'subtitles' | 'voiceover'>('both');
  const [voice, setVoice] = useState('Charon');
  const [sourceText, setSourceText] = useState('');
  const [loading, setLoading] = useState(false);

  const [origTranscript, setOrigTranscript] = useState('');
  const [somaliText, setSomaliText] = useState('');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [generatedCues, setGeneratedCues] = useState<SubtitleCue[]>([]);

  const fileRef = useRef<HTMLInputElement>(null);

  const handlePullScript = () => {
    if (!project.script) {
      onNotify('No script loaded in project yet.', 'info');
      return;
    }
    const text = project.script.scenes
      .flatMap((s) => s.lines.map((l) => `${l.speaker}: ${l.text}`))
      .join('\n');
    setSourceText(text);
    onNotify('Loaded script dialogue into translator.', 'info');
  };

  const handleTranslate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file && !sourceText.trim()) {
      onNotify('Upload a video/audio file or paste dialogue text to translate.', 'info');
      return;
    }

    setLoading(true);
    try {
      const fd = new FormData();
      if (file) fd.append('media', file);
      fd.append('sourceLanguage', sourceLanguage);
      fd.append('outputMode', outputMode);
      fd.append('voice', voice);
      fd.append('sourceText', sourceText.trim());
      fd.append('durationSec', String(Math.max(12, getTimelineDuration(project.videoClips, []))));

      const res = await fetch('/api/ai/film-translate', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Film translation failed.');

      setOrigTranscript(data.originalTranscript || '');
      setSomaliText(data.somaliFullText || '');

      const cues: SubtitleCue[] = (data.cues || []).map((c: { start: number; end: number; text: string }) => ({
        id: uid('so_cue'),
        start: Number(c.start) || 0,
        end: Math.max((Number(c.start) || 0) + 0.8, Number(c.end) || 2),
        text: c.text,
        language: 'so',
      }));
      setGeneratedCues(cues);

      let nextAudioClip: AudioClip | null = null;
      if (data.voiceAudioBase64) {
        const bytes = Uint8Array.from(atob(data.voiceAudioBase64), (ch) => ch.charCodeAt(0));
        const blob = new Blob([bytes], { type: data.voiceMimeType || 'audio/wav' });
        const blobKey = uid('vo_so_dub');
        await saveMediaBlob(blobKey, blob);
        const url = URL.createObjectURL(blob);
        setAudioBlob(blob);
        setAudioUrl(url);

        const targetTrack =
          project.audioTracks.find((t) => t.kind === 'voiceover') || project.audioTracks[0];
        if (targetTrack) {
          const estDur = Math.max(4, Math.min(300, Math.round(blob.size / 48000)));
          nextAudioClip = {
            id: uid('aclip'),
            trackId: targetTrack.id,
            name: 'Somali Dubbing VO',
            src: url,
            blobKey,
            start: 0,
            duration: estDur,
            trimStart: 0,
            sourceDuration: estDur,
            volume: 1.0,
            fadeIn: 0.15,
            fadeOut: 0.25,
            peaks: generateWaveformPeaks(Date.now(), 60),
          };
        }
      }

      onUpdateProject((prev) => ({
        ...prev,
        showSubtitles: outputMode !== 'voiceover' ? true : prev.showSubtitles,
        subtitles: outputMode !== 'voiceover' && cues.length > 0 ? cues : prev.subtitles,
        audioClips: nextAudioClip ? [...prev.audioClips, nextAudioClip] : prev.audioClips,
      }));

      onNotify(
        outputMode === 'both'
          ? `Translated to Somali (${cues.length} cues + voice-over synced to timeline).`
          : outputMode === 'subtitles'
            ? `Generated ${cues.length} Somali subtitle cues on the timeline.`
            : 'Generated Somali voice-over and placed it on the audio track.',
        'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Translation failed.', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-3.5 space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-white">AI Film Translator</h2>
        <p className="text-xs text-[#9CA3AF] mt-0.5">
          Translate foreign films into Somali subtitles, voice-over, or both — synced to your timeline.
        </p>
      </div>

      <form onSubmit={handleTranslate} className="space-y-3">
        <input
          ref={fileRef}
          type="file"
          accept="video/*,audio/*"
          className="hidden"
          onChange={(e) => setFile(e.target.files?.[0] || null)}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="w-full border border-dashed border-[#3F3F46] hover:border-[#22C9CE] rounded-lg p-3 flex flex-col items-center gap-1.5 text-center bg-[#141416]"
        >
          <Upload className="w-4 h-4 text-[#9CA3AF]" />
          <span className="text-xs text-white truncate max-w-full">
            {file ? file.name : 'Upload Foreign Film / Audio'}
          </span>
          <span className="text-[10px] text-[#6B7280]">Speech extracted automatically via ffmpeg</span>
        </button>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label htmlFor="ft-src" className="text-[11px] font-medium text-[#D1D5DB]">
              Source Language
            </label>
            {project.script && (
              <button
                type="button"
                onClick={handlePullScript}
                className="text-[10px] text-[#00D4DA] hover:underline"
              >
                Use Project Script
              </button>
            )}
          </div>
          <select
            id="ft-src"
            value={sourceLanguage}
            onChange={(e) => setSourceLanguage(e.target.value)}
            className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-2.5 py-1.5 text-xs text-white"
          >
            <option value="auto">Auto-Detect Language</option>
            <option value="English">English</option>
            <option value="Arabic">Arabic</option>
            <option value="Hindi">Hindi</option>
            <option value="Turkish">Turkish</option>
            <option value="French">French</option>
            <option value="Spanish">Spanish</option>
            <option value="Swahili">Swahili</option>
            <option value="Chinese">Chinese</option>
          </select>
        </div>

        <div className="space-y-1">
          <span className="text-[11px] font-medium text-[#D1D5DB] block">Output Mode</span>
          <div className="grid grid-cols-3 gap-1 bg-[#141416] p-1 rounded-lg border border-[#262A32]">
            {(
              [
                { id: 'both', label: 'Both' },
                { id: 'subtitles', label: 'Subtitles' },
                { id: 'voiceover', label: 'Voice' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setOutputMode(m.id)}
                className={`py-1.5 rounded text-[11px] font-medium ${
                  outputMode === m.id ? 'bg-[#2C2C32] text-white' : 'text-[#9CA3AF]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {outputMode !== 'subtitles' && (
          <div className="space-y-1">
            <label htmlFor="ft-voice" className="text-[11px] font-medium text-[#D1D5DB]">
              Somali Voice
            </label>
            <select
              id="ft-voice"
              value={voice}
              onChange={(e) => setVoice(e.target.value)}
              className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-2.5 py-1.5 text-xs text-white"
            >
              {SOMALI_VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-1">
          <label htmlFor="ft-text" className="text-[11px] font-medium text-[#D1D5DB]">
            Or Paste Dialogue / Narration
          </label>
          <textarea
            id="ft-text"
            rows={3}
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            placeholder="Paste original dialogue lines here…"
            className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-2.5 py-2 text-xs text-white placeholder-[#6B7280] resize-y"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#22C9CE] hover:bg-[#38DCE1] disabled:opacity-50 text-[#0A0A0C] text-xs font-semibold"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Languages className="w-3.5 h-3.5" />}
          {loading ? 'Translating to Somali…' : 'Translate Film to Somali'}
        </button>
      </form>

      {(somaliText || audioUrl || generatedCues.length > 0) && (
        <div className="space-y-3 pt-3 border-t border-[#262A32]">
          {audioUrl && (
            <div className="space-y-1.5 p-2.5 rounded-lg bg-[#141416] border border-[#262A32]">
              <div className="flex items-center justify-between text-[11px] text-[#E5E7EB]">
                <span className="flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-[#22C9CE]" />
                  Somali Voice-Over (On Timeline)
                </span>
                {audioBlob && (
                  <button
                    type="button"
                    onClick={() => triggerBlobDownload(audioBlob, 'somali_dubbing.wav')}
                    className="text-[#00D4DA] hover:underline"
                  >
                    WAV
                  </button>
                )}
              </div>
              <audio controls src={audioUrl} className="w-full h-8" />
            </div>
          )}

          {generatedCues.length > 0 && (
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() =>
                  triggerBlobDownload(
                    new Blob([exportToSrt(generatedCues)], { type: 'text/plain;charset=utf-8' }),
                    'somali_subtitles.srt',
                  )
                }
                className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded bg-[#2C2C32] hover:bg-[#2A303C] text-[11px] text-white"
              >
                <Download className="w-3 h-3" />
                SRT
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerBlobDownload(
                    new Blob([exportToVtt(generatedCues)], { type: 'text/plain;charset=utf-8' }),
                    'somali_subtitles.vtt',
                  )
                }
                className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded bg-[#2C2C32] hover:bg-[#2A303C] text-[11px] text-white"
              >
                <Download className="w-3 h-3" />
                VTT
              </button>
            </div>
          )}

          {somaliText && (
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-[#D1D5DB]">Somali Translation</span>
              <p className="text-xs text-[#E5E7EB] bg-[#141416] border border-[#262A32] rounded-lg p-2.5 leading-relaxed max-h-40 overflow-y-auto whitespace-pre-wrap">
                {somaliText}
              </p>
            </div>
          )}

          {origTranscript && (
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-[#9CA3AF]">Original Transcript</span>
              <p className="text-[11px] text-[#9CA3AF] bg-[#141416] border border-[#262A32] rounded-lg p-2 max-h-24 overflow-y-auto">
                {origTranscript}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
