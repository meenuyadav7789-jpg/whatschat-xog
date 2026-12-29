import { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Bell,
  Camera,
  Check,
  Copy,
  Download,
  HardDrive,
  Laptop,
  Lock,
  QrCode,
  Shield,
  Trash2,
  Upload,
  UserX,
  X,
} from 'lucide-react';
import type { BlockedUser, LinkedDevice, PrivacyLevel } from '../types';
import { computeSha256Hex, decodeQrFromImageFile, formatBytes, generateQrDataUrl, initialsOf, isSafeDisplaySrc } from '../utils/media';

interface SettingsModalProps {
  user: User | null;
  privateEmail: string;
  myPhoneInput: string;
  setMyPhoneInput: (v: string) => void;
  nameInput: string;
  setNameInput: (v: string) => void;
  aboutInput: string;
  setAboutInput: (v: string) => void;
  myPhotoInput: string;
  darkMode: boolean;
  setDarkMode: (fn: (prev: boolean) => boolean) => void;
  wallpaper: string;
  setWallpaper: (v: string) => void;
  soundEnabled: boolean;
  setSoundEnabled: (v: boolean) => void;
  notifPreview: boolean;
  setNotifPreview: (v: boolean) => void;
  privacyLastSeen: PrivacyLevel;
  setPrivacyLastSeen: (v: PrivacyLevel) => void;
  privacyPhoto: PrivacyLevel;
  setPrivacyPhoto: (v: PrivacyLevel) => void;
  privacyAbout: PrivacyLevel;
  setPrivacyAbout: (v: PrivacyLevel) => void;
  readReceiptsEnabled: boolean;
  setReadReceiptsEnabled: (v: boolean) => void;
  hasPinLock: boolean;
  onSetPinLock: (pinHash: string) => Promise<void>;
  blockedUsers: BlockedUser[];
  onUnblockUser: (uid: string) => Promise<void>;
  linkedDevices: LinkedDevice[];
  onRegisterCurrentDevice: () => Promise<void>;
  onRevokeDevice: (id: string) => Promise<void>;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onClearLocalCache: () => void;
  onUploadDp: () => void;
  onRemoveDp: () => Promise<void>;
  onSaveProfile: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onOpenAuth: () => void;
  onScanQrUser: (uid: string) => Promise<void>;
  onClose: () => void;
}

export function SettingsModal(props: SettingsModalProps) {
  const [tab, setTab] = useState<'profile' | 'privacy' | 'qr' | 'backup'>('profile');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [pinMsg, setPinMsg] = useState<string | null>(null);
  const [qrScanMsg, setQrScanMsg] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const storageBytes = Object.keys(localStorage).reduce(
    (sum, k) => sum + k.length + (localStorage.getItem(k)?.length || 0),
    0
  );

  useEffect(() => {
    if (!props.user) return;
    const payload = JSON.stringify({
      app: 'XOG',
      uid: props.user.uid,
      name: props.nameInput || 'WhatsChat User',
    });
    generateQrDataUrl(payload).then(setQrDataUrl).catch(() => {});
  }, [props.user, props.nameInput]);

  async function savePin() {
    const clean = pinInput.trim();
    if (!clean) {
      await props.onSetPinLock('');
      setPinMsg('Two-step PIN lock disabled.');
      return;
    }
    if (clean.length < 4) {
      setPinMsg('Enter a 4 to 8 digit PIN.');
      return;
    }
    const hash = await computeSha256Hex(`xog_pin_${clean}`);
    await props.onSetPinLock(hash);
    setPinInput('');
    setPinMsg('Two-step PIN lock enabled!');
  }

  return (
    <div className="wa-modal-backdrop" onClick={props.onClose}>
      <div className="wa-modal" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3>XOG Settings, Privacy &amp; Tools</h3>
          <button className="wa-icon-btn" onClick={props.onClose}>
            <X size={20} />
          </button>
        </div>

        {!props.user ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontSize: 14, color: 'var(--wa-text-secondary)' }}>
              Sign in with Phone OTP, Email, or Google to customize your DP, Privacy, QR code, AI, and backups.
            </p>
            <button
              className="wa-btn-primary"
              onClick={() => {
                props.onClose();
                props.onOpenAuth();
              }}
            >
              Sign in / Create Account
            </button>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  ['profile', 'Profile & Theme'],
                  ['privacy', 'Privacy & Lock'],
                  ['qr', 'QR & Devices'],
                  ['backup', 'Backup & Storage'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  className={`wa-chip ${tab === key ? 'active' : ''}`}
                  onClick={() => setTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'profile' && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <div className="wa-avatar lg">
                    {isSafeDisplaySrc(props.myPhotoInput) ? (
                      <img src={props.myPhotoInput} alt={props.nameInput} referrerPolicy="no-referrer" />
                    ) : (
                      initialsOf(props.nameInput || 'U')
                    )}
                  </div>
                  <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>
                      {props.privateEmail || props.user.email || props.myPhoneInput || props.user.uid}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button className="wa-btn-secondary" onClick={props.onUploadDp}>
                        <Camera size={15} /> Upload DP (Auto-Saves)
                      </button>
                      {props.myPhotoInput && (
                        <button className="wa-btn-secondary" onClick={props.onRemoveDp}>
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <label style={{ fontSize: 12, fontWeight: 700 }}>Display Name</label>
                <input
                  className="wa-field"
                  value={props.nameInput}
                  onChange={(e) => props.setNameInput(e.target.value)}
                  maxLength={80}
                />

                <label style={{ fontSize: 12, fontWeight: 700 }}>Phone Number (for friend matching)</label>
                <input
                  className="wa-field"
                  value={props.myPhoneInput}
                  onChange={(e) => props.setMyPhoneInput(e.target.value)}
                  placeholder="+919876543210"
                  maxLength={24}
                />

                <label style={{ fontSize: 12, fontWeight: 700 }}>About / Bio</label>
                <input
                  className="wa-field"
                  value={props.aboutInput}
                  onChange={(e) => props.setAboutInput(e.target.value)}
                  maxLength={140}
                />

                <label style={{ fontSize: 12, fontWeight: 700 }}>Chat Wallpaper</label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(
                    [
                      ['default', 'Solid'],
                      ['grid', 'Mono Grid'],
                      ['waves', 'Obsidian Glow'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      className={`wa-chip ${props.wallpaper === id ? 'active' : ''}`}
                      onClick={() => props.setWallpaper(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Bell size={14} /> Message Notification Sound &amp; Browser Alerts
                    </span>
                    <input
                      type="checkbox"
                      checked={props.soundEnabled}
                      onChange={(e) => {
                        props.setSoundEnabled(e.target.checked);
                        if (e.target.checked && 'Notification' in window && Notification.permission === 'default') {
                          Notification.requestPermission().catch(() => {});
                        }
                      }}
                    />
                  </label>
                  <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                    <span>Show message text in notification previews</span>
                    <input
                      type="checkbox"
                      checked={props.notifPreview}
                      onChange={(e) => props.setNotifPreview(e.target.checked)}
                    />
                  </label>
                </div>

                <div style={{ display: 'flex', gap: 10, justifyContent: 'space-between' }}>
                  <button className="wa-btn-secondary" onClick={() => props.setDarkMode((d) => !d)}>
                    {props.darkMode ? 'White Mode' : 'Black Mode'}
                  </button>
                  <button className="wa-btn-primary" onClick={props.onSaveProfile}>
                    Save All Profile Settings
                  </button>
                </div>
              </>
            )}

            {tab === 'privacy' && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 13 }}>Last Seen &amp; Online visibility</span>
                  <select
                    className="wa-field"
                    style={{ width: 130, padding: 6 }}
                    value={props.privacyLastSeen}
                    onChange={(e) => props.setPrivacyLastSeen(e.target.value as PrivacyLevel)}
                  >
                    <option value="everyone">Everyone</option>
                    <option value="contacts">Contacts</option>
                    <option value="nobody">Nobody</option>
                  </select>

                  <span style={{ fontSize: 13 }}>Profile Photo visibility</span>
                  <select
                    className="wa-field"
                    style={{ width: 130, padding: 6 }}
                    value={props.privacyPhoto}
                    onChange={(e) => props.setPrivacyPhoto(e.target.value as PrivacyLevel)}
                  >
                    <option value="everyone">Everyone</option>
                    <option value="contacts">Contacts</option>
                    <option value="nobody">Nobody</option>
                  </select>

                  <span style={{ fontSize: 13 }}>About Bio visibility</span>
                  <select
                    className="wa-field"
                    style={{ width: 130, padding: 6 }}
                    value={props.privacyAbout}
                    onChange={(e) => props.setPrivacyAbout(e.target.value as PrivacyLevel)}
                  >
                    <option value="everyone">Everyone</option>
                    <option value="contacts">Contacts</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </div>

                <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                  <span>Read Receipts (Blue Ticks)</span>
                  <input
                    type="checkbox"
                    checked={props.readReceiptsEnabled}
                    onChange={(e) => props.setReadReceiptsEnabled(e.target.checked)}
                  />
                </label>

                <button className="wa-btn-primary" onClick={props.onSaveProfile}>
                  Save Privacy Settings
                </button>

                <div style={{ borderTop: '1px solid var(--wa-border)', paddingTop: 10 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <Lock size={14} /> Two-Step App Lock PIN ({props.hasPinLock ? 'Active' : 'Off'})
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="wa-field"
                      type="password"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder={props.hasPinLock ? 'New PIN (blank to remove)' : 'Set 4-8 digit PIN'}
                      maxLength={8}
                    />
                    <button className="wa-btn-secondary" onClick={savePin}>
                      {props.hasPinLock && !pinInput ? 'Disable' : 'Set PIN'}
                    </button>
                  </div>
                  {pinMsg && <div style={{ fontSize: 12, marginTop: 4 }}>{pinMsg}</div>}
                </div>

                <div style={{ borderTop: '1px solid var(--wa-border)', paddingTop: 10 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <UserX size={14} /> Blocked Users ({props.blockedUsers.length})
                  </div>
                  {props.blockedUsers.length === 0 ? (
                    <div style={{ fontSize: 12.5, color: 'var(--wa-text-secondary)' }}>
                      No blocked contacts.
                    </div>
                  ) : (
                    props.blockedUsers.map((b) => (
                      <div
                        key={b.blockedUid}
                        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}
                      >
                        <span style={{ fontSize: 13 }}>{b.displayName}</span>
                        <button
                          className="wa-btn-secondary"
                          onClick={() => props.onUnblockUser(b.blockedUid)}
                        >
                          Unblock
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div style={{ borderTop: '1px solid var(--wa-border)', paddingTop: 10, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <button className="wa-btn-secondary" onClick={props.onSignOut}>
                    Sign out
                  </button>
                  {!confirmDelete ? (
                    <button
                      className="wa-btn-secondary"
                      style={{ color: '#ef4444' }}
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 size={14} /> Delete Account
                    </button>
                  ) : (
                    <button
                      className="wa-btn-primary"
                      style={{ background: '#dc2626', color: '#fff' }}
                      onClick={props.onDeleteAccount}
                    >
                      Confirm Permanent Delete
                    </button>
                  )}
                </div>
              </>
            )}

            {tab === 'qr' && (
              <>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
                    <QrCode size={15} style={{ verticalAlign: 'middle' }} /> My XOG Contact QR Code
                  </div>
                  {qrDataUrl && (
                    <img
                      src={qrDataUrl}
                      alt="My XOG QR"
                      style={{
                        width: 170,
                        height: 170,
                        borderRadius: 14,
                        border: '2px solid var(--wa-border)',
                        background: '#fff',
                        padding: 6,
                      }}
                    />
                  )}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <button
                    className="wa-btn-primary"
                    onClick={async () => {
                      const inviteUrl = `${window.location.origin}/?addUid=${encodeURIComponent(props.user!.uid)}`;
                      if (navigator.share) {
                        await navigator.share({
                          title: 'Chat with me on WhatsChat XOG',
                          text: 'Join me on WhatsChat XOG!',
                          url: inviteUrl,
                        }).catch(() => {});
                      } else {
                        await navigator.clipboard?.writeText(inviteUrl);
                        setInviteCopied(true);
                        window.setTimeout(() => setInviteCopied(false), 1800);
                      }
                    }}
                  >
                    {inviteCopied ? <Check size={15} /> : <Copy size={15} />} Share Invite Link
                  </button>
                  <label className="wa-btn-secondary" style={{ cursor: 'pointer' }}>
                    Scan Friend QR Image
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        try {
                          const decoded = await decodeQrFromImageFile(f);
                          if (!decoded) {
                            setQrScanMsg('No valid QR code found in image.');
                            return;
                          }
                          const parsed = JSON.parse(decoded) as { uid?: string };
                          if (parsed.uid) {
                            await props.onScanQrUser(parsed.uid);
                            props.onClose();
                          }
                        } catch {
                          setQrScanMsg('Invalid XOG QR code.');
                        }
                      }}
                    />
                  </label>
                </div>
                {qrScanMsg && <div style={{ fontSize: 12.5, textAlign: 'center' }}>{qrScanMsg}</div>}

                <div style={{ borderTop: '1px solid var(--wa-border)', paddingTop: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                      <Laptop size={14} /> Linked Devices ({props.linkedDevices.filter((d) => !d.revoked).length})
                    </span>
                    <button className="wa-btn-secondary" onClick={props.onRegisterCurrentDevice}>
                      Link Current Browser
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 130, overflowY: 'auto' }}>
                    {props.linkedDevices
                      .filter((d) => !d.revoked)
                      .map((dev) => (
                        <div
                          key={dev.id}
                          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}
                        >
                          <span>
                            {dev.deviceName} ({dev.platform})
                          </span>
                          <button
                            className="wa-mini-btn"
                            onClick={() => props.onRevokeDevice(dev.id)}
                          >
                            Revoke
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              </>
            )}

            {tab === 'backup' && (
              <>
                <div
                  style={{
                    border: '1px solid var(--wa-border)',
                    borderRadius: 12,
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Shield size={15} /> Chat Backup &amp; Restore
                  </div>
                  <p style={{ fontSize: 12.5, color: 'var(--wa-text-secondary)' }}>
                    Download all your chats and message history as a JSON backup or restore saved notes back into WhatsChat.
                  </p>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button className="wa-btn-primary" onClick={props.onExportBackup}>
                      <Download size={15} /> Backup Chats (JSON)
                    </button>
                    <label className="wa-btn-secondary" style={{ cursor: 'pointer' }}>
                      <Upload size={15} /> Restore Backup JSON
                      <input
                        type="file"
                        accept=".json,application/json"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) props.onImportBackup(f);
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div
                  style={{
                    border: '1px solid var(--wa-border)',
                    borderRadius: 12,
                    padding: 12,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <HardDrive size={15} /> Storage &amp; Offline Cache
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--wa-text-secondary)' }}>
                      Local cache &amp; preferences: {formatBytes(storageBytes) || '0 B'}
                    </div>
                  </div>
                  <button className="wa-btn-secondary" onClick={props.onClearLocalCache}>
                    Clear Cache
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
