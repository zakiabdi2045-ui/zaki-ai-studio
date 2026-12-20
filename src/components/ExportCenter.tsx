import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Music,
  Subtitles,
} from 'lucide-react';
import { ExportHistoryItem, StudioProject } from '../types/studio';
import {
  exportToSrt,
  exportToVtt,
  formatFileSize,
  getTimelineDuration,
} from '../utils/studioLogic';
import {
  exportProjectVideo,
  exportScriptAsPdf,
  exportScriptAsTxt,
  renderProjectAudioWav,
  triggerBlobDownload,
} from '../utils/exportHelpers';

interface ExportCenterProps {
  project: StudioProject;
  history: ExportHistoryItem[];
  onRecordExport: (
    filename: string,
    kind: ExportHistoryItem['kind'],
    spec: string,
    sizeBytes: number,
    downloadUrl?: string,
  ) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export const ExportCenter: React.FC<ExportCenterProps> = ({
  project,
  history,
  onRecordExport,
  onNotify,
}) => {
  const [videoFormat, setVideoFormat] = useState<'mp4' | 'mov' | 'webm'>('mp4');
  const [resolution, setResolution] = useState<'720p' | '1080p' | '4k'>('1080p');
  const [fps, setFps] = useState<30 | 60>(project.fps);
  const [burnSubtitles, setBurnSubtitles] = useState(true);
  const [audioFormat, setAudioFormat] = useState<'wav' | 'mp3'>('mp3');

  const [videoProgress, setVideoProgress] = useState<number | null>(null);
  const [videoStage, setVideoStage] = useState('Rendering video…');
  const [videoError, setVideoError] = useState<string | null>(null);
  const [audioProgress, setAudioProgress] = useState<number | null>(null);

  const totalDur = getTimelineDuration(project.videoClips, project.audioClips);
  const safeBase = project.name.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'zaki_project';

  const handleExportVideo = async () => {
    if (project.videoClips.length === 0) {
      onNotify('Add at least one clip to the video timeline before exporting.', 'info');
      return;
    }
    setVideoError(null);
    setVideoProgress(2);
    setVideoStage('Preparing timeline…');
    try {
      const { blob, filename, spec } = await exportProjectVideo(
        project,
        videoFormat,
        resolution,
        fps,
        burnSubtitles,
        (stage, pct) => {
          setVideoStage(stage);
          setVideoProgress(pct);
        },
      );
      const url = URL.createObjectURL(blob);
      triggerBlobDownload(blob, filename);
      onRecordExport(filename, 'video', spec, blob.size, url);
      onNotify(`Exported ${filename} (${formatFileSize(blob.size)}).`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Video export failed.';
      setVideoError(msg);
      onNotify(msg, 'error');
    } finally {
      setTimeout(() => setVideoProgress(null), 900);
    }
  };

  const handleExportAudio = async () => {
    setAudioProgress(5);
    try {
      const wavBlob = await renderProjectAudioWav(
        project.audioTracks,
        project.audioClips,
        totalDur,
        (pct) => setAudioProgress(pct),
      );

      let outBlob = wavBlob;
      let filename = `${safeBase}_mix.wav`;
      let spec = 'WAV · 24 kHz Stereo PCM';

      if (audioFormat === 'mp3') {
        const fd = new FormData();
        fd.append('audio', wavBlob, 'mix.wav');
        const res = await fetch('/api/export/mp3', { method: 'POST', body: fd });
        if (!res.ok) {
          const data = await res.json().catch(() => ({ error: 'MP3 encoding failed.' }));
          throw new Error(data.error || 'MP3 encoding failed.');
        }
        outBlob = await res.blob();
        filename = `${safeBase}_mix.mp3`;
        spec = 'MP3 · 192 kbps Stereo';
      }

      const url = URL.createObjectURL(outBlob);
      triggerBlobDownload(outBlob, filename);
      onRecordExport(filename, 'audio', spec, outBlob.size, url);
      onNotify(`Audio exported (${formatFileSize(outBlob.size)}).`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Audio export failed.', 'error');
    } finally {
      setTimeout(() => setAudioProgress(null), 900);
    }
  };

  const handleExportSub = (fmt: 'srt' | 'vtt') => {
    if (project.subtitles.length === 0) {
      onNotify('No subtitle cues available to export.', 'info');
      return;
    }
    const content = fmt === 'srt' ? exportToSrt(project.subtitles) : exportToVtt(project.subtitles);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const filename = `${safeBase}.${fmt}`;
    triggerBlobDownload(blob, filename);
    onRecordExport(filename, 'subtitles', `${fmt.toUpperCase()} Captions`, blob.size);
    onNotify(`Downloaded ${filename}.`, 'success');
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Video Master Export */}
        <section className="bg-[#1C1C1E] border border-[#262A32] rounded-xl p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">Video Master Export</h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  Renders your graded timeline, titles, transitions, stabilization, and audio mix.
                </p>
              </div>
              <Film className="w-5 h-5 text-[#22C9CE] shrink-0" />
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'mp4', label: 'MP4 (H.264)' },
                  { id: 'mov', label: 'MOV (QuickTime)' },
                  { id: 'webm', label: 'WebM (VP9)' },
                ] as const
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setVideoFormat(fmt.id)}
                  className={`py-2 rounded-lg border text-xs font-mono font-medium transition-colors ${
                    videoFormat === fmt.id
                      ? 'bg-[#22C9CE]/15 border-[#22C9CE] text-[#67E8F9]'
                      : 'bg-[#141416] border-[#262A32] text-[#D1D5DB] hover:border-[#3F4656]'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(['720p', '1080p', '4k'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setResolution(r)}
                  className={`py-2 rounded-lg border text-xs font-mono font-medium uppercase transition-colors ${
                    resolution === r
                      ? 'bg-[#2C2C32] border-[#22C9CE] text-white'
                      : 'bg-[#141416] border-[#262A32] text-[#9CA3AF]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {([30, 60] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFps(f)}
                  className={`py-2 rounded-lg border text-xs font-mono font-medium transition-colors ${
                    fps === f
                      ? 'bg-[#2C2C32] border-[#22C9CE] text-white'
                      : 'bg-[#141416] border-[#262A32] text-[#9CA3AF]'
                  }`}
                >
                  {f} FPS
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={burnSubtitles}
                onChange={(e) => setBurnSubtitles(e.target.checked)}
                className="accent-[#22C9CE]"
              />
              Burn active subtitle track into video frames
            </label>

            {videoError && (
              <p className="p-2.5 rounded-lg bg-red-950/50 border border-red-800/70 text-xs text-red-200">
                {videoError}
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            {videoProgress !== null && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono tabular-nums text-[#D1D5DB]">
                  <span>{videoStage}</span>
                  <span>{videoProgress}%</span>
                </div>
                <div className="h-2 rounded-full bg-[#0A0A0C] overflow-hidden">
                  <div
                    className="h-full bg-[#22C9CE] transition-all duration-150"
                    style={{ width: `${videoProgress}%` }}
                  />
                </div>
              </div>
            )}
            <button
              type="button"
              disabled={videoProgress !== null}
              onClick={handleExportVideo}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#22C9CE] hover:bg-[#38DCE1] disabled:opacity-60 text-[#0A0A0C] text-sm font-semibold transition-colors"
            >
              {videoProgress !== null ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {videoProgress !== null
                ? videoStage
                : `Export ${videoFormat.toUpperCase()} (${resolution.toUpperCase()} · ${fps} FPS)`}
            </button>
          </div>
        </section>

        {/* Audio Mixdown Export */}
        <section className="bg-[#1C1C1E] border border-[#262A32] rounded-xl p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">Audio Mixdown Export</h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  Bounces all unmuted tracks with volume levels, panning, fades, and noise reduction.
                </p>
              </div>
              <Music className="w-5 h-5 text-emerald-400 shrink-0" />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'wav', label: 'WAV (Lossless PCM)' },
                  { id: 'mp3', label: 'MP3 (Compressed)' },
                ] as const
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setAudioFormat(fmt.id)}
                  className={`py-2.5 px-3 rounded-lg border text-xs font-medium transition-colors ${
                    audioFormat === fmt.id
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-200'
                      : 'bg-[#141416] border-[#262A32] text-[#D1D5DB] hover:border-[#3F4656]'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>

            <div className="p-3 rounded-lg bg-[#141416] border border-[#262A32] text-xs text-[#9CA3AF] font-mono tabular-nums space-y-1">
              <p>Tracks active: {project.audioTracks.filter((t) => !t.muted).length} / {project.audioTracks.length}</p>
              <p>Estimated duration: {totalDur.toFixed(1)}s</p>
            </div>
          </div>

          <div className="space-y-2.5">
            {audioProgress !== null && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono tabular-nums text-[#D1D5DB]">
                  <span>Mixing audio stems…</span>
                  <span>{audioProgress}%</span>
                </div>
                <div className="h-2 rounded-full bg-[#0A0A0C] overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-150"
                    style={{ width: `${audioProgress}%` }}
                  />
                </div>
              </div>
            )}
            <button
              type="button"
              disabled={audioProgress !== null}
              onClick={handleExportAudio}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] disabled:opacity-60 border border-[#34343B] text-white text-sm font-semibold transition-colors"
            >
              {audioProgress !== null ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {audioProgress !== null ? 'Rendering Audio…' : `Export Audio (${audioFormat.toUpperCase()})`}
            </button>
          </div>
        </section>
      </div>

      {/* Quick Script & Subtitle Package */}
      <section className="bg-[#1C1C1E] border border-[#262A32] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Subtitles className="w-5 h-5 text-[#9CA3AF]" />
          <div>
            <h3 className="text-sm font-semibold text-white">Scripts & Subtitles Package</h3>
            <p className="text-xs text-[#9CA3AF]">
              Download sidecar caption files and production scripts separately.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExportSub('srt')}
            className="px-3 py-1.5 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] text-xs text-white"
          >
            Download SRT
          </button>
          <button
            type="button"
            onClick={() => handleExportSub('vtt')}
            className="px-3 py-1.5 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] text-xs text-white"
          >
            Download VTT
          </button>
          {project.script && (
            <>
              <button
                type="button"
                onClick={() => {
                  const res = exportScriptAsTxt(project.script!);
                  onRecordExport(res.filename, 'script', 'Plain Text (.txt)', res.sizeBytes);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] text-xs text-white"
              >
                Script TXT
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = exportScriptAsPdf(project.script!);
                  onRecordExport(res.filename, 'script', 'Screenplay PDF', res.sizeBytes);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] text-xs text-[#00D4DA]"
              >
                Script PDF
              </button>
            </>
          )}
        </div>
      </section>

      {/* Export History */}
      <section className="bg-[#1C1C1E] border border-[#262A32] rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-[#262A32]">
          <h3 className="text-xs font-semibold text-[#D1D5DB]">Completed Downloads ({history.length})</h3>
        </div>
        {history.length === 0 ? (
          <p className="p-8 text-center text-xs text-[#6B7280]">
            Your exported videos, audio mixdowns, scripts, and subtitles will appear here.
          </p>
        ) : (
          <div className="divide-y divide-[#262A32]">
            {history.map((item) => (
              <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{item.filename}</p>
                    <p className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                      {item.spec} · {formatFileSize(item.sizeBytes)} · {item.createdAt}
                    </p>
                  </div>
                </div>
                {item.downloadUrl && (
                  <a
                    href={item.downloadUrl}
                    download={item.filename}
                    className="px-3 py-1.5 rounded-lg bg-[#2C2C32] hover:bg-[#2A303C] text-xs text-white whitespace-nowrap shrink-0"
                  >
                    Download Again
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
