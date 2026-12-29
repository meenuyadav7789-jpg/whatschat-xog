export type NavTab = 'chats' | 'updates' | 'communities' | 'calls' | 'ai' | 'settings';
export type ChatFilter = 'all' | 'unread' | 'groups' | 'archived' | 'starred';
export type PrivacyLevel = 'everyone' | 'contacts' | 'nobody';

export interface UserProfile {
  uid: string;
  displayName: string;
  photoUrl: string;
  about: string;
  isOnline: boolean;
  lastSeenAt: number;
  privacyLastSeen?: PrivacyLevel;
  privacyPhoto?: PrivacyLevel;
  privacyAbout?: PrivacyLevel;
  readReceiptsEnabled?: boolean;
}

export interface SavedContact {
  id: string;
  ownerId: string;
  peerUid: string;
  savedName: string;
  note: string;
  photoUrl: string;
  chatId: string;
  createdAt: number;
  updatedAt: number;
}

export interface StarredMessage {
  id: string;
  ownerId: string;
  chatId: string;
  messageId: string;
  senderName: string;
  text: string;
  messageType: MessageKind;
  createdAt: number;
}

export interface BlockedUser {
  id: string;
  ownerId: string;
  blockedUid: string;
  displayName: string;
  createdAt: number;
}

export interface LinkedDevice {
  id: string;
  ownerId: string;
  deviceName: string;
  platform: string;
  revoked: boolean;
  lastActiveAt: number;
  createdAt: number;
}

export interface AiAssistantMessage {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  text: string;
  model?: string;
  attachmentName?: string;
  createdAt: number;
}

export interface ChatThread {
  id: string;
  isGroup: boolean;
  title: string;
  description?: string;
  avatarUrl: string;
  ownerId: string;
  adminIds?: string[];
  participantIds: string[];
  onlyAdminsCanSend?: boolean;
  onlyAdminsEditInfo?: boolean;
  inviteCode?: string;
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageAt: number;
  pinnedBy: string[];
  archivedBy: string[];
  mutedBy?: string[];
  createdAt: number;
}

export type MessageKind = 'text' | 'voice' | 'image' | 'video' | 'file' | 'location' | 'system';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  messageType: MessageKind;
  replyToId?: string;
  replyToText: string;
  replyToSender: string;
  forwardedFrom?: string;
  mediaData?: string;
  mediaName?: string;
  mediaMime?: string;
  mediaSize?: number;
  mediaDurationMs?: number;
  chunkCount?: number;
  lat?: number;
  lng?: number;
  reaction: string;
  reactions?: Record<string, string>;
  readBy: string[];
  deliveredTo?: string[];
  deletedBy?: string[];
  deletedForAll?: boolean;
  editedAt?: number;
  createdAt: number;
  pendingStatus?: 'sending' | 'queued' | 'failed';
}

export interface StatusUpdate {
  id: string;
  ownerId: string;
  isPublic: boolean;
  authorName: string;
  authorPhotoUrl: string;
  caption: string;
  bgColor: string;
  mediaData?: string;
  viewedBy: string[];
  createdAt: number;
  expiresAt: number;
}

export interface CallRecord {
  id: string;
  callerId: string;
  callerName: string;
  calleeId: string;
  calleeName: string;
  participantIds: string[];
  callType: 'audio' | 'video';
  status: 'ringing' | 'answered' | 'missed' | 'ended' | 'declined';
  offerSdp?: string;
  answerSdp?: string;
  callerCandidates?: string[];
  calleeCandidates?: string[];
  durationSeconds: number;
  endedAt?: number;
  createdAt: number;
}
