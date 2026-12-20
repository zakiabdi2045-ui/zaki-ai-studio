import React, { useEffect, useState } from 'react';
import { AudioLines, Download, Languages, Loader2, PlusCircle, Volume2 } from 'lucide-react';
import { AudioClip, StudioProject } from '../types/studio';
import { generateWaveformPeaks, uid } from '../utils/studioLogic';
import { saveMediaBlob } from '../utils/storage';
import { triggerBlobDownload } from '../utils/exportHelpers';

interface VoiceStudioProps {
  project: StudioProject;
  initialText?: string;
  initialLang?: 'en' | 'so';
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
  onOpenAudioStudio: () => void;
}

interface GeneratedVoiceTake {
  id: string;
  text: string;
  voiceLabel: string;
  voiceId: string;
  language: 'en' | 'so';
  dialect?: string;
  audioUrl: string;
  blob: Blob;
  durationSec: number;
  createdAt: string;
}

interface VoiceProfile {
  id: string;
  label: string;
  gender: string;
  desc: string;
  defaultStyle: string;
}

const SOMALI_VOICES: VoiceProfile[] = [
  {
    id: 'Charon',
    label: 'Warsame',
    gender: 'Male',
    desc: 'Deep documentary & film narrator',
    defaultStyle: 'Warm, measured documentary film narrator',
  },
  {
    id: 'Kore',
    label: 'Hodan',
    gender: 'Female',
    desc: 'Clear, warm editorial storyteller',
    defaultStyle: 'Clear, warm editorial storyteller',
  },
  {
    id: 'Puck',
    label: 'Farax',
    gender: 'Male',
    desc: 'Energetic host & presenter',
    defaultStyle: 'Friendly conversational podcast host',
  },
  {
    id: 'Fenrir',
    label: 'Liibaan',
    gender: 'Male',
    desc: 'Bold dramatic film trailer voice',
    defaultStyle: 'Dramatic cinema trailer voice-over',
  },
  {
    id: 'Zephyr',
    label: 'Aamina',
    gender: 'Female',
    desc: 'Calm narration, news & poetry',
    defaultStyle: 'Calm educational storyteller',
  },
];

const ENGLISH_VOICES: VoiceProfile[] = [
  {
    id: 'Charon',
    label: 'Charon',
    gender: 'Male',
    desc: 'Deep cinematic documentary narrator',
    defaultStyle: 'Warm, measured documentary film narrator',
  },
  {
    id: 'Kore',
    label: 'Kore',
    gender: 'Female',
    desc: 'Clear, warm editorial storyteller',
    defaultStyle: 'Clear, warm editorial storyteller',
  },
  {
    id: 'Puck',
    label: 'Puck',
    gender: 'Male',
    desc: 'Expressive energetic host',
    defaultStyle: 'Friendly conversational podcast host',
  },
  {
    id: 'Fenrir',
    label: 'Fenrir',
    gender: 'Male',
    desc: 'Authoritative trailer voice',
    defaultStyle: 'Dramatic cinema trailer voice-over',
  },
  {
    id: 'Zephyr',
    label: 'Zephyr',
    gender: 'Female',
    desc: 'Calm, intimate conversational tone',
    defaultStyle: 'Calm educational storyteller',
  },
];

const SOMALI_DIALECTS = [
  'Standard Somali (Maxaa Tiri)',
  'Banaadiri / Southern Somali cadence',
  'Northern Somali broadcast cadence',
];

const SOMALI_PRESETS = [
  {
    label: 'Documentary Intro',
    dialogue: false,
    voice: 'Charon',
    text: 'Iftiinka hore ee waaberiga, xeebtu waxay siddaa sheeko kasta oo u qalanta in la tebiyo. Ku soo dhawoow ZAKI AI Studio.',
  },
  {
    label: 'Film Trailer',
    dialogue: false,
    voice: 'Fenrir',
    text: 'Hal maalin. Hal kamarad. Sheeko beddeli doonta mustaqbalka shineemada. Dhowaan ka daawo ZAKI AI Studio.',
  },
  {
    label: 'News Bulletin',
    dialogue: false,
    voice: 'Kore',
    text: 'Ku soo dhawoow warka caawa. Waxaan idiin soo gudbinaynaa warbixin gaar ah oo ku saabsan hal-abuurka dhalinyarada iyo fanka casriga ah.',
  },
  {
    label: 'Dialogue (2 Voices)',
    dialogue: true,
    voice: 'Kore',
    text: 'Aamina: Diyaar ma u tahay inaan duubno codka muuqaalka cusub?\nLiibaan: Haa, makarafoonku wuu diyaar yahay. Aan bilowno.',
  },
];

const STYLES = [
  'Warm, measured documentary film narrator',
  'Crisp broadcast news anchor',
  'Dramatic cinema trailer voice-over',
  'Friendly conversational podcast host',
  'Calm educational storyteller',
];

function base64ToWavBlob(b64: string, mime = 'audio/wav'): Blob {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export const VoiceStudio: React.FC<VoiceStudioProps> = ({
  project,
  initialText = '',
  initialLang = 'so',
  onUpdateProject,
  onNotify,
  onOpenAudioStudio,
}) => {
  const [language, setLanguage] = useState<'en' | 'so'>(initialLang);
  const [voice, setVoice] = useState('Charon');
  const [secondVoice, setSecondVoice] = useState('Kore');
  const [dialect, setDialect] = useState(SOMALI_DIALECTS[0]);
  const [style, setStyle] = useState(STYLES[0]);
  const [dialogueMode, setDialogueMode] = useState(false);
  const [text, setText] = useState(
    initialText ||
      (initialLang === 'en'
        ? 'At first light, the coast carries every story worth telling. Welcome to ZAKI AI Studio.'
        : SOMALI_PRESETS[0].text),
  );
  const [syncOffset, setSyncOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [takes, setTakes] = useState<GeneratedVoiceTake[]>([]);

  useEffect(() => {
    if (initialText) setText(initialText);
    if (initialLang) setLanguage(initialLang);
  }, [initialText, initialLang]);

  const activeVoices = language === 'so' ? SOMALI_VOICES : ENGLISH_VOICES;
  const selectedProfile = activeVoices.find((v) => v.id === voice) || activeVoices[0];

  const handleTranslateText = async () => {
    if (!text.trim()) {
      onNotify('Enter text first to translate.', 'info');
      return;
    }
    setTranslating(true);
    try {
      const res = await fetch('/api/ai/translate-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.trim(), targetLanguage: 'so' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Translation failed.');
      if (data.translatedText) {
        setText(data.translatedText);
        setLanguage('so');
        onNotify('Translated script into Somali.', 'success');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Translation failed.', 'error');
    } finally {
      setTranslating(false);
    }
  };

  const handleSynthesize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) {
      onNotify('Enter narration or dialogue text to generate speech.', 'info');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: text.trim(),
          voice,
          secondVoice,
          style,
          language,
          dialect,
          dialogueMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Speech generation failed.');

      const blob = base64ToWavBlob(data.audioBase64, data.mimeType || 'audio/wav');
      const audioUrl = URL.createObjectURL(blob);

      // Estimate duration from WAV size (24kHz mono 16-bit PCM = 48000 B/s)
      const estDur = Math.max(1.2, Number(((blob.size - 44) / 48000).toFixed(2)));
      const take: GeneratedVoiceTake = {
        id: uid('take'),
        text: text.trim(),
        voiceLabel: selectedProfile.label,
        voiceId: voice,
        language,
        dialect: language === 'so' ? dialect : undefined,
        audioUrl,
        blob,
        durationSec: estDur,
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setTakes((prev) => [take, ...prev]);
      onNotify(
        `${selectedProfile.label} (${language === 'so' ? 'Somali' : 'English'}) voice generated.`,
        'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Speech synthesis failed.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSyncToTimeline = async (take: GeneratedVoiceTake) => {
    const blobKey = uid('tts_blob');
    await saveMediaBlob(blobKey, take.blob);
    const voTrack =
      project.audioTracks.find((t) => t.kind === 'voiceover') || project.audioTracks[0];
    const clip: AudioClip = {
      id: uid('aclip'),
      trackId: voTrack.id,
      name: `${take.voiceLabel} (${take.language === 'so' ? 'Somali' : 'EN'})`,
      src: take.audioUrl,
      blobKey,
      start: syncOffset,
      duration: take.durationSec,
      trimStart: 0,
      sourceDuration: take.durationSec,
      volume: 1.0,
      fadeIn: 0.15,
      fadeOut: 0.3,
      peaks: generateWaveformPeaks(take.durationSec, 42),
    };
    onUpdateProject((prev) => ({
      ...prev,
      audioClips: [...prev.audioClips, clip],
      mediaLibrary: [
        {
          id: uid('asset'),
          name: `${clip.name}.wav`,
          type: 'audio',
          sizeBytes: take.blob.size,
          duration: take.durationSec,
          mimeType: 'audio/wav',
          src: take.audioUrl,
          blobKey,
          createdAt: new Date().toISOString(),
        },
        ...prev.mediaLibrary,
      ],
    }));
    onNotify(`Synced ${take.voiceLabel} to timeline at ${syncOffset.toFixed(1)}s.`, 'success');
    onOpenAudioStudio();
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[460px_minmax(0,1fr)] gap-5 items-start">
      {/* TTS Controls */}
      <form
        onSubmit={handleSynthesize}
        className="bg-[#1C1C1E] border border-[#262A32] rounded-xl p-5 space-y-4"
      >
        <div>
          <h2 className="text-base font-semibold text-white">AI Voice Studio</h2>
          <p className="text-xs text-[#9CA3AF] mt-1">
            Generate natural Somali (Af-Soomaali) and English voice-overs and sync directly to your timeline.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 bg-[#141416] p-1 rounded-lg border border-[#262A32]">
          <button
            type="button"
            onClick={() => setLanguage('so')}
            className={`py-2 rounded-md text-xs font-medium transition-colors ${
              language === 'so' ? 'bg-[#22C9CE] text-[#0A0A0C] font-semibold' : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            Somali Voice (Af-Soomaali)
          </button>
          <button
            type="button"
            onClick={() => setLanguage('en')}
            className={`py-2 rounded-md text-xs font-medium transition-colors ${
              language === 'en' ? 'bg-[#2C2C32] text-white' : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            English Voice
          </button>
        </div>

        {/* Somali Dialect & Voice Profiles */}
        {language === 'so' && (
          <div className="space-y-1.5">
            <label htmlFor="somali-dialect" className="block text-xs font-medium text-[#D1D5DB]">
              Somali Cadence / Accent
            </label>
            <select
              id="somali-dialect"
              value={dialect}
              onChange={(e) => setDialect(e.target.value)}
              className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-3 py-2 text-xs text-white"
            >
              {SOMALI_DIALECTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-2">
          <span className="block text-xs font-medium text-[#D1D5DB]">
            {language === 'so' ? 'Somali Voice Profiles' : 'English Voice Profiles'}
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {activeVoices.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  setVoice(v.id);
                  setStyle(v.defaultStyle);
                }}
                className={`p-2.5 rounded-lg border text-left transition-colors ${
                  voice === v.id
                    ? 'bg-[#22C9CE]/15 border-[#22C9CE] text-white'
                    : 'bg-[#141416] border-[#262A32] text-[#D1D5DB] hover:border-[#3F4656]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{v.label}</span>
                  <span className="text-[10px] text-[#9CA3AF]">{v.gender}</span>
                </div>
                <p className="text-[11px] text-[#9CA3AF] truncate mt-0.5">{v.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* One-Click Somali Script Presets */}
        {language === 'so' && (
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#9CA3AF]">Quick Somali Samples</span>
            <div className="flex flex-wrap gap-1.5">
              {SOMALI_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setText(preset.text);
                    setDialogueMode(preset.dialogue);
                    setVoice(preset.voice);
                  }}
                  className="px-2.5 py-1 rounded-md bg-[#262629] hover:bg-[#252A34] border border-[#34343B] text-[11px] text-[#E5E7EB] transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="voice-style" className="block text-xs font-medium text-[#D1D5DB]">
            Delivery Style
          </label>
          <select
            id="voice-style"
            value={style}
            onChange={(e) => setStyle(e.target.value)}
            className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-3 py-2 text-xs text-white"
          >
            {STYLES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
          <input
            type="checkbox"
            checked={dialogueMode}
            onChange={(e) => setDialogueMode(e.target.checked)}
            className="accent-[#22C9CE]"
          />
          Multi-speaker dialogue mode (use &ldquo;Name: line&rdquo; format)
        </label>

        {dialogueMode && (
          <div className="space-y-1.5">
            <label htmlFor="second-voice" className="block text-xs text-[#9CA3AF]">
              Second Speaker Voice
            </label>
            <select
              id="second-voice"
              value={secondVoice}
              onChange={(e) => setSecondVoice(e.target.value)}
              className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-3 py-2 text-xs text-white"
            >
              {activeVoices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} ({v.gender}) — {v.desc}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="tts-text" className="block text-xs font-medium text-[#D1D5DB]">
              Narration Text
            </label>
            <button
              type="button"
              disabled={translating}
              onClick={handleTranslateText}
              className="flex items-center gap-1 text-[11px] font-medium text-[#00D4DA] hover:text-[#67E8F9] disabled:opacity-50"
            >
              {translating ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Languages className="w-3 h-3" />
              )}
              Translate to Somali
            </button>
          </div>
          <textarea
            id="tts-text"
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              language === 'so'
                ? 'Qor qoraalka Af-Soomaaliga ah halkan…'
                : 'Enter narration script here…'
            }
            className="w-full bg-[#262629] border border-[#34343B] rounded-lg px-3 py-2.5 text-sm text-white placeholder-[#6B7280] leading-relaxed resize-y"
          />
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-xs">
            <label htmlFor="vo-sync-offset" className="text-[#9CA3AF]">
              Timeline Sync Start Position
            </label>
            <span className="font-mono tabular-nums text-white">{syncOffset.toFixed(1)}s</span>
          </div>
          <input
            id="vo-sync-offset"
            type="range"
            min={0}
            max={25}
            step={0.5}
            value={syncOffset}
            onChange={(e) => setSyncOffset(Number(e.target.value))}
            className="studio-slider w-full"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#22C9CE] hover:bg-[#38DCE1] disabled:opacity-50 text-[#0A0A0C] text-sm font-semibold transition-colors"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4" />}
          {loading
            ? `Generating ${selectedProfile.label}…`
            : `Generate ${language === 'so' ? 'Somali' : 'English'} Voice (${selectedProfile.label})`}
        </button>
      </form>

      {/* Generated Takes */}
      <section
        aria-label="Generated voice takes"
        className="bg-[#1C1C1E] border border-[#262A32] rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between border-b border-[#262A32] pb-3">
          <h3 className="text-sm font-semibold text-white">Generated Voice Takes ({takes.length})</h3>
        </div>

        {takes.length === 0 ? (
          <div className="py-16 text-center text-[#9CA3AF] space-y-2">
            <AudioLines className="w-10 h-10 mx-auto opacity-40" />
            <p className="text-sm font-medium text-white">No voice takes generated yet</p>
            <p className="text-xs max-w-sm mx-auto">
              Select a Somali voice profile like Warsame, Hodan, or Aamina on the left, pick a sample or paste your script, and click Generate.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {takes.map((take) => (
              <div
                key={take.id}
                className="p-4 rounded-xl bg-[#141416] border border-[#262A32] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-white">
                    {take.voiceLabel} · {take.language === 'so' ? 'Somali' : 'English'} ·{' '}
                    {take.durationSec.toFixed(1)}s
                  </span>
                  <span className="font-mono text-[#6B7280]">{take.createdAt}</span>
                </div>
                {take.dialect && (
                  <p className="text-[11px] text-[#9CA3AF]">{take.dialect}</p>
                )}
                <p className="text-xs text-[#D1D5DB] leading-relaxed line-clamp-3">{take.text}</p>
                <audio controls src={take.audioUrl} className="w-full h-9" />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleSyncToTimeline(take)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#22C9CE] hover:bg-[#38DCE1] text-[#0A0A0C] text-xs font-semibold"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    Add to Timeline ({syncOffset.toFixed(1)}s)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerBlobDownload(
                        take.blob,
                        `ZAKI_${take.voiceLabel}_${take.language}.wav`,
                      )
                    }
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] text-xs text-white"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download WAV
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
