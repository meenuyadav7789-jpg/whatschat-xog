import 'dart:convert';
import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:crypto/crypto.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';

import 'firebase_options.dart';
import 'local_store.dart';
import 'services.dart';
import 'widgets.dart';

class GroupManagePage extends StatefulWidget {
  const GroupManagePage({
    super.key,
    required this.chatId,
    required this.chatData,
    required this.allUsers,
    required this.resolveName,
  });

  final String chatId;
  final Map<String, dynamic> chatData;
  final List<Map<String, dynamic>> allUsers;
  final String Function(String uid) resolveName;

  @override
  State<GroupManagePage> createState() => _GroupManagePageState();
}

class _GroupManagePageState extends State<GroupManagePage> {
  final TextEditingController _titleCtrl = TextEditingController();
  final TextEditingController _descCtrl = TextEditingController();
  late String _avatarUrl;
  late List<String> _participants;
  late List<String> _admins;
  late bool _onlyAdminsSend;
  late bool _onlyAdminsEdit;
  late String _inviteCode;
  bool _saving = false;

  FirebaseFirestore get _db =>
      FirebaseFirestore.instanceFor(app: FirebaseAuth.instance.app, databaseId: DefaultFirebaseOptions.databaseId);

  @override
  void initState() {
    super.initState();
    _titleCtrl.text = (widget.chatData['title'] as String?) ?? '';
    _descCtrl.text = (widget.chatData['description'] as String?) ?? '';
    _avatarUrl = (widget.chatData['avatarUrl'] as String?) ?? '';
    _participants = List<String>.from((widget.chatData['participantIds'] as List?) ?? []);
    _admins = List<String>.from((widget.chatData['adminIds'] as List?) ?? []);
    _onlyAdminsSend = widget.chatData['onlyAdminsCanSend'] == true;
    _onlyAdminsEdit = widget.chatData['onlyAdminsEditInfo'] == true;
    _inviteCode = (widget.chatData['inviteCode'] as String?) ?? 'XOG-${widget.chatId.substring(0, 5).toUpperCase()}';
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _descCtrl.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final uid = FirebaseAuth.instance.currentUser?.uid;
    if (uid == null) return;
    final ownerId = (widget.chatData['ownerId'] as String?) ?? '';
    final isAdmin = ownerId == uid || _admins.contains(uid);
    final canEditInfo = isAdmin || !_onlyAdminsEdit;
    setState(() => _saving = true);
    try {
      final ref = _db.collection('chats').doc(widget.chatId);
      if (canEditInfo && _titleCtrl.text.trim().isNotEmpty) {
        await ref.update({
          'title': _titleCtrl.text.trim().substring(0, _titleCtrl.text.trim().length.clamp(0, 80)),
          'description': _descCtrl.text.trim().substring(0, _descCtrl.text.trim().length.clamp(0, 300)),
          'avatarUrl': _avatarUrl,
        });
      }
      if (isAdmin) {
        final nextP = {ownerId, ..._participants}.toList().take(100).toList();
        final nextA = {ownerId, ..._admins.where((a) => nextP.contains(a))}.toList().take(50).toList();
        await ref.update({
          'participantIds': nextP,
          'adminIds': nextA,
          'onlyAdminsCanSend': _onlyAdminsSend,
          'onlyAdminsEditInfo': _onlyAdminsEdit,
          'inviteCode': _inviteCode,
        });
      }
      if (mounted) Navigator.pop(context);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final uid = FirebaseAuth.instance.currentUser?.uid ?? '';
    final ownerId = (widget.chatData['ownerId'] as String?) ?? '';
    final isOwner = ownerId == uid;
    final isAdmin = isOwner || _admins.contains(uid);
    final canEditInfo = isAdmin || !_onlyAdminsEdit;
    final nonMembers = widget.allUsers.where((u) => !_participants.contains(u['uid'])).toList();

    return Scaffold(
      appBar: AppBar(title: const Text('Group Info & Admins')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Center(
            child: GestureDetector(
              onTap: !canEditInfo
                  ? null
                  : () async {
                      final picked = await XogNativeBridge.pickImages(multiple: false, maxDim: 280, maxChars: 170000);
                      if (picked.isNotEmpty && mounted) {
                        setState(() => _avatarUrl = (picked.first['dataUrl'] as String?) ?? '');
                      }
                    },
              child: CircleAvatar(
                radius: 40,
                child: _avatarUrl.isNotEmpty
                    ? ClipOval(child: CachedBase64Image(src: _avatarUrl, width: 80, height: 80))
                    : const Icon(Icons.group, size: 36),
              ),
            ),
          ),
          const SizedBox(height: 12),
          TextField(controller: _titleCtrl, enabled: canEditInfo, decoration: const InputDecoration(labelText: 'Group Name', border: OutlineInputBorder())),
          const SizedBox(height: 10),
          TextField(controller: _descCtrl, enabled: canEditInfo, decoration: const InputDecoration(labelText: 'Description', border: OutlineInputBorder())),
          if (isAdmin) ...[
            SwitchListTile(
              title: const Text('Only admins can send messages'),
              value: _onlyAdminsSend,
              onChanged: (v) => setState(() => _onlyAdminsSend = v),
            ),
            SwitchListTile(
              title: const Text('Only admins can edit info'),
              value: _onlyAdminsEdit,
              onChanged: (v) => setState(() => _onlyAdminsEdit = v),
            ),
            ListTile(
              leading: const Icon(Icons.link),
              title: Text('Invite Code: $_inviteCode'),
              trailing: const Icon(Icons.share),
              onTap: () => XogNativeBridge.shareText('Join my WhatsChat XOG group "${_titleCtrl.text}" with code: $_inviteCode'),
            ),
          ],
          const Divider(),
          Text('Participants (${_participants.length}/100)', style: const TextStyle(fontWeight: FontWeight.w700)),
          ..._participants.map((pid) {
            final memberIsOwner = pid == ownerId;
            final memberIsAdmin = memberIsOwner || _admins.contains(pid);
            return ListTile(
              dense: true,
              title: Text('${widget.resolveName(pid)}${pid == uid ? " (You)" : ""}'),
              subtitle: memberIsAdmin ? Text(memberIsOwner ? 'Owner' : 'Admin') : null,
              trailing: isAdmin && !memberIsOwner
                  ? Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        IconButton(
                          icon: Icon(memberIsAdmin ? Icons.shield : Icons.shield_outlined, size: 20),
                          onPressed: () => setState(() {
                            if (memberIsAdmin) {
                              _admins.remove(pid);
                            } else {
                              _admins.add(pid);
                            }
                          }),
                        ),
                        IconButton(
                          icon: const Icon(Icons.person_remove_outlined, size: 20),
                          onPressed: () => setState(() {
                            _participants.remove(pid);
                            _admins.remove(pid);
                          }),
                        ),
                      ],
                    )
                  : null,
            );
          }),
          if (isAdmin && nonMembers.isNotEmpty) ...[
            const Divider(),
            const Text('Add Members', style: TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              children: nonMembers
                  .take(25)
                  .map((u) => ActionChip(
                        avatar: const Icon(Icons.add, size: 16),
                        label: Text(widget.resolveName(u['uid'] as String)),
                        onPressed: () => setState(() => _participants.add(u['uid'] as String)),
                      ))
                  .toList(),
            ),
          ],
          const SizedBox(height: 18),
          FilledButton(onPressed: _saving ? null : _save, child: Text(_saving ? 'Saving...' : 'Save Group Settings')),
          if (!isOwner) ...[
            const SizedBox(height: 8),
            TextButton(
              style: TextButton.styleFrom(foregroundColor: Colors.red),
              onPressed: () async {
                final nextP = _participants.where((p) => p != uid).toList();
                final nextA = _admins.where((a) => a != uid).toList();
                await _db.collection('chats').doc(widget.chatId).update({'participantIds': nextP, 'adminIds': nextA});
                if (context.mounted) Navigator.pop(context, 'left');
              },
              child: const Text('Leave Group'),
            ),
          ],
        ],
      ),
    );
  }
}

class SettingsAndToolsTab extends StatefulWidget {
  const SettingsAndToolsTab({
    super.key,
    required this.user,
    required this.profile,
    required this.initialPhone,
    required this.darkMode,
    required this.wallpaper,
    required this.chats,
    required this.onToggleTheme,
    required this.onSetWallpaper,
    required this.onOpenAuth,
    required this.onSignOut,
    required this.onPhoneSaved,
    required this.onOpenQr,
    required this.onSnack,
  });

  final User? user;
  final Map<String, dynamic>? profile;
  final String initialPhone;
  final bool darkMode;
  final String wallpaper;
  final List<Map<String, dynamic>> chats;
  final ValueChanged<bool> onToggleTheme;
  final ValueChanged<String> onSetWallpaper;
  final Future<void> Function() onOpenAuth;
  final Future<void> Function() onSignOut;
  final ValueChanged<String> onPhoneSaved;
  final Future<void> Function() onOpenQr;
  final ValueChanged<String> onSnack;

  @override
  State<SettingsAndToolsTab> createState() => _SettingsAndToolsTabState();
}

class _SettingsAndToolsTabState extends State<SettingsAndToolsTab> {
  final TextEditingController _nameCtrl = TextEditingController();
  final TextEditingController _aboutCtrl = TextEditingController();
  final TextEditingController _phoneCtrl = TextEditingController();

  String _photoUrl = '';
  String _prevPhone = '';
  String _privacyLastSeen = 'everyone';
  String _privacyPhoto = 'everyone';
  String _privacyAbout = 'everyone';
  bool _readReceipts = true;
  bool _soundEnabled = XogPushService.instance.soundEnabled;
  bool _vibrationEnabled = XogPushService.instance.vibrationEnabled;
  bool _showPreview = XogPushService.instance.showPreview;
  int _cacheBytes = 0;
  bool _saving = false;

  FirebaseFirestore get _db =>
      FirebaseFirestore.instanceFor(app: FirebaseAuth.instance.app, databaseId: DefaultFirebaseOptions.databaseId);

  @override
  void initState() {
    super.initState();
    _syncFromWidget();
    _loadStorage();
  }

  @override
  void didUpdateWidget(covariant SettingsAndToolsTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.user?.uid != widget.user?.uid || oldWidget.profile?['displayName'] != widget.profile?['displayName']) {
      _syncFromWidget();
    }
  }

  void _syncFromWidget() {
    final u = widget.user;
    if (u == null) return;
    _nameCtrl.text = (widget.profile?['displayName'] as String?) ?? u.displayName ?? '';
    _aboutCtrl.text = (widget.profile?['about'] as String?) ?? 'Hey there! I am using WhatsChat.';
    _phoneCtrl.text = widget.initialPhone.isNotEmpty ? widget.initialPhone : (u.phoneNumber ?? '');
    _prevPhone = _phoneCtrl.text.trim();
    _photoUrl = (widget.profile?['photoUrl'] as String?) ?? u.photoURL ?? '';
    _privacyLastSeen = (widget.profile?['privacyLastSeen'] as String?) ?? 'everyone';
    _privacyPhoto = (widget.profile?['privacyPhoto'] as String?) ?? 'everyone';
    _privacyAbout = (widget.profile?['privacyAbout'] as String?) ?? 'everyone';
    _readReceipts = widget.profile?['readReceiptsEnabled'] != false;
  }

  Future<void> _loadStorage() async {
    final b = await XogLocalStore.instance.estimateStorageBytes();
    if (mounted) setState(() => _cacheBytes = b);
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _aboutCtrl.dispose();
    _phoneCtrl.dispose();
    super.dispose();
  }

  Future<void> _autoSaveDp({required bool camera}) async {
    final u = widget.user;
    if (u == null) {
      await widget.onOpenAuth();
      return;
    }
    try {
      String? url;
      if (camera) {
        final cam = await XogNativeBridge.openCamera(videoMode: false, maxChars: 170000);
        if (cam != null && cam['dataUrl'] is String) url = cam['dataUrl'] as String;
      } else {
        final list = await XogNativeBridge.pickImages(multiple: false, maxDim: 280, maxChars: 170000);
        if (list.isNotEmpty) url = list.first['dataUrl'] as String?;
      }
      if (url == null || url.length > 200000) {
        if (url != null) widget.onSnack('Selected DP exceeds 200 KB limit. Pick a smaller crop.');
        return;
      }
      if (mounted) setState(() => _photoUrl = url!);
      final now = DateTime.now().millisecondsSinceEpoch;
      await _db.collection('users').doc(u.uid).update({'photoUrl': url, 'lastSeenAt': _privacyLastSeen == 'nobody' ? 0 : now});
      final phone = _phoneCtrl.text.trim();
      final rawName = _nameCtrl.text.trim().isNotEmpty ? _nameCtrl.text.trim() : 'WhatsChat User';
      final clippedName = rawName.substring(0, rawName.length.clamp(0, 80));
      if (phone.isNotEmpty) {
        final hash = await XogNativeBridge.computePhoneHash(phone);
        if (hash.isNotEmpty) {
          await _db.collection('phoneIndex').doc(hash).set({
            'uid': u.uid,
            'displayName': clippedName,
            'photoUrl': url,
            'updatedAt': now,
          });
        }
      }
      widget.onSnack('DP automatically save ho gayi!');
    } catch (e) {
      widget.onSnack('DP error: $e');
    }
  }

  Future<void> _saveAll() async {
    final u = widget.user;
    if (u == null) return;
    setState(() => _saving = true);
    try {
      final now = DateTime.now().millisecondsSinceEpoch;
      final safeName = (_nameCtrl.text.trim().isNotEmpty ? _nameCtrl.text.trim() : 'WhatsChat User');
      final safeAbout = (_aboutCtrl.text.trim().isNotEmpty ? _aboutCtrl.text.trim() : 'Hey there! I am using WhatsChat.');
      final cleanPhone = _phoneCtrl.text.trim();

      await _db.collection('users').doc(u.uid).update({
        'displayName': safeName.substring(0, safeName.length.clamp(0, 80)),
        'about': safeAbout.substring(0, safeAbout.length.clamp(0, 140)),
        'photoUrl': _photoUrl,
        'privacyLastSeen': _privacyLastSeen,
        'privacyPhoto': _privacyPhoto,
        'privacyAbout': _privacyAbout,
        'readReceiptsEnabled': _readReceipts,
        'isOnline': _privacyLastSeen != 'nobody',
        'lastSeenAt': _privacyLastSeen == 'nobody' ? 0 : now,
      });

      await _db.collection('users_private').doc(u.uid).set({
        'uid': u.uid,
        'email': u.email ?? '',
        'phone': cleanPhone.substring(0, cleanPhone.length.clamp(0, 24)),
        'updatedAt': now,
      }, SetOptions(merge: true));

      if (_prevPhone.isNotEmpty && _prevPhone != cleanPhone) {
        final oldHash = await XogNativeBridge.computePhoneHash(_prevPhone);
        if (oldHash.isNotEmpty) {
          await _db.collection('phoneIndex').doc(oldHash).delete().catchError((_) {});
        }
      }
      if (cleanPhone.isNotEmpty) {
        final hash = await XogNativeBridge.computePhoneHash(cleanPhone);
        if (hash.isNotEmpty) {
          await _db.collection('phoneIndex').doc(hash).set({
            'uid': u.uid,
            'displayName': safeName.substring(0, safeName.length.clamp(0, 80)),
            'photoUrl': _photoUrl,
            'updatedAt': now,
          });
        }
      }
      _prevPhone = cleanPhone;
      widget.onPhoneSaved(cleanPhone);
      widget.onSnack('Profile, Privacy & Phone Number saved!');
    } catch (e) {
      widget.onSnack('Save error: $e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _setPinLock() async {
    final u = widget.user;
    if (u == null) return;
    final ctrl = TextEditingController();
    final res = await showDialog<String>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('Two-Step Verification PIN'),
        content: TextField(
          controller: ctrl,
          keyboardType: TextInputType.number,
          obscureText: true,
          maxLength: 8,
          decoration: const InputDecoration(hintText: '4-8 digit PIN (leave empty to remove)'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(context, ctrl.text.trim()), child: const Text('Save')),
        ],
      ),
    );
    if (res == null) return;
    final hash = res.isEmpty ? '' : sha256.convert(utf8.encode('xog_pin_$res')).toString();
    await _db.collection('users_private').doc(u.uid).update({
      'twoStepPinHash': hash,
      'appLockEnabled': hash.isNotEmpty,
      'updatedAt': DateTime.now().millisecondsSinceEpoch,
    });
    widget.onSnack(hash.isNotEmpty ? 'Two-step PIN lock enabled!' : 'PIN lock disabled.');
  }

  Future<void> _exportBackup() async {
    final dir = await getTemporaryDirectory();
    final out = File('${dir.path}/XOG_Backup_${DateTime.now().millisecondsSinceEpoch}.json');
    await out.writeAsString(jsonEncode({'exportedAt': DateTime.now().millisecondsSinceEpoch, 'chats': widget.chats}));
    final saved = await XogNativeBridge.saveToDownloads(
      filePath: out.path,
      fileName: 'XOG_Chat_Backup.json',
      mimeType: 'application/json',
    );
    widget.onSnack('Backup saved to ${saved ?? "Downloads"}');
  }

  @override
  Widget build(BuildContext context) {
    final u = widget.user;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 80),
      children: [
        if (u == null) ...[
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text('Login / Sign Up Karein', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 8),
                  FilledButton.icon(
                    onPressed: widget.onOpenAuth,
                    icon: const Icon(Icons.login),
                    label: const Text('Phone OTP / Email / Google Login'),
                  ),
                ],
              ),
            ),
          ),
        ] else ...[
          Center(
            child: Column(
              children: [
                GestureDetector(
                  onTap: () => _autoSaveDp(camera: false),
                  child: CircleAvatar(
                    radius: 42,
                    child: _photoUrl.isNotEmpty
                        ? ClipOval(child: CachedBase64Image(src: _photoUrl, width: 84, height: 84))
                        : Text((_nameCtrl.text.isNotEmpty ? _nameCtrl.text[0] : 'U').toUpperCase(), style: const TextStyle(fontSize: 28)),
                  ),
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  children: [
                    FilledButton.tonalIcon(
                      icon: const Icon(Icons.photo_library_outlined, size: 16),
                      label: const Text('Gallery DP'),
                      onPressed: () => _autoSaveDp(camera: false),
                    ),
                    FilledButton.tonalIcon(
                      icon: const Icon(Icons.camera_alt_outlined, size: 16),
                      label: const Text('Camera DP'),
                      onPressed: () => _autoSaveDp(camera: true),
                    ),
                    FilledButton.tonalIcon(
                      icon: const Icon(Icons.qr_code, size: 16),
                      label: const Text('QR & Invite'),
                      onPressed: widget.onOpenQr,
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          TextField(controller: _nameCtrl, maxLength: 80, decoration: const InputDecoration(labelText: 'Display Name', border: OutlineInputBorder(), counterText: '')),
          const SizedBox(height: 10),
          TextField(controller: _phoneCtrl, maxLength: 24, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Phone Number (Contacts Match)', border: OutlineInputBorder(), counterText: '')),
          const SizedBox(height: 10),
          TextField(controller: _aboutCtrl, maxLength: 140, decoration: const InputDecoration(labelText: 'About', border: OutlineInputBorder(), counterText: '')),
          const SizedBox(height: 12),
          const Text('Privacy Controls', style: TextStyle(fontWeight: FontWeight.w700)),
          DropdownButtonFormField<String>(
            initialValue: _privacyLastSeen,
            decoration: const InputDecoration(labelText: 'Last Seen Visibility'),
            items: const [
              DropdownMenuItem(value: 'everyone', child: Text('Everyone')),
              DropdownMenuItem(value: 'contacts', child: Text('Contacts Only')),
              DropdownMenuItem(value: 'nobody', child: Text('Nobody')),
            ],
            onChanged: (v) => setState(() => _privacyLastSeen = v ?? 'everyone'),
          ),
          DropdownButtonFormField<String>(
            initialValue: _privacyPhoto,
            decoration: const InputDecoration(labelText: 'Profile Photo Visibility'),
            items: const [
              DropdownMenuItem(value: 'everyone', child: Text('Everyone')),
              DropdownMenuItem(value: 'contacts', child: Text('Contacts Only')),
              DropdownMenuItem(value: 'nobody', child: Text('Nobody')),
            ],
            onChanged: (v) => setState(() => _privacyPhoto = v ?? 'everyone'),
          ),
          SwitchListTile(
            title: const Text('Read Receipts (Blue Ticks)'),
            value: _readReceipts,
            onChanged: (v) => setState(() => _readReceipts = v),
          ),
          FilledButton(onPressed: _saving ? null : _saveAll, child: Text(_saving ? 'Saving...' : 'Save Profile & Privacy')),
          const Divider(height: 28),
          const Text('Appearance & Notifications', style: TextStyle(fontWeight: FontWeight.w700)),
          SwitchListTile(
            title: const Text('Dark Mode (Black & White)'),
            value: widget.darkMode,
            onChanged: widget.onToggleTheme,
          ),
          ListTile(
            title: const Text('Chat Wallpaper'),
            subtitle: Text(widget.wallpaper.toUpperCase()),
            trailing: SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'default', label: Text('Solid')),
                ButtonSegment(value: 'grid', label: Text('Grid')),
                ButtonSegment(value: 'waves', label: Text('Glow')),
              ],
              selected: {widget.wallpaper},
              onSelectionChanged: (s) => widget.onSetWallpaper(s.first),
            ),
          ),
          SwitchListTile(
            title: const Text('Notification Sound'),
            value: _soundEnabled,
            onChanged: (v) {
              setState(() => _soundEnabled = v);
              XogPushService.instance.soundEnabled = v;
              XogLocalStore.instance.setPref('sound_enabled', v ? '1' : '0');
            },
          ),
          SwitchListTile(
            title: const Text('Vibration'),
            value: _vibrationEnabled,
            onChanged: (v) {
              setState(() => _vibrationEnabled = v);
              XogPushService.instance.vibrationEnabled = v;
              XogLocalStore.instance.setPref('vibration_enabled', v ? '1' : '0');
            },
          ),
          SwitchListTile(
            title: const Text('Notification Text Previews'),
            value: _showPreview,
            onChanged: (v) {
              setState(() => _showPreview = v);
              XogPushService.instance.showPreview = v;
              XogLocalStore.instance.setPref('notif_preview', v ? '1' : '0');
            },
          ),
          const Divider(height: 28),
          const Text('Security, Backup & Storage', style: TextStyle(fontWeight: FontWeight.w700)),
          ListTile(
            leading: const Icon(Icons.lock_outline),
            title: const Text('Two-Step PIN Lock'),
            onTap: _setPinLock,
          ),
          ListTile(
            leading: const Icon(Icons.laptop_mac),
            title: const Text('Register Current Device Session'),
            onTap: () async {
              final now = DateTime.now().millisecondsSinceEpoch;
              await _db.collection('users').doc(u.uid).collection('linkedDevices').add({
                'ownerId': u.uid,
                'deviceName': 'Android XOG Phone',
                'platform': 'Android',
                'revoked': false,
                'lastActiveAt': now,
                'createdAt': now,
              });
              widget.onSnack('Device linked!');
            },
          ),
          ListTile(
            leading: const Icon(Icons.backup_outlined),
            title: const Text('Export Chat Backup (JSON)'),
            onTap: _exportBackup,
          ),
          ListTile(
            leading: const Icon(Icons.storage_outlined),
            title: const Text('Clear Offline Cache'),
            subtitle: Text('Cached: ${(_cacheBytes / 1024).toStringAsFixed(1)} KB'),
            onTap: () async {
              await XogLocalStore.instance.clearCache();
              await _loadStorage();
              widget.onSnack('Offline SQLite & image cache cleared.');
            },
          ),
          ListTile(
            leading: const Icon(Icons.logout),
            title: const Text('Sign Out'),
            onTap: widget.onSignOut,
          ),
          ListTile(
            leading: const Icon(Icons.delete_forever, color: Colors.red),
            title: const Text('Delete Account Permanently', style: TextStyle(color: Colors.red)),
            onTap: () async {
              final ok = await showDialog<bool>(
                context: context,
                builder: (_) => AlertDialog(
                  title: const Text('Delete Account?'),
                  content: const Text('This permanently deletes your XOG profile and Firebase Auth account.'),
                  actions: [
                    TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
                    FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Delete')),
                  ],
                ),
              );
              if (ok == true) {
                await XogAiService.deleteAccount();
                await widget.onSignOut();
              }
            },
          ),
        ],
      ],
    );
  }
}
