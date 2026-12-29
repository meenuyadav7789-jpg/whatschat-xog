import { useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmationResult, onAuthStateChanged, User } from 'firebase/auth';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  Unsubscribe,
} from 'firebase/firestore';
import {
  Archive,
  ArrowLeft,
  BellOff,
  BookmarkCheck,
  Camera,
  Check,
  CheckCheck,
  CircleDashed,
  Download,
  FileText,
  Film,
  Forward,
  Image as ImageIcon,
  Lock,
  LogOut,
  MapPin,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  Moon,
  Paperclip,
  Pencil,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  Pin,
  Play,
  Plus,
  Reply,
  Search,
  Send,
  Settings,
  ShieldAlert,
  Smile,
  Sparkles,
  Square,
  Star,
  Sun,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  auth,
  AuthPopupBlockedError,
  db,
  resetEmailPassword,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  signUpWithEmail,
  startPhoneOtpSignIn,
} from './firebase';
import type {
  BlockedUser,
  CallRecord,
  ChatFilter,
  ChatMessage,
  ChatThread,
  LinkedDevice,
  MessageKind,
  NavTab,
  PrivacyLevel,
  SavedContact,
  StarredMessage,
  StatusUpdate,
  UserProfile,
} from './types';
import {
  ACCEPTED_DOCUMENT_EXTENSIONS,
  AudioRecordingHandle,
  base64ToUint8,
  compressImageFileToDataUrl,
  computeSha256Hex,
  computeWebPhoneHash,
  extractVideoMetadata,
  formatBytes,
  formatChatDate,
  formatDayDivider,
  formatDuration,
  formatLastSeen,
  formatTime,
  getCurrentGpsCoordinates,
  initialsOf,
  isSafeDisplaySrc,
  MAX_CHUNKED_BYTES,
  RAW_CHUNK_BYTES,
  startAudioRecording,
  uint8ToBase64,
} from './utils/media';
import { callAiAssist, dispatchPushNotification, XogRealtimeClient } from './utils/realtime';
import { AiAssistantView } from './components/AiAssistantView';
import { CameraModal } from './components/CameraModal';
import { GroupManageModal } from './components/GroupManageModal';
import { SettingsModal } from './components/SettingsModal';
import { VoiceBubble } from './components/VoiceBubble';
import { WebRtcCallModal } from './components/WebRtcCallModal';

const EMOJIS = ['😀', '😂', '❤️', '🙏', '🔥', '👍', '🎉', '😮', '😢', '🙌', '💯', '🖤'];
const STATUS_COLORS = ['#000000', '#18181b', '#27272a', '#3f3f46', '#52525b', '#71717a'];

type QueuedOfflineMsg = {
  tempId: string;
  chatId: string;
  text: string;
  messageType: MessageKind;
  replyToId?: string;
  replyToText?: string;
  replyToSender?: string;
  forwardedFrom?: string;
  lat?: number;
  lng?: number;
  createdAt: number;
};

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => localStorage.getItem('xog_theme') !== 'light');
  const [wallpaper, setWallpaper] = useState<string>(() => localStorage.getItem('xog_wallpaper') || 'default');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => localStorage.getItem('xog_sound') !== '0');
  const [notifPreview, setNotifPreview] = useState<boolean>(() => localStorage.getItem('xog_notif_preview') !== '0');

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [popupFallbackUrl, setPopupFallbackUrl] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [failedUploadRetry, setFailedUploadRetry] = useState<(() => void) | null>(null);
  const uploadCancelRef = useRef(false);

  const [activeTab, setActiveTab] = useState<NavTab>('chats');
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [msgSearchQuery, setMsgSearchQuery] = useState('');
  const [showMsgSearch, setShowMsgSearch] = useState(false);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [contacts, setContacts] = useState<SavedContact[]>([]);
  const [starred, setStarred] = useState<StarredMessage[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [linkedDevices, setLinkedDevices] = useState<LinkedDevice[]>([]);

  const [privateEmail, setPrivateEmail] = useState('');
  const [myPhoneInput, setMyPhoneInput] = useState('');
  const [privacyLastSeen, setPrivacyLastSeen] = useState<PrivacyLevel>('everyone');
  const [privacyPhoto, setPrivacyPhoto] = useState<PrivacyLevel>('everyone');
  const [privacyAbout, setPrivacyAbout] = useState<PrivacyLevel>('everyone');
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState(true);
  const [pinLockHash, setPinLockHash] = useState('');
  const [appLocked, setAppLocked] = useState(false);
  const [unlockPinInput, setUnlockPinInput] = useState('');

  const [chats, setChats] = useState<ChatThread[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [msgLimit, setMsgLimit] = useState(50);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [optimisticMsgs, setOptimisticMsgs] = useState<ChatMessage[]>([]);
  const [typingByChat, setTypingByChat] = useState<Record<string, { name: string; ts: number }>>({});
  const [statuses, setStatuses] = useState<StatusUpdate[]>([]);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [lastReadMap, setLastReadMap] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem('xog_last_read') || '{}');
    } catch {
      return {};
    }
  });

  const [draftText, setDraftText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [selectedMsgIds, setSelectedMsgIds] = useState<string[]>([]);
  const [forwardingMsgs, setForwardingMsgs] = useState<ChatMessage[] | null>(null);

  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [showAiChatBar, setShowAiChatBar] = useState(false);
  const [aiQuickOutput, setAiQuickOutput] = useState<string | null>(null);
  const [smartSuggestions, setSmartSuggestions] = useState<string[]>([]);
  const [aiBusy, setAiBusy] = useState(false);

  // Voice Recorder state
  const recHandleRef = useRef<AudioRecordingHandle | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);

  // Auth Modal
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authTab, setAuthTab] = useState<'phone' | 'email' | 'google'>('phone');
  const [authBusy, setAuthBusy] = useState(false);
  const [authModalMsg, setAuthModalMsg] = useState<string | null>(null);
  const [authPhone, setAuthPhone] = useState('+91');
  const [authOtp, setAuthOtp] = useState('');
  const [otpConfirmation, setOtpConfirmation] = useState<ConfirmationResult | null>(null);
  const [emailMode, setEmailMode] = useState<'signup' | 'login'>('signup');
  const [emailFullName, setEmailFullName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPass, setAuthPass] = useState('');

  // Feature Modals
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [phoneSearchNumber, setPhoneSearchNumber] = useState('');
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [showGroupManageModal, setShowGroupManageModal] = useState(false);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showSaveContactModal, setShowSaveContactModal] = useState(false);
  const [reportingPeer, setReportingPeer] = useState<{ uid: string; name: string } | null>(null);
  const [reportReason, setReportReason] = useState('Spam or abuse');

  const [viewingStatus, setViewingStatus] = useState<StatusUpdate | null>(null);
  const [viewingImage, setViewingImage] = useState<{ src: string; name: string } | null>(null);
  const [saveMediaFileName, setSaveMediaFileName] = useState('');
  const [viewingVideo, setViewingVideo] = useState<{ url: string; name: string } | null>(null);
  const [loadingMediaId, setLoadingMediaId] = useState<string | null>(null);
  const [decryptedMediaUrls, setDecryptedMediaUrls] = useState<Record<string, string>>({});

  // WebRTC Call state
  const [outgoingCall, setOutgoingCall] = useState<{
    peerUid: string;
    peerName: string;
    callType: 'audio' | 'video';
  } | null>(null);
  const [activeIncomingCall, setActiveIncomingCall] = useState<CallRecord | null>(null);

  // Forms
  const [groupTitle, setGroupTitle] = useState('');
  const [groupAvatar, setGroupAvatar] = useState('');
  const [selectedGroupUids, setSelectedGroupUids] = useState<string[]>([]);
  const [statusCaption, setStatusCaption] = useState('');
  const [statusBg, setStatusBg] = useState(STATUS_COLORS[0]);
  const [statusMedia, setStatusMedia] = useState('');

  const [aboutInput, setAboutInput] = useState('Hey there! I am using WhatsChat.');
  const [nameInput, setNameInput] = useState('');
  const [myPhotoInput, setMyPhotoInput] = useState('');
  const [contactEmailSearch, setContactEmailSearch] = useState('');

  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [contactPeerUid, setContactPeerUid] = useState('');
  const [contactSavedName, setContactSavedName] = useState('');
  const [contactNote, setContactNote] = useState('');
  const [contactPhoto, setContactPhoto] = useState('');
  const [contactChatId, setContactChatId] = useState('');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dpInputRef = useRef<HTMLInputElement | null>(null);
  const contactDpInputRef = useRef<HTMLInputElement | null>(null);
  const groupDpInputRef = useRef<HTMLInputElement | null>(null);
  const statusImgInputRef = useRef<HTMLInputElement | null>(null);
  const wsClientRef = useRef<XogRealtimeClient | null>(null);
  const customAvatarCallbackRef = useRef<((url: string) => void) | null>(null);

  // Persist theme/prefs
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', darkMode ? 'dark' : 'light');
    localStorage.setItem('xog_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    localStorage.setItem('xog_wallpaper', wallpaper);
  }, [wallpaper]);

  useEffect(() => {
    localStorage.setItem('xog_sound', soundEnabled ? '1' : '0');
    localStorage.setItem('xog_notif_preview', notifPreview ? '1' : '0');
  }, [soundEnabled, notifPreview]);

  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  useEffect(() => {
    return () => {
      if (viewingVideo?.url) URL.revokeObjectURL(viewingVideo.url);
    };
  }, [viewingVideo?.url]);

  // Listen to SW notification clicks for deep-linking
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramChat = params.get('chatId');
    if (paramChat) setActiveChatId(paramChat);
    const onSwMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'open_chat' && ev.data.chatId) {
        setActiveChatId(String(ev.data.chatId));
      }
    };
    navigator.serviceWorker?.addEventListener('message', onSwMsg);
    return () => navigator.serviceWorker?.removeEventListener('message', onSwMsg);
  }, []);

  // Offline Queue Helpers
  function queueOfflineMessage(item: QueuedOfflineMsg) {
    if (!user) return;
    const key = `xog_offline_queue_${user.uid}`;
    const prev: QueuedOfflineMsg[] = JSON.parse(localStorage.getItem(key) || '[]');
    prev.push(item);
    localStorage.setItem(key, JSON.stringify(prev));
  }

  async function flushOfflineQueue(currentUser: User) {
    const key = `xog_offline_queue_${currentUser.uid}`;
    const queued: QueuedOfflineMsg[] = JSON.parse(localStorage.getItem(key) || '[]');
    if (!queued.length || !navigator.onLine) return;
    const remaining: QueuedOfflineMsg[] = [];
    for (const q of queued) {
      try {
        await addDoc(collection(db, 'chats', q.chatId, 'messages'), {
          senderId: currentUser.uid,
          senderName: (myProfile?.displayName || currentUser.displayName || 'You').slice(0, 80),
          text: q.text,
          messageType: q.messageType,
          replyToId: q.replyToId || '',
          replyToText: q.replyToText || '',
          replyToSender: q.replyToSender || '',
          forwardedFrom: q.forwardedFrom || '',
          lat: q.lat || 0,
          lng: q.lng || 0,
          reaction: '',
          reactions: {},
          readBy: [currentUser.uid],
          deliveredTo: [currentUser.uid],
          deletedBy: [],
          deletedForAll: false,
          createdAt: q.createdAt,
        });
        await updateDoc(doc(db, 'chats', q.chatId), {
          lastMessageText: q.text.slice(0, 500),
          lastMessageSenderId: currentUser.uid,
          lastMessageAt: Date.now(),
        }).catch(() => {});
        setOptimisticMsgs((prev) => prev.filter((m) => m.id !== q.tempId));
      } catch {
        remaining.push(q);
      }
    }
    localStorage.setItem(key, JSON.stringify(remaining));
  }

  // Auth listener + real presence + WS + Firestore listeners
  useEffect(() => {
    let unsubUsers: Unsubscribe | null = null;
    let unsubContacts: Unsubscribe | null = null;
    let unsubStarred: Unsubscribe | null = null;
    let unsubBlocked: Unsubscribe | null = null;
    let unsubDevices: Unsubscribe | null = null;
    let unsubPrivate: Unsubscribe | null = null;
    let unsubChats: Unsubscribe | null = null;
    let unsubStatuses: Unsubscribe | null = null;
    let unsubCalls: Unsubscribe | null = null;
    let currentUid: string | null = null;

    const cleanup = () => {
      unsubUsers?.();
      unsubContacts?.();
      unsubStarred?.();
      unsubBlocked?.();
      unsubDevices?.();
      unsubPrivate?.();
      unsubChats?.();
      unsubStatuses?.();
      unsubCalls?.();
      wsClientRef.current?.disconnect();
    };

    const markOffline = () => {
      if (currentUid) {
        updateDoc(doc(db, 'users', currentUid), {
          isOnline: false,
          lastSeenAt: Date.now(),
        }).catch(() => {});
      }
    };

    const onVisChange = () => {
      if (!currentUid) return;
      updateDoc(doc(db, 'users', currentUid), {
        isOnline: document.visibilityState === 'visible',
        lastSeenAt: Date.now(),
      }).catch(() => {});
    };

    const onOnline = () => {
      if (auth.currentUser) flushOfflineQueue(auth.currentUser);
    };

    window.addEventListener('beforeunload', markOffline);
    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('online', onOnline);

    const unsubAuth = onAuthStateChanged(auth, async (currentUser) => {
      cleanup();
      currentUid = currentUser?.uid || null;
      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setUsers([]);
        setContacts([]);
        setStarred([]);
        setBlockedUsers([]);
        setLinkedDevices([]);
        setPrivateEmail('');
        setMyPhoneInput('');
        setChats([]);
        setMessages([]);
        setStatuses([]);
        setCalls([]);
        setActiveChatId(null);
        setAppLocked(false);
        return;
      }

      setPopupFallbackUrl(null);
      setShowAuthModal(false);
      const fallbackName =
        currentUser.displayName?.trim() || currentUser.email?.split('@')[0] || 'WhatsChat User';
      setNameInput(fallbackName);
      setMyPhotoInput(currentUser.photoURL || '');

      const now = Date.now();
      const authPhone = (currentUser.phoneNumber || '').slice(0, 24);
      const clampPhoto = (p: string) =>
        p.startsWith('data:image/') ? p.slice(0, 200000) : p.slice(0, 500);

      try {
        const userRef = doc(db, 'users', currentUser.uid);
        const existingUser = await getDoc(userRef);
        let activeDisplayName = fallbackName;
        let activePhoto = currentUser.photoURL || '';
        if (!existingUser.exists()) {
          await setDoc(userRef, {
            uid: currentUser.uid,
            displayName: fallbackName.slice(0, 80),
            photoUrl: clampPhoto(activePhoto),
            about: 'Hey there! I am using WhatsChat.',
            isOnline: true,
            lastSeenAt: now,
            privacyLastSeen: 'everyone',
            privacyPhoto: 'everyone',
            privacyAbout: 'everyone',
            readReceiptsEnabled: true,
          });
        } else {
          const ud = existingUser.data();
          activeDisplayName = String(ud.displayName || fallbackName);
          activePhoto = String(ud.photoUrl || activePhoto);
          const lastSeenMode = (ud.privacyLastSeen as PrivacyLevel) || 'everyone';
          setPrivacyLastSeen(lastSeenMode);
          setPrivacyPhoto((ud.privacyPhoto as PrivacyLevel) || 'everyone');
          setPrivacyAbout((ud.privacyAbout as PrivacyLevel) || 'everyone');
          setReadReceiptsEnabled(ud.readReceiptsEnabled !== false);
          await updateDoc(userRef, {
            isOnline: lastSeenMode !== 'nobody',
            lastSeenAt: lastSeenMode === 'nobody' ? 0 : now,
          });
        }

        const privRef = doc(db, 'users_private', currentUser.uid);
        const existingPriv = await getDoc(privRef);
        const emailVal = (currentUser.email || '').slice(0, 320);
        let resolvedPhone = authPhone;
        if (!existingPriv.exists()) {
          await setDoc(privRef, {
            uid: currentUser.uid,
            email: emailVal,
            phone: authPhone,
            updatedAt: now,
          });
          setPrivateEmail(emailVal);
        } else {
          const pd = existingPriv.data();
          setPrivateEmail(String(pd.email || emailVal));
          const savedPhone = String(pd.phone || '');
          resolvedPhone = savedPhone || authPhone;
          if (!savedPhone && authPhone) {
            await updateDoc(privRef, { phone: authPhone, updatedAt: now });
          }
          if (pd.twoStepPinHash) {
            setPinLockHash(String(pd.twoStepPinHash));
            setAppLocked(true);
          }
        }
        setMyPhoneInput(resolvedPhone);
        if (resolvedPhone) {
          try {
            const hash = await computeWebPhoneHash(resolvedPhone);
            if (hash) {
              await setDoc(doc(db, 'phoneIndex', hash), {
                uid: currentUser.uid,
                displayName: activeDisplayName.slice(0, 80),
                photoUrl: clampPhoto(activePhoto),
                updatedAt: now,
              });
            }
          } catch {
            // Non-fatal
          }
        }
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Profile setup error');
      }

      // Connect WebSocket hub
      const wsClient = new XogRealtimeClient((ev) => {
        if (ev.type === 'typing') {
          setTypingByChat((prev) => ({
            ...prev,
            [ev.chatId]: {
              name: ev.isTyping ? ev.senderName : '',
              ts: ev.isTyping ? ev.ts : 0,
            },
          }));
        }
      });
      wsClientRef.current = wsClient;
      wsClient.connect();

      // Ensure personal starter chat
      currentUser
        .getIdToken()
        .then((idToken) =>
          fetch('/api/chats/starter', {
            method: 'POST',
            headers: { Authorization: `Bearer ${idToken}` },
          })
        )
        .catch(() => {});

      flushOfflineQueue(currentUser);

      unsubUsers = onSnapshot(collection(db, 'users'), (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as Omit<UserProfile, 'uid'>), uid: d.id }));
        setUsers(list);
        const me = list.find((u) => u.uid === currentUser.uid);
        if (me?.about) setAboutInput(me.about);
        if (me?.displayName) setNameInput(me.displayName);
        if (me?.photoUrl !== undefined) setMyPhotoInput(me.photoUrl);
      });

      unsubPrivate = onSnapshot(doc(db, 'users_private', currentUser.uid), (snap) => {
        if (!snap.exists()) return;
        const pd = snap.data();
        setPinLockHash(String(pd.twoStepPinHash || ''));
      });

      unsubContacts = onSnapshot(collection(db, 'users', currentUser.uid, 'contacts'), (snap) => {
        setContacts(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<SavedContact, 'id'>) }))
            .sort((a, b) => a.savedName.localeCompare(b.savedName))
        );
      });

      unsubStarred = onSnapshot(collection(db, 'users', currentUser.uid, 'starred'), (snap) => {
        setStarred(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<StarredMessage, 'id'>) }))
            .sort((a, b) => b.createdAt - a.createdAt)
        );
      });

      unsubBlocked = onSnapshot(collection(db, 'users', currentUser.uid, 'blocked'), (snap) => {
        setBlockedUsers(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BlockedUser, 'id'>) }))
        );
      });

      unsubDevices = onSnapshot(collection(db, 'users', currentUser.uid, 'linkedDevices'), (snap) => {
        setLinkedDevices(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<LinkedDevice, 'id'>) }))
            .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
        );
      });

      unsubChats = onSnapshot(
        query(collection(db, 'chats'), where('participantIds', 'array-contains', currentUser.uid)),
        (snap) => {
          setChats(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatThread, 'id'>) }))
              .sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0))
          );
        }
      );

      unsubStatuses = onSnapshot(
        query(collection(db, 'statusUpdates'), where('isPublic', '==', true)),
        (snap) => {
          const currentMs = Date.now();
          setStatuses(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<StatusUpdate, 'id'>) }))
              .filter((s) => s.expiresAt > currentMs)
              .sort((a, b) => b.createdAt - a.createdAt)
          );
        }
      );

      unsubCalls = onSnapshot(
        query(collection(db, 'calls'), where('participantIds', 'array-contains', currentUser.uid)),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<CallRecord, 'id'>) }))
            .sort((a, b) => b.createdAt - a.createdAt);
          setCalls(list);
          const ringingIncoming = list.find(
            (c) =>
              c.status === 'ringing' &&
              c.callerId !== currentUser.uid &&
              Date.now() - c.createdAt < 45000
          );
          if (ringingIncoming && !outgoingCall) {
            setActiveIncomingCall(ringingIncoming);
          }
        }
      );
    });

    return () => {
      markOffline();
      cleanup();
      unsubAuth();
      window.removeEventListener('beforeunload', markOffline);
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Paginated message listener + read/delivery updates + typing fallback listener
  useEffect(() => {
    if (!user || !activeChatId) {
      setMessages([]);
      return;
    }

    setLastReadMap((prev) => {
      const next = { ...prev, [activeChatId]: Date.now() };
      localStorage.setItem('xog_last_read', JSON.stringify(next));
      return next;
    });

    const msgQuery = query(
      collection(db, 'chats', activeChatId, 'messages'),
      orderBy('createdAt', 'asc'),
      limitToLast(msgLimit)
    );

    const unsubMsgs = onSnapshot(
      msgQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }));
        setMessages(list);

        // Real read & delivery receipts
        list.forEach((m) => {
          if (m.senderId === user.uid || m.deletedForAll) return;
          if (!m.deliveredTo?.includes(user.uid)) {
            updateDoc(doc(db, 'chats', activeChatId, 'messages', m.id), {
              deliveredTo: arrayUnion(user.uid),
            }).catch(() => {});
          }
          if (readReceiptsEnabled && !m.readBy?.includes(user.uid)) {
            updateDoc(doc(db, 'chats', activeChatId, 'messages', m.id), {
              readBy: arrayUnion(user.uid),
            }).catch(() => {});
          }
        });
      },
      (err) => setBannerError(err instanceof Error ? err.message : 'Message sync error')
    );

    const unsubTyping = onSnapshot(collection(db, 'chats', activeChatId, 'typing'), (snap) => {
      const activeTypers = snap.docs
        .map((d) => d.data() as { uid: string; displayName: string; isTyping: boolean; updatedAt: number })
        .filter((t) => t.uid !== user.uid && t.isTyping && Date.now() - t.updatedAt < 6500);
      setTypingByChat((prev) => ({
        ...prev,
        [activeChatId]: {
          name: activeTypers[0]?.displayName || '',
          ts: activeTypers[0]?.updatedAt || 0,
        },
      }));
    });

    return () => {
      unsubMsgs();
      unsubTyping();
    };
  }, [user, activeChatId, msgLimit, readReceiptsEnabled]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, optimisticMsgs.length, activeChatId]);

  async function ensureSignedIn(): Promise<User | null> {
    if (auth.currentUser) return auth.currentUser;
    setAuthModalMsg(null);
    setShowAuthModal(true);
    return null;
  }

  async function handleGoogleSignIn() {
    setAuthBusy(true);
    setAuthModalMsg(null);
    try {
      await signInWithGoogle();
      setShowAuthModal(false);
    } catch (err) {
      if (err instanceof AuthPopupBlockedError) {
        setPopupFallbackUrl(err.standaloneUrl);
        setShowAuthModal(false);
      } else {
        setAuthModalMsg(err instanceof Error ? err.message : 'Google Sign-In failed');
      }
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSendOtp() {
    const raw = authPhone.trim();
    const normalized = raw.startsWith('+') ? raw : `+91${raw.replace(/\D/g, '')}`;
    if (normalized.replace(/\D/g, '').length < 10) {
      setAuthModalMsg('Enter valid phone number with country code (e.g. +919876543210)');
      return;
    }
    setAuthBusy(true);
    setAuthModalMsg(null);
    try {
      const confirmation = await startPhoneOtpSignIn(normalized, 'recaptcha-container');
      setOtpConfirmation(confirmation);
      setAuthPhone(normalized);
      setAuthModalMsg('OTP sent! Check SMS and enter the 6-digit code.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setAuthModalMsg(
        msg.includes('operation-not-allowed') || msg.includes('OPERATION_NOT_ALLOWED')
          ? 'SMS OTP requires enabling Phone Sign-In + upgrading Cloud billing. You can use Google Sign-In now.'
          : msg
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleVerifyOtp() {
    if (!otpConfirmation) return;
    setAuthBusy(true);
    setAuthModalMsg(null);
    try {
      await otpConfirmation.confirm(authOtp.trim());
      setOtpConfirmation(null);
      setAuthOtp('');
      setShowAuthModal(false);
    } catch (err) {
      setAuthModalMsg(err instanceof Error ? err.message : 'Invalid or expired OTP');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleEmailAuth() {
    const email = authEmail.trim();
    if (!email.includes('@') || authPass.length < 6) {
      setAuthModalMsg('Enter valid email and password (min 6 chars).');
      return;
    }
    setAuthBusy(true);
    setAuthModalMsg(null);
    try {
      if (emailMode === 'signup') await signUpWithEmail(emailFullName, email, authPass);
      else await signInWithEmail(email, authPass);
      setShowAuthModal(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setAuthModalMsg(
        msg.includes('operation-not-allowed') || msg.includes('ADMIN_ONLY_OPERATION')
          ? 'Email/Password sign-up needs enabling in Firebase Console. Use Google Sign-In now.'
          : msg
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function lookupUserByPhone() {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    const hash = await computeWebPhoneHash(phoneSearchNumber);
    if (!hash) {
      setBannerError('Enter at least 7 digits of the phone number');
      return;
    }
    try {
      const snap = await getDoc(doc(db, 'phoneIndex', hash));
      if (!snap.exists()) {
        setBannerError('No WhatsChat user found for this number yet.');
        return;
      }
      const data = snap.data() as { uid: string; displayName?: string; photoUrl?: string };
      await openDirectChat({
        uid: data.uid,
        displayName: data.displayName || 'WhatsChat User',
        photoUrl: data.photoUrl || '',
        about: 'Phone contact',
        isOnline: false,
        lastSeenAt: 0,
      });
      setPhoneSearchNumber('');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Phone lookup failed');
    }
  }

  function findSavedContact(peerUid?: string, chatId?: string): SavedContact | undefined {
    if (chatId) {
      const byChat = contacts.find((c) => c.chatId === chatId);
      if (byChat) return byChat;
    }
    return peerUid ? contacts.find((c) => c.peerUid === peerUid) : undefined;
  }

  function isBlockedUid(uid: string): boolean {
    return blockedUsers.some((b) => b.blockedUid === uid);
  }

  function resolveUserDisplay(u: UserProfile) {
    const saved = findSavedContact(u.uid);
    const hidePhoto =
      u.uid !== user?.uid && (u.privacyPhoto === 'nobody' || (u.privacyPhoto === 'contacts' && !saved));
    const hideAbout =
      u.uid !== user?.uid && (u.privacyAbout === 'nobody' || (u.privacyAbout === 'contacts' && !saved));
    const hideLastSeen =
      u.uid !== user?.uid && (u.privacyLastSeen === 'nobody' || (u.privacyLastSeen === 'contacts' && !saved));
    return {
      name: saved?.savedName || u.displayName,
      photoUrl: hidePhoto ? '' : saved?.photoUrl || u.photoUrl || '',
      about: hideAbout ? '' : u.about || 'Hey there! I am using WhatsChat.',
      online: hideLastSeen ? false : Boolean(u.isOnline),
      lastSeenAt: hideLastSeen ? 0 : u.lastSeenAt,
      savedContact: saved,
    };
  }

  function resolveChatDisplay(chat: ChatThread) {
    if (chat.isGroup) {
      const saved = findSavedContact(undefined, chat.id);
      return {
        name: saved?.savedName || chat.title || 'Group Chat',
        photoUrl: saved?.photoUrl || chat.avatarUrl || '',
        peerUid: '',
        online: false,
        lastSeenAt: 0,
        savedContact: saved,
      };
    }
    const uid = user?.uid || '';
    if (chat.id.startsWith('saved_')) {
      const saved = findSavedContact(undefined, chat.id);
      return {
        name: saved?.savedName || chat.title || 'Saved Contact',
        photoUrl: saved?.photoUrl || chat.avatarUrl || '',
        peerUid: '',
        online: false,
        lastSeenAt: 0,
        savedContact: saved,
      };
    }
    const otherUid = chat.participantIds.find((p) => p !== uid) || uid;
    const fromUsers = users.find((u) => u.uid === otherUid);
    const saved = otherUid !== uid ? findSavedContact(otherUid, chat.id) : undefined;
    const uDisp = fromUsers ? resolveUserDisplay(fromUsers) : null;
    return {
      name:
        saved?.savedName ||
        (otherUid === uid
          ? `${fromUsers?.displayName || 'You'} (You)`
          : fromUsers?.displayName || chat.title || 'Contact'),
      photoUrl: saved?.photoUrl || uDisp?.photoUrl || chat.avatarUrl || '',
      peerUid: otherUid,
      online: Boolean(uDisp?.online),
      lastSeenAt: uDisp?.lastSeenAt || 0,
      savedContact: saved,
    };
  }

  const myProfile = useMemo(() => users.find((u) => u.uid === user?.uid) || null, [users, user]);
  const activeChat = useMemo(() => chats.find((c) => c.id === activeChatId) || null, [chats, activeChatId]);
  const activeMeta = activeChat ? resolveChatDisplay(activeChat) : null;

  const isUnreadChat = (c: ChatThread) =>
    Boolean(
      user &&
        c.lastMessageSenderId &&
        c.lastMessageSenderId !== user.uid &&
        (c.lastMessageAt || 0) > (lastReadMap[c.id] || 0)
    );

  const totalUnreadChats = useMemo(() => chats.filter(isUnreadChat).length, [chats, lastReadMap, user]);

  const visibleChats = useMemo(() => {
    const uid = user?.uid || '';
    const q = searchTerm.trim().toLowerCase();
    return chats
      .filter((chat) => {
        const archived = chat.archivedBy?.includes(uid);
        if (chatFilter === 'archived') return archived;
        if (archived) return false;
        if (chatFilter === 'groups' && !chat.isGroup) return false;
        if (chatFilter === 'unread' && !isUnreadChat(chat)) return false;
        if (activeTab === 'communities' && !chat.isGroup) return false;
        if (q) {
          const meta = resolveChatDisplay(chat);
          return meta.name.toLowerCase().includes(q) || (chat.lastMessageText || '').toLowerCase().includes(q);
        }
        return true;
      })
      .sort((a, b) => {
        const aPin = a.pinnedBy?.includes(uid) ? 1 : 0;
        const bPin = b.pinnedBy?.includes(uid) ? 1 : 0;
        if (aPin !== bPin) return bPin - aPin;
        return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
      });
  }, [chats, chatFilter, activeTab, searchTerm, user, users, contacts, lastReadMap]);

  const mergedChatMessages = useMemo(() => {
    const uid = user?.uid || '';
    const activeOptimistic = optimisticMsgs.filter((m) => m.id.startsWith(`opt_${activeChatId}_`));
    const all = [...messages.filter((m) => !m.deletedBy?.includes(uid)), ...activeOptimistic];
    const q = msgSearchQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (m) =>
        m.text.toLowerCase().includes(q) ||
        (m.mediaName || '').toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q)
    );
  }, [messages, optimisticMsgs, activeChatId, msgSearchQuery, user]);

  function emitTyping(isTyping: boolean) {
    if (!user || !activeChat) return;
    const senderName = (myProfile?.displayName || user.displayName || 'User').slice(0, 60);
    wsClientRef.current?.sendTyping(activeChat.id, activeChat.participantIds, senderName, isTyping);
    setDoc(doc(db, 'chats', activeChat.id, 'typing', user.uid), {
      uid: user.uid,
      displayName: senderName,
      isTyping,
      updatedAt: Date.now(),
    }).catch(() => {});
  }

  async function openDirectChat(peer: UserProfile) {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    const sorted = [currentUser.uid, peer.uid].sort();
    const chatId = currentUser.uid === peer.uid ? `self_${currentUser.uid}` : `dm_${sorted[0]}_${sorted[1]}`;
    const participantIds = currentUser.uid === peer.uid ? [currentUser.uid] : sorted;
    const now = Date.now();
    const display = resolveUserDisplay(peer);
    try {
      const chatRef = doc(db, 'chats', chatId);
      if (!(await getDoc(chatRef)).exists()) {
        await setDoc(chatRef, {
          isGroup: false,
          title: display.name.slice(0, 80),
          avatarUrl: (peer.photoUrl || '').slice(0, 200000),
          ownerId: currentUser.uid,
          participantIds,
          lastMessageText: '',
          lastMessageSenderId: currentUser.uid,
          lastMessageAt: now,
          pinnedBy: [],
          archivedBy: [],
          mutedBy: [],
          createdAt: now,
        });
      }
      setActiveChatId(chatId);
      setActiveTab('chats');
      setShowNewChatModal(false);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to open chat');
    }
  }

  async function openSavedContactChat(saved: SavedContact) {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    if (saved.peerUid) {
      const peer = users.find((u) => u.uid === saved.peerUid);
      if (peer) {
        await openDirectChat(peer);
        return;
      }
    }
    let chatId = saved.chatId;
    const now = Date.now();
    if (!chatId) {
      chatId = `saved_${currentUser.uid}_${now}`;
      await setDoc(doc(db, 'chats', chatId), {
        isGroup: false,
        title: saved.savedName.slice(0, 80),
        avatarUrl: (saved.photoUrl || '').slice(0, 200000),
        ownerId: currentUser.uid,
        participantIds: [currentUser.uid],
        lastMessageText: saved.note ? `Saved contact · ${saved.note}`.slice(0, 500) : 'Saved contact',
        lastMessageSenderId: currentUser.uid,
        lastMessageAt: now,
        pinnedBy: [],
        archivedBy: [],
        mutedBy: [],
        createdAt: now,
      });
      await updateDoc(doc(db, 'users', currentUser.uid, 'contacts', saved.id), { chatId, updatedAt: now });
    }
    setActiveChatId(chatId);
    setActiveTab('chats');
    setShowNewChatModal(false);
  }

  async function sendMessage(
    overrideText?: string,
    messageType: MessageKind = 'text',
    extraMedia?: {
      mediaData?: string;
      mediaName?: string;
      mediaMime?: string;
      mediaSize?: number;
      mediaDurationMs?: number;
      chunkCount?: number;
      lat?: number;
      lng?: number;
      forwardedFrom?: string;
      targetChatId?: string;
    }
  ): Promise<string | null> {
    const currentUser = await ensureSignedIn();
    const targetChatId = extraMedia?.targetChatId || activeChatId;
    if (!currentUser || !targetChatId) return null;

    const targetChat = chats.find((c) => c.id === targetChatId);
    const targetPeerUid =
      targetChatId === activeChatId
        ? activeMeta?.peerUid
        : targetChat && !targetChat.isGroup
          ? targetChat.participantIds.find((p) => p !== currentUser.uid)
          : '';
    if (targetPeerUid && isBlockedUid(targetPeerUid)) {
      setBannerError('You blocked this user. Unblock in Settings to send messages.');
      return null;
    }

    const text = (overrideText ?? draftText).trim().slice(0, 2000);
    if (!text) return null;

    const now = Date.now();
    const senderName = (myProfile?.displayName || currentUser.displayName || 'You').slice(0, 80);

    // Handle editing existing message
    if (editingMsg && !overrideText) {
      try {
        await updateDoc(doc(db, 'chats', targetChatId, 'messages', editingMsg.id), {
          text,
          editedAt: now,
        });
        setEditingMsg(null);
        setDraftText('');
        return editingMsg.id;
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Failed to edit message');
        return null;
      }
    }

    // Optimistic local UI entry for instant WhatsApp-speed send!
    const tempId = `opt_${targetChatId}_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const optMsg: ChatMessage = {
      id: tempId,
      senderId: currentUser.uid,
      senderName,
      text,
      messageType,
      replyToId: replyTo?.id,
      replyToText: replyTo ? replyTo.text.slice(0, 200) : '',
      replyToSender: replyTo ? replyTo.senderName.slice(0, 80) : '',
      forwardedFrom: extraMedia?.forwardedFrom,
      mediaData: extraMedia?.mediaData,
      mediaName: extraMedia?.mediaName,
      mediaMime: extraMedia?.mediaMime,
      mediaSize: extraMedia?.mediaSize,
      mediaDurationMs: extraMedia?.mediaDurationMs,
      chunkCount: extraMedia?.chunkCount,
      lat: extraMedia?.lat,
      lng: extraMedia?.lng,
      reaction: '',
      readBy: [currentUser.uid],
      createdAt: now,
      pendingStatus: navigator.onLine ? 'sending' : 'queued',
    };
    setOptimisticMsgs((prev) => [...prev, optMsg]);
    if (!overrideText) setDraftText('');
    const capturedReply = replyTo;
    setReplyTo(null);
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
    setSmartSuggestions([]);
    emitTyping(false);

    if (!navigator.onLine) {
      queueOfflineMessage({
        tempId,
        chatId: targetChatId,
        text,
        messageType,
        replyToId: capturedReply?.id,
        replyToText: capturedReply?.text.slice(0, 200),
        replyToSender: capturedReply?.senderName.slice(0, 80),
        forwardedFrom: extraMedia?.forwardedFrom,
        lat: extraMedia?.lat,
        lng: extraMedia?.lng,
        createdAt: now,
      });
      return tempId;
    }

    try {
      const chatRef = doc(db, 'chats', targetChatId);
      const chatSnap = await getDoc(chatRef);
      const previewText =
        messageType === 'image'
          ? `📷 ${text}`
          : messageType === 'video'
            ? `🎬 ${text}`
            : messageType === 'voice'
              ? `🎤 ${text}`
              : messageType === 'file'
                ? `📄 ${text}`
                : messageType === 'location'
                  ? `📍 ${text}`
                  : text;

      if (!chatSnap.exists()) {
        const dmParts = targetChatId.startsWith('dm_') ? targetChatId.split('_') : [];
        const fallbackParticipants =
          dmParts.length === 3 && dmParts[1] && dmParts[2]
            ? Array.from(new Set([dmParts[1], dmParts[2]])).sort()
            : [currentUser.uid];
        await setDoc(chatRef, {
          isGroup: false,
          title: senderName,
          avatarUrl: '',
          ownerId: currentUser.uid,
          participantIds: fallbackParticipants,
          lastMessageText: previewText.slice(0, 500),
          lastMessageSenderId: currentUser.uid,
          lastMessageAt: now,
          pinnedBy: [],
          archivedBy: [],
          mutedBy: [],
          createdAt: now,
        });
      }

      const msgRef = await addDoc(collection(db, 'chats', targetChatId, 'messages'), {
        senderId: currentUser.uid,
        senderName,
        text,
        messageType,
        replyToId: capturedReply?.id || '',
        replyToText: capturedReply ? capturedReply.text.slice(0, 200) : '',
        replyToSender: capturedReply ? capturedReply.senderName.slice(0, 80) : '',
        forwardedFrom: (extraMedia?.forwardedFrom || '').slice(0, 80),
        mediaData: (extraMedia?.mediaData || '').slice(0, 450000),
        mediaName: (extraMedia?.mediaName || '').slice(0, 120),
        mediaMime: (extraMedia?.mediaMime || '').slice(0, 120),
        mediaSize: Math.max(0, Math.round(extraMedia?.mediaSize || 0)),
        mediaDurationMs: Math.max(0, Math.round(extraMedia?.mediaDurationMs || 0)),
        chunkCount: Math.max(0, Math.round(extraMedia?.chunkCount || 0)),
        lat: extraMedia?.lat || 0,
        lng: extraMedia?.lng || 0,
        reaction: '',
        reactions: {},
        readBy: [currentUser.uid],
        deliveredTo: [currentUser.uid],
        deletedBy: [],
        deletedForAll: false,
        editedAt: 0,
        createdAt: now,
      });

      if (chatSnap.exists()) {
        await updateDoc(chatRef, {
          lastMessageText: previewText.slice(0, 500),
          lastMessageSenderId: currentUser.uid,
          lastMessageAt: now,
        });
      }

      setOptimisticMsgs((prev) => prev.filter((m) => m.id !== tempId));

      dispatchPushNotification({
        chatId: targetChatId,
        messageId: msgRef.id,
        senderName,
        body: notifPreview ? previewText : 'New XOG message',
        messageType,
      });

      return msgRef.id;
    } catch (err) {
      setOptimisticMsgs((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, pendingStatus: 'failed' } : m))
      );
      setBannerError(err instanceof Error ? err.message : 'Message send failed');
      return null;
    }
  }

  async function uploadChunkedPayload(
    file: Blob,
    name: string,
    mime: string,
    messageType: MessageKind,
    caption: string,
    extra: { thumbDataUrl?: string; durationMs?: number } = {}
  ) {
    const currentUser = await ensureSignedIn();
    if (!currentUser || !activeChatId) return;
    setBannerError(null);
    setFailedUploadRetry(null);
    uploadCancelRef.current = false;

    if (file.size <= 0) {
      setBannerError(`Cannot send empty 0-byte file (${name}).`);
      return;
    }
    if (file.size > MAX_CHUNKED_BYTES) {
      setBannerError(`File too large (${formatBytes(file.size)}). Max size is 20 MB per transfer.`);
      return;
    }

    const totalChunks = Math.ceil(file.size / RAW_CHUNK_BYTES);
    if (totalChunks < 1 || totalChunks > 65) {
      setBannerError('File exceeds 65-chunk safe limit.');
      return;
    }

    const runUpload = async () => {
      try {
        setUploadProgress(`Preparing ${name}...`);
        const msgId = await sendMessage(caption || name, messageType, {
          mediaData: extra.thumbDataUrl || '',
          mediaName: name.slice(0, 120),
          mediaMime: mime.slice(0, 120),
          mediaSize: file.size,
          mediaDurationMs: extra.durationMs || 0,
          chunkCount: totalChunks,
        });
        if (!msgId || msgId.startsWith('opt_')) return;

        const now = Date.now();
        for (let i = 0; i < totalChunks; i++) {
          if (uploadCancelRef.current) {
            await deleteDoc(doc(db, 'chats', activeChatId, 'messages', msgId)).catch(() => {});
            setUploadProgress('Upload cancelled.');
            window.setTimeout(() => setUploadProgress(null), 1500);
            return;
          }
          setUploadProgress(`Uploading ${name} (${i + 1}/${totalChunks})...`);
          const sliceBlob = file.slice(i * RAW_CHUNK_BYTES, (i + 1) * RAW_CHUNK_BYTES);
          const buf = new Uint8Array(await sliceBlob.arrayBuffer());
          const b64 = uint8ToBase64(buf);
          await setDoc(
            doc(
              db,
              'chats',
              activeChatId,
              'messages',
              msgId,
              'chunks',
              `chunk_${String(i).padStart(3, '0')}`
            ),
            {
              index: i,
              senderId: currentUser.uid,
              data: b64,
              createdAt: now,
            }
          );
        }
        setUploadProgress(null);
      } catch (err) {
        setUploadProgress(null);
        setFailedUploadRetry(() => runUpload);
        setBannerError(err instanceof Error ? err.message : `Upload failed for ${name}`);
      }
    };

    await runUpload();
  }

  async function handleSendImageFiles(files: FileList | Blob[], captionOverride?: string) {
    const currentUser = await ensureSignedIn();
    if (!currentUser || !activeChatId) return;
    setShowAttachMenu(false);
    const list = Array.from(files);
    for (let idx = 0; idx < list.length; idx++) {
      const f = list[idx];
      const fileName = f instanceof File ? f.name : `Camera_${Date.now()}.jpg`;
      setUploadProgress(`Compressing photo ${idx + 1}/${list.length}...`);
      try {
        const dataUrl = await compressImageFileToDataUrl(f, 960, 420000);
        await sendMessage(captionOverride || draftText.trim() || fileName, 'image', {
          mediaData: dataUrl,
          mediaName: fileName.slice(0, 120),
          mediaMime: 'image/jpeg',
          mediaSize: dataUrl.length,
        });
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Failed to send image');
      }
    }
    setUploadProgress(null);
  }

  async function handleSendVideoFile(file: Blob, captionOverride?: string) {
    const fileName = file instanceof File ? file.name : `Camera_Video_${Date.now()}.webm`;
    const mime = (file.type || 'video/mp4').split(';')[0];
    setUploadProgress('Generating video preview...');
    const meta = await extractVideoMetadata(file);
    await uploadChunkedPayload(file, fileName, mime, 'video', captionOverride || draftText.trim() || fileName, {
      thumbDataUrl: meta.thumbDataUrl,
      durationMs: meta.durationMs,
    });
  }

  async function handleSendDocumentFiles(files: FileList) {
    setShowAttachMenu(false);
    for (const f of Array.from(files)) {
      await uploadChunkedPayload(
        f,
        f.name,
        f.type || 'application/octet-stream',
        'file',
        f.name
      );
    }
  }

  async function toggleVoiceRecording(cancelOnly = false) {
    if (isRecording) {
      const handle = recHandleRef.current;
      recHandleRef.current = null;
      setIsRecording(false);
      setRecSeconds(0);
      if (!handle) return;
      if (cancelOnly) {
        handle.cancel();
        return;
      }
      try {
        const res = await handle.stop();
        const bytes = new Uint8Array(await res.blob.arrayBuffer());
        const cleanMime = res.mimeType.includes('mp4')
          ? 'audio/mp4'
          : res.mimeType.includes('ogg')
            ? 'audio/ogg'
            : 'audio/webm';
        const b64Uri = `data:${cleanMime};base64,${uint8ToBase64(bytes)}`;
        const fileName = `Voice_${formatDuration(res.durationMs).replace(':', '-')}.${
          cleanMime.split('/')[1]
        }`;
        if (b64Uri.length <= 440000) {
          await sendMessage(`Voice message (${formatDuration(res.durationMs)})`, 'voice', {
            mediaData: b64Uri,
            mediaName: fileName,
            mediaMime: cleanMime,
            mediaSize: res.blob.size,
            mediaDurationMs: res.durationMs,
          });
        } else {
          await uploadChunkedPayload(
            res.blob,
            fileName,
            cleanMime,
            'voice',
            `Voice message (${formatDuration(res.durationMs)})`,
            { durationMs: res.durationMs }
          );
        }
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Voice recording failed');
      }
      return;
    }

    const u = await ensureSignedIn();
    if (!u || !activeChatId) return;
    try {
      const handle = await startAudioRecording();
      recHandleRef.current = handle;
      setRecSeconds(0);
      setIsRecording(true);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Microphone access denied');
    }
  }

  async function sendRealLocation() {
    setShowAttachMenu(false);
    try {
      setUploadProgress('Getting exact GPS location...');
      const coords = await getCurrentGpsCoordinates();
      setUploadProgress(null);
      await sendMessage(
        `📍 Live Location (${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)})`,
        'location',
        { lat: coords.lat, lng: coords.lng }
      );
    } catch (err) {
      setUploadProgress(null);
      setBannerError(err instanceof Error ? err.message : 'Could not fetch GPS location');
    }
  }

  async function fetchChunkedBlobUrl(msg: ChatMessage): Promise<{ url: string; blob: Blob } | null> {
    if (!activeChatId) return null;
    if (decryptedMediaUrls[msg.id]) {
      const resp = await fetch(decryptedMediaUrls[msg.id]);
      return { url: decryptedMediaUrls[msg.id], blob: await resp.blob() };
    }
    if (msg.mediaData && msg.messageType === 'voice') {
      return { url: msg.mediaData, blob: await (await fetch(msg.mediaData)).blob() };
    }
    setLoadingMediaId(msg.id);
    try {
      const snap = await getDocs(
        query(collection(db, 'chats', activeChatId, 'messages', msg.id, 'chunks'), orderBy('index', 'asc'))
      );
      if (snap.empty) {
        setBannerError('File chunks still uploading or unavailable.');
        return null;
      }
      const parts = snap.docs.map((d) => {
        const bytes = base64ToUint8(String(d.data().data || ''));
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      });
      const blob = new Blob(parts, { type: msg.mediaMime || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      setDecryptedMediaUrls((prev) => ({ ...prev, [msg.id]: url }));
      return { url, blob };
    } finally {
      setLoadingMediaId(null);
    }
  }

  async function openVideoMessage(msg: ChatMessage) {
    const res = await fetchChunkedBlobUrl(msg);
    if (!res) return;
    const defaultName = msg.mediaName || `XOG_Video_${Date.now()}.mp4`;
    setSaveMediaFileName(defaultName);
    setViewingVideo({ url: res.url, name: defaultName });
  }

  async function downloadDocumentOrMedia(msg: ChatMessage, openInTab = false) {
    const res = await fetchChunkedBlobUrl(msg);
    if (!res) return;
    if (openInTab) {
      window.open(res.url, '_blank', 'noopener,noreferrer');
      return;
    }
    triggerDownload(res.url, msg.mediaName || 'XOG_File', 'bin');
  }

  function triggerDownload(url: string, rawName: string, fallbackExt: string) {
    const clean = (rawName || `xog_media_${Date.now()}`).trim().replace(/[\\/:*?"<>|]/g, '_');
    const finalName = clean.includes('.') ? clean : `${clean}.${fallbackExt}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = finalName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function reactToMessage(msg: ChatMessage, emoji: string) {
    if (!activeChatId || !auth.currentUser) return;
    const uid = auth.currentUser.uid;
    const existing = msg.reactions?.[uid] || '';
    const remove = existing === emoji || !emoji;
    await updateDoc(doc(db, 'chats', activeChatId, 'messages', msg.id), {
      [`reactions.${uid}`]: remove ? deleteField() : emoji.slice(0, 16),
    }).catch((err) => setBannerError(err.message));
  }

  async function deleteMessageForMe(msgId: string) {
    if (!activeChatId || !user) return;
    await updateDoc(doc(db, 'chats', activeChatId, 'messages', msgId), {
      deletedBy: arrayUnion(user.uid),
    }).catch((err) => setBannerError(err.message));
  }

  async function deleteMessageForEveryone(msg: ChatMessage) {
    if (!activeChatId || !user || msg.senderId !== user.uid) return;
    await updateDoc(doc(db, 'chats', activeChatId, 'messages', msg.id), {
      text: 'This message was deleted',
      deletedForAll: true,
      mediaData: '',
      mediaName: '',
      mediaMime: '',
      mediaSize: 0,
      mediaDurationMs: 0,
      chunkCount: 0,
      editedAt: Date.now(),
    }).catch((err) => setBannerError(err.message));
  }

  async function toggleStarMessage(msg: ChatMessage) {
    if (!user || !activeChatId) return;
    const existing = starred.find((s) => s.messageId === msg.id);
    if (existing) {
      await deleteDoc(doc(db, 'users', user.uid, 'starred', existing.id)).catch(() => {});
    } else {
      await setDoc(doc(db, 'users', user.uid, 'starred', msg.id), {
        ownerId: user.uid,
        chatId: activeChatId,
        messageId: msg.id,
        senderName: msg.senderName.slice(0, 80),
        text: msg.text.slice(0, 500),
        messageType: msg.messageType,
        createdAt: msg.createdAt,
      }).catch(() => {});
    }
  }

  async function bulkDeleteSelected() {
    if (!selectedMsgIds.length) return;
    for (const id of selectedMsgIds) {
      const m = messages.find((x) => x.id === id);
      if (m && m.senderId === user?.uid && !m.deletedForAll) {
        await deleteMessageForEveryone(m);
      } else {
        await deleteMessageForMe(id);
      }
    }
    setSelectedMsgIds([]);
  }

  async function forwardToChat(targetChatId: string) {
    if (!forwardingMsgs || !activeChatId || !user) return;
    const safeMsgs = forwardingMsgs.filter((m) => m.messageType !== 'system' && !m.deletedForAll);
    for (const m of safeMsgs) {
      const chunkSnap =
        (m.chunkCount || 0) > 0
          ? await getDocs(
              query(collection(db, 'chats', activeChatId, 'messages', m.id, 'chunks'), orderBy('index', 'asc'))
            ).catch(() => null)
          : null;
      const chunkDocs = chunkSnap ? chunkSnap.docs : [];
      const newMsgId = await sendMessage(m.text, m.messageType, {
        mediaData: m.mediaData,
        mediaName: m.mediaName,
        mediaMime: m.mediaMime,
        mediaSize: m.mediaSize,
        mediaDurationMs: m.mediaDurationMs,
        chunkCount: chunkDocs.length,
        lat: m.lat,
        lng: m.lng,
        forwardedFrom: m.senderName,
        targetChatId,
      });
      if (newMsgId && !newMsgId.startsWith('opt_') && chunkDocs.length > 0) {
        const now = Date.now();
        for (let i = 0; i < chunkDocs.length; i++) {
          const d = chunkDocs[i].data();
          await setDoc(
            doc(
              db,
              'chats',
              targetChatId,
              'messages',
              newMsgId,
              'chunks',
              `chunk_${String(i).padStart(3, '0')}`
            ),
            {
              index: i,
              senderId: user.uid,
              data: String(d.data || ''),
              createdAt: now,
            }
          );
        }
      }
    }
    setForwardingMsgs(null);
    setSelectedMsgIds([]);
    setActiveChatId(targetChatId);
  }

  async function toggleListFlag(chat: ChatThread, field: 'pinnedBy' | 'archivedBy' | 'mutedBy') {
    if (!user) return;
    const current = chat[field] || [];
    const has = current.includes(user.uid);
    const next = has ? current.filter((x) => x !== user.uid) : [...current, user.uid];
    await updateDoc(doc(db, 'chats', chat.id), { [field]: next }).catch((e) =>
      setBannerError(e instanceof Error ? e.message : 'Update failed')
    );
  }

  async function runInChatAi(mode: 'summarize' | 'smart_replies' | 'grammar' | 'translate' | 'search', extraText?: string) {
    setAiBusy(true);
    setAiQuickOutput(null);
    try {
      const ctx = messages.slice(-25).map((m) => ({ sender: m.senderName, text: m.text }));
      const res = await callAiAssist({
        mode,
        prompt: extraText || draftText,
        targetLang: 'Hindi',
        messagesContext: ctx,
      });
      if (mode === 'smart_replies' && res.suggestions?.length) {
        setSmartSuggestions(res.suggestions);
      } else if (mode === 'grammar') {
        setDraftText(res.answer);
        setAiQuickOutput('Grammar improved in message box!');
      } else {
        setAiQuickOutput(res.answer);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'AI request error');
    } finally {
      setAiBusy(false);
    }
  }

  function exportActiveChatText() {
    if (!activeChat || !activeMeta) return;
    const lines = messages.map(
      (m) => `[${new Date(m.createdAt).toLocaleString()}] ${m.senderName}: ${m.text}`
    );
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `XOG_${activeMeta.name}.txt`, 'txt');
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function handleExportBackup() {
    const payload = {
      exportedAt: Date.now(),
      app: 'WhatsChat · XOG',
      chats,
      contacts,
      starred,
      activeMessages: messages,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `XOG_Backup_${new Date().toISOString().slice(0, 10)}.json`, 'json');
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function handleImportBackup(file: File) {
    if (!user) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text) as { activeMessages?: { text?: string; senderName?: string }[] };
      const count = Array.isArray(data.activeMessages) ? data.activeMessages.length : 0;
      const summaryLines = (data.activeMessages || [])
        .slice(-15)
        .map((m) => `• ${m.senderName || 'User'}: ${m.text || ''}`)
        .join('\n');
      await sendMessage(
        `📦 Restored backup (${count} messages):\n${summaryLines.slice(0, 1500)}`,
        'text',
        { targetChatId: `self_${user.uid}` }
      );
      setActiveChatId(`self_${user.uid}`);
      setShowSettingsModal(false);
    } catch {
      setBannerError('Invalid backup JSON file.');
    }
  }

  async function blockUser(peerUid: string, peerName: string) {
    if (!user || !peerUid || peerUid === user.uid) return;
    try {
      await setDoc(doc(db, 'users', user.uid, 'blocked', peerUid), {
        ownerId: user.uid,
        blockedUid: peerUid,
        displayName: (peerName.trim() || 'User').slice(0, 80),
        createdAt: Date.now(),
      });
      await setDoc(
        doc(db, 'users_private', user.uid),
        {
          uid: user.uid,
          email: (privateEmail || user.email || '').slice(0, 320),
          blockedUids: arrayUnion(peerUid),
          updatedAt: Date.now(),
        },
        { merge: true }
      ).catch(() => {});
      setBannerError(`${peerName} blocked.`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Block failed');
    }
  }

  async function submitAbuseReport() {
    if (!user || !reportingPeer || reportingPeer.uid === user.uid) return;
    const cleanReason = (reportReason.trim() || 'Spam or abusive behavior').slice(0, 120);
    try {
      await addDoc(collection(db, 'reports'), {
        reporterId: user.uid,
        reportedUid: reportingPeer.uid,
        chatId: (activeChatId || '').slice(0, 140),
        reason: cleanReason,
        details: `Reported via chat with ${reportingPeer.name}`.slice(0, 500),
        createdAt: Date.now(),
      });
      setReportingPeer(null);
      setUploadProgress('Report submitted cleanly.');
      window.setTimeout(() => setUploadProgress(null), 2200);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not submit report');
    }
  }

  function openSaveContactDialog(opts?: {
    existing?: SavedContact;
    peerUid?: string;
    defaultName?: string;
    defaultPhoto?: string;
    chatId?: string;
  }) {
    const existing = opts?.existing || findSavedContact(opts?.peerUid, opts?.chatId);
    setEditingContactId(existing?.id || null);
    setContactPeerUid(existing?.peerUid ?? opts?.peerUid ?? '');
    setContactSavedName(existing?.savedName || opts?.defaultName || '');
    setContactNote(existing?.note || '');
    setContactPhoto(existing?.photoUrl || opts?.defaultPhoto || '');
    setContactChatId(existing?.chatId || opts?.chatId || '');
    setShowSaveContactModal(true);
  }

  async function saveContactEntry() {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    const cleanName = contactSavedName.trim().slice(0, 80);
    if (!cleanName) {
      setBannerError('Contact name is required.');
      return;
    }
    const now = Date.now();
    let finalChatId = contactChatId;
    if (!contactPeerUid && !finalChatId) finalChatId = `saved_${currentUser.uid}_${now}`;
    try {
      if (finalChatId && finalChatId.startsWith('saved_')) {
        const chatRef = doc(db, 'chats', finalChatId);
        const existingChat = await getDoc(chatRef);
        if (!existingChat.exists()) {
          await setDoc(chatRef, {
            isGroup: false,
            title: cleanName,
            avatarUrl: contactPhoto.slice(0, 200000),
            ownerId: currentUser.uid,
            participantIds: [currentUser.uid],
            lastMessageText: contactNote ? `Saved: ${contactNote}`.slice(0, 500) : 'Saved contact',
            lastMessageSenderId: currentUser.uid,
            lastMessageAt: now,
            pinnedBy: [],
            archivedBy: [],
            mutedBy: [],
            createdAt: now,
          });
        } else if (existingChat.data().ownerId === currentUser.uid) {
          await updateDoc(chatRef, { title: cleanName, avatarUrl: contactPhoto.slice(0, 200000) });
        }
      }
      const basePayload = {
        savedName: cleanName,
        note: contactNote.trim().slice(0, 140),
        photoUrl: contactPhoto.slice(0, 200000),
        chatId: finalChatId.slice(0, 140),
        updatedAt: now,
      };
      if (editingContactId) {
        await updateDoc(doc(db, 'users', currentUser.uid, 'contacts', editingContactId), basePayload);
      } else {
        const docId = contactPeerUid ? `peer_${contactPeerUid}` : `c_${now}`;
        await setDoc(doc(db, 'users', currentUser.uid, 'contacts', docId), {
          ownerId: currentUser.uid,
          peerUid: contactPeerUid.slice(0, 128),
          ...basePayload,
          createdAt: now,
        });
      }
      setShowSaveContactModal(false);
      if (finalChatId) {
        setActiveChatId(finalChatId);
        setShowNewChatModal(false);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to save contact');
    }
  }

  async function createGroupChat() {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    const cleanTitle = groupTitle.trim().slice(0, 80);
    if (!cleanTitle) return;
    const participantIds = Array.from(new Set([currentUser.uid, ...selectedGroupUids])).slice(0, 100);
    const now = Date.now();
    const myName = (myProfile?.displayName || currentUser.displayName || 'You').slice(0, 80);
    try {
      const created = await addDoc(collection(db, 'chats'), {
        isGroup: true,
        title: cleanTitle,
        description: '',
        avatarUrl: groupAvatar.slice(0, 200000),
        ownerId: currentUser.uid,
        adminIds: [currentUser.uid],
        participantIds,
        onlyAdminsCanSend: false,
        onlyAdminsEditInfo: false,
        inviteCode: `XOG${String(now).slice(-5)}`,
        lastMessageText: `${myName} created group "${cleanTitle}"`.slice(0, 500),
        lastMessageSenderId: currentUser.uid,
        lastMessageAt: now,
        pinnedBy: [],
        archivedBy: [],
        mutedBy: [],
        createdAt: now,
      });
      await addDoc(collection(db, 'chats', created.id, 'messages'), {
        senderId: currentUser.uid,
        senderName: myName,
        text: `Created group "${cleanTitle}"`.slice(0, 2000),
        messageType: 'system',
        replyToText: '',
        replyToSender: '',
        reaction: '',
        readBy: [currentUser.uid],
        deliveredTo: [currentUser.uid],
        createdAt: now,
      });
      setGroupTitle('');
      setGroupAvatar('');
      setSelectedGroupUids([]);
      setShowNewGroupModal(false);
      setActiveChatId(created.id);
      setActiveTab('chats');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Group create failed');
    }
  }

  async function saveProfileSettings() {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    const now = Date.now();
    const displayName = (nameInput.trim() || currentUser.displayName || 'User').slice(0, 80);
    const about = (aboutInput.trim() || 'Hey there! I am using WhatsChat.').slice(0, 140);
    const photoUrl = myPhotoInput.startsWith('data:image/') ? myPhotoInput.slice(0, 200000) : myPhotoInput.slice(0, 500);
    const cleanPhone = myPhoneInput.trim().slice(0, 24);
    try {
      await updateDoc(doc(db, 'users', currentUser.uid), {
        displayName,
        about,
        photoUrl,
        isOnline: privacyLastSeen !== 'nobody',
        lastSeenAt: privacyLastSeen === 'nobody' ? 0 : now,
        privacyLastSeen,
        privacyPhoto,
        privacyAbout,
        readReceiptsEnabled,
      });
      await setDoc(
        doc(db, 'users_private', currentUser.uid),
        {
          uid: currentUser.uid,
          email: (privateEmail || currentUser.email || '').slice(0, 320),
          phone: cleanPhone,
          updatedAt: now,
        },
        { merge: true }
      );
      if (cleanPhone) {
        const hash = await computeWebPhoneHash(cleanPhone);
        if (hash) {
          await setDoc(doc(db, 'phoneIndex', hash), {
            uid: currentUser.uid,
            displayName,
            photoUrl,
            updatedAt: now,
          });
        }
      }
      setShowSettingsModal(false);
      setUploadProgress('Profile, privacy & number saved!');
      window.setTimeout(() => setUploadProgress(null), 2200);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to save profile');
    }
  }

  async function publishStatus() {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return;
    const caption = (statusCaption.trim() || (statusMedia ? 'Photo update' : '')).slice(0, 300);
    if (!caption) return;
    const now = Date.now();
    await addDoc(collection(db, 'statusUpdates'), {
      ownerId: currentUser.uid,
      isPublic: true,
      authorName: (myProfile?.displayName || currentUser.displayName || 'You').slice(0, 80),
      authorPhotoUrl: (myProfile?.photoUrl || currentUser.photoURL || '').slice(0, 200000),
      caption,
      bgColor: statusBg,
      mediaData: statusMedia.slice(0, 450000),
      viewedBy: [currentUser.uid],
      createdAt: now,
      expiresAt: now + 24 * 60 * 60 * 1000,
    });
    setStatusCaption('');
    setStatusMedia('');
    setShowStatusModal(false);
  }

  const filteredDirectory = useMemo(() => {
    const q = contactEmailSearch.trim().toLowerCase();
    return users.filter((u) => {
      const disp = resolveUserDisplay(u);
      return !q || disp.name.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q);
    });
  }, [users, contacts, contactEmailSearch]);

  const filteredManualContacts = useMemo(() => {
    const q = contactEmailSearch.trim().toLowerCase();
    return contacts.filter(
      (c) => !c.peerUid && (!q || c.savedName.toLowerCase().includes(q) || (c.note || '').toLowerCase().includes(q))
    );
  }, [contacts, contactEmailSearch]);

  const wallpaperClass =
    wallpaper === 'grid' ? 'wp-grid' : wallpaper === 'waves' ? 'wp-waves' : '';

  return (
    <div className="wa-shell">
      {/* Hidden pickers */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length) handleSendImageFiles(files);
          e.target.value = '';
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        multiple
        style={{ display: 'none' }}
        onChange={async (e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          for (const f of files) await handleSendVideoFile(f);
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_DOCUMENT_EXTENSIONS}
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length) handleSendDocumentFiles(files);
          e.target.value = '';
        }}
      />
      <input
        ref={dpInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const url = await compressImageFileToDataUrl(f, 280, 180000);
            if (customAvatarCallbackRef.current) {
              customAvatarCallbackRef.current(url);
              customAvatarCallbackRef.current = null;
              return;
            }
            setMyPhotoInput(url);
            if (auth.currentUser) {
              await updateDoc(doc(db, 'users', auth.currentUser.uid), {
                photoUrl: url.slice(0, 200000),
                lastSeenAt: Date.now(),
              });
              setUploadProgress('DP auto-saved!');
              window.setTimeout(() => setUploadProgress(null), 1800);
            }
          } catch (err) {
            setBannerError(err instanceof Error ? err.message : 'Image load failed');
          }
        }}
      />
      <input
        ref={contactDpInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) setContactPhoto(await compressImageFileToDataUrl(f, 280, 180000));
        }}
      />
      <input
        ref={groupDpInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) setGroupAvatar(await compressImageFileToDataUrl(f, 280, 180000));
        }}
      />
      <input
        ref={statusImgInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) setStatusMedia(await compressImageFileToDataUrl(f, 800, 380000));
        }}
      />

      {/* Desktop Left Navigation Rail */}
      <aside className="wa-rail">
        <div className="wa-rail-group">
          <div className="wa-logo-pill" title="XOG WhatsChat">
            <img src="/logo.png" alt="XOG" />
          </div>
          <button
            className={`wa-rail-btn ${activeTab === 'chats' ? 'active' : ''}`}
            onClick={() => setActiveTab('chats')}
            title="Chats"
          >
            <MessageSquare size={21} />
            {totalUnreadChats > 0 && <span className="wa-badge-dot">{totalUnreadChats}</span>}
          </button>
          <button
            className={`wa-rail-btn ${activeTab === 'updates' ? 'active' : ''}`}
            onClick={() => setActiveTab('updates')}
            title="Updates"
          >
            <CircleDashed size={21} />
          </button>
          <button
            className={`wa-rail-btn ${activeTab === 'communities' ? 'active' : ''}`}
            onClick={() => setActiveTab('communities')}
            title="Groups"
          >
            <Users size={21} />
          </button>
          <button
            className={`wa-rail-btn ${activeTab === 'calls' ? 'active' : ''}`}
            onClick={() => setActiveTab('calls')}
            title="Calls"
          >
            <PhoneCall size={21} />
          </button>
          <button
            className={`wa-rail-btn ${activeTab === 'ai' ? 'active' : ''}`}
            onClick={async () => {
              const u = await ensureSignedIn();
              if (u) setActiveTab('ai');
            }}
            title="XOG Gemini AI"
          >
            <Sparkles size={21} />
          </button>
        </div>

        <div className="wa-rail-group">
          <button
            className="wa-rail-btn"
            onClick={() => setDarkMode((d) => !d)}
            title={darkMode ? 'White Mode' : 'Black Mode'}
          >
            {darkMode ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <button
            className="wa-rail-btn"
            onClick={() => setShowSettingsModal(true)}
            title="Settings, Privacy, QR & Backup"
          >
            <Settings size={19} />
          </button>
          {user && (
            <button
              className="wa-rail-btn"
              onClick={async () => {
                await updateDoc(doc(db, 'users', user.uid), { isOnline: false, lastSeenAt: Date.now() }).catch(() => {});
                signOutUser();
              }}
              title="Sign out"
            >
              <LogOut size={18} />
            </button>
          )}
        </div>
      </aside>

      {/* Sidebar */}
      {activeTab !== 'ai' && (
        <section className={`wa-sidebar ${activeChatId ? 'hidden-mobile' : ''}`}>
          <header className="wa-sidebar-header">
            <div className="wa-brand-wrap">
              <div className="wa-logo-pill" style={{ width: 32, height: 32, borderRadius: 8 }}>
                <img src="/logo.png" alt="XOG" />
              </div>
              <span className="wa-brand-title">
                {activeTab === 'chats' && 'WhatsChat'}
                {activeTab === 'updates' && 'Updates'}
                {activeTab === 'communities' && 'Groups'}
                {activeTab === 'calls' && 'Calls'}
              </span>
            </div>
            <div className="wa-icon-actions">
              <button
                className="wa-icon-btn"
                title="XOG Gemini AI"
                onClick={async () => {
                  const u = await ensureSignedIn();
                  if (u) setActiveTab('ai');
                }}
              >
                <Sparkles size={19} />
              </button>
              <button
                className="wa-icon-btn"
                title="Save Contact"
                onClick={async () => {
                  const u = await ensureSignedIn();
                  if (u) openSaveContactDialog();
                }}
              >
                <UserPlus size={19} />
              </button>
              <button
                className="wa-icon-btn"
                title="Settings & Privacy"
                onClick={() => setShowSettingsModal(true)}
              >
                <Settings size={19} />
              </button>
            </div>
          </header>

          {bannerError && (
            <div className="wa-error-bar">
              <span>{bannerError}</span>
              <div style={{ display: 'flex', gap: 6 }}>
                {failedUploadRetry && (
                  <button
                    className="wa-mini-btn"
                    style={{ fontWeight: 700 }}
                    onClick={() => {
                      const fn = failedUploadRetry;
                      setFailedUploadRetry(null);
                      fn();
                    }}
                  >
                    Retry
                  </button>
                )}
                <button className="wa-mini-btn" onClick={() => setBannerError(null)}>
                  <X size={16} />
                </button>
              </div>
            </div>
          )}

          {uploadProgress && (
            <div className="wa-auth-banner" style={{ fontSize: 12.5, fontWeight: 600 }}>
              <span>{uploadProgress}</span>
              <button
                className="wa-mini-btn"
                onClick={() => {
                  uploadCancelRef.current = true;
                }}
              >
                Cancel
              </button>
            </div>
          )}

          {popupFallbackUrl && (
            <div className="wa-auth-banner">
              <span>Sign-in popup blocked in preview.</span>
              <a className="wa-btn-primary" href={popupFallbackUrl} target="_blank" rel="noopener noreferrer">
                Open to Sign In
              </a>
            </div>
          )}

          {authReady && !user && !popupFallbackUrl && (
            <div className="wa-auth-banner">
              <span>Sign in to sync chats, files, voice &amp; AI</span>
              <button className="wa-btn-primary" onClick={ensureSignedIn}>
                Sign in (Phone / Email / Google)
              </button>
            </div>
          )}

          {activeTab === 'chats' && (
            <>
              <div className="wa-search-wrap">
                <div className="wa-search-box">
                  <Search size={16} color="var(--wa-text-secondary)" />
                  <input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search chats, saved names, starred"
                  />
                </div>
              </div>
              <div className="wa-filter-row">
                {(['all', 'unread', 'groups', 'archived', 'starred'] as ChatFilter[]).map((f) => (
                  <button
                    key={f}
                    className={`wa-chip ${chatFilter === f ? 'active' : ''}`}
                    onClick={() => setChatFilter(f)}
                  >
                    {f[0].toUpperCase() + f.slice(1)}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="wa-list-scroll">
            {chatFilter === 'starred' && activeTab === 'chats' ? (
              starred.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--wa-text-secondary)', fontSize: 13.5 }}>
                  No starred messages yet. Hover or tap Star on any message.
                </div>
              ) : (
                starred.map((s) => (
                  <div
                    key={s.id}
                    className="wa-chat-row"
                    onClick={() => {
                      setActiveChatId(s.chatId);
                      setChatFilter('all');
                    }}
                  >
                    <Star size={18} />
                    <div className="wa-chat-meta">
                      <div className="wa-chat-top">
                        <span className="wa-chat-name">{s.senderName}</span>
                        <span className="wa-chat-time">{formatChatDate(s.createdAt)}</span>
                      </div>
                      <div className="wa-chat-preview">{s.text}</div>
                    </div>
                  </div>
                ))
              )
            ) : (activeTab === 'chats' || activeTab === 'communities') && (
              <>
                {activeTab === 'communities' && (
                  <div
                    className="wa-chat-row"
                    onClick={async () => {
                      const u = await ensureSignedIn();
                      if (u) setShowNewGroupModal(true);
                    }}
                  >
                    <div className="wa-avatar" style={{ background: 'var(--wa-accent)', color: 'var(--wa-accent-fg)' }}>
                      <Users size={21} />
                    </div>
                    <div className="wa-chat-meta">
                      <div className="wa-chat-name">New Group (up to 100 members)</div>
                      <div className="wa-chat-preview">Admins, permissions, invite codes &amp; DP</div>
                    </div>
                  </div>
                )}

                {visibleChats.map((chat) => {
                  const meta = resolveChatDisplay(chat);
                  const isMine = chat.lastMessageSenderId === user?.uid;
                  const pinned = chat.pinnedBy?.includes(user?.uid || '');
                  const muted = chat.mutedBy?.includes(user?.uid || '');
                  const unread = isUnreadChat(chat);
                  return (
                    <div
                      key={chat.id}
                      className={`wa-chat-row ${activeChatId === chat.id ? 'selected' : ''}`}
                      onClick={() => setActiveChatId(chat.id)}
                    >
                      <div className="wa-avatar">
                        {isSafeDisplaySrc(meta.photoUrl) ? (
                          <img src={meta.photoUrl} alt={meta.name} referrerPolicy="no-referrer" />
                        ) : (
                          initialsOf(meta.name)
                        )}
                      </div>
                      <div className="wa-chat-meta">
                        <div className="wa-chat-top">
                          <span className="wa-chat-name">{meta.name}</span>
                          <span className="wa-chat-time">{formatChatDate(chat.lastMessageAt)}</span>
                        </div>
                        <div className="wa-chat-bottom">
                          <span className="wa-chat-preview">
                            {isMine && <CheckCheck size={14} />}
                            {chat.lastMessageText || 'Tap to message'}
                          </span>
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                            {muted && <BellOff size={13} color="var(--wa-text-secondary)" />}
                            {pinned && <Pin size={13} color="var(--wa-text-secondary)" />}
                            {unread && (
                              <span
                                style={{
                                  width: 9,
                                  height: 9,
                                  borderRadius: '50%',
                                  background: 'var(--wa-accent)',
                                }}
                              />
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </>
            )}

            {activeTab === 'updates' && (
              <div style={{ padding: '8px 0' }}>
                <div
                  className="wa-chat-row"
                  onClick={async () => {
                    const u = await ensureSignedIn();
                    if (u) setShowStatusModal(true);
                  }}
                >
                  <div className="wa-status-ring">
                    <div className="wa-avatar sm">
                      <Plus size={19} />
                    </div>
                  </div>
                  <div className="wa-chat-meta">
                    <div className="wa-chat-name">My status</div>
                    <div className="wa-chat-preview">Post 24h photo or text status</div>
                  </div>
                </div>
                {statuses.map((s) => (
                  <div
                    key={s.id}
                    className="wa-chat-row"
                    onClick={() => {
                      setViewingStatus(s);
                      if (user && !s.viewedBy?.includes(user.uid) && (s.viewedBy?.length || 0) < 500) {
                        updateDoc(doc(db, 'statusUpdates', s.id), { viewedBy: arrayUnion(user.uid) }).catch(() => {});
                      }
                    }}
                  >
                    <div className="wa-status-ring">
                      <div className="wa-avatar sm" style={{ background: s.bgColor, color: '#fff' }}>
                        {isSafeDisplaySrc(s.mediaData || s.authorPhotoUrl) ? (
                          <img src={s.mediaData || s.authorPhotoUrl} alt={s.authorName} />
                        ) : (
                          initialsOf(s.authorName)
                        )}
                      </div>
                    </div>
                    <div className="wa-chat-meta">
                      <div className="wa-chat-name">{s.authorName}</div>
                      <div className="wa-chat-preview">
                        {formatChatDate(s.createdAt)} · {s.caption}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {activeTab === 'calls' && (
              <div>
                {calls.map((c) => {
                  const outgoing = c.callerId === user?.uid;
                  const peerUid = outgoing ? c.calleeId : c.callerId;
                  const peerName = outgoing ? c.calleeName : c.callerName;
                  return (
                    <div
                      key={c.id}
                      className="wa-chat-row"
                      onClick={() => setOutgoingCall({ peerUid, peerName, callType: c.callType })}
                    >
                      <div className="wa-avatar sm">{initialsOf(peerName)}</div>
                      <div className="wa-chat-meta">
                        <div className="wa-chat-top">
                          <span className="wa-chat-name">{peerName}</span>
                          {c.callType === 'video' ? <Video size={17} /> : <Phone size={17} />}
                        </div>
                        <div className="wa-chat-preview">
                          {c.status === 'missed' || c.status === 'declined' ? (
                            <PhoneMissed size={14} />
                          ) : (
                            <PhoneIncoming size={14} />
                          )}
                          <span>
                            {outgoing ? 'Outgoing' : 'Incoming'} · {c.status} · {formatChatDate(c.createdAt)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <button
            className="wa-fab"
            onClick={async () => {
              const u = await ensureSignedIn();
              if (!u) return;
              if (activeTab === 'updates') setShowStatusModal(true);
              else if (activeTab === 'communities') setShowNewGroupModal(true);
              else setShowNewChatModal(true);
            }}
          >
            {activeTab === 'updates' ? <Camera size={22} /> : <MessageSquarePlus size={22} />}
          </button>

          <nav className="wa-mobile-nav">
            <button className={`wa-mobile-nav-btn ${activeTab === 'chats' ? 'active' : ''}`} onClick={() => setActiveTab('chats')}>
              <MessageSquare size={18} />
              <span>Chats</span>
            </button>
            <button className={`wa-mobile-nav-btn ${activeTab === 'updates' ? 'active' : ''}`} onClick={() => setActiveTab('updates')}>
              <CircleDashed size={18} />
              <span>Updates</span>
            </button>
            <button className={`wa-mobile-nav-btn ${activeTab === 'communities' ? 'active' : ''}`} onClick={() => setActiveTab('communities')}>
              <Users size={18} />
              <span>Groups</span>
            </button>
            <button className={`wa-mobile-nav-btn ${activeTab === 'calls' ? 'active' : ''}`} onClick={() => setActiveTab('calls')}>
              <PhoneCall size={18} />
              <span>Calls</span>
            </button>
            <button className="wa-mobile-nav-btn" onClick={async () => { if (await ensureSignedIn()) setActiveTab('ai'); }}>
              <Sparkles size={18} />
              <span>XOG AI</span>
            </button>
            <button className="wa-mobile-nav-btn" onClick={() => setShowSettingsModal(true)}>
              <Settings size={18} />
              <span>Settings</span>
            </button>
          </nav>
        </section>
      )}

      {/* Right Main Pane */}
      <main className={`wa-main ${activeTab !== 'ai' && !activeChatId ? 'hidden-mobile' : ''}`}>
        <div className={`wa-doodle-bg ${wallpaperClass}`} />

        {activeTab === 'ai' && user ? (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <div style={{ padding: '6px 12px', borderBottom: '1px solid var(--wa-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} className="wa-back-mobile">
              <button className="wa-btn-secondary" onClick={() => setActiveTab('chats')}>
                <ArrowLeft size={16} /> Back to Chats
              </button>
            </div>
            <AiAssistantView uid={user.uid} />
          </div>
        ) : !activeChat || !activeMeta ? (
          <div className="wa-empty-pane">
            <div className="wa-logo-pill" style={{ width: 82, height: 82, borderRadius: 20, padding: 8 }}>
              <img src="/logo.png" alt="XOG" />
            </div>
            <h2 style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.5px' }}>WhatsChat · XOG</h2>
            <p style={{ maxWidth: 440, color: 'var(--wa-text-secondary)', fontSize: 14, lineHeight: 1.55 }}>
              Instant messaging, live camera, multi-media &amp; documents, real voice notes, WebRTC calls, offline sync &amp; Gemini AI.
            </p>
            {!user ? (
              <button className="wa-btn-primary" onClick={ensureSignedIn}>
                Sign in (Phone / Email / Google)
              </button>
            ) : (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button className="wa-btn-primary" onClick={() => setShowNewChatModal(true)}>
                  <MessageSquarePlus size={17} /> Start Chat
                </button>
                <button className="wa-btn-secondary" onClick={() => setActiveTab('ai')}>
                  <Sparkles size={17} /> Open XOG Gemini AI
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Conversation Header */}
            <header className="wa-chat-header">
              <div className="wa-chat-header-left">
                <button className="wa-icon-btn wa-back-mobile" onClick={() => setActiveChatId(null)}>
                  <ArrowLeft size={20} />
                </button>
                <div className="wa-avatar sm">
                  {isSafeDisplaySrc(activeMeta.photoUrl) ? (
                    <img src={activeMeta.photoUrl} alt={activeMeta.name} referrerPolicy="no-referrer" />
                  ) : (
                    initialsOf(activeMeta.name)
                  )}
                </div>
                <div
                  style={{ minWidth: 0, cursor: 'pointer' }}
                  onClick={() => {
                    if (activeChat.isGroup) setShowGroupManageModal(true);
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 15.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {activeMeta.name}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--wa-text-secondary)' }}>
                    {typingByChat[activeChat.id]?.name && Date.now() - (typingByChat[activeChat.id]?.ts || 0) < 6000
                      ? `${typingByChat[activeChat.id].name} is typing...`
                      : activeChat.isGroup
                        ? `${activeChat.participantIds.length} participants · tap for info`
                        : activeChat.id.startsWith('saved_')
                          ? 'saved contact'
                          : formatLastSeen(activeMeta.lastSeenAt, activeMeta.online)}
                  </div>
                </div>
              </div>

              <div className="wa-icon-actions">
                <button className="wa-icon-btn" title="Search Messages" onClick={() => setShowMsgSearch((v) => !v)}>
                  <Search size={18} />
                </button>
                <button className="wa-icon-btn" title="XOG AI Tools" onClick={() => setShowAiChatBar((v) => !v)}>
                  <Sparkles size={18} />
                </button>
                {activeMeta.peerUid && activeMeta.peerUid !== user?.uid && (
                  <>
                    <button
                      className="wa-icon-btn"
                      title="WebRTC Video Call"
                      onClick={() => setOutgoingCall({ peerUid: activeMeta.peerUid, peerName: activeMeta.name, callType: 'video' })}
                    >
                      <Video size={18} />
                    </button>
                    <button
                      className="wa-icon-btn"
                      title="WebRTC Voice Call"
                      onClick={() => setOutgoingCall({ peerUid: activeMeta.peerUid, peerName: activeMeta.name, callType: 'audio' })}
                    >
                      <Phone size={18} />
                    </button>
                  </>
                )}
                {activeChat.isGroup ? (
                  <button className="wa-icon-btn" title="Group Info & Admins" onClick={() => setShowGroupManageModal(true)}>
                    <Users size={18} />
                  </button>
                ) : (
                  <button
                    className="wa-icon-btn"
                    title="Save Contact Name & DP"
                    onClick={() =>
                      openSaveContactDialog({
                        existing: activeMeta.savedContact,
                        peerUid: activeMeta.peerUid === user?.uid ? '' : activeMeta.peerUid,
                        defaultName: activeMeta.name.replace(/ \(You\)$/, ''),
                        defaultPhoto: activeMeta.photoUrl,
                        chatId: activeChat.id,
                      })
                    }
                  >
                    {activeMeta.savedContact ? <BookmarkCheck size={18} /> : <Pencil size={18} />}
                  </button>
                )}
                <button className="wa-icon-btn" title="Mute / Unmute" onClick={() => toggleListFlag(activeChat, 'mutedBy')}>
                  <BellOff size={17} />
                </button>
                <button className="wa-icon-btn" title="Pin / Unpin" onClick={() => toggleListFlag(activeChat, 'pinnedBy')}>
                  <Pin size={17} />
                </button>
                <button className="wa-icon-btn" title="Archive" onClick={() => toggleListFlag(activeChat, 'archivedBy')}>
                  <Archive size={17} />
                </button>
                <button className="wa-icon-btn" title="Export Chat" onClick={exportActiveChatText}>
                  <Download size={17} />
                </button>
                {activeMeta.peerUid && activeMeta.peerUid !== user?.uid && (
                  <button
                    className="wa-icon-btn"
                    title="Report / Block"
                    onClick={() => setReportingPeer({ uid: activeMeta.peerUid, name: activeMeta.name })}
                  >
                    <ShieldAlert size={17} />
                  </button>
                )}
              </div>
            </header>

            {showMsgSearch && (
              <div className="wa-auth-banner" style={{ gap: 8 }}>
                <Search size={15} />
                <input
                  className="wa-field"
                  style={{ flex: 1, padding: '6px 10px' }}
                  value={msgSearchQuery}
                  onChange={(e) => setMsgSearchQuery(e.target.value)}
                  placeholder="Filter messages or ask AI below..."
                />
                {msgSearchQuery.trim() && (
                  <button className="wa-btn-secondary" disabled={aiBusy} onClick={() => runInChatAi('search', msgSearchQuery)}>
                    AI Search
                  </button>
                )}
                <button
                  className="wa-mini-btn"
                  onClick={() => {
                    setMsgSearchQuery('');
                    setShowMsgSearch(false);
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            )}

            {showAiChatBar && (
              <div className="wa-ai-quickbar">
                <button className="wa-chip" disabled={aiBusy} onClick={() => runInChatAi('summarize')}>
                  ✨ Summarize Chat
                </button>
                <button className="wa-chip" disabled={aiBusy} onClick={() => runInChatAi('smart_replies')}>
                  💬 Smart Replies
                </button>
                {draftText.trim() && (
                  <button className="wa-chip" disabled={aiBusy} onClick={() => runInChatAi('grammar')}>
                    ✍️ Fix Draft Grammar
                  </button>
                )}
                {messages.length > 0 && (
                  <button
                    className="wa-chip"
                    disabled={aiBusy}
                    onClick={() => runInChatAi('translate', messages[messages.length - 1].text)}
                  >
                    🌐 Translate Last to Hindi
                  </button>
                )}
              </div>
            )}

            {aiQuickOutput && (
              <div className="wa-auth-banner" style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', fontWeight: 700, fontSize: 12 }}>
                  <span>XOG Gemini AI</span>
                  <button className="wa-mini-btn" onClick={() => setAiQuickOutput(null)}>
                    <X size={15} />
                  </button>
                </div>
                <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{aiQuickOutput}</div>
              </div>
            )}

            {selectedMsgIds.length > 0 && (
              <div className="wa-multi-bar">
                <span style={{ fontWeight: 700, fontSize: 13 }}>{selectedMsgIds.length} selected</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="wa-btn-secondary"
                    onClick={() => {
                      const picked = messages.filter(
                        (m) => selectedMsgIds.includes(m.id) && m.messageType !== 'system' && !m.deletedForAll
                      );
                      if (picked.length) setForwardingMsgs(picked);
                    }}
                  >
                    <Forward size={15} /> Forward
                  </button>
                  <button className="wa-btn-secondary" style={{ color: '#ef4444' }} onClick={bulkDeleteSelected}>
                    <Trash2 size={15} /> Delete Selected
                  </button>
                  <button className="wa-mini-btn" onClick={() => setSelectedMsgIds([])}>
                    <X size={16} />
                  </button>
                </div>
              </div>
            )}

            {/* Messages Timeline */}
            <div className="wa-messages-scroll">
              {messages.length >= msgLimit && (
                <div style={{ textAlign: 'center', marginBottom: 8 }}>
                  <button className="wa-chip" onClick={() => setMsgLimit((l) => l + 50)}>
                    Load earlier messages
                  </button>
                </div>
              )}

              {mergedChatMessages.map((m, index) => {
                const prev = index > 0 ? mergedChatMessages[index - 1] : null;
                const prevDay = prev ? formatDayDivider(prev.createdAt) : '';
                const curDay = formatDayDivider(m.createdAt);
                const showDivider = curDay && curDay !== prevDay;
                const isOut = m.senderId === user?.uid;
                const isSelected = selectedMsgIds.includes(m.id);
                const isStarred = starred.some((s) => s.messageId === m.id);
                const otherRead = (m.readBy || []).some((id) => id !== user?.uid);
                const otherDelivered = (m.deliveredTo || []).some((id) => id !== user?.uid);
                const ext = (m.mediaName?.split('.').pop() || 'FILE').toUpperCase().slice(0, 5);
                const reactionList = m.reactions && Object.keys(m.reactions).length > 0
                  ? Array.from(new Set(Object.values(m.reactions)))
                  : m.reaction
                    ? [m.reaction]
                    : [];

                return (
                  <div key={m.id}>
                    {showDivider && <div className="wa-day-pill">{curDay}</div>}
                    {m.messageType === 'system' ? (
                      <div className="wa-day-pill">{m.text}</div>
                    ) : (
                      <div
                        className={`wa-msg-row ${isOut ? 'out' : 'in'}`}
                        style={{ opacity: m.pendingStatus === 'failed' ? 0.65 : 1 }}
                      >
                        <div className="wa-msg-actions">
                          {['👍', '🖤', '😂', '🙏'].map((e) => (
                            <button key={e} className="wa-mini-btn" onClick={() => reactToMessage(m, e)}>
                              {e}
                            </button>
                          ))}
                          <button className="wa-mini-btn" title="Reply" onClick={() => setReplyTo(m)}>
                            <Reply size={14} />
                          </button>
                          {!m.deletedForAll && (
                            <button className="wa-mini-btn" title="Forward" onClick={() => setForwardingMsgs([m])}>
                              <Forward size={14} />
                            </button>
                          )}
                          <button className="wa-mini-btn" title={isStarred ? 'Unstar' : 'Star'} onClick={() => toggleStarMessage(m)}>
                            <Star size={14} fill={isStarred ? 'currentColor' : 'none'} />
                          </button>
                          <button className="wa-mini-btn" title="Translate AI" onClick={() => runInChatAi('translate', m.text)}>
                            🌐
                          </button>
                          {isOut && m.messageType === 'text' && !m.deletedForAll && (
                            <button
                              className="wa-mini-btn"
                              title="Edit"
                              onClick={() => {
                                setEditingMsg(m);
                                setDraftText(m.text);
                              }}
                            >
                              <Pencil size={13} />
                            </button>
                          )}
                          <button
                            className="wa-mini-btn"
                            title="Delete / Select"
                            onClick={() => {
                              if (isOut && !m.deletedForAll) deleteMessageForEveryone(m);
                              else deleteMessageForMe(m.id);
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() =>
                              setSelectedMsgIds((prevIds) =>
                                isSelected ? prevIds.filter((x) => x !== m.id) : [...prevIds, m.id]
                              )
                            }
                            title="Multi-select"
                          />
                        </div>

                        <div className="wa-bubble" style={m.deletedForAll ? { fontStyle: 'italic', opacity: 0.7 } : undefined}>
                          {m.forwardedFrom && !m.deletedForAll && (
                            <div style={{ fontSize: 11, opacity: 0.72, fontStyle: 'italic', marginBottom: 2 }}>
                              ↪ Forwarded from {m.forwardedFrom}
                            </div>
                          )}
                          {activeChat.isGroup && !isOut && <div className="wa-sender-label">{m.senderName}</div>}
                          {m.replyToText && !m.deletedForAll && (
                            <div className="wa-quote-box">
                              <div style={{ fontWeight: 700 }}>{m.replyToSender || 'Message'}</div>
                              <div>{m.replyToText}</div>
                            </div>
                          )}

                          {!m.deletedForAll && m.messageType === 'image' && isSafeDisplaySrc(m.mediaData) && (
                            <img
                              className="wa-media-img"
                              src={m.mediaData}
                              alt={m.mediaName || 'Photo'}
                              onClick={() => {
                                const defaultName = m.mediaName || `XOG_Photo_${Date.now()}.jpg`;
                                setSaveMediaFileName(defaultName);
                                setViewingImage({ src: m.mediaData!, name: defaultName });
                              }}
                            />
                          )}

                          {!m.deletedForAll && m.messageType === 'video' && (
                            <div className="wa-video-thumb-wrap" onClick={() => openVideoMessage(m)}>
                              {isSafeDisplaySrc(m.mediaData) ? (
                                <img src={m.mediaData} alt={m.mediaName || 'Video'} />
                              ) : (
                                <div style={{ height: 150, background: '#111' }} />
                              )}
                              <div className="wa-video-play-badge">
                                <div className="wa-video-circle">
                                  <Play size={22} fill="currentColor" />
                                </div>
                                <span style={{ fontSize: 11.5, fontWeight: 700 }}>
                                  {loadingMediaId === m.id
                                    ? 'Loading...'
                                    : `${formatDuration(m.mediaDurationMs)} · ${formatBytes(m.mediaSize) || 'Video'}`}
                                </span>
                              </div>
                            </div>
                          )}

                          {!m.deletedForAll && m.messageType === 'file' && (
                            <div className="wa-doc-card">
                              <div className="wa-doc-ext">{ext}</div>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontWeight: 700, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {m.mediaName || m.text}
                                </div>
                                <div style={{ fontSize: 11.5, opacity: 0.78 }}>{formatBytes(m.mediaSize)}</div>
                              </div>
                              <button
                                className="wa-mini-btn"
                                title="Open Document"
                                onClick={() => downloadDocumentOrMedia(m, true)}
                              >
                                <FileText size={15} />
                              </button>
                              <button
                                className="wa-mini-btn"
                                title="Download File"
                                onClick={() => downloadDocumentOrMedia(m, false)}
                              >
                                <Download size={15} />
                              </button>
                            </div>
                          )}

                          {!m.deletedForAll && m.messageType === 'voice' ? (
                            <VoiceBubble
                              src={m.mediaData || decryptedMediaUrls[m.id] || ''}
                              durationMs={m.mediaDurationMs}
                              fileName={m.mediaName}
                              onDownload={() => downloadDocumentOrMedia(m, false)}
                            />
                          ) : !m.deletedForAll && m.messageType === 'location' && m.lat ? (
                            <a
                              href={`https://maps.google.com/?q=${m.lat},${m.lng}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'underline' }}
                            >
                              <MapPin size={18} />
                              <span>{m.text} (Open Map)</span>
                            </a>
                          ) : m.messageType !== 'file' ? (
                            <div className="wa-msg-text">{m.text}</div>
                          ) : null}

                          <div className="wa-msg-meta">
                            {isStarred && <Star size={11} fill="currentColor" />}
                            {Boolean(m.editedAt) && !m.deletedForAll && <span>edited</span>}
                            {m.pendingStatus === 'queued' && <span>queued offline</span>}
                            <span>{formatTime(m.createdAt)}</span>
                            {isOut &&
                              (otherRead ? (
                                <CheckCheck size={14} className="wa-tick-read" />
                              ) : otherDelivered ? (
                                <CheckCheck size={14} />
                              ) : (
                                <Check size={14} />
                              ))}
                          </div>
                        </div>

                        {reactionList.length > 0 && (
                          <div className="wa-reaction-pill" onClick={() => reactToMessage(m, '')}>
                            {reactionList.join(' ')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {smartSuggestions.length > 0 && (
              <div className="wa-ai-quickbar">
                {smartSuggestions.map((s) => (
                  <button
                    key={s}
                    className="wa-chip"
                    onClick={() => {
                      sendMessage(s, 'text');
                      setSmartSuggestions([]);
                    }}
                  >
                    ✨ {s}
                  </button>
                ))}
              </div>
            )}

            {(replyTo || editingMsg) && (
              <div className="wa-reply-banner">
                <div style={{ borderLeft: '3px solid var(--wa-accent)', paddingLeft: 10, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 700 }}>
                    {editingMsg ? 'Editing message' : `Replying to ${replyTo?.senderName}`}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--wa-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {editingMsg ? editingMsg.text : replyTo?.text}
                  </div>
                </div>
                <button
                  className="wa-icon-btn"
                  onClick={() => {
                    setReplyTo(null);
                    setEditingMsg(null);
                    setDraftText('');
                  }}
                >
                  <X size={18} />
                </button>
              </div>
            )}

            {/* Composer */}
            <footer className="wa-composer">
              {showEmojiPicker && (
                <div className="wa-popover" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', maxWidth: 260 }}>
                  {EMOJIS.map((emoji) => (
                    <button key={emoji} className="wa-mini-btn" style={{ fontSize: 20 }} onClick={() => setDraftText((t) => t + emoji)}>
                      {emoji}
                    </button>
                  ))}
                </div>
              )}

              {showAttachMenu && (
                <div className="wa-popover" style={{ left: 56, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button className="wa-btn-secondary" onClick={() => { setShowAttachMenu(false); setShowCameraModal(true); }}>
                    <Camera size={16} /> Live Camera (Photo / Video)
                  </button>
                  <button className="wa-btn-secondary" onClick={() => imageInputRef.current?.click()}>
                    <ImageIcon size={16} /> Gallery Photos (Multi-Select)
                  </button>
                  <button className="wa-btn-secondary" onClick={() => videoInputRef.current?.click()}>
                    <Film size={16} /> Videos (up to 20 MB)
                  </button>
                  <button className="wa-btn-secondary" onClick={() => fileInputRef.current?.click()}>
                    <FileText size={16} /> Documents (PDF, DOCX, XLSX, ZIP)
                  </button>
                  <button className="wa-btn-secondary" onClick={sendRealLocation}>
                    <MapPin size={16} /> Share Real GPS Location
                  </button>
                </div>
              )}

              {isRecording ? (
                <div className="wa-voice-rec-bar">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div className="wa-rec-dot" />
                    <span style={{ fontWeight: 700, fontSize: 14 }}>Recording {formatDuration(recSeconds * 1000)}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="wa-btn-secondary" onClick={() => toggleVoiceRecording(true)}>
                      <Trash2 size={15} /> Cancel
                    </button>
                    <button className="wa-btn-primary" onClick={() => toggleVoiceRecording(false)}>
                      <Square size={14} /> Send Voice
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="wa-composer-pill">
                    <button
                      className="wa-icon-btn"
                      style={{ width: 32, height: 32 }}
                      onClick={() => {
                        setShowEmojiPicker((v) => !v);
                        setShowAttachMenu(false);
                      }}
                    >
                      <Smile size={20} />
                    </button>
                    <input
                      value={draftText}
                      onChange={(e) => {
                        setDraftText(e.target.value);
                        emitTyping(Boolean(e.target.value.trim()));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          sendMessage();
                        }
                      }}
                      placeholder="Message, caption or draft..."
                      maxLength={2000}
                    />
                    <button
                      className="wa-icon-btn"
                      style={{ width: 32, height: 32 }}
                      title="Open Live Camera"
                      onClick={() => setShowCameraModal(true)}
                    >
                      <Camera size={19} />
                    </button>
                    <button
                      className="wa-icon-btn"
                      style={{ width: 32, height: 32 }}
                      title="Attach Media / Documents / Location"
                      onClick={() => {
                        setShowAttachMenu((v) => !v);
                        setShowEmojiPicker(false);
                      }}
                    >
                      <Paperclip size={19} />
                    </button>
                  </div>

                  {draftText.trim() ? (
                    <button className="wa-send-btn" onClick={() => sendMessage()} title="Send">
                      <Send size={19} />
                    </button>
                  ) : (
                    <button
                      className="wa-send-btn"
                      onClick={() => toggleVoiceRecording(false)}
                      title="Record Real Voice Note"
                    >
                      <Mic size={20} />
                    </button>
                  )}
                </>
              )}
            </footer>
          </>
        )}
      </main>

      {/* New Chat & Phone Contacts Modal */}
      {showNewChatModal && (
        <div className="wa-modal-backdrop" onClick={() => setShowNewChatModal(false)}>
          <div className="wa-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>Contacts &amp; New Chat</h3>
              <button className="wa-icon-btn" onClick={() => setShowNewChatModal(false)}>
                <X size={20} />
              </button>
            </div>
            <button className="wa-btn-primary" onClick={() => openSaveContactDialog()}>
              <UserPlus size={16} /> Save New Contact by Name
            </button>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="wa-field"
                style={{ flex: 1 }}
                value={phoneSearchNumber}
                onChange={(e) => setPhoneSearchNumber(e.target.value)}
                placeholder="Find friend by Phone Number (+91...)"
              />
              <button className="wa-btn-secondary" onClick={lookupUserByPhone}>
                Find
              </button>
            </div>
            <input
              className="wa-field"
              value={contactEmailSearch}
              onChange={(e) => setContactEmailSearch(e.target.value)}
              placeholder="Search saved names..."
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 330, overflowY: 'auto' }}>
              {filteredManualContacts.map((sc) => (
                <div key={sc.id} className="wa-chat-row" style={{ padding: '8px 6px' }} onClick={() => openSavedContactChat(sc)}>
                  <div className="wa-avatar sm">
                    {isSafeDisplaySrc(sc.photoUrl) ? <img src={sc.photoUrl} alt={sc.savedName} /> : initialsOf(sc.savedName)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700 }}>{sc.savedName}</div>
                    <div style={{ fontSize: 12, color: 'var(--wa-text-secondary)' }}>{sc.note || 'Saved contact'}</div>
                  </div>
                </div>
              ))}
              {filteredDirectory.map((c) => {
                const disp = resolveUserDisplay(c);
                return (
                  <div key={c.uid} className="wa-chat-row" style={{ padding: '8px 6px' }} onClick={() => openDirectChat(c)}>
                    <div className="wa-avatar sm">
                      {isSafeDisplaySrc(disp.photoUrl) ? <img src={disp.photoUrl} alt={disp.name} /> : initialsOf(disp.name)}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700 }}>
                        {disp.name} {c.uid === user?.uid ? '(You)' : ''}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--wa-text-secondary)' }}>{disp.about || 'WhatsChat user'}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Forward Messages Modal */}
      {forwardingMsgs && (
        <div className="wa-modal-backdrop" onClick={() => setForwardingMsgs(null)}>
          <div className="wa-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>Forward {forwardingMsgs.length} Message(s)</h3>
              <button className="wa-icon-btn" onClick={() => setForwardingMsgs(null)}>
                <X size={20} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 320, overflowY: 'auto' }}>
              {chats.map((c) => {
                const meta = resolveChatDisplay(c);
                return (
                  <div key={c.id} className="wa-chat-row" onClick={() => forwardToChat(c.id)}>
                    <div className="wa-avatar sm">{initialsOf(meta.name)}</div>
                    <div style={{ fontWeight: 700 }}>{meta.name}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Save Contact Modal */}
      {showSaveContactModal && (
        <div className="wa-modal-backdrop" onClick={() => setShowSaveContactModal(false)}>
          <div className="wa-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>{editingContactId ? 'Edit Saved Contact' : 'Save Contact by Name'}</h3>
              <button className="wa-icon-btn" onClick={() => setShowSaveContactModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div className="wa-avatar lg">
                {isSafeDisplaySrc(contactPhoto) ? <img src={contactPhoto} alt="Contact DP" /> : initialsOf(contactSavedName || 'C')}
              </div>
              <button className="wa-btn-secondary" onClick={() => contactDpInputRef.current?.click()}>
                <Camera size={15} /> Set Contact DP
              </button>
            </div>
            <input className="wa-field" value={contactSavedName} onChange={(e) => setContactSavedName(e.target.value)} placeholder="Contact Name" maxLength={80} />
            <input className="wa-field" value={contactNote} onChange={(e) => setContactNote(e.target.value)} placeholder="Phone or note" maxLength={140} />
            <button className="wa-btn-primary" onClick={saveContactEntry}>
              Save Contact
            </button>
          </div>
        </div>
      )}

      {/* New Group Modal */}
      {showNewGroupModal && (
        <div className="wa-modal-backdrop" onClick={() => setShowNewGroupModal(false)}>
          <div className="wa-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>New Group</h3>
              <button className="wa-icon-btn" onClick={() => setShowNewGroupModal(false)}>
                <X size={20} />
              </button>
            </div>
            <button className="wa-btn-secondary" onClick={() => groupDpInputRef.current?.click()}>
              <Camera size={15} /> Set Group DP
            </button>
            <input className="wa-field" value={groupTitle} onChange={(e) => setGroupTitle(e.target.value)} placeholder="Group Name" maxLength={80} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto' }}>
              {users
                .filter((u) => u.uid !== user?.uid)
                .map((u) => {
                  const checked = selectedGroupUids.includes(u.uid);
                  return (
                    <label key={u.uid} className="wa-chat-row" style={{ gap: 10 }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedGroupUids((prev) =>
                            checked ? prev.filter((id) => id !== u.uid) : [...prev, u.uid]
                          )
                        }
                      />
                      <span>{resolveUserDisplay(u).name}</span>
                    </label>
                  );
                })}
            </div>
            <button className="wa-btn-primary" onClick={createGroupChat}>
              Create Group
            </button>
          </div>
        </div>
      )}

      {/* Group Management Modal */}
      {showGroupManageModal && activeChat && activeChat.isGroup && user && (
        <GroupManageModal
          chat={activeChat}
          currentUid={user.uid}
          users={users}
          resolveName={(u) => resolveUserDisplay(u).name}
          onClose={() => setShowGroupManageModal(false)}
          onPickAvatar={(cb) => {
            customAvatarCallbackRef.current = cb;
            dpInputRef.current?.click();
          }}
          onSaveMeta={async (title, description, avatarUrl) => {
            await updateDoc(doc(db, 'chats', activeChat.id), { title, description, avatarUrl });
          }}
          onUpdateMembers={async (participantIds, adminIds, onlyAdminsCanSend, onlyAdminsEditInfo, inviteCode) => {
            await updateDoc(doc(db, 'chats', activeChat.id), {
              participantIds,
              adminIds,
              onlyAdminsCanSend,
              onlyAdminsEditInfo,
              inviteCode,
            });
          }}
          onLeaveGroup={async () => {
            const nextParticipants = activeChat.participantIds.filter((id) => id !== user.uid);
            const nextAdmins = (activeChat.adminIds || []).filter((id) => id !== user.uid);
            await updateDoc(doc(db, 'chats', activeChat.id), {
              participantIds: nextParticipants,
              adminIds: nextAdmins,
            });
            setShowGroupManageModal(false);
            setActiveChatId(null);
          }}
        />
      )}

      {/* Status Modal & Viewer */}
      {showStatusModal && (
        <div className="wa-modal-backdrop" onClick={() => setShowStatusModal(false)}>
          <div className="wa-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>Post 24h Status</h3>
              <button className="wa-icon-btn" onClick={() => setShowStatusModal(false)}>
                <X size={20} />
              </button>
            </div>
            <button className="wa-btn-secondary" onClick={() => statusImgInputRef.current?.click()}>
              <ImageIcon size={15} /> Attach Status Photo
            </button>
            <input className="wa-field" value={statusCaption} onChange={(e) => setStatusCaption(e.target.value)} placeholder="Status caption..." maxLength={300} />
            <div style={{ display: 'flex', gap: 6 }}>
              {STATUS_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setStatusBg(c)}
                  style={{ width: 26, height: 26, borderRadius: '50%', background: c, border: statusBg === c ? '2px solid #fff' : '1px solid #3f3f46' }}
                />
              ))}
            </div>
            <button className="wa-btn-primary" onClick={publishStatus}>
              Post Status
            </button>
          </div>
        </div>
      )}

      {viewingStatus && (
        <div className="wa-modal-backdrop" style={{ background: viewingStatus.bgColor }} onClick={() => setViewingStatus(null)}>
          <div style={{ color: '#fff', textAlign: 'center', maxWidth: 460, padding: 20 }}>
            <div style={{ fontWeight: 700, marginBottom: 12 }}>
              {viewingStatus.authorName} · {viewingStatus.viewedBy?.length || 1} views
            </div>
            {isSafeDisplaySrc(viewingStatus.mediaData) && (
              <img src={viewingStatus.mediaData} alt="Status" style={{ maxHeight: '55dvh', maxWidth: '100%', borderRadius: 12 }} />
            )}
            <div style={{ fontSize: 20, fontWeight: 600, marginTop: 12 }}>{viewingStatus.caption}</div>
          </div>
        </div>
      )}

      {/* Image & Video Viewers */}
      {viewingImage && (
        <div className="wa-modal-backdrop" onClick={() => setViewingImage(null)}>
          <div className="wa-modal" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>{viewingImage.name}</h3>
              <button className="wa-icon-btn" onClick={() => setViewingImage(null)}>
                <X size={20} />
              </button>
            </div>
            <img src={viewingImage.src} alt={viewingImage.name} style={{ maxHeight: '60dvh', width: '100%', objectFit: 'contain', borderRadius: 10 }} />
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="wa-field" value={saveMediaFileName} onChange={(e) => setSaveMediaFileName(e.target.value)} />
              <button className="wa-btn-primary" onClick={() => triggerDownload(viewingImage.src, saveMediaFileName, 'jpg')}>
                <Download size={16} /> Save
              </button>
            </div>
          </div>
        </div>
      )}

      {viewingVideo && (
        <div className="wa-modal-backdrop" onClick={() => setViewingVideo(null)}>
          <div className="wa-modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>{viewingVideo.name}</h3>
              <button className="wa-icon-btn" onClick={() => setViewingVideo(null)}>
                <X size={20} />
              </button>
            </div>
            <video src={viewingVideo.url} controls autoPlay playsInline style={{ maxHeight: '60dvh', width: '100%', borderRadius: 10, background: '#000' }} />
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="wa-field" value={saveMediaFileName} onChange={(e) => setSaveMediaFileName(e.target.value)} />
              <button className="wa-btn-primary" onClick={() => triggerDownload(viewingVideo.url, saveMediaFileName, 'mp4')}>
                <Download size={16} /> Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report / Block User Modal */}
      {reportingPeer && (
        <div className="wa-modal-backdrop" onClick={() => setReportingPeer(null)}>
          <div className="wa-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>Safety: {reportingPeer.name}</h3>
              <button className="wa-icon-btn" onClick={() => setReportingPeer(null)}>
                <X size={20} />
              </button>
            </div>
            <button
              className="wa-btn-secondary"
              style={{ color: '#ef4444' }}
              onClick={async () => {
                await blockUser(reportingPeer.uid, reportingPeer.name);
                setReportingPeer(null);
              }}
            >
              Block {reportingPeer.name}
            </button>
            <input className="wa-field" maxLength={120} value={reportReason} onChange={(e) => setReportReason(e.target.value)} placeholder="Report reason" />
            <button className="wa-btn-primary" onClick={submitAbuseReport}>
              Submit Abuse Report
            </button>
          </div>
        </div>
      )}

      {/* Live Web Camera Modal */}
      {showCameraModal && (
        <CameraModal
          onClose={() => setShowCameraModal(false)}
          onCapturePhoto={(blob, caption) => handleSendImageFiles([blob], caption)}
          onCaptureVideo={(blob, caption) => handleSendVideoFile(blob, caption)}
        />
      )}

      {/* Comprehensive Settings / Privacy / QR / Backup Modal */}
      {showSettingsModal && (
        <SettingsModal
          user={user}
          privateEmail={privateEmail}
          myPhoneInput={myPhoneInput}
          setMyPhoneInput={setMyPhoneInput}
          nameInput={nameInput}
          setNameInput={setNameInput}
          aboutInput={aboutInput}
          setAboutInput={setAboutInput}
          myPhotoInput={myPhotoInput}
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          wallpaper={wallpaper}
          setWallpaper={setWallpaper}
          soundEnabled={soundEnabled}
          setSoundEnabled={setSoundEnabled}
          notifPreview={notifPreview}
          setNotifPreview={setNotifPreview}
          privacyLastSeen={privacyLastSeen}
          setPrivacyLastSeen={setPrivacyLastSeen}
          privacyPhoto={privacyPhoto}
          setPrivacyPhoto={setPrivacyPhoto}
          privacyAbout={privacyAbout}
          setPrivacyAbout={setPrivacyAbout}
          readReceiptsEnabled={readReceiptsEnabled}
          setReadReceiptsEnabled={setReadReceiptsEnabled}
          hasPinLock={Boolean(pinLockHash)}
          onSetPinLock={async (hash) => {
            if (!user) return;
            await updateDoc(doc(db, 'users_private', user.uid), {
              twoStepPinHash: hash,
              appLockEnabled: Boolean(hash),
              updatedAt: Date.now(),
            });
            setPinLockHash(hash);
          }}
          blockedUsers={blockedUsers}
          onUnblockUser={async (uid) => {
            if (!user) return;
            await deleteDoc(doc(db, 'users', user.uid, 'blocked', uid));
            await updateDoc(doc(db, 'users_private', user.uid), {
              blockedUids: arrayRemove(uid),
              updatedAt: Date.now(),
            }).catch(() => {});
          }}
          linkedDevices={linkedDevices}
          onRegisterCurrentDevice={async () => {
            if (!user) return;
            const now = Date.now();
            await addDoc(collection(db, 'users', user.uid, 'linkedDevices'), {
              ownerId: user.uid,
              deviceName: navigator.userAgent.includes('Android') ? 'Android Browser' : 'Web Browser',
              platform: navigator.platform || 'Web',
              revoked: false,
              lastActiveAt: now,
              createdAt: now,
            });
          }}
          onRevokeDevice={async (id) => {
            if (!user) return;
            await updateDoc(doc(db, 'users', user.uid, 'linkedDevices', id), { revoked: true });
          }}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
          onClearLocalCache={() => {
            localStorage.removeItem('xog_last_read');
            setDecryptedMediaUrls({});
            setUploadProgress('Local cache cleared!');
            window.setTimeout(() => setUploadProgress(null), 1800);
          }}
          onUploadDp={() => dpInputRef.current?.click()}
          onRemoveDp={async () => {
            if (!user) return;
            setMyPhotoInput('');
            await updateDoc(doc(db, 'users', user.uid), { photoUrl: '', lastSeenAt: Date.now() });
          }}
          onSaveProfile={saveProfileSettings}
          onSignOut={async () => {
            if (user) await updateDoc(doc(db, 'users', user.uid), { isOnline: false, lastSeenAt: Date.now() }).catch(() => {});
            await signOutUser();
            setShowSettingsModal(false);
          }}
          onDeleteAccount={async () => {
            if (!user) return;
            const tok = await user.getIdToken();
            const res = await fetch('/api/account/delete', {
              method: 'POST',
              headers: { Authorization: `Bearer ${tok}` },
            });
            if (!res.ok) throw new Error('Account deletion failed');
            await signOutUser();
            setShowSettingsModal(false);
          }}
          onOpenAuth={() => setShowAuthModal(true)}
          onScanQrUser={async (uid) => {
            const peer = users.find((u) => u.uid === uid);
            if (peer) await openDirectChat(peer);
            else {
              await openDirectChat({
                uid,
                displayName: 'Scanned Contact',
                photoUrl: '',
                about: 'Added via QR',
                isOnline: false,
                lastSeenAt: 0,
              });
            }
          }}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {/* Multi-Provider Auth Modal */}
      {showAuthModal && (
        <div className="wa-modal-backdrop" onClick={() => !authBusy && setShowAuthModal(false)}>
          <div className="wa-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>Sign in · WhatsChat XOG</h3>
              <button className="wa-icon-btn" onClick={() => !authBusy && setShowAuthModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {(['phone', 'email', 'google'] as const).map((t) => (
                <button
                  key={t}
                  className={`wa-chip ${authTab === t ? 'active' : ''}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => {
                    setAuthTab(t);
                    setAuthModalMsg(null);
                  }}
                >
                  {t === 'phone' ? 'Phone OTP' : t === 'email' ? 'Email' : 'Google'}
                </button>
              ))}
            </div>
            {authModalMsg && (
              <div style={{ fontSize: 12.5, padding: 10, borderRadius: 8, background: 'var(--wa-bg-input)' }}>
                {authModalMsg}
              </div>
            )}
            {authTab === 'phone' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <input className="wa-field" value={authPhone} onChange={(e) => setAuthPhone(e.target.value)} placeholder="+919876543210" />
                {otpConfirmation && (
                  <input className="wa-field" value={authOtp} onChange={(e) => setAuthOtp(e.target.value)} placeholder="6-Digit OTP" maxLength={8} />
                )}
                {!otpConfirmation ? (
                  <button className="wa-btn-primary" disabled={authBusy} onClick={handleSendOtp}>
                    Send Real-Time OTP
                  </button>
                ) : (
                  <button className="wa-btn-primary" disabled={authBusy} onClick={handleVerifyOtp}>
                    Verify OTP &amp; Sign In
                  </button>
                )}
              </div>
            )}
            {authTab === 'email' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className={`wa-chip ${emailMode === 'signup' ? 'active' : ''}`} onClick={() => setEmailMode('signup')}>
                    Create Account
                  </button>
                  <button className={`wa-chip ${emailMode === 'login' ? 'active' : ''}`} onClick={() => setEmailMode('login')}>
                    Sign In
                  </button>
                </div>
                {emailMode === 'signup' && (
                  <input className="wa-field" value={emailFullName} onChange={(e) => setEmailFullName(e.target.value)} placeholder="Full Name" />
                )}
                <input className="wa-field" type="email" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} placeholder="Email address" />
                <input className="wa-field" type="password" value={authPass} onChange={(e) => setAuthPass(e.target.value)} placeholder="Password (min 6 chars)" />
                <button className="wa-btn-primary" disabled={authBusy} onClick={handleEmailAuth}>
                  {emailMode === 'signup' ? 'Sign Up with Email' : 'Sign In with Email'}
                </button>
                {emailMode === 'login' && (
                  <button className="wa-btn-secondary" onClick={() => resetEmailPassword(authEmail.trim())}>
                    Reset Password
                  </button>
                )}
              </div>
            )}
            {authTab === 'google' && (
              <button className="wa-btn-primary" disabled={authBusy} onClick={handleGoogleSignIn}>
                Continue with Google
              </button>
            )}
          </div>
        </div>
      )}

      {/* Real WebRTC Audio/Video Call Modal */}
      {(outgoingCall || activeIncomingCall) && user && (
        <WebRtcCallModal
          incomingCall={activeIncomingCall}
          outgoingTarget={outgoingCall}
          currentUid={user.uid}
          currentName={myProfile?.displayName || user.displayName || 'WhatsChat User'}
          onEnd={() => {
            setOutgoingCall(null);
            setActiveIncomingCall(null);
          }}
        />
      )}

      {/* Two-Step PIN Lock Overlay */}
      {appLocked && pinLockHash && (
        <div className="wa-modal-backdrop" style={{ background: '#000', zIndex: 90 }}>
          <div className="wa-modal" style={{ maxWidth: 360, textAlign: 'center' }}>
            <Lock size={34} style={{ margin: '0 auto' }} />
            <h3>XOG App Locked</h3>
            <p style={{ fontSize: 13, color: 'var(--wa-text-secondary)' }}>
              Enter your two-step verification PIN to unlock WhatsChat.
            </p>
            <input
              className="wa-field"
              type="password"
              value={unlockPinInput}
              onChange={(e) => setUnlockPinInput(e.target.value)}
              placeholder="Enter PIN"
              maxLength={8}
            />
            <button
              className="wa-btn-primary"
              onClick={async () => {
                const hashed = await computeSha256Hex(`xog_pin_${unlockPinInput.trim()}`);
                if (hashed === pinLockHash) {
                  setAppLocked(false);
                  setUnlockPinInput('');
                } else {
                  setBannerError('Incorrect PIN.');
                }
              }}
            >
              Unlock
            </button>
          </div>
        </div>
      )}

      <div id="recaptcha-container" />
      <div className="xog-credit">made with arsh saifi</div>
    </div>
  );
}
