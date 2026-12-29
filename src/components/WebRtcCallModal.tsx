import { useEffect, useRef, useState } from 'react';
import { addDoc, arrayUnion, collection, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
import { db } from '../firebase';
import type { CallRecord } from '../types';
import { initialsOf } from '../utils/media';

interface WebRtcCallModalProps {
  incomingCall?: CallRecord | null;
  outgoingTarget?: { peerUid: string; peerName: string; callType: 'audio' | 'video' } | null;
  currentUid: string;
  currentName: string;
  onEnd: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
};

export function WebRtcCallModal({
  incomingCall,
  outgoingTarget,
  currentUid,
  currentName,
  onEnd,
}: WebRtcCallModalProps) {
  const isCaller = Boolean(outgoingTarget);
  const callType = outgoingTarget?.callType || incomingCall?.callType || 'audio';
  const peerName = outgoingTarget?.peerName || incomingCall?.callerName || 'Contact';

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const activeCallIdRef = useRef<string | null>(incomingCall?.id || null);
  const addedIceRef = useRef<Set<string>>(new Set());
  const sentCandCountRef = useRef(0);
  const answeredRef = useRef(false);

  const [callId, setCallId] = useState<string | null>(incomingCall?.id || null);
  const [callState, setCallState] = useState<CallRecord['status']>(incomingCall?.status || 'ringing');
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(callType !== 'video');
  const [elapsed, setElapsed] = useState(0);
  const [rtcError, setRtcError] = useState<string | null>(null);

  useEffect(() => {
    if (callState !== 'answered') return;
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(id);
  }, [callState]);

  useEffect(() => {
    let active = true;
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    pc.ontrack = (ev) => {
      const [stream] = ev.streams;
      if (remoteVideoRef.current && stream) {
        remoteVideoRef.current.srcObject = stream;
      }
    };

    pc.onicecandidate = async (ev) => {
      if (!ev.candidate || !activeCallIdRef.current) return;
      if (sentCandCountRef.current >= 50) return;
      const candStr = JSON.stringify(ev.candidate.toJSON());
      if (candStr.length > 2048) return;
      sentCandCountRef.current += 1;
      try {
        await updateDoc(doc(db, 'calls', activeCallIdRef.current), {
          [isCaller ? 'callerCandidates' : 'calleeCandidates']: arrayUnion(candStr),
        });
      } catch {
        // Ignore late or capped candidate
      }
    };

    async function initMediaAndStart() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: callType === 'video' ? { facingMode: 'user' } : false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        if (outgoingTarget) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          const created = await addDoc(collection(db, 'calls'), {
            callerId: currentUid,
            callerName: currentName.slice(0, 80) || 'WhatsChat User',
            calleeId: outgoingTarget.peerUid,
            calleeName: outgoingTarget.peerName.slice(0, 80) || 'Contact',
            participantIds: Array.from(new Set([currentUid, outgoingTarget.peerUid])),
            callType: outgoingTarget.callType,
            status: 'ringing',
            offerSdp: (offer.sdp || '').slice(0, 30000),
            answerSdp: '',
            callerCandidates: [],
            calleeCandidates: [],
            durationSeconds: 0,
            createdAt: Date.now(),
          });
          activeCallIdRef.current = created.id;
          if (active) setCallId(created.id);
        }
      } catch (err) {
        if (active) {
          setRtcError(err instanceof Error ? err.message : 'Microphone/Camera permission needed');
        }
      }
    }

    initMediaAndStart();

    return () => {
      active = false;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      pc.close();
    };
  }, []);

  useEffect(() => {
    if (!callId) return;
    const unsub = onSnapshot(doc(db, 'calls', callId), async (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as CallRecord;
      setCallState(data.status);

      if (data.status === 'ended' || data.status === 'declined' || data.status === 'missed') {
        localStreamRef.current?.getTracks().forEach((t) => t.stop());
        onEnd();
        return;
      }

      const pc = pcRef.current;
      if (!pc) return;

      if (isCaller && data.answerSdp && !pc.currentRemoteDescription) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: data.answerSdp }));
        } catch {
          // ignore
        }
      }

      const remoteCands = isCaller ? data.calleeCandidates || [] : data.callerCandidates || [];
      for (const rawCand of remoteCands) {
        if (addedIceRef.current.has(rawCand)) continue;
        addedIceRef.current.add(rawCand);
        try {
          await pc.addIceCandidate(new RTCIceCandidate(JSON.parse(rawCand)));
        } catch {
          // ignore invalid ICE
        }
      }
    });
    return () => unsub();
  }, [callId, isCaller]);

  async function acceptIncoming() {
    const pc = pcRef.current;
    const targetId = activeCallIdRef.current;
    if (!pc || !targetId) return;
    try {
      answeredRef.current = true;
      if (incomingCall?.offerSdp) {
        await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: incomingCall.offerSdp }));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await updateDoc(doc(db, 'calls', targetId), {
          status: 'answered',
          answerSdp: (answer.sdp || '').slice(0, 30000),
        });
      } else {
        await updateDoc(doc(db, 'calls', targetId), { status: 'answered' });
      }
    } catch (err) {
      setRtcError(err instanceof Error ? err.message : 'Failed to answer call');
    }
  }

  async function hangUp(declined = false) {
    const targetId = activeCallIdRef.current;
    if (targetId) {
      await updateDoc(doc(db, 'calls', targetId), {
        status: declined ? 'declined' : elapsed > 0 ? 'ended' : 'missed',
        durationSeconds: elapsed,
        endedAt: Date.now(),
      }).catch(() => {});
    }
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    onEnd();
  }

  function toggleMic() {
    const next = !micMuted;
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMicMuted(next);
  }

  function toggleCam() {
    const next = !camOff;
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCamOff(next);
  }

  return (
    <div className="wa-modal-backdrop" style={{ background: 'rgba(0,0,0,0.92)' }}>
      <div
        style={{
          width: '100%',
          maxWidth: 420,
          height: '82dvh',
          background: 'linear-gradient(180deg, #18181b 0%, #000000 78%)',
          border: '1px solid #27272a',
          borderRadius: 24,
          padding: 20,
          color: '#ffffff',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {callType === 'video' ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              opacity: callState === 'answered' ? 1 : 0.2,
            }}
          />
        ) : (
          <audio ref={remoteVideoRef as unknown as React.RefObject<HTMLAudioElement>} autoPlay />
        )}

        <div style={{ position: 'relative', zIndex: 2, textAlign: 'center' }}>
          <div style={{ fontSize: 12.5, opacity: 0.8 }}>
            {callType === 'video' ? 'XOG WebRTC Video Call' : 'XOG WebRTC Voice Call'}
          </div>
          <h2 style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{peerName}</h2>
          <div style={{ fontSize: 13.5, opacity: 0.85, marginTop: 4 }}>
            {callState === 'answered'
              ? `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`
              : isCaller
                ? 'Ringing (WebRTC)...'
                : 'Incoming Call...'}
          </div>
          {rtcError && <div style={{ marginTop: 8, fontSize: 12, color: '#fca5a5' }}>{rtcError}</div>}
        </div>

        <div style={{ position: 'relative', zIndex: 2, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
          {callType === 'video' ? (
            <video
              ref={localVideoRef}
              muted
              autoPlay
              playsInline
              style={{
                width: 112,
                height: 150,
                borderRadius: 14,
                objectFit: 'cover',
                border: '1px solid #3f3f46',
                background: '#09090b',
              }}
            />
          ) : (
            <div
              className="wa-avatar lg"
              style={{
                width: 96,
                height: 96,
                fontSize: 34,
                background: '#18181b',
                color: '#ffffff',
                borderColor: '#3f3f46',
              }}
            >
              {initialsOf(peerName)}
            </div>
          )}
        </div>

        <div style={{ position: 'relative', zIndex: 2, display: 'flex', justifyContent: 'center', gap: 16 }}>
          {!isCaller && callState === 'ringing' ? (
            <>
              <button
                onClick={() => hangUp(true)}
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: '50%',
                  border: 'none',
                  background: '#ef4444',
                  color: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                title="Decline"
              >
                <PhoneOff size={24} />
              </button>
              <button
                onClick={acceptIncoming}
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: '50%',
                  border: 'none',
                  background: '#22c55e',
                  color: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                title="Answer"
              >
                <Phone size={24} />
              </button>
            </>
          ) : (
            <>
              <button
                className="wa-icon-btn"
                style={{ width: 52, height: 52, background: '#27272a', color: '#fff' }}
                onClick={toggleMic}
                title={micMuted ? 'Unmute Mic' : 'Mute Mic'}
              >
                {micMuted ? <MicOff size={21} /> : <Mic size={21} />}
              </button>
              {callType === 'video' && (
                <button
                  className="wa-icon-btn"
                  style={{ width: 52, height: 52, background: '#27272a', color: '#fff' }}
                  onClick={toggleCam}
                  title={camOff ? 'Camera On' : 'Camera Off'}
                >
                  {camOff ? <VideoOff size={21} /> : <Video size={21} />}
                </button>
              )}
              <button
                onClick={() => hangUp(false)}
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: '50%',
                  border: 'none',
                  background: '#ef4444',
                  color: '#fff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                title="Hang Up"
              >
                <PhoneOff size={24} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
