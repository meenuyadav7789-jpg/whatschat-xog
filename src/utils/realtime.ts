import { auth } from '../firebase';

export type WsIncomingEvent =
  | {
      type: 'typing';
      chatId: string;
      senderUid: string;
      senderName: string;
      isTyping: boolean;
      ts: number;
    }
  | {
      type: 'call_signal';
      fromUid: string;
      callId: string;
      action: string;
      payload: unknown;
      ts: number;
    }
  | { type: 'ready'; uid: string }
  | { type: 'pong'; ts: number };

export class XogRealtimeClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private closedManually = false;
  private onEvent: (ev: WsIncomingEvent) => void;

  constructor(onEvent: (ev: WsIncomingEvent) => void) {
    this.onEvent = onEvent;
  }

  async connect() {
    this.closedManually = false;
    const user = auth.currentUser;
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
      this.ws?.close();
      const sock = new WebSocket(url);
      this.ws = sock;

      sock.onopen = () => {
        if (this.heartbeatTimer) window.clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = window.setInterval(() => {
          if (sock.readyState === WebSocket.OPEN) {
            sock.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
      };

      sock.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as WsIncomingEvent;
          this.onEvent(parsed);
        } catch {
          // ignore invalid frame
        }
      };

      sock.onclose = () => {
        if (this.heartbeatTimer) window.clearInterval(this.heartbeatTimer);
        if (!this.closedManually && auth.currentUser) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 3500);
        }
      };
    } catch {
      // Retry later silently
    }
  }

  sendTyping(chatId: string, recipientIds: string[], senderName: string, isTyping: boolean) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'typing', chatId, recipientIds, senderName, isTyping }));
    }
  }

  sendCallSignal(toUid: string, callId: string, action: string, payload?: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'call_signal', toUid, callId, action, payload }));
    }
  }

  disconnect() {
    this.closedManually = true;
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    if (this.heartbeatTimer) window.clearInterval(this.heartbeatTimer);
    this.ws?.close();
    this.ws = null;
  }
}

export async function dispatchPushNotification(params: {
  chatId: string;
  messageId: string;
  senderName: string;
  body: string;
  messageType: string;
}) {
  const user = auth.currentUser;
  if (!user) return;
  try {
    const idToken = await user.getIdToken();
    await fetch('/api/push/notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(params),
    });
  } catch {
    // Non-fatal push dispatch
  }
}

export interface AiStatusResponse {
  configured: boolean;
  model: string;
  availableModels: string[];
  quota: {
    day: string;
    used: number;
    limit: number;
    remaining: number;
  };
}

export async function fetchAiStatus(): Promise<AiStatusResponse> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required for XOG AI');
  const idToken = await user.getIdToken();
  const res = await fetch('/api/ai/status', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to check AI status');
  return data as AiStatusResponse;
}

export async function callAiAssist(body: {
  mode: 'chat' | 'summarize' | 'translate' | 'grammar' | 'smart_replies' | 'analyze' | 'search';
  prompt?: string;
  targetLang?: string;
  messagesContext?: { sender: string; text: string }[];
  imageDataUrl?: string;
  documentText?: string;
  attachmentName?: string;
  model?: string;
}) {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first to use XOG AI.');
  const idToken = await user.getIdToken();
  const res = await fetch('/api/ai/assist', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data.error || 'AI request failed');
    (err as Error & { code?: string }).code = data.code;
    throw err;
  }
  return data as {
    ok: boolean;
    model: string;
    answer: string;
    suggestions?: string[];
    quota: AiStatusResponse['quota'];
  };
}
