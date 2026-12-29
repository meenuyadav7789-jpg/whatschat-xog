import QRCode from 'qrcode';
import jsQR from 'jsqr';

export const RAW_CHUNK_BYTES = 330 * 1024; // ~440k base64 chars (< 500k Firestore rule bound)
export const MAX_CHUNKED_BYTES = 20 * 1024 * 1024; // 63 chunks max (~20.8 MB), well within 65 rule limit
export const ACCEPTED_DOCUMENT_EXTENSIONS =
  '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.zip,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain,application/zip';

export function formatTime(ms: number): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatChatDate(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return formatTime(ms);
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatDayDivider(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'TODAY';
  if (d.toDateString() === yest.toDateString()) return 'YESTERDAY';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatLastSeen(lastSeenAt?: number, isOnline?: boolean): string {
  if (isOnline) return 'online';
  if (!lastSeenAt) return 'offline';
  const d = new Date(lastSeenAt);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return `last seen today at ${formatTime(lastSeenAt)}`;
  }
  return `last seen ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${formatTime(lastSeenAt)}`;
}

export function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return '0:00';
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts[0]) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function isSafeDisplaySrc(src?: string): boolean {
  if (!src) return false;
  return (
    src.startsWith('https://') ||
    src.startsWith('http://') ||
    /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src)
  );
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function computeSha256Hex(raw: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeWebPhoneHash(rawPhone: string): Promise<string> {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length < 7) return '';
  const norm10 = digits.length > 10 ? digits.slice(-10) : digits;
  return computeSha256Hex(`xog_v1_${norm10}`);
}

export async function compressImageFileToDataUrl(
  file: Blob,
  maxDim: number,
  maxDataUrlLen: number
): Promise<string> {
  const objUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file'));
      el.src = objUrl;
    });

    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable');
    ctx.drawImage(img, 0, 0, w, h);

    for (const quality of [0.84, 0.72, 0.58, 0.44, 0.3]) {
      const url = canvas.toDataURL('image/jpeg', quality);
      if (url.length <= maxDataUrlLen) return url;
    }
    throw new Error('Image too large after compression');
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export async function extractVideoMetadata(file: Blob): Promise<{
  thumbDataUrl: string;
  durationMs: number;
}> {
  const objUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = objUrl;

    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('Unsupported video format'));
    });

    const durationMs =
      Number.isFinite(video.duration) && video.duration > 0
        ? Math.min(3600000, Math.round(video.duration * 1000))
        : 0;

    if (video.duration > 0.25) {
      video.currentTime = Math.min(0.4, video.duration / 2);
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        video.onseeked = done;
        window.setTimeout(done, 450);
      });
    }

    const vw = video.videoWidth || 480;
    const vh = video.videoHeight || 270;
    const scale = Math.min(1, 480 / Math.max(vw, vh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vw * scale));
    canvas.height = Math.max(1, Math.round(vh * scale));
    const ctx = canvas.getContext('2d');
    let thumbDataUrl = '';
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      thumbDataUrl = canvas.toDataURL('image/jpeg', 0.68);
      if (thumbDataUrl.length > 220000) {
        thumbDataUrl = canvas.toDataURL('image/jpeg', 0.45);
      }
    }
    return { thumbDataUrl, durationMs };
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export async function getCurrentGpsCoordinates(): Promise<{ lat: number; lng: number }> {
  if (!('geolocation' in navigator)) {
    throw new Error('Geolocation is not supported in this browser.');
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        }),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Location permission denied. Allow location access in browser settings.'));
        } else {
          reject(new Error(err.message || 'Unable to acquire GPS location'));
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  });
}

export interface AudioRecordingHandle {
  stop: () => Promise<{
    blob: Blob;
    mimeType: string;
    durationMs: number;
    peaks: number[];
  }>;
  cancel: () => void;
  getLevel: () => number;
}

export async function startAudioRecording(): Promise<AudioRecordingHandle> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone capture is not supported here.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  const selectedType =
    preferredTypes.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || '';

  const recorder = selectedType
    ? new MediaRecorder(stream, { mimeType: selectedType, audioBitsPerSecond: 32000 })
    : new MediaRecorder(stream, { audioBitsPerSecond: 32000 });

  const chunks: Blob[] = [];
  const peaks: number[] = [];
  const startedAt = Date.now();

  let audioCtx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let levelData: Uint8Array<ArrayBuffer> | null = null;
  let samplerId = 0;

  try {
    audioCtx = new AudioContext();
    const src = audioCtx.createMediaStreamSource(stream);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 128;
    src.connect(analyser);
    levelData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    samplerId = window.setInterval(() => {
      const lv = readLevel();
      if (peaks.length < 40) peaks.push(lv);
      else peaks[Math.floor(Math.random() * peaks.length)] = Math.max(lv, peaks[0]);
    }, 140);
  } catch {
    // Fallback if AudioContext blocked
  }

  function readLevel(): number {
    if (!analyser || !levelData) return 0.35;
    analyser.getByteFrequencyData(levelData);
    let sum = 0;
    for (let i = 0; i < levelData.length; i++) sum += levelData[i];
    return Math.min(1, Math.max(0.12, sum / (levelData.length * 140)));
  }

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };
  recorder.start(200);

  const cleanup = () => {
    if (samplerId) window.clearInterval(samplerId);
    stream.getTracks().forEach((t) => t.stop());
    audioCtx?.close().catch(() => {});
  };

  return {
    getLevel: readLevel,
    cancel: () => {
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // ignore
      }
      cleanup();
    },
    stop: () =>
      new Promise((resolve, reject) => {
        recorder.onstop = () => {
          cleanup();
          const rawMime = recorder.mimeType || selectedType || 'audio/webm';
          const cleanMime = rawMime.split(';')[0].trim();
          const blob = new Blob(chunks, { type: cleanMime });
          if (blob.size < 120) {
            reject(new Error('Recording too short'));
            return;
          }
          resolve({
            blob,
            mimeType: cleanMime,
            durationMs: Math.max(500, Date.now() - startedAt),
            peaks: peaks.length ? peaks : [0.25, 0.5, 0.8, 0.4, 0.7, 0.35],
          });
        };
        recorder.onerror = () => {
          cleanup();
          reject(new Error('Audio recorder error'));
        };
        try {
          recorder.stop();
        } catch (err) {
          cleanup();
          reject(err);
        }
      }),
  };
}

export async function generateQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    width: 280,
    margin: 2,
    color: { dark: '#000000', light: '#ffffff' },
  });
}

export function decodeQrFromCanvas(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(imgData.data, canvas.width, canvas.height);
  return code?.data || null;
}

export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  const objUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid QR image'));
      el.src = objUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return decodeQrFromCanvas(canvas);
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}
