import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Send, Video, X, Zap } from 'lucide-react';

interface CameraModalProps {
  onClose: () => void;
  onCapturePhoto: (blob: Blob, caption: string) => void;
  onCaptureVideo: (blob: Blob, caption: string) => void;
}

export function CameraModal({ onClose, onCapturePhoto, onCaptureVideo }: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [mode, setMode] = useState<'photo' | 'video'>('photo');
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [torchOn, setTorchOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ kind: 'photo' | 'video'; blob: Blob; url: string } | null>(null);
  const [caption, setCaption] = useState('');

  useEffect(() => {
    let active = true;
    async function openCam() {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      setError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: mode === 'video',
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Camera access blocked or unavailable.');
      }
    }
    if (!preview) openCam();
    return () => {
      active = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [facingMode, mode, preview]);

  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torchOn } as MediaTrackConstraintSet] });
      setTorchOn((v) => !v);
    } catch {
      setError('Flash/Torch is not supported by this browser camera.');
    }
  }

  function snapPhoto() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        setPreview({ kind: 'photo', blob, url: URL.createObjectURL(blob) });
      },
      'image/jpeg',
      0.9
    );
  }

  function toggleVideoRecord() {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    if (!streamRef.current) return;
    recordedChunksRef.current = [];
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : 'video/webm';
    const rec = new MediaRecorder(streamRef.current, { mimeType: mime, videoBitsPerSecond: 1_200_000 });
    recorderRef.current = rec;
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
      setPreview({ kind: 'video', blob, url: URL.createObjectURL(blob) });
      setRecSeconds(0);
    };
    rec.start(250);
    setRecSeconds(0);
    setRecording(true);
  }

  function sendCaptured() {
    if (!preview) return;
    if (preview.kind === 'photo') onCapturePhoto(preview.blob, caption);
    else onCaptureVideo(preview.blob, caption);
    URL.revokeObjectURL(preview.url);
    onClose();
  }

  return (
    <div className="wa-modal-backdrop" onClick={onClose}>
      <div className="wa-modal" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3>XOG Camera</h3>
          <div style={{ display: 'flex', gap: 6 }}>
            {!preview && (
              <>
                <button className="wa-icon-btn" title="Flash" onClick={toggleTorch}>
                  <Zap size={18} />
                </button>
                <button
                  className="wa-icon-btn"
                  title="Switch Front/Rear"
                  onClick={() => setFacingMode((f) => (f === 'environment' ? 'user' : 'environment'))}
                >
                  <RefreshCw size={18} />
                </button>
              </>
            )}
            <button className="wa-icon-btn" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
        </div>

        {error && (
          <div className="wa-error-bar" style={{ borderRadius: 10 }}>
            <span>{error}</span>
          </div>
        )}

        {!preview ? (
          <>
            <div
              style={{
                background: '#000',
                borderRadius: 14,
                overflow: 'hidden',
                position: 'relative',
                aspectRatio: '4 / 3',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <video
                ref={videoRef}
                muted
                playsInline
                autoPlay
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
              {recording && (
                <div
                  style={{
                    position: 'absolute',
                    top: 12,
                    left: 12,
                    background: 'rgba(220,38,38,0.9)',
                    color: '#fff',
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  REC 0:{String(recSeconds).padStart(2, '0')}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className={`wa-chip ${mode === 'photo' ? 'active' : ''}`}
                  onClick={() => !recording && setMode('photo')}
                >
                  <Camera size={14} /> Photo
                </button>
                <button
                  className={`wa-chip ${mode === 'video' ? 'active' : ''}`}
                  onClick={() => !recording && setMode('video')}
                >
                  <Video size={14} /> Video
                </button>
              </div>
              <button
                className="wa-btn-primary"
                onClick={mode === 'photo' ? snapPhoto : toggleVideoRecord}
              >
                {mode === 'photo' ? 'Capture Photo' : recording ? 'Stop Recording' : 'Start Video'}
              </button>
            </div>
          </>
        ) : (
          <>
            {preview.kind === 'photo' ? (
              <img
                src={preview.url}
                alt="Preview"
                style={{ maxHeight: '55dvh', width: '100%', objectFit: 'contain', borderRadius: 12, background: '#000' }}
              />
            ) : (
              <video
                src={preview.url}
                controls
                playsInline
                style={{ maxHeight: '55dvh', width: '100%', borderRadius: 12, background: '#000' }}
              />
            )}
            <input
              className="wa-field"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Add a caption before sending..."
              maxLength={400}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                className="wa-btn-secondary"
                onClick={() => {
                  URL.revokeObjectURL(preview.url);
                  setPreview(null);
                }}
              >
                Retake
              </button>
              <button className="wa-btn-primary" onClick={sendCaptured}>
                <Send size={15} /> Send Now
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
