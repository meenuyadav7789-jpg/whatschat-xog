import { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play } from 'lucide-react';
import { formatDuration } from '../utils/media';

interface VoiceBubbleProps {
  src: string;
  durationMs?: number;
  peaks?: number[];
  fileName?: string;
  onDownload?: () => void;
}

const DEFAULT_BARS = [0.3, 0.55, 0.85, 0.45, 0.72, 0.9, 0.4, 0.65, 0.8, 0.5, 0.6, 0.75, 0.35, 0.68, 0.45];

export function VoiceBubble({ src, durationMs, peaks, fileName, onDownload }: VoiceBubbleProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const [progress, setProgress] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);
  const [totalSec, setTotalSec] = useState(durationMs ? durationMs / 1000 : 0);

  const bars = peaks && peaks.length >= 6 ? peaks.slice(0, 18) : DEFAULT_BARS;

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    a.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const onTime = () => {
      setCurrentSec(a.currentTime);
      const dur = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : totalSec;
      if (dur > 0) {
        setTotalSec(dur);
        setProgress(Math.min(1, a.currentTime / dur));
      }
    };
    const onEnd = () => {
      setPlaying(false);
      setProgress(0);
      setCurrentSec(0);
    };
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('ended', onEnd);
    return () => {
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('ended', onEnd);
    };
  }, [totalSec]);

  function togglePlay() {
    const a = audioRef.current;
    if (!a || !src) return;
    if (playing) {
      a.pause();
      setPlaying(false);
    } else {
      a.playbackRate = speed;
      a.play().then(() => setPlaying(true)).catch(() => {});
    }
  }

  function cycleSpeed() {
    setSpeed((prev) => (prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1));
  }

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '6px 4px',
        minWidth: 220,
      }}
    >
      <audio ref={audioRef} src={src || undefined} preload="metadata" />
      <button
        type="button"
        onClick={togglePlay}
        disabled={!src}
        style={{
          width: 34,
          height: 34,
          borderRadius: '50%',
          border: '1px solid currentColor',
          background: 'transparent',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: src ? 'pointer' : 'default',
          flexShrink: 0,
        }}
        title={playing ? 'Pause' : 'Play'}
      >
        {playing ? <Pause size={16} /> : <Play size={16} />}
      </button>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 2.5,
            height: 22,
            cursor: src ? 'pointer' : 'default',
          }}
          onClick={(e) => {
            const a = audioRef.current;
            if (!a || !Number.isFinite(a.duration) || a.duration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            a.currentTime = pct * a.duration;
            setProgress(pct);
          }}
        >
          {bars.map((v, i) => {
            const active = i / bars.length <= progress;
            return (
              <div
                key={i}
                style={{
                  flex: 1,
                  height: `${Math.max(24, Math.round(v * 100))}%`,
                  borderRadius: 99,
                  background: 'currentColor',
                  opacity: active ? 1 : 0.32,
                }}
              />
            );
          })}
        </div>
        <div style={{ fontSize: 10.5, opacity: 0.78, display: 'flex', justifyContent: 'space-between' }}>
          <span>{formatDuration((playing ? currentSec : totalSec) * 1000)}</span>
          {fileName && <span>{fileName.slice(0, 16)}</span>}
        </div>
      </div>

      <button
        type="button"
        onClick={cycleSpeed}
        style={{
          border: '1px solid currentColor',
          borderRadius: 99,
          padding: '2px 7px',
          fontSize: 11,
          fontWeight: 700,
          background: 'transparent',
          cursor: 'pointer',
        }}
        title="Playback Speed"
      >
        {speed}x
      </button>

      {onDownload && src && (
        <button
          type="button"
          onClick={onDownload}
          style={{
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            padding: 2,
          }}
          title="Download Audio"
        >
          <Download size={15} />
        </button>
      )}
    </div>
  );
}
