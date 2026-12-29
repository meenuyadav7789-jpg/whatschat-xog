import { useState } from 'react';
import { Camera, Check, Copy, Shield, UserMinus, UserPlus, Users, X } from 'lucide-react';
import type { ChatThread, UserProfile } from '../types';
import { initialsOf, isSafeDisplaySrc } from '../utils/media';

interface GroupManageModalProps {
  chat: ChatThread;
  currentUid: string;
  users: UserProfile[];
  resolveName: (u: UserProfile) => string;
  onClose: () => void;
  onSaveMeta: (title: string, description: string, avatarUrl: string) => Promise<void>;
  onUpdateMembers: (
    nextParticipants: string[],
    nextAdmins: string[],
    onlyAdminsCanSend: boolean,
    onlyAdminsEditInfo: boolean,
    inviteCode: string
  ) => Promise<void>;
  onLeaveGroup: () => Promise<void>;
  onPickAvatar: (setUrl: (url: string) => void) => void;
}

export function GroupManageModal({
  chat,
  currentUid,
  users,
  resolveName,
  onClose,
  onSaveMeta,
  onUpdateMembers,
  onLeaveGroup,
  onPickAvatar,
}: GroupManageModalProps) {
  const isOwner = chat.ownerId === currentUid;
  const isAdmin = isOwner || Boolean(chat.adminIds?.includes(currentUid));
  const canEditInfo = isAdmin || !chat.onlyAdminsEditInfo;

  const [title, setTitle] = useState(chat.title || '');
  const [description, setDescription] = useState(chat.description || '');
  const [avatarUrl, setAvatarUrl] = useState(chat.avatarUrl || '');
  const [participants, setParticipants] = useState<string[]>(chat.participantIds || []);
  const [admins, setAdmins] = useState<string[]>(chat.adminIds || [chat.ownerId]);
  const [onlyAdminsCanSend, setOnlyAdminsCanSend] = useState(Boolean(chat.onlyAdminsCanSend));
  const [onlyAdminsEditInfo, setOnlyAdminsEditInfo] = useState(Boolean(chat.onlyAdminsEditInfo));
  const [inviteCode, setInviteCode] = useState(
    chat.inviteCode || `XOG-${chat.id.slice(0, 6).toUpperCase()}`
  );
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const nonMembers = users.filter((u) => !participants.includes(u.uid));

  async function handleSaveAll() {
    setBusy(true);
    try {
      if (canEditInfo && title.trim()) {
        await onSaveMeta(title.trim(), description.trim(), avatarUrl);
      }
      if (isAdmin) {
        await onUpdateMembers(
          Array.from(new Set([chat.ownerId, ...participants])).slice(0, 100),
          Array.from(new Set([chat.ownerId, ...admins.filter((a) => participants.includes(a))])).slice(0, 50),
          onlyAdminsCanSend,
          onlyAdminsEditInfo,
          inviteCode
        );
      }
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wa-modal-backdrop" onClick={onClose}>
      <div className="wa-modal" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3>Group Info &amp; Admins</h3>
          <button className="wa-icon-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div className="wa-avatar lg">
            {isSafeDisplaySrc(avatarUrl) ? (
              <img src={avatarUrl} alt="Group DP" />
            ) : (
              initialsOf(title || 'G')
            )}
          </div>
          {canEditInfo && (
            <button className="wa-btn-secondary" onClick={() => onPickAvatar(setAvatarUrl)}>
              <Camera size={15} /> Change Group DP
            </button>
          )}
        </div>

        <label style={{ fontSize: 12, fontWeight: 700 }}>Group Name</label>
        <input
          className="wa-field"
          value={title}
          disabled={!canEditInfo}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={80}
        />

        <label style={{ fontSize: 12, fontWeight: 700 }}>Group Description</label>
        <input
          className="wa-field"
          value={description}
          disabled={!canEditInfo}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Add group description or rules..."
          maxLength={300}
        />

        {isAdmin && (
          <div
            style={{
              border: '1px solid var(--wa-border)',
              borderRadius: 12,
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Shield size={14} /> Group Permissions
            </div>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13 }}>
              <span>Only admins can send messages</span>
              <input
                type="checkbox"
                checked={onlyAdminsCanSend}
                onChange={(e) => setOnlyAdminsCanSend(e.target.checked)}
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13 }}>
              <span>Only admins edit group info</span>
              <input
                type="checkbox"
                checked={onlyAdminsEditInfo}
                onChange={(e) => setOnlyAdminsEditInfo(e.target.checked)}
              />
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                className="wa-field"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.slice(0, 32))}
                placeholder="Invite code"
              />
              <button
                className="wa-btn-secondary"
                onClick={() => {
                  navigator.clipboard?.writeText(
                    `${window.location.origin}/?join=${encodeURIComponent(chat.id)}&code=${encodeURIComponent(inviteCode)}`
                  );
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          </div>
        )}

        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--wa-text-secondary)' }}>
          PARTICIPANTS ({participants.length}/100)
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflowY: 'auto' }}>
          {participants.map((uid) => {
            const profile = users.find((u) => u.uid === uid);
            const name = profile ? resolveName(profile) : uid === currentUid ? 'You' : uid.slice(0, 12);
            const memberIsOwner = uid === chat.ownerId;
            const memberIsAdmin = memberIsOwner || admins.includes(uid);
            return (
              <div
                key={uid}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 8px',
                  borderRadius: 8,
                  background: 'var(--wa-bg-header)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Users size={14} />
                  <span style={{ fontSize: 13.5, fontWeight: 600 }}>
                    {name} {uid === currentUid ? '(You)' : ''}
                  </span>
                  {memberIsAdmin && (
                    <span
                      style={{
                        fontSize: 10.5,
                        padding: '1px 6px',
                        borderRadius: 99,
                        border: '1px solid var(--wa-border)',
                      }}
                    >
                      {memberIsOwner ? 'Owner' : 'Admin'}
                    </span>
                  )}
                </div>
                {isAdmin && !memberIsOwner && (
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      className="wa-mini-btn"
                      title={memberIsAdmin ? 'Dismiss Admin' : 'Make Admin'}
                      onClick={() =>
                        setAdmins((prev) =>
                          memberIsAdmin ? prev.filter((x) => x !== uid) : [...prev, uid]
                        )
                      }
                    >
                      <Shield size={14} />
                    </button>
                    <button
                      className="wa-mini-btn"
                      title="Remove Member"
                      onClick={() => setParticipants((prev) => prev.filter((x) => x !== uid))}
                    >
                      <UserMinus size={14} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {isAdmin && nonMembers.length > 0 && participants.length < 100 && (
          <>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--wa-text-secondary)' }}>
              ADD MEMBERS
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 90, overflowY: 'auto' }}>
              {nonMembers.slice(0, 20).map((u) => (
                <button
                  key={u.uid}
                  className="wa-chip"
                  onClick={() => setParticipants((prev) => [...prev, u.uid])}
                >
                  <UserPlus size={12} /> {resolveName(u)}
                </button>
              ))}
            </div>
          </>
        )}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
          {!isOwner ? (
            <button
              className="wa-btn-secondary"
              style={{ color: '#ef4444' }}
              onClick={onLeaveGroup}
            >
              Leave Group
            </button>
          ) : (
            <span />
          )}
          <button className="wa-btn-primary" disabled={busy} onClick={handleSaveAll}>
            {busy ? 'Saving...' : 'Save Group Settings'}
          </button>
        </div>
      </div>
    </div>
  );
}
