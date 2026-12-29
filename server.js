import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { GoogleGenAI } from '@google/genai';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8')
);

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });

const adminAuth = getAuth(adminApp);
const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
const adminMessaging = getMessaging(adminApp);

const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const ALLOWED_GEMINI_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
]);
const AI_DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT || 40);

// In-memory rate limits: per-user sliding window
const rateBuckets = new Map();
function checkUserRateLimit(uid, bucketName, maxCount, windowMs) {
  const key = `${bucketName}:${uid}`;
  const now = Date.now();
  const prev = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (prev.length >= maxCount) {
    rateBuckets.set(key, prev);
    return false;
  }
  prev.push(now);
  rateBuckets.set(key, prev);
  return true;
}

function getTodayUtcKey() {
  return new Date().toISOString().slice(0, 10);
}

function getGeminiClient() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

const app = express();
app.use(express.json({ limit: '4mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'whatschat',
    aiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
    defaultModel: DEFAULT_GEMINI_MODEL,
    wsEnabled: true,
  });
});

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Authorization bearer token' });
  }
  const idToken = header.slice('Bearer '.length).trim();
  if (!idToken) {
    return res.status(401).json({ error: 'Empty bearer token' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    req.user = decoded;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired auth token' });
  }
}

app.post('/api/chats/starter', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const displayName =
      typeof req.user.name === 'string' && req.user.name.trim()
        ? req.user.name.trim().slice(0, 80)
        : 'You';
    const photoUrl = typeof req.user.picture === 'string' ? req.user.picture.slice(0, 500) : '';
    const now = Date.now();
    const selfChatId = `self_${uid}`;
    const chatRef = adminDb.collection('chats').doc(selfChatId);
    const snap = await chatRef.get();

    if (!snap.exists) {
      const welcomeText = 'Welcome to WhatsChat · XOG! Save notes, files, photos, videos & reminders here.';
      await chatRef.set({
        isGroup: false,
        title: `${displayName} (You)`.slice(0, 80),
        avatarUrl: photoUrl,
        ownerId: uid,
        participantIds: [uid],
        lastMessageText: welcomeText,
        lastMessageSenderId: uid,
        lastMessageAt: now,
        pinnedBy: [uid],
        archivedBy: [],
        mutedBy: [],
        createdAt: now,
      });

      await chatRef.collection('messages').add({
        senderId: uid,
        senderName: displayName,
        text: welcomeText,
        messageType: 'text',
        replyToText: '',
        replyToSender: '',
        reaction: '',
        readBy: [uid],
        deliveredTo: [uid],
        createdAt: now,
      });
    }

    return res.json({ ok: true, chatId: selfChatId });
  } catch (err) {
    console.error('Starter chat setup error:', err);
    return res.status(500).json({ error: 'Failed to prepare starter chat' });
  }
});

// Real FCM Push Notification Dispatcher
app.post('/api/push/notify', requireAuth, async (req, res) => {
  if (!checkUserRateLimit(req.user.uid, 'push', 45, 60_000)) {
    return res.status(429).json({ error: 'Push rate limit exceeded' });
  }
  try {
    const { chatId, messageId, senderName, body, messageType } = req.body || {};
    if (typeof chatId !== 'string' || !chatId) {
      return res.status(400).json({ error: 'Missing chatId' });
    }

    const chatSnap = await adminDb.collection('chats').doc(chatId).get();
    if (!chatSnap.exists) {
      return res.json({ ok: true, sent: 0 });
    }
    const chatData = chatSnap.data() || {};
    const participants = Array.isArray(chatData.participantIds) ? chatData.participantIds : [];
    if (!participants.includes(req.user.uid)) {
      return res.status(403).json({ error: 'Not a participant in chat' });
    }

    const mutedBy = Array.isArray(chatData.mutedBy) ? chatData.mutedBy : [];
    const recipientIds = participants.filter((p) => p !== req.user.uid && !mutedBy.includes(p));
    if (recipientIds.length === 0) {
      return res.json({ ok: true, sent: 0 });
    }

    const tokens = [];
    const tokenOwners = new Map();
    for (const rid of recipientIds) {
      const privSnap = await adminDb.collection('users_private').doc(rid).get();
      if (!privSnap.exists) continue;
      const priv = privSnap.data() || {};
      const blocked = Array.isArray(priv.blockedUids) ? priv.blockedUids : [];
      const mutedChats = Array.isArray(priv.mutedChatIds) ? priv.mutedChatIds : [];
      if (blocked.includes(req.user.uid) || mutedChats.includes(chatId)) continue;
      const blockedDoc = await adminDb.collection('users').doc(rid).collection('blocked').doc(req.user.uid).get();
      if (blockedDoc.exists) continue;
      const fcmList = Array.isArray(priv.fcmTokens) ? priv.fcmTokens : [];
      for (const tok of fcmList) {
        if (typeof tok === 'string' && tok.length > 20) {
          tokens.push(tok);
          tokenOwners.set(tok, rid);
        }
      }
    }

    if (tokens.length === 0) {
      return res.json({ ok: true, sent: 0 });
    }

    const title = chatData.isGroup
      ? `${chatData.title || 'Group'}: ${(senderName || 'Member').slice(0, 40)}`
      : String(senderName || 'WhatsChat XOG').slice(0, 80);
    const preview = String(body || 'New message').slice(0, 180);

    const response = await adminMessaging.sendEachForMulticast({
      tokens,
      notification: {
        title,
        body: preview,
      },
      data: {
        chatId: String(chatId),
        messageId: String(messageId || ''),
        senderId: String(req.user.uid),
        messageType: String(messageType || 'text'),
        click_action: 'FLUTTER_NOTIFICATION_CLICK',
      },
      android: {
        priority: 'high',
        notification: {
          channelId: 'xog_messages',
          sound: 'default',
          clickAction: 'FLUTTER_NOTIFICATION_CLICK',
        },
      },
    });

    // Clean up unregistered tokens
    const badTokensByUser = new Map();
    response.responses.forEach((r, idx) => {
      if (!r.success) {
        const code = r.error?.code || '';
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token'
        ) {
          const tok = tokens[idx];
          const owner = tokenOwners.get(tok);
          if (owner) {
            const set = badTokensByUser.get(owner) || new Set();
            set.add(tok);
            badTokensByUser.set(owner, set);
          }
        }
      }
    });
    for (const [owner, badSet] of badTokensByUser.entries()) {
      const ref = adminDb.collection('users_private').doc(owner);
      const snap = await ref.get();
      if (snap.exists) {
        const existing = Array.isArray(snap.data().fcmTokens) ? snap.data().fcmTokens : [];
        await ref.update({
          fcmTokens: existing.filter((t) => !badSet.has(t)),
          updatedAt: Date.now(),
        });
      }
    }

    return res.json({ ok: true, sent: response.successCount });
  } catch (err) {
    console.error('Push notify error:', err);
    return res.status(500).json({ error: 'Push notification dispatch failed' });
  }
});

// Gemini AI Quota Helper (server-only /ai_quotas collection prevents client tampering)
async function checkAndIncrementAiQuota(uid) {
  const today = getTodayUtcKey();
  const ref = adminDb.collection('ai_quotas').doc(uid);
  const snap = await ref.get();
  const data = snap.exists ? snap.data() || {} : {};
  const countToday = data.aiQuotaDay === today ? Number(data.aiQuotaCount || 0) : 0;
  if (countToday >= AI_DAILY_LIMIT) {
    return { allowed: false, used: countToday, limit: AI_DAILY_LIMIT, day: today };
  }
  const nextCount = countToday + 1;
  await ref.set(
    {
      uid,
      aiQuotaDay: today,
      aiQuotaCount: nextCount,
      updatedAt: Date.now(),
    },
    { merge: true }
  );
  return { allowed: true, used: nextCount, limit: AI_DAILY_LIMIT, day: today };
}

app.get('/api/ai/status', requireAuth, async (req, res) => {
  try {
    const today = getTodayUtcKey();
    const snap = await adminDb.collection('ai_quotas').doc(req.user.uid).get();
    const data = snap.exists ? snap.data() || {} : {};
    const used = data.aiQuotaDay === today ? Number(data.aiQuotaCount || 0) : 0;
    res.json({
      configured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      model: DEFAULT_GEMINI_MODEL,
      availableModels: Array.from(ALLOWED_GEMINI_MODELS),
      quota: {
        day: today,
        used,
        limit: AI_DAILY_LIMIT,
        remaining: Math.max(0, AI_DAILY_LIMIT - used),
      },
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to inspect AI status' });
  }
});

app.post('/api/ai/assist', requireAuth, async (req, res) => {
  if (!checkUserRateLimit(req.user.uid, 'ai', 12, 60_000)) {
    return res.status(429).json({
      error: 'Too many AI requests per minute. Wait a few seconds and retry.',
      code: 'RATE_LIMITED',
    });
  }

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'Gemini AI backend is not configured yet (missing GEMINI_API_KEY on server).',
      code: 'AI_NOT_CONFIGURED',
    });
  }

  const {
    mode = 'chat',
    prompt = '',
    targetLang = 'English',
    messagesContext = [],
    imageDataUrl = '',
    documentText = '',
    attachmentName = '',
    model: requestedModel = '',
  } = req.body || {};

  const model = ALLOWED_GEMINI_MODELS.has(requestedModel) ? requestedModel : DEFAULT_GEMINI_MODEL;

  let quota;
  try {
    quota = await checkAndIncrementAiQuota(req.user.uid);
    if (!quota.allowed) {
      return res.status(429).json({
        error: `Free-tier daily AI quota exhausted (${quota.used}/${quota.limit} used today). Try again tomorrow.`,
        code: 'QUOTA_EXHAUSTED',
        quota,
      });
    }
  } catch (qErr) {
    console.error('Quota check error:', qErr);
    return res.status(500).json({ error: 'Could not verify AI quota' });
  }

  try {
    const contextStr = Array.isArray(messagesContext)
      ? messagesContext
          .slice(-30)
          .map((m) => `${String(m.sender || 'User').slice(0, 40)}: ${String(m.text || '').slice(0, 400)}`)
          .join('\n')
      : '';

    let systemInstruction =
      'You are XOG AI, an ultra-fast, helpful, concise messaging assistant integrated into WhatsChat XOG.';
    let userText = String(prompt || '').trim().slice(0, 6000);

    if (mode === 'summarize') {
      systemInstruction =
        'Summarize the conversation clearly with bullet points: key decisions, action items, and open questions.';
      userText = `Conversation:\n${contextStr}\n\nExtra instruction: ${userText || 'Provide a concise summary.'}`;
    } else if (mode === 'translate') {
      systemInstruction = `Translate the user text accurately into ${String(targetLang || 'English').slice(0, 40)}. Return only the natural translation.`;
    } else if (mode === 'grammar') {
      systemInstruction =
        'Fix grammar, spelling, and clarity while preserving the user tone and language. Return the improved message first, followed by a 1-line note only if helpful.';
    } else if (mode === 'smart_replies') {
      systemInstruction =
        'Based on the recent chat messages, suggest 3 short, natural one-tap replies separated ONLY by newline characters (no numbering or quotes).';
      userText = `Recent messages:\n${contextStr || userText}`;
    } else if (mode === 'search') {
      systemInstruction =
        'Find the most relevant messages from the conversation matching the user query and summarize why they match with exact message snippets.';
      userText = `Query: ${userText}\n\nMessages:\n${contextStr}`;
    } else if (mode === 'analyze') {
      systemInstruction =
        'Analyze the attached image or document thoroughly and answer the user question clearly.';
      if (documentText) {
        userText = `Document (${String(attachmentName || 'file').slice(0, 80)}):\n${String(documentText).slice(0, 14000)}\n\nQuestion: ${userText || 'Summarize and explain key points.'}`;
      }
    }

    if (!userText && !imageDataUrl) {
      return res.status(400).json({ error: 'Prompt or media attachment is required' });
    }

    const parts = [];
    if (typeof imageDataUrl === 'string' && imageDataUrl.startsWith('data:image/')) {
      const m = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
      if (m) {
        parts.push({
          inlineData: {
            mimeType: m[1],
            data: m[2],
          },
        });
      }
    }
    parts.push({ text: userText || 'Describe and analyze this image.' });

    const response = await ai.models.generateContent({
      model,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction,
        temperature: mode === 'translate' || mode === 'grammar' ? 0.2 : 0.6,
        maxOutputTokens: 1200,
      },
    });

    const answer = (response.text || '').trim() || 'No response generated.';

    if (mode === 'chat') {
      const now = Date.now();
      const aiCol = adminDb.collection('users').doc(req.user.uid).collection('aiMessages');
      await aiCol.add({
        ownerId: req.user.uid,
        role: 'user',
        text: (prompt || 'Attached media').slice(0, 12000),
        model,
        attachmentName: String(attachmentName || '').slice(0, 120),
        createdAt: now,
      });
      await aiCol.add({
        ownerId: req.user.uid,
        role: 'assistant',
        text: answer.slice(0, 12000),
        model,
        attachmentName: '',
        createdAt: now + 1,
      });
    }

    const suggestions =
      mode === 'smart_replies'
        ? answer
            .split('\n')
            .map((s) => s.replace(/^[-*0-9.)\s]+/, '').trim())
            .filter(Boolean)
            .slice(0, 3)
        : undefined;

    return res.json({
      ok: true,
      model,
      answer,
      suggestions,
      quota,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const lower = msg.toLowerCase();
    if (lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')) {
      return res.status(429).json({
        error: 'Gemini free-tier rate/quota limit reached right now. Please wait and try again.',
        code: 'QUOTA_EXHAUSTED',
        quota,
      });
    }
    console.error('Gemini API error:', err);
    return res.status(502).json({
      error: `Gemini API request failed: ${msg.slice(0, 200)}`,
      code: 'AI_ERROR',
      quota,
    });
  }
});

// Account Deletion Endpoint (removes Auth account, public/private profiles + subcollections, phoneIndex, ai_quotas, statusUpdates)
app.post('/api/account/delete', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const phoneSnap = await adminDb.collection('phoneIndex').where('uid', '==', uid).get();
    const statusSnap = await adminDb.collection('statusUpdates').where('ownerId', '==', uid).get();
    const batch = adminDb.batch();
    phoneSnap.docs.forEach((d) => batch.delete(d.ref));
    statusSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(adminDb.collection('users_private').doc(uid));
    batch.delete(adminDb.collection('ai_quotas').doc(uid));
    await batch.commit();
    await adminDb.recursiveDelete(adminDb.collection('users').doc(uid));
    await adminAuth.deleteUser(uid);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Account delete error:', err);
    return res.status(500).json({ error: 'Account deletion failed' });
  }
});

const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir));
app.get('*', (_req, res) => {
  const indexFile = path.join(distDir, 'index.html');
  if (fs.existsSync(indexFile)) {
    return res.sendFile(indexFile);
  }
  return res.status(404).send('App bundle not built yet.');
});

// Attach HTTP + WebSocket real-time hub
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const socketsByUid = new Map();

function broadcastToUids(targetUids, payload) {
  if (!Array.isArray(targetUids) || targetUids.length === 0) return;
  const serialized = JSON.stringify(payload);
  for (const uid of targetUids) {
    const set = socketsByUid.get(uid);
    if (!set) continue;
    for (const sock of set) {
      if (sock.readyState === 1) {
        sock.send(serialized);
      }
    }
  }
}

wss.on('connection', async (ws, req) => {
  let authedUid = null;

  try {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const token = url.searchParams.get('token');
    if (token) {
      const decoded = await adminAuth.verifyIdToken(token);
      authedUid = decoded.uid;
      if (!socketsByUid.has(authedUid)) socketsByUid.set(authedUid, new Set());
      socketsByUid.get(authedUid).add(ws);
      ws.send(JSON.stringify({ type: 'ready', uid: authedUid }));
    }
  } catch {
    ws.close(4001, 'Invalid auth token');
    return;
  }

  ws.on('message', async (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (!authedUid && msg.type === 'auth' && typeof msg.token === 'string') {
        const decoded = await adminAuth.verifyIdToken(msg.token);
        authedUid = decoded.uid;
        if (!socketsByUid.has(authedUid)) socketsByUid.set(authedUid, new Set());
        socketsByUid.get(authedUid).add(ws);
        ws.send(JSON.stringify({ type: 'ready', uid: authedUid }));
        return;
      }
      if (!authedUid) return;

      if (msg.type === 'typing' && Array.isArray(msg.recipientIds) && typeof msg.chatId === 'string') {
        broadcastToUids(
          msg.recipientIds.filter((id) => typeof id === 'string' && id !== authedUid),
          {
            type: 'typing',
            chatId: msg.chatId,
            senderUid: authedUid,
            senderName: String(msg.senderName || 'Typing').slice(0, 60),
            isTyping: Boolean(msg.isTyping),
            ts: Date.now(),
          }
        );
      } else if (msg.type === 'call_signal' && typeof msg.toUid === 'string') {
        broadcastToUids([msg.toUid], {
          type: 'call_signal',
          fromUid: authedUid,
          callId: String(msg.callId || ''),
          action: String(msg.action || ''),
          payload: msg.payload || null,
          ts: Date.now(),
        });
      } else if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      }
    } catch {
      // Ignore malformed frame
    }
  });

  ws.on('close', () => {
    if (authedUid && socketsByUid.has(authedUid)) {
      const set = socketsByUid.get(authedUid);
      set.delete(ws);
      if (set.size === 0) socketsByUid.delete(authedUid);
    }
  });
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

server.listen(port, host, () => {
  console.log(`WhatsChat server & WebSocket hub running at http://localhost:${port}`);
});
