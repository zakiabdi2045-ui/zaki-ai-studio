import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  Pause,
  Play,
  Plus,
  Scissors,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AudioClip, AudioTrack, AudioTrackKind, StudioProject } from '../types/studio';
import {
  formatShortTime,
  generateWaveformPeaks,
  splitAudioClipAt,
  uid,
} from '../utils/studioLogic';
import { saveMediaBlob } from '../utils/storage';

interface AudioStudioProps {
  project: StudioProject;
  playhead: number;
  isPlaying: boolean;
  onPlayheadChange: (t: number) => void;
  onTogglePlay: () => void;
  onUpdateProject: (updater: (prev: StudioProject) => StudioProject) => void;
  onUploadMedia: (files: FileList) => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
  onOpenVoiceStudio: () => void;
}

const KIND_LABELS: Record<AudioTrackKind, string> = {
  voiceover: 'Voice-Over',
  dialogue: 'Dialogue',
  music: 'Music',
  sfx: 'SFX / Ambience',
};

export const AudioStudio: React.FC<AudioStudioProps> = ({
  project,
  playhead,
  isPlaying,
  onPlayheadChange,
  onTogglePlay,
  onUpdateProject,
  onUploadMedia,
  onNotify,
  onOpenVoiceStudio,
}) => {
  const [selectedClipId, setSelectedClipId] = useState<string | null>(
    project.audioClips[0]?.id ?? null,
  );
  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [micLevel, setMicLevel] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const [previewClipId, setPreviewClipId] = useState<string | null>(null);

  const selectedClip =
    project.audioClips.find((c) => c.id === selectedClipId) ?? project.audioClips[0] ?? null;

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    audioCtxRef.current?.close().catch(() => {});
    setIsRecording(false);
    setMicLevel(0);
  };

  const startRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        onNotify('Microphone recording is not supported in this browser.', 'error');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const updateMeter = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setMicLevel(Math.min(100, Math.round((avg / 140) * 100)));
        rafRef.current = requestAnimationFrame(updateMeter);
      };
      updateMeter();

      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      const startTime = Date.now();
      const targetStart = Number(playhead.toFixed(2));

      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const dur = Math.max(1, Number(((Date.now() - startTime) / 1000).toFixed(2)));
        const blobKey = uid('vo_blob');
        await saveMediaBlob(blobKey, blob);
        const url = URL.createObjectURL(blob);
        const voTrack =
          project.audioTracks.find((t) => t.kind === 'voiceover') || project.audioTracks[0];
        const newClip: AudioClip = {
          id: uid('aclip'),
          trackId: voTrack.id,
          name: `Voice-Over ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          src: url,
          blobKey,
          start: targetStart,
          duration: dur,
          trimStart: 0,
          sourceDuration: dur,
          volume: 1.0,
          fadeIn: 0.15,
          fadeOut: 0.25,
          peaks: generateWaveformPeaks(Math.random() * 10, 40),
        };
        onUpdateProject((prev) => ({
          ...prev,
          audioClips: [...prev.audioClips, newClip],
          mediaLibrary: [
            {
              id: uid('asset'),
              name: `${newClip.name}.webm`,
              type: 'audio',
              sizeBytes: blob.size,
              duration: dur,
              mimeType: blob.type,
              src: url,
              blobKey,
              createdAt: new Date().toISOString(),
            },
            ...prev.mediaLibrary,
          ],
        }));
        setSelectedClipId(newClip.id);
        onNotify(`Saved ${dur.toFixed(1)}s voice-over recording to timeline.`, 'success');
      };

      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecordElapsed(0);
      setIsRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        setRecordElapsed((prev) => Number((prev + 0.2).toFixed(1)));
      }, 200);
    } catch {
      onNotify('Microphone permission denied or unavailable.', 'error');
    }
  };

  const updateTrack = (trackId: string, patch: Partial<AudioTrack>) => {
    onUpdateProject((prev) => ({
      ...prev,
      audioTracks: prev.audioTracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)),
    }));
  };

  const addTrack = () => {
    const idx = project.audioTracks.length + 1;
    const newTrack: AudioTrack = {
      id: uid('trk'),
      name: `Audio Track ${idx}`,
      kind: 'dialogue',
      volume: 0.9,
      muted: false,
      solo: false,
      noiseReduction: false,
      voiceEnhance: false,
      pan: 0,
    };
    onUpdateProject((prev) => ({ ...prev, audioTracks: [...prev.audioTracks, newTrack] }));
  };

  const updateClip = (clipId: string, patch: Partial<AudioClip>) => {
    onUpdateProject((prev) => ({
      ...prev,
      audioClips: prev.audioClips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
    }));
  };

  const handleSplitAudio = () => {
    if (!selectedClip) return;
    const next = splitAudioClipAt(project.audioClips, selectedClip.id, playhead);
    if (next.length === project.audioClips.length) {
      onNotify('Position the playhead inside the selected audio clip to split it.', 'info');
      return;
    }
    onUpdateProject((prev) => ({ ...prev, audioClips: next }));
    onNotify(`Split audio clip "${selectedClip.name}".`, 'success');
  };

  const handlePreviewClip = (clip: AudioClip) => {
    if (!clip.src) {
      onNotify('This is a sample stem. Upload audio, record voice, or generate AI speech for direct playback.', 'info');
      return;
    }
    if (previewClipId === clip.id && previewAudioRef.current) {
      previewAudioRef.current.pause();
      setPreviewClipId(null);
      return;
    }
    if (previewAudioRef.current) {
      previewAudioRef.current.src = clip.src;
      previewAudioRef.current.volume = Math.min(1, clip.volume);
      previewAudioRef.current.play().catch(() => {});
      setPreviewClipId(clip.id);
    }
  };

  return (
    <div className="space-y-5">
      <audio ref={previewAudioRef} onEnded={() => setPreviewClipId(null)} className="hidden" />
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) onUploadMedia(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Action Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#1C1C1E] border border-[#262A32] rounded-xl p-4">
        <div>
          <h2 className="text-base font-semibold text-white">Multi-Track Audio Studio</h2>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            Record voice-overs, mix music stems, apply noise reduction, and sync audio to video.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] text-xs font-medium text-white whitespace-nowrap"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Pause' : 'Play Sync'}
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] text-xs font-medium text-white whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Add Audio
          </button>

          <button
            type="button"
            onClick={onOpenVoiceStudio}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] text-xs font-medium text-[#00D4DA] whitespace-nowrap"
          >
            Somali Voice
          </button>

          {isRecording ? (
            <button
              type="button"
              onClick={stopRecording}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop ({recordElapsed.toFixed(1)}s)
            </button>
          ) : (
            <button
              type="button"
              onClick={startRecording}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#22C9CE] hover:bg-[#38DCE1] text-xs font-semibold text-[#0A0A0C] whitespace-nowrap"
            >
              <Mic className="w-3.5 h-3.5" />
              Record Voice-Over
            </button>
          )}
        </div>
      </div>

      {/* Live Mic Meter when Recording */}
      {isRecording && (
        <div className="bg-[#262629] border border-red-500/40 rounded-xl p-3 flex items-center gap-4">
          <span className="text-xs font-medium text-red-400 whitespace-nowrap">
            Recording live · {formatShortTime(recordElapsed)}
          </span>
          <div className="flex-1 h-2 bg-[#0A0A0C] rounded-full overflow-hidden">
            <div
              className="h-full bg-red-500 transition-all duration-75"
              style={{ width: `${micLevel}%` }}
            />
          </div>
          <span className="font-mono text-xs tabular-nums text-[#9CA3AF]">{micLevel}%</span>
        </div>
      )}

      {/* Multi-Track Lanes */}
      <div className="bg-[#1C1C1E] border border-[#262A32] rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#262A32]">
          <span className="text-xs font-medium text-[#D1D5DB]">
            Mixer Tracks ({project.audioTracks.length}) · Playhead{' '}
            <span className="font-mono tabular-nums text-white">{formatShortTime(playhead)}</span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSplitAudio}
              className="flex items-center gap-1 px-2.5 py-1 rounded text-xs text-[#D1D5DB] hover:bg-[#2C2C32] hover:text-white"
            >
              <Scissors className="w-3.5 h-3.5" />
              Split at Playhead
            </button>
            <button
              type="button"
              onClick={addTrack}
              className="flex items-center gap-1 px-2.5 py-1 rounded text-xs text-[#00D4DA] hover:bg-[#2C2C32]"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Track
            </button>
          </div>
        </div>

        <div className="divide-y divide-[#262A32]">
          {project.audioTracks.map((track) => {
            const trackClips = project.audioClips.filter((c) => c.trackId === track.id);
            return (
              <div
                key={track.id}
                className="grid grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)]"
              >
                {/* Track Header */}
                <div className="p-3.5 bg-[#101215] border-b lg:border-b-0 lg:border-r border-[#262A32] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{track.name}</p>
                      <p className="text-[11px] text-[#6B7280]">{KIND_LABELS[track.kind]}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Mute ${track.name}`}
                        aria-pressed={track.muted}
                        onClick={() => updateTrack(track.id, { muted: !track.muted })}
                        className={`p-1.5 rounded text-xs ${
                          track.muted
                            ? 'bg-red-500/20 text-red-400'
                            : 'bg-[#262629] text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {track.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        aria-label={`Solo ${track.name}`}
                        aria-pressed={track.solo}
                        onClick={() => updateTrack(track.id, { solo: !track.solo })}
                        className={`px-2 py-1 rounded text-[11px] font-mono ${
                          track.solo
                            ? 'bg-[#22C9CE] text-[#0A0A0C] font-semibold'
                            : 'bg-[#262629] text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        S
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#9CA3AF]">
                      <span>Gain</span>
                      <span className="font-mono tabular-nums">{Math.round(track.volume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.02}
                      value={track.volume}
                      aria-label={`${track.name} volume`}
                      onChange={(e) => updateTrack(track.id, { volume: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateTrack(track.id, { noiseReduction: !track.noiseReduction })
                      }
                      className={`flex-1 py-1 px-2 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                        track.noiseReduction
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-[#262629] border-[#262A32] text-[#9CA3AF]'
                      }`}
                    >
                      Noise Red.
                    </button>
                    <button
                      type="button"
                      onClick={() => updateTrack(track.id, { voiceEnhance: !track.voiceEnhance })}
                      className={`flex-1 py-1 px-2 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                        track.voiceEnhance
                          ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                          : 'bg-[#262629] border-[#262A32] text-[#9CA3AF]'
                      }`}
                    >
                      Enhance
                    </button>
                  </div>
                </div>

                {/* Track Waveform Lane */}
                <div className="p-3 bg-[#0A0A0C] flex flex-wrap gap-2 items-center min-h-[104px]">
                  {trackClips.length === 0 ? (
                    <span className="text-xs text-[#6B7280] px-2">
                      Empty track — upload audio or record voice-over.
                    </span>
                  ) : (
                    trackClips.map((clip) => {
                      const isSel = selectedClip?.id === clip.id;
                      const barColor =
                        track.kind === 'music'
                          ? 'bg-emerald-400/70'
                          : track.kind === 'voiceover'
                            ? 'bg-amber-400/80'
                            : 'bg-sky-400/75';
                      return (
                        <button
                          key={clip.id}
                          type="button"
                          onClick={() => {
                            setSelectedClipId(clip.id);
                            onPlayheadChange(clip.start);
                          }}
                          className={`flex-1 min-w-[180px] max-w-full rounded-lg p-2.5 text-left border transition-colors ${
                            isSel
                              ? 'bg-[#262629] border-[#22C9CE]'
                              : 'bg-[#1C1C1E] border-[#262A32] hover:border-[#3F4656]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="text-xs font-medium text-white truncate">
                              {clip.name}
                            </span>
                            <span className="font-mono text-[10px] tabular-nums text-[#9CA3AF] whitespace-nowrap">
                              {formatShortTime(clip.start)} · {clip.duration.toFixed(1)}s
                            </span>
                          </div>
                          <div className="h-9 flex items-center gap-[2px] overflow-hidden">
                            {clip.peaks.slice(0, 44).map((p, idx) => (
                              <div
                                key={idx}
                                className={`flex-1 rounded-full ${barColor}`}
                                style={{ height: `${Math.max(12, Math.round(p * 100))}%` }}
                              />
                            ))}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Audio Clip Inspector */}
      {selectedClip && (
        <section
          aria-label="Selected audio clip inspector"
          className="bg-[#1C1C1E] border border-[#262A32] rounded-xl p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-white">{selectedClip.name}</h3>
              <p className="text-xs text-[#9CA3AF] font-mono tabular-nums">
                Starts at {selectedClip.start.toFixed(1)}s · Duration {selectedClip.duration.toFixed(1)}s
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handlePreviewClip(selectedClip)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] text-xs text-white"
              >
                {previewClipId === selectedClip.id ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                {previewClipId === selectedClip.id ? 'Stop Preview' : 'Preview Clip'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateProject((prev) => ({
                    ...prev,
                    audioClips: prev.audioClips.filter((c) => c.id !== selectedClip.id),
                  }));
                  setSelectedClipId(null);
                  onNotify('Removed audio clip.', 'info');
                }}
                aria-label="Delete audio clip"
                className="p-1.5 rounded-lg bg-[#2C2C32] hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-400"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              {
                label: 'Sync Offset',
                min: 0,
                max: 30,
                step: 0.1,
                value: selectedClip.start,
                unit: 's',
                onChange: (v: number) => updateClip(selectedClip.id, { start: v }),
              },
              {
                label: 'Trim Duration',
                min: 0.5,
                max: Math.max(20, selectedClip.sourceDuration),
                step: 0.5,
                value: selectedClip.duration,
                unit: 's',
                onChange: (v: number) => updateClip(selectedClip.id, { duration: v }),
              },
              {
                label: 'Clip Volume',
                min: 0,
                max: 1.5,
                step: 0.05,
                value: selectedClip.volume,
                unit: '%',
                display: Math.round(selectedClip.volume * 100),
                onChange: (v: number) => updateClip(selectedClip.id, { volume: v }),
              },
              {
                label: 'Fade In',
                min: 0,
                max: 4,
                step: 0.1,
                value: selectedClip.fadeIn,
                unit: 's',
                onChange: (v: number) => updateClip(selectedClip.id, { fadeIn: v }),
              },
              {
                label: 'Fade Out',
                min: 0,
                max: 4,
                step: 0.1,
                value: selectedClip.fadeOut,
                unit: 's',
                onChange: (v: number) => updateClip(selectedClip.id, { fadeOut: v }),
              },
            ].map((ctrl) => (
              <div key={ctrl.label} className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-[#9CA3AF]">{ctrl.label}</span>
                  <span className="font-mono tabular-nums text-[#E5E7EB]">
                    {'display' in ctrl && ctrl.display !== undefined
                      ? `${ctrl.display}${ctrl.unit}`
                      : `${ctrl.value.toFixed(1)}${ctrl.unit}`}
                  </span>
                </div>
                <input
                  type="range"
                  min={ctrl.min}
                  max={ctrl.max}
                  step={ctrl.step}
                  value={ctrl.value}
                  aria-label={ctrl.label}
                  onChange={(e) => ctrl.onChange(Number(e.target.value))}
                  className="studio-slider w-full"
                />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
