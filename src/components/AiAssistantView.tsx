import { useEffect, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, orderBy, query } from 'firebase/firestore';
import { FileText, Image as ImageIcon, Send, Sparkles, Trash2 } from 'lucide-react';
import { db } from '../firebase';
import type { AiAssistantMessage } from '../types';
import { compressImageFileToDataUrl, formatTime } from '../utils/media';
import { AiStatusResponse, callAiAssist, fetchAiStatus } from '../utils/realtime';

interface AiAssistantViewProps {
  uid: string;
}

export function AiAssistantView({ uid }: AiAssistantViewProps) {
  const [messages, setMessages] = useState<AiAssistantMessage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<AiStatusResponse | null>(null);
  const [selectedModel, setSelectedModel] = useState('gemini-2.5-flash');
  const [attachedImage, setAttachedImage] = useState<{ dataUrl: string; name: string } | null>(null);
  const [attachedDoc, setAttachedDoc] = useState<{ text: string; name: string } | null>(null);

  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetchAiStatus()
      .then((s) => {
        setStatus(s);
        setSelectedModel(s.model);
      })
      .catch(() => {});

    const q = query(collection(db, 'users', uid, 'aiMessages'), orderBy('createdAt', 'asc'));
    const unsub = onSnapshot(q, (snap) => {
      setMessages(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AiAssistantMessage, 'id'>) }))
      );
    });
    return () => unsub();
  }, [uid]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function sendPrompt(overridePrompt?: string) {
    const q = (overridePrompt ?? prompt).trim();
    if (!q && !attachedImage && !attachedDoc) return;
    setBusy(true);
    setError(null);
    try {
      const mode = attachedImage || attachedDoc ? 'analyze' : 'chat';
      const res = await callAiAssist({
        mode,
        prompt: q || 'Analyze this attachment and explain the key points.',
        imageDataUrl: attachedImage?.dataUrl,
        documentText: attachedDoc?.text,
        attachmentName: attachedImage?.name || attachedDoc?.name,
        model: selectedModel,
      });
      setStatus((prev) => (prev ? { ...prev, quota: res.quota } : prev));
      if (mode === 'analyze') {
        const colRef = collection(db, 'users', uid, 'aiMessages');
        const now = Date.now();
        const safeAttach = (attachedImage?.name || attachedDoc?.name || '').slice(0, 120);
        const safeUserText = (q || `Analyze ${safeAttach || 'attachment'}`).slice(0, 12000);
        const safeAnswer = (res.answer || 'No response generated.').slice(0, 12000);
        const safeModel = (res.model || selectedModel).slice(0, 80);
        await addDoc(colRef, {
          ownerId: uid,
          role: 'user',
          text: safeUserText,
          model: safeModel,
          attachmentName: safeAttach,
          createdAt: now,
        });
        await addDoc(colRef, {
          ownerId: uid,
          role: 'assistant',
          text: safeAnswer,
          model: safeModel,
          attachmentName: '',
          createdAt: now + 1,
        });
      }
      if (!overridePrompt) setPrompt('');
      setAttachedImage(null);
      setAttachedDoc(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'XOG AI error');
    } finally {
      setBusy(false);
    }
  }

  async function clearHistory() {
    for (const m of messages) {
      await deleteDoc(doc(db, 'users', uid, 'aiMessages', m.id)).catch(() => {});
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--wa-bg-chat)' }}>
      <header className="wa-chat-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            className="wa-avatar sm"
            style={{ background: 'var(--wa-accent)', color: 'var(--wa-accent-fg)' }}
          >
            <Sparkles size={18} />
          </div>
          <div>
            <div className="wa-chat-name">XOG Gemini AI</div>
            <div style={{ fontSize: 12, color: 'var(--wa-text-secondary)' }}>
              {status
                ? status.configured
                  ? `${selectedModel} · ${status.quota.remaining}/${status.quota.limit} free queries left today`
                  : 'GEMINI_API_KEY not configured on server'
                : 'Connecting to XOG AI...'}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {status?.availableModels && (
            <select
              className="wa-field"
              style={{ width: 'auto', padding: '5px 8px', fontSize: 12 }}
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
            >
              {status.availableModels.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          )}
          {messages.length > 0 && (
            <button className="wa-icon-btn" title="Clear AI History" onClick={clearHistory}>
              <Trash2 size={17} />
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="wa-error-bar">
          <span>{error}</span>
          <button className="wa-mini-btn" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="wa-messages-scroll" style={{ flex: 1 }}>
        {messages.length === 0 && (
          <div
            style={{
              maxWidth: 480,
              margin: '40px auto',
              textAlign: 'center',
              padding: 20,
              border: '1px solid var(--wa-border)',
              borderRadius: 16,
              background: 'var(--wa-bg-sidebar)',
            }}
          >
            <Sparkles size={28} style={{ marginBottom: 8 }} />
            <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>Ask XOG Gemini AI</h3>
            <p style={{ fontSize: 13.5, color: 'var(--wa-text-secondary)', marginBottom: 14 }}>
              Summarize documents, inspect images, fix grammar, translate messages, or draft replies.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
              {[
                'Translate to Hindi: Let us meet at 6 PM',
                'Fix grammar: me and friend going to office tomorrow',
                'Draft a polite client update message',
              ].map((sample) => (
                <button
                  key={sample}
                  className="wa-chip"
                  onClick={() => sendPrompt(sample)}
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div
            key={m.id}
            style={{
              display: 'flex',
              justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start',
              marginBottom: 8,
            }}
          >
            <div
              className={`wa-bubble ${m.role === 'user' ? 'out' : 'in'}`}
              style={{ maxWidth: 'min(78%, 620px)' }}
            >
              {m.attachmentName && (
                <div style={{ fontSize: 11.5, opacity: 0.78, marginBottom: 4 }}>
                  📎 {m.attachmentName}
                </div>
              )}
              <div style={{ whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.45 }}>{m.text}</div>
              <div className="wa-msg-meta" style={{ marginTop: 4 }}>
                {m.model ? `${m.model} · ` : ''}
                {formatTime(m.createdAt)}
              </div>
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {(attachedImage || attachedDoc) && (
        <div className="wa-auth-banner" style={{ fontSize: 12.5 }}>
          <span>Attached: {attachedImage?.name || attachedDoc?.name}</span>
          <button
            className="wa-mini-btn"
            onClick={() => {
              setAttachedImage(null);
              setAttachedDoc(null);
            }}
          >
            Remove
          </button>
        </div>
      )}

      <footer className="wa-composer">
        <input
          ref={imgInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const dataUrl = await compressImageFileToDataUrl(f, 960, 420000);
            setAttachedImage({ dataUrl, name: f.name });
          }}
        />
        <input
          ref={docInputRef}
          type="file"
          accept=".txt,.md,.csv,.json,.log"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const text = await f.text();
            setAttachedDoc({ text: text.slice(0, 14000), name: f.name });
          }}
        />
        <div className="wa-composer-pill">
          <button
            className="wa-icon-btn"
            style={{ width: 32, height: 32 }}
            title="Attach Image for AI Understanding"
            onClick={() => imgInputRef.current?.click()}
          >
            <ImageIcon size={18} />
          </button>
          <button
            className="wa-icon-btn"
            style={{ width: 32, height: 32 }}
            title="Attach Text Document (.txt, .csv, .json)"
            onClick={() => docInputRef.current?.click()}
          >
            <FileText size={18} />
          </button>
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendPrompt();
              }
            }}
            placeholder={busy ? 'Gemini is thinking...' : 'Ask XOG Gemini AI anything...'}
            disabled={busy}
          />
        </div>
        <button className="wa-send-btn" disabled={busy} onClick={() => sendPrompt()}>
          <Send size={18} />
        </button>
      </footer>
    </div>
  );
}
