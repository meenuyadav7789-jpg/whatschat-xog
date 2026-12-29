import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:crypto/crypto.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

import 'ai_screen.dart';
import 'firebase_options.dart';
import 'local_store.dart';
import 'services.dart';
import 'settings_and_groups.dart';
import 'widgets.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp(options: DefaultFirebaseOptions.android);
  await XogLocalStore.instance.init();
  runApp(const WhatsChatApp());
}

String _clip(String? raw, int maxLen) {
  final s = (raw ?? '').trim();
  if (s.length <= maxLen) return s;
  return s.substring(0, maxLen);
}

String _formatTime(int ms) {
  if (ms <= 0) return '';
  final dt = DateTime.fromMillisecondsSinceEpoch(ms);
  final h = dt.hour % 12 == 0 ? 12 : dt.hour % 12;
  final m = dt.minute.toString().padLeft(2, '0');
  final ampm = dt.hour >= 12 ? 'PM' : 'AM';
  return '$h:$m $ampm';
}

String _formatDayDivider(int ms) {
  if (ms <= 0) return '';
  final dt = DateTime.fromMillisecondsSinceEpoch(ms);
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final msgDay = DateTime(dt.year, dt.month, dt.day);
  final diff = today.difference(msgDay).inDays;
  if (diff == 0) return 'TODAY';
  if (diff == 1) return 'YESTERDAY';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return '${dt.day} ${months[dt.month - 1]} ${dt.year}';
}

String _formatBytes(int bytes) {
  if (bytes <= 0) return '';
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(0)} KB';
  return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
}

String _initials(String name) {
  final parts = name.trim().split(RegExp(r'\s+')).where((e) => e.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  if (parts.length == 1) return parts[0].substring(0, parts[0].length >= 2 ? 2 : 1).toUpperCase();
  return '${parts[0][0]}${parts[1][0]}'.toUpperCase();
}

class WhatsChatApp extends StatefulWidget {
  const WhatsChatApp({super.key});

  @override
  State<WhatsChatApp> createState() => _WhatsChatAppState();
}

class _WhatsChatAppState extends State<WhatsChatApp> {
  bool _darkMode = true;
  String _wallpaper = 'default';

  @override
  void initState() {
    super.initState();
    _loadPrefs();
  }

  Future<void> _loadPrefs() async {
    final dm = await XogLocalStore.instance.getPref('dark_mode');
    final wp = await XogLocalStore.instance.getPref('wallpaper');
    final snd = await XogLocalStore.instance.getPref('sound_enabled');
    final vib = await XogLocalStore.instance.getPref('vibration_enabled');
    final prv = await XogLocalStore.instance.getPref('notif_preview');
    XogPushService.instance.soundEnabled = snd != '0';
    XogPushService.instance.vibrationEnabled = vib != '0';
    XogPushService.instance.showPreview = prv != '0';
    if (!mounted) return;
    setState(() {
      if (dm != null) _darkMode = dm != '0';
      if (wp != null) _wallpaper = wp;
    });
  }

  ThemeData _buildTheme(bool dark) {
    final scheme = dark
        ? const ColorScheme.dark(
            primary: Colors.white,
            onPrimary: Colors.black,
            secondary: Color(0xFFE4E4E7),
            onSecondary: Colors.black,
            surface: Color(0xFF09090B),
            onSurface: Colors.white,
          )
        : const ColorScheme.light(
            primary: Colors.black,
            onPrimary: Colors.white,
            secondary: Color(0xFF27272A),
            onSecondary: Colors.white,
            surface: Colors.white,
            onSurface: Color(0xFF09090B),
          );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: dark ? Colors.black : const Color(0xFFF4F4F5),
      dividerColor: dark ? const Color(0xFF27272A) : const Color(0xFFE4E4E7),
      appBarTheme: AppBarTheme(
        backgroundColor: dark ? const Color(0xFF09090B) : Colors.white,
        foregroundColor: dark ? Colors.white : Colors.black,
        elevation: 0,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'WhatsChat · XOG',
      debugShowCheckedModeBanner: false,
      themeMode: _darkMode ? ThemeMode.dark : ThemeMode.light,
      theme: _buildTheme(false),
      darkTheme: _buildTheme(true),
      home: WhatsChatHome(
        darkMode: _darkMode,
        wallpaper: _wallpaper,
        onToggleTheme: (val) {
          setState(() => _darkMode = val);
          XogLocalStore.instance.setPref('dark_mode', val ? '1' : '0');
        },
        onSetWallpaper: (wp) {
          setState(() => _wallpaper = wp);
          XogLocalStore.instance.setPref('wallpaper', wp);
        },
      ),
    );
  }
}

class _XogLogoBadge extends StatelessWidget {
  const _XogLogoBadge({this.size = 36, this.radius = 10});
  final double size;
  final double radius;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(radius),
        border: Border.all(color: Theme.of(context).dividerColor),
      ),
      padding: EdgeInsets.all(size * 0.1),
      child: Image.asset('assets/logo.png', fit: BoxFit.contain),
    );
  }
}

class _AvatarWidget extends StatelessWidget {
  const _AvatarWidget({required this.name, this.photoUrl = '', this.radius = 24});
  final String name;
  final String photoUrl;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    if (photoUrl.isNotEmpty) {
      return CircleAvatar(
        radius: radius,
        backgroundColor: isDark ? const Color(0xFF18181B) : const Color(0xFFE4E4E7),
        child: ClipOval(
          child: CachedBase64Image(src: photoUrl, width: radius * 2, height: radius * 2),
        ),
      );
    }
    return CircleAvatar(
      radius: radius,
      backgroundColor: isDark ? const Color(0xFF27272A) : Colors.black,
      foregroundColor: Colors.white,
      child: Text(_initials(name), style: TextStyle(fontWeight: FontWeight.w700, fontSize: radius * 0.68)),
    );
  }
}

class WhatsChatHome extends StatefulWidget {
  const WhatsChatHome({
    super.key,
    required this.darkMode,
    required this.wallpaper,
    required this.onToggleTheme,
    required this.onSetWallpaper,
  });

  final bool darkMode;
  final String wallpaper;
  final ValueChanged<bool> onToggleTheme;
  final ValueChanged<String> onSetWallpaper;

  @override
  State<WhatsChatHome> createState() => _WhatsChatHomeState();
}

class _WhatsChatHomeState extends State<WhatsChatHome> with WidgetsBindingObserver {
  static const MethodChannel _authChannel = MethodChannel('com.whatschat.app/auth');
  static const String _apkHostAuthUrl = 'https://whatschat-apk-352485274709.asia-east1.run.app/apk-auth';

  final XogWsClient _ws = XogWsClient();
  final TextEditingController _searchCtrl = TextEditingController();
  final GlobalKey<NavigatorState> _navKey = GlobalKey<NavigatorState>();

  int _tabIndex = 0; // 0:Chats, 1:Updates, 2:Calls, 3:XOG AI, 4:Settings
  String _chatFilter = 'all';
  String _searchText = '';
  bool _signingIn = false;
  bool _syncingContacts = false;
  bool _appLocked = false;
  String _pinLockHash = '';

  User? _user;
  String _myPrivatePhone = '';
  Map<String, dynamic>? _myProfile;
  List<Map<String, dynamic>> _users = [];
  List<Map<String, dynamic>> _savedContacts = [];
  List<Map<String, String>> _deviceContacts = [];
  List<Map<String, dynamic>> _starred = [];
  List<String> _blockedUids = [];
  List<Map<String, dynamic>> _chats = [];
  List<Map<String, dynamic>> _statuses = [];
  List<Map<String, dynamic>> _calls = [];
  final Map<String, int> _lastReadMap = {};
  final Map<String, String> _wsTypingMap = {};

  StreamSubscription<User?>? _authSub;
  StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? _usersSub;
  StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? _contactsSub;
  StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? _starredSub;
  StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? _blockedSub;
  StreamSubscription<DocumentSnapshot<Map<String, dynamic>>>? _privSub;
  StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? _chatsSub;
  StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? _statusesSub;
  StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? _callsSub;

  String? _shownCallId;

  FirebaseFirestore get _db =>
      FirebaseFirestore.instanceFor(app: FirebaseAuth.instance.app, databaseId: DefaultFirebaseOptions.databaseId);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _authChannel.setMethodCallHandler(_handleAuthCallback);
    _checkPendingAuth();
    XogPushService.instance.init(_openChatById);
    _bindAuth();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final u = _user;
    if (u == null) return;
    if (state == AppLifecycleState.resumed) {
      _db.collection('users').doc(u.uid).update({'isOnline': true, 'lastSeenAt': DateTime.now().millisecondsSinceEpoch}).catchError((_) {});
      _flushOfflineQueue(u);
    } else if (state == AppLifecycleState.paused || state == AppLifecycleState.detached) {
      _db.collection('users').doc(u.uid).update({'isOnline': false, 'lastSeenAt': DateTime.now().millisecondsSinceEpoch}).catchError((_) {});
    }
  }

  Future<void> _checkPendingAuth() async {
    try {
      final pending = await _authChannel.invokeMethod<dynamic>('consumePendingAuth');
      if (pending is Map) {
        await _completeBrowserGoogleLogin(
          (pending['idToken'] as String?) ?? '',
          (pending['accessToken'] as String?) ?? '',
        );
      }
    } catch (_) {}
  }

  Future<void> _handleAuthCallback(MethodCall call) async {
    if (call.method == 'onAuthCallback' && call.arguments is Map) {
      final args = Map<String, dynamic>.from(call.arguments as Map);
      await _completeBrowserGoogleLogin((args['idToken'] as String?) ?? '', (args['accessToken'] as String?) ?? '');
    }
  }

  Future<void> _completeBrowserGoogleLogin(String idToken, String accessToken) async {
    if (idToken.isEmpty && accessToken.isEmpty) return;
    if (mounted) setState(() => _signingIn = true);
    try {
      final cred = GoogleAuthProvider.credential(
        idToken: idToken.isNotEmpty ? idToken : null,
        accessToken: accessToken.isNotEmpty ? accessToken : null,
      );
      await FirebaseAuth.instance.signInWithCredential(cred);
      _showSnack('Google Sign-In successful!');
    } catch (e) {
      _showSnack('Sign-In failed: $e');
    } finally {
      if (mounted) setState(() => _signingIn = false);
    }
  }

  void _bindAuth() {
    _authSub = FirebaseAuth.instance.authStateChanges().listen((u) async {
      _cancelDataSubs();
      if (!mounted) return;
      setState(() => _user = u);
      if (u != null) {
        await _ensureUserDocument(u);
        await XogPushService.instance.registerUserToken(_db, u);
        _listenData(u.uid);
        _ws.connect((ev) {
          if (ev['type'] == 'typing' && mounted) {
            final chatId = ev['chatId']?.toString() ?? '';
            final isTyping = ev['isTyping'] == true;
            setState(() {
              _wsTypingMap[chatId] = isTyping ? (ev['senderName']?.toString() ?? 'Typing') : '';
            });
          }
        });
        _flushOfflineQueue(u);
        _syncPhoneContacts(askPermission: true);
      } else {
        setState(() {
          _myProfile = null;
          _users = [];
          _savedContacts = [];
          _deviceContacts = [];
          _starred = [];
          _blockedUids = [];
          _myPrivatePhone = '';
          _chats = [];
          _statuses = [];
          _calls = [];
          _appLocked = false;
        });
      }
    });
  }

  Future<void> _flushOfflineQueue(User u) async {
    final items = await XogLocalStore.instance.getOfflineQueue();
    for (final q in items) {
      final id = q['id'] as String;
      final chatId = q['chatId'] as String;
      final payload = Map<String, dynamic>.from(q['payload'] as Map);
      try {
        await _db.collection('chats').doc(chatId).collection('messages').add(payload);
        await _db.collection('chats').doc(chatId).update({
          'lastMessageText': _clip(payload['text']?.toString(), 500),
          'lastMessageSenderId': u.uid,
          'lastMessageAt': DateTime.now().millisecondsSinceEpoch,
        }).catchError((_) {});
        await XogLocalStore.instance.removeOfflineMessage(id);
      } catch (_) {}
    }
  }

  Future<void> _ensureUserDocument(User user) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final emailPrefix = (user.email ?? '').split('@').first.trim();
    final fallbackName = (user.displayName?.trim().isNotEmpty ?? false)
        ? user.displayName!.trim()
        : (emailPrefix.isNotEmpty ? emailPrefix : 'WhatsChat User');
    final clippedName = _clip(fallbackName, 80);
    final displayName = clippedName.isNotEmpty ? clippedName : 'WhatsChat User';
    final photoUrl = _clip(user.photoURL, 500);
    final authPhone = _clip(user.phoneNumber, 24);

    try {
      final userRef = _db.collection('users').doc(user.uid);
      final userSnap = await userRef.get();
      if (!userSnap.exists) {
        await userRef.set({
          'uid': user.uid,
          'displayName': displayName,
          'photoUrl': photoUrl,
          'about': 'Hey there! I am using WhatsChat.',
          'isOnline': true,
          'lastSeenAt': now,
          'privacyLastSeen': 'everyone',
          'privacyPhoto': 'everyone',
          'privacyAbout': 'everyone',
          'readReceiptsEnabled': true,
        });
      } else {
        final hideOnline = userSnap.data()?['privacyLastSeen'] == 'nobody';
        await userRef.update({'isOnline': !hideOnline, 'lastSeenAt': hideOnline ? 0 : now});
      }

      final privRef = _db.collection('users_private').doc(user.uid);
      final privSnap = await privRef.get();
      String resolvedPhone = authPhone;
      if (!privSnap.exists) {
        await privRef.set({'uid': user.uid, 'email': _clip(user.email, 320), 'phone': authPhone, 'updatedAt': now});
      } else {
        final pd = privSnap.data() ?? {};
        final savedPhone = (pd['phone'] as String?) ?? '';
        resolvedPhone = savedPhone.isNotEmpty ? savedPhone : authPhone;
        if (savedPhone.isEmpty && authPhone.isNotEmpty) {
          await privRef.update({'phone': authPhone, 'updatedAt': now});
        }
        final pinH = (pd['twoStepPinHash'] as String?) ?? '';
        if (pinH.isNotEmpty && mounted) {
          setState(() {
            _pinLockHash = pinH;
            _appLocked = true;
          });
          BiometricHelper.authenticate('Unlock WhatsChat XOG').then((ok) {
            if (ok && mounted) setState(() => _appLocked = false);
          });
        }
      }

      if (mounted) setState(() => _myPrivatePhone = resolvedPhone);
      if (resolvedPhone.isNotEmpty) {
        try {
          final hash = await XogNativeBridge.computePhoneHash(resolvedPhone);
          if (hash.isNotEmpty) {
            final curName = _clip((userSnap.data()?['displayName'] as String?) ?? displayName, 80);
            final curPhoto = (userSnap.data()?['photoUrl'] as String?) ?? photoUrl;
            await _db.collection('phoneIndex').doc(hash).set({
              'uid': user.uid,
              'displayName': curName,
              'photoUrl': curPhoto,
              'updatedAt': now,
            });
          }
        } catch (_) {}
      }

      final selfChatRef = _db.collection('chats').doc('self_${user.uid}');
      if (!(await selfChatRef.get()).exists) {
        const welcome = 'Welcome to WhatsChat · XOG! Save notes, files, photos, videos & voice clips.';
        await selfChatRef.set({
          'isGroup': false,
          'title': _clip('$displayName (You)', 80),
          'avatarUrl': photoUrl,
          'ownerId': user.uid,
          'participantIds': [user.uid],
          'lastMessageText': welcome,
          'lastMessageSenderId': user.uid,
          'lastMessageAt': now,
          'pinnedBy': [user.uid],
          'archivedBy': [],
          'mutedBy': [],
          'createdAt': now,
        });
      }
    } catch (e) {
      _showSnack('Sync warning: $e');
    }
  }

  void _listenData(String uid) {
    _usersSub = _db.collection('users').snapshots().listen((snap) {
      final list = snap.docs.map((d) => {...d.data(), 'uid': d.id}).toList();
      final me = list.cast<Map<String, dynamic>?>().firstWhere((e) => e?['uid'] == uid, orElse: () => null);
      if (mounted) setState(() { _users = list; _myProfile = me; });
    });

    _privSub = _db.collection('users_private').doc(uid).snapshots().listen((snap) {
      if (!snap.exists || !mounted) return;
      final d = snap.data() ?? {};
      setState(() {
        _pinLockHash = (d['twoStepPinHash'] as String?) ?? '';
      });
    });

    _contactsSub = _db.collection('users').doc(uid).collection('contacts').snapshots().listen((snap) {
      final list = snap.docs.map((d) => {...d.data(), 'id': d.id}).toList()
        ..sort((a, b) => (a['savedName'] as String? ?? '').compareTo(b['savedName'] as String? ?? ''));
      if (mounted) setState(() => _savedContacts = list);
    });

    _starredSub = _db.collection('users').doc(uid).collection('starred').snapshots().listen((snap) {
      final list = snap.docs.map((d) => {...d.data(), 'id': d.id}).toList()
        ..sort((a, b) => ((b['createdAt'] as num?)?.toInt() ?? 0).compareTo((a['createdAt'] as num?)?.toInt() ?? 0));
      if (mounted) setState(() => _starred = list);
    });

    _blockedSub = _db.collection('users').doc(uid).collection('blocked').snapshots().listen((snap) {
      if (mounted) setState(() => _blockedUids = snap.docs.map((d) => d.id).toList());
    });

    _chatsSub = _db.collection('chats').where('participantIds', arrayContains: uid).snapshots().listen((snap) {
      final list = snap.docs.map((d) => {...d.data(), 'id': d.id}).toList()
        ..sort((a, b) => ((b['lastMessageAt'] as num?)?.toInt() ?? 0).compareTo((a['lastMessageAt'] as num?)?.toInt() ?? 0));
      if (mounted) setState(() => _chats = list);
    });

    _statusesSub = _db.collection('statusUpdates').where('isPublic', isEqualTo: true).snapshots().listen((snap) {
      final now = DateTime.now().millisecondsSinceEpoch;
      final list = snap.docs
          .map((d) => {...d.data(), 'id': d.id})
          .where((s) => ((s['expiresAt'] as num?)?.toInt() ?? 0) > now)
          .toList()
        ..sort((a, b) => ((b['createdAt'] as num?)?.toInt() ?? 0).compareTo((a['createdAt'] as num?)?.toInt() ?? 0));
      if (mounted) setState(() => _statuses = list);
    });

    _callsSub = _db.collection('calls').where('participantIds', arrayContains: uid).snapshots().listen((snap) {
      final list = snap.docs.map((d) => {...d.data(), 'id': d.id}).toList()
        ..sort((a, b) => ((b['createdAt'] as num?)?.toInt() ?? 0).compareTo((a['createdAt'] as num?)?.toInt() ?? 0));
      if (mounted) setState(() => _calls = list);

      for (final c in list) {
        if (c['status'] == 'ringing' && c['callerId'] != uid && _shownCallId != c['id'] && DateTime.now().millisecondsSinceEpoch - ((c['createdAt'] as num?)?.toInt() ?? 0) < 40000) {
          _shownCallId = c['id'] as String;
          _openCallScreen(
            callDocId: c['id'] as String,
            peerUid: (c['callerId'] as String?) ?? '',
            peerName: (c['callerName'] as String?) ?? 'Caller',
            callType: (c['callType'] as String?) ?? 'audio',
            incoming: true,
          );
          break;
        }
      }
    });
  }

  Future<void> _syncPhoneContacts({bool askPermission = false}) async {
    if (_syncingContacts || _user == null) return;
    if (mounted) setState(() => _syncingContacts = true);
    try {
      final contacts = await XogNativeBridge.getPhoneContacts(askPermission: askPermission);
      final enriched = <Map<String, String>>[];
      // Lookup ALL contacts in clean batches of 20 (fixes the previous 90-contact cap!)
      for (int start = 0; start < contacts.length; start += 20) {
        final batch = contacts.sublist(start, (start + 20).clamp(0, contacts.length));
        await Future.wait(batch.map((c) async {
          final item = Map<String, String>.from(c);
          final h = item['phoneHash'] ?? '';
          if (h.isNotEmpty) {
            try {
              final idxSnap = await _db.collection('phoneIndex').doc(h).get();
              if (idxSnap.exists) {
                final d = idxSnap.data()!;
                item['matchedUid'] = (d['uid'] as String?) ?? '';
                item['matchedPhoto'] = (d['photoUrl'] as String?) ?? '';
              }
            } catch (_) {}
          }
          enriched.add(item);
        }));
      }
      if (mounted) {
        setState(() => _deviceContacts = enriched);
      }
    } catch (_) {
    } finally {
      if (mounted) setState(() => _syncingContacts = false);
    }
  }

  void _cancelDataSubs() {
    _usersSub?.cancel();
    _privSub?.cancel();
    _contactsSub?.cancel();
    _starredSub?.cancel();
    _blockedSub?.cancel();
    _chatsSub?.cancel();
    _statusesSub?.cancel();
    _callsSub?.cancel();
    _ws.dispose();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _authSub?.cancel();
    _cancelDataSubs();
    _searchCtrl.dispose();
    super.dispose();
  }

  void _showSnack(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg), behavior: SnackBarBehavior.floating));
  }

  String _resolveDisplayName(String uid, {String fallback = 'Contact'}) {
    final saved = _savedContacts.cast<Map<String, dynamic>?>().firstWhere((c) => c?['peerUid'] == uid, orElse: () => null);
    if (saved != null && ((saved['savedName'] as String?)?.isNotEmpty ?? false)) return saved['savedName'] as String;
    final u = _users.cast<Map<String, dynamic>?>().firstWhere((x) => x?['uid'] == uid, orElse: () => null);
    return (u?['displayName'] as String?) ?? fallback;
  }

  Map<String, dynamic> _resolveChatDisplay(Map<String, dynamic> chat) {
    final uid = _user?.uid ?? '';
    final id = (chat['id'] as String?) ?? '';
    final isGroup = chat['isGroup'] == true;
    if (isGroup) return {'name': (chat['title'] as String?) ?? 'Group Chat', 'photoUrl': (chat['avatarUrl'] as String?) ?? '', 'peerUid': '', 'online': false, 'lastSeenAt': 0};
    if (id.startsWith('saved_')) return {'name': (chat['title'] as String?) ?? 'Saved Contact', 'photoUrl': (chat['avatarUrl'] as String?) ?? '', 'peerUid': '', 'online': false, 'lastSeenAt': 0};

    final parts = List<String>.from((chat['participantIds'] as List?) ?? []);
    final peerUid = parts.firstWhere((p) => p != uid, orElse: () => uid);
    final peerUser = _users.cast<Map<String, dynamic>?>().firstWhere((u) => u?['uid'] == peerUid, orElse: () => null);
    final saved = peerUid != uid
        ? _savedContacts.cast<Map<String, dynamic>?>().firstWhere((c) => c?['peerUid'] == peerUid || c?['chatId'] == id, orElse: () => null)
        : null;
    final hidePhoto = peerUid != uid && (peerUser?['privacyPhoto'] == 'nobody' || (peerUser?['privacyPhoto'] == 'contacts' && saved == null));
    final hideOnline = peerUid != uid && (peerUser?['privacyLastSeen'] == 'nobody' || (peerUser?['privacyLastSeen'] == 'contacts' && saved == null));
    return {
      'name': (saved?['savedName'] as String?) ?? (peerUid == uid ? '${peerUser?['displayName'] ?? 'You'} (You)' : ((peerUser?['displayName'] as String?) ?? (chat['title'] as String?) ?? 'Contact')),
      'photoUrl': hidePhoto ? '' : ((saved?['photoUrl'] as String?) ?? (peerUser?['photoUrl'] as String?) ?? (chat['avatarUrl'] as String?) ?? ''),
      'peerUid': peerUid,
      'online': hideOnline ? false : peerUser?['isOnline'] == true,
      'lastSeenAt': hideOnline ? 0 : ((peerUser?['lastSeenAt'] as num?)?.toInt() ?? 0),
    };
  }

  Future<void> _openChatById(String chatId) async {
    final chat = _chats.cast<Map<String, dynamic>?>().firstWhere((c) => c?['id'] == chatId, orElse: () => null);
    if (chat != null && mounted) _openChatRoom(chat);
  }

  void _openChatRoom(Map<String, dynamic> chat) {
    final id = (chat['id'] as String?) ?? '';
    _lastReadMap[id] = DateTime.now().millisecondsSinceEpoch;
    final disp = _resolveChatDisplay(chat);
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => ChatRoomScreen(
          chatId: id,
          chatMeta: disp,
          chatDoc: chat,
          isGroup: chat['isGroup'] == true,
          peerUid: (disp['peerUid'] as String?) ?? '',
          wallpaper: widget.wallpaper,
          wsClient: _ws,
          wsTypingLabel: _wsTypingMap[id],
          blockedUids: _blockedUids,
          myProfile: _myProfile,
          allUsers: _users,
          allChats: _chats,
          resolveName: _resolveDisplayName,
          onCall: (type) => _openCallScreen(peerUid: (disp['peerUid'] as String?) ?? '', peerName: (disp['name'] as String?) ?? 'Contact', callType: type),
          onOpenAuth: _openAuthSheet,
        ),
      ),
    );
  }

  Future<void> _openCallScreen({
    String? callDocId,
    required String peerUid,
    required String peerName,
    required String callType,
    bool incoming = false,
  }) async {
    if (_user == null) {
      await _openAuthSheet();
      return;
    }
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => ActiveCallPage(
          existingCallId: callDocId,
          peerUid: peerUid.isNotEmpty ? peerUid : _user!.uid,
          peerName: peerName,
          callerDisplayName: (_myProfile?['displayName'] as String?) ?? 'WhatsChat User',
          callType: callType,
          incoming: incoming,
        ),
      ),
    );
  }

  Future<void> _openAuthSheet() async {
    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _AuthBottomSheet(
        onGoogleAuth: () async {
          Navigator.pop(context);
          setState(() => _signingIn = true);
          try {
            await _authChannel.invokeMethod('openBrowserAuth', {'url': _apkHostAuthUrl});
          } catch (e) {
            _showSnack('Browser open error: $e');
          } finally {
            if (mounted) setState(() => _signingIn = false);
          }
        },
        onSuccessSnack: _showSnack,
      ),
    );
  }

  Future<void> _openDirectChat(Map<String, dynamic> peer) async {
    final u = _user;
    if (u == null) {
      await _openAuthSheet();
      return;
    }
    final peerUid = peer['uid'] as String;
    final sorted = [u.uid, peerUid]..sort();
    final chatId = u.uid == peerUid ? 'self_${u.uid}' : 'dm_${sorted[0]}_${sorted[1]}';
    final parts = u.uid == peerUid ? [u.uid] : sorted;
    final ref = _db.collection('chats').doc(chatId);
    if (!(await ref.get()).exists) {
      final now = DateTime.now().millisecondsSinceEpoch;
      await ref.set({
        'isGroup': false,
        'title': _clip((peer['displayName'] as String?) ?? 'Contact', 80),
        'avatarUrl': (peer['photoUrl'] as String?) ?? '',
        'ownerId': u.uid,
        'participantIds': parts,
        'lastMessageText': '',
        'lastMessageSenderId': u.uid,
        'lastMessageAt': now,
        'pinnedBy': [],
        'archivedBy': [],
        'mutedBy': [],
        'createdAt': now,
      });
    }
    final snap = await ref.get();
    if (snap.exists && mounted) _openChatRoom({...snap.data()!, 'id': snap.id});
  }

  Future<void> _openQrAndScan() async {
    final u = _user;
    if (u == null) {
      await _openAuthSheet();
      return;
    }
    final raw = await Navigator.of(context).push<String>(
      MaterialPageRoute(
        builder: (_) => QrShareAndScanPage(
          uid: u.uid,
          displayName: (_myProfile?['displayName'] as String?) ?? u.displayName ?? 'WhatsChat User',
        ),
      ),
    );
    if (raw != null && raw.isNotEmpty) {
      try {
        final decoded = jsonDecode(raw) as Map<String, dynamic>;
        final uid = decoded['uid']?.toString() ?? '';
        if (uid.isNotEmpty) {
          await _openDirectChat({'uid': uid, 'displayName': decoded['name']?.toString() ?? 'QR Contact', 'photoUrl': ''});
        }
      } catch (_) {
        _showSnack('Unrecognized QR code');
      }
    }
  }

  Future<void> _openNewChatSheet() async {
    if (_user == null) {
      await _openAuthSheet();
      return;
    }
    _syncPhoneContacts(askPermission: true);
    final filterCtrl = TextEditingController();
    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) {
          final q = filterCtrl.text.trim().toLowerCase();
          final matchedPhone = _deviceContacts.where((c) => q.isEmpty || (c['name'] ?? '').toLowerCase().contains(q) || (c['phone'] ?? '').contains(q)).toList();
          final matchedDir = _users.where((u) => q.isEmpty || (u['displayName'] as String? ?? '').toLowerCase().contains(q)).toList();
          return DraggableScrollableSheet(
            expand: false,
            initialChildSize: 0.85,
            builder: (_, sc) => Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                  child: Row(
                    children: [
                      const Expanded(child: Text('Contacts & New Chat', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
                      IconButton(icon: const Icon(Icons.qr_code_scanner), onPressed: () { Navigator.pop(ctx); _openQrAndScan(); }),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: TextField(
                    controller: filterCtrl,
                    onChanged: (_) => setS(() {}),
                    decoration: const InputDecoration(hintText: 'Search contacts or numbers...', prefixIcon: Icon(Icons.search), isDense: true),
                  ),
                ),
                Expanded(
                  child: ListView(
                    controller: sc,
                    children: [
                      if (matchedPhone.isNotEmpty) const Padding(padding: EdgeInsets.all(12), child: Text('PHONE CONTACTS', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800))),
                      ...matchedPhone.map((dc) {
                        final hasApp = (dc['matchedUid'] ?? '').isNotEmpty;
                        return ListTile(
                          leading: _AvatarWidget(name: dc['name'] ?? 'C', photoUrl: dc['matchedPhoto'] ?? ''),
                          title: Text(dc['name'] ?? ''),
                          subtitle: Text('${dc['phone']} ${hasApp ? "• On WhatsChat" : "• Invite"}'),
                          trailing: hasApp
                              ? const Icon(Icons.chat_bubble_outline)
                              : TextButton(
                                  child: const Text('Invite'),
                                  onPressed: () => XogNativeBridge.shareText('Join me on WhatsChat XOG! https://whatschat-apk-352485274709.asia-east1.run.app'),
                                ),
                          onTap: () {
                            Navigator.pop(ctx);
                            if (hasApp) {
                              _openDirectChat({'uid': dc['matchedUid'], 'displayName': dc['name'], 'photoUrl': dc['matchedPhoto'] ?? ''});
                            }
                          },
                        );
                      }),
                      const Padding(padding: EdgeInsets.all(12), child: Text('WHATSCHAT DIRECTORY', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800))),
                      ...matchedDir.map((u) => ListTile(
                            leading: _AvatarWidget(name: (u['displayName'] as String?) ?? 'U', photoUrl: (u['photoUrl'] as String?) ?? ''),
                            title: Text((u['displayName'] as String?) ?? 'User'),
                            subtitle: Text((u['about'] as String?) ?? ''),
                            onTap: () { Navigator.pop(ctx); _openDirectChat(u); },
                          )),
                    ],
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Future<void> _showNewGroupDialog() async {
    if (_user == null) {
      await _openAuthSheet();
      return;
    }
    final titleCtrl = TextEditingController();
    final selected = <String>{};
    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setD) => AlertDialog(
          title: const Text('New XOG Group'),
          content: SizedBox(
            width: double.maxFinite,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(controller: titleCtrl, decoration: const InputDecoration(labelText: 'Group Name')),
                const SizedBox(height: 10),
                SizedBox(
                  height: 220,
                  child: ListView(
                    children: _users.where((u) => u['uid'] != _user!.uid).map((u) {
                      final uid = u['uid'] as String;
                      return CheckboxListTile(
                        dense: true,
                        title: Text((u['displayName'] as String?) ?? 'User'),
                        value: selected.contains(uid),
                        onChanged: (v) => setD(() => v == true ? selected.add(uid) : selected.remove(uid)),
                      );
                    }).toList(),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(
              onPressed: () async {
                final title = _clip(titleCtrl.text, 80);
                if (title.isEmpty) return;
                final now = DateTime.now().millisecondsSinceEpoch;
                final parts = {_user!.uid, ...selected}.take(100).toList();
                final ref = await _db.collection('chats').add({
                  'isGroup': true,
                  'title': title,
                  'description': '',
                  'avatarUrl': '',
                  'ownerId': _user!.uid,
                  'adminIds': [_user!.uid],
                  'participantIds': parts,
                  'onlyAdminsCanSend': false,
                  'onlyAdminsEditInfo': false,
                  'inviteCode': 'XOG${now % 100000}',
                  'lastMessageText': 'Created group "$title"',
                  'lastMessageSenderId': _user!.uid,
                  'lastMessageAt': now,
                  'pinnedBy': [],
                  'archivedBy': [],
                  'mutedBy': [],
                  'createdAt': now,
                });
                if (ctx.mounted) Navigator.pop(ctx);
                final snap = await ref.get();
                if (snap.exists && mounted) _openChatRoom({...snap.data()!, 'id': snap.id});
              },
              child: const Text('Create'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _showPostStatusDialog() async {
    if (_user == null) {
      await _openAuthSheet();
      return;
    }
    final capCtrl = TextEditingController();
    String statusMedia = '';
    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setD) => AlertDialog(
          title: const Text('Post 24h Status'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: capCtrl, maxLength: 300, decoration: const InputDecoration(labelText: 'Status text...')),
              OutlinedButton.icon(
                icon: const Icon(Icons.image),
                label: Text(statusMedia.isEmpty ? 'Attach Photo' : 'Photo Attached ✓'),
                onPressed: () async {
                  final list = await XogNativeBridge.pickImages(multiple: false, maxDim: 800, maxChars: 380000);
                  if (list.isNotEmpty) setD(() => statusMedia = (list.first['dataUrl'] as String?) ?? '');
                },
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(
              onPressed: () async {
                final cap = _clip(capCtrl.text.isNotEmpty ? capCtrl.text : (statusMedia.isNotEmpty ? 'Photo' : ''), 300);
                if (cap.isEmpty) return;
                final now = DateTime.now().millisecondsSinceEpoch;
                await _db.collection('statusUpdates').add({
                  'ownerId': _user!.uid,
                  'isPublic': true,
                  'authorName': _clip((_myProfile?['displayName'] as String?) ?? 'You', 80),
                  'authorPhotoUrl': (_myProfile?['photoUrl'] as String?) ?? '',
                  'caption': cap,
                  'bgColor': '#000000',
                  'mediaData': statusMedia,
                  'viewedBy': [_user!.uid],
                  'createdAt': now,
                  'expiresAt': now + 86400000,
                });
                if (ctx.mounted) Navigator.pop(ctx);
              },
              child: const Text('Post'),
            ),
          ],
        ),
      ),
    );
  }

  List<Map<String, dynamic>> get _filteredChats {
    final uid = _user?.uid ?? '';
    final q = _searchText.trim().toLowerCase();
    return _chats.where((c) {
      final archived = List<String>.from(c['archivedBy'] ?? []).contains(uid);
      if (_chatFilter == 'archived') return archived;
      if (archived) return false;
      if (_chatFilter == 'groups' && c['isGroup'] != true) return false;
      if (_chatFilter == 'unread') {
        final sender = c['lastMessageSenderId'] ?? '';
        final ts = (c['lastMessageAt'] as num?)?.toInt() ?? 0;
        if (sender == uid || ts <= (_lastReadMap[c['id']] ?? 0)) return false;
      }
      if (q.isEmpty) return true;
      final meta = _resolveChatDisplay(c);
      return (meta['name'] as String).toLowerCase().contains(q) || ((c['lastMessageText'] as String?) ?? '').toLowerCase().contains(q);
    }).toList();
  }

  @override
  Widget build(BuildContext context) {
    if (_appLocked && _pinLockHash.isNotEmpty) {
      final pinCtrl = TextEditingController();
      return Scaffold(
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(28),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.lock_outline, size: 48),
                const SizedBox(height: 12),
                const Text('XOG App Locked', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
                const SizedBox(height: 12),
                TextField(controller: pinCtrl, obscureText: true, keyboardType: TextInputType.number, decoration: const InputDecoration(hintText: 'Enter Two-Step PIN', border: OutlineInputBorder())),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    FilledButton(
                      onPressed: () {
                        final h = sha256.convert(utf8.encode('xog_pin_${pinCtrl.text.trim()}')).toString();
                        if (h == _pinLockHash) {
                          setState(() => _appLocked = false);
                        } else {
                          _showSnack('Incorrect PIN');
                        }
                      },
                      child: const Text('Unlock'),
                    ),
                    const SizedBox(width: 10),
                    OutlinedButton(
                      onPressed: () async {
                        if (await BiometricHelper.authenticate('Unlock WhatsChat XOG')) {
                          setState(() => _appLocked = false);
                        }
                      },
                      child: const Text('Biometric'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      );
    }

    final titles = ['WhatsChat · XOG', 'Updates', 'Calls', 'XOG Gemini AI', 'Settings'];

    return Scaffold(
      key: _navKey,
      appBar: AppBar(
        titleSpacing: 12,
        title: Row(
          children: [
            const _XogLogoBadge(size: 30, radius: 7),
            const SizedBox(width: 10),
            Expanded(child: Text(titles[_tabIndex], style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 19), overflow: TextOverflow.ellipsis)),
          ],
        ),
        actions: [
          IconButton(icon: const Icon(Icons.qr_code_scanner), tooltip: 'QR & Invite', onPressed: _openQrAndScan),
          IconButton(icon: const Icon(Icons.group_add_outlined), tooltip: 'New Group', onPressed: _showNewGroupDialog),
          IconButton(
            icon: _myProfile != null
                ? _AvatarWidget(name: (_myProfile?['displayName'] as String?) ?? 'U', photoUrl: (_myProfile?['photoUrl'] as String?) ?? '', radius: 14)
                : const Icon(Icons.settings_outlined),
            onPressed: () => setState(() => _tabIndex = 4),
          ),
        ],
      ),
      body: Stack(
        children: [
          Column(
            children: [
              if (_user == null && _tabIndex != 3 && _tabIndex != 4)
                MaterialBanner(
                  content: const Text('Sign in (Phone OTP, Email, or Google) to sync real-time chats, media & AI.'),
                  actions: [
                    TextButton(onPressed: _signingIn ? null : _openAuthSheet, child: Text(_signingIn ? 'Signing in...' : 'Sign In')),
                  ],
                ),
              Expanded(
                child: IndexedStack(
                  index: _tabIndex,
                  children: [
                    _buildChatsTab(),
                    _buildUpdatesTab(),
                    _buildCallsTab(),
                    AiAssistantScreen(onOpenAuth: _openAuthSheet),
                    SettingsAndToolsTab(
                      user: _user,
                      profile: _myProfile,
                      initialPhone: _myPrivatePhone,
                      darkMode: widget.darkMode,
                      wallpaper: widget.wallpaper,
                      chats: _chats,
                      onToggleTheme: widget.onToggleTheme,
                      onSetWallpaper: widget.onSetWallpaper,
                      onOpenAuth: _openAuthSheet,
                      onSignOut: () async {
                        if (_user != null) {
                          await _db.collection('users').doc(_user!.uid).update({'isOnline': false, 'lastSeenAt': DateTime.now().millisecondsSinceEpoch}).catchError((_) {});
                        }
                        await FirebaseAuth.instance.signOut();
                      },
                      onPhoneSaved: (p) => setState(() => _myPrivatePhone = p),
                      onOpenQr: _openQrAndScan,
                      onSnack: _showSnack,
                    ),
                  ],
                ),
              ),
            ],
          ),
          const Positioned(
            right: 10,
            bottom: 4,
            child: IgnorePointer(
              child: Text('made with arsh saifi', style: TextStyle(fontSize: 9.5, letterSpacing: 0.4, color: Color(0x88A1A1AA))),
            ),
          ),
        ],
      ),
      floatingActionButton: (_tabIndex == 3 || _tabIndex == 4)
          ? null
          : FloatingActionButton(
              onPressed: () {
                if (_tabIndex == 1) {
                  _showPostStatusDialog();
                } else {
                  _openNewChatSheet();
                }
              },
              child: Icon(_tabIndex == 1 ? Icons.camera_alt_outlined : Icons.chat_bubble_outline),
            ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.chat_outlined), selectedIcon: Icon(Icons.chat), label: 'Chats'),
          NavigationDestination(icon: Icon(Icons.circle_outlined), selectedIcon: Icon(Icons.circle), label: 'Updates'),
          NavigationDestination(icon: Icon(Icons.call_outlined), selectedIcon: Icon(Icons.call), label: 'Calls'),
          NavigationDestination(icon: Icon(Icons.auto_awesome_outlined), selectedIcon: Icon(Icons.auto_awesome), label: 'XOG AI'),
          NavigationDestination(icon: Icon(Icons.settings_outlined), selectedIcon: Icon(Icons.settings), label: 'Settings'),
        ],
      ),
    );
  }

  Widget _buildChatsTab() {
    final uid = _user?.uid ?? '';
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
          child: TextField(
            controller: _searchCtrl,
            onChanged: (v) => setState(() => _searchText = v),
            decoration: InputDecoration(
              hintText: 'Search chats, groups, starred...',
              prefixIcon: const Icon(Icons.search, size: 20),
              isDense: true,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(24)),
            ),
          ),
        ),
        SizedBox(
          height: 40,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            children: ['all', 'unread', 'groups', 'archived', 'starred'].map((f) {
              return Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(
                  label: Text(f[0].toUpperCase() + f.substring(1)),
                  selected: _chatFilter == f,
                  onSelected: (_) => setState(() => _chatFilter = f),
                ),
              );
            }).toList(),
          ),
        ),
        Expanded(
          child: _chatFilter == 'starred'
              ? ListView.builder(
                  itemCount: _starred.length,
                  itemBuilder: (_, i) {
                    final s = _starred[i];
                    return ListTile(
                      leading: const Icon(Icons.star),
                      title: Text((s['senderName'] as String?) ?? ''),
                      subtitle: Text((s['text'] as String?) ?? '', maxLines: 1, overflow: TextOverflow.ellipsis),
                      onTap: () => _openChatById((s['chatId'] as String?) ?? ''),
                    );
                  },
                )
              : ListView.builder(
                  itemCount: _filteredChats.length,
                  itemBuilder: (_, i) {
                    final c = _filteredChats[i];
                    final disp = _resolveChatDisplay(c);
                    final isMuted = List<String>.from(c['mutedBy'] ?? []).contains(uid);
                    final isPinned = List<String>.from(c['pinnedBy'] ?? []).contains(uid);
                    return ListTile(
                      leading: _AvatarWidget(name: disp['name'] as String, photoUrl: disp['photoUrl'] as String),
                      title: Row(
                        children: [
                          Expanded(child: Text(disp['name'] as String, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700))),
                          Text(_formatTime((c['lastMessageAt'] as num?)?.toInt() ?? 0), style: const TextStyle(fontSize: 11)),
                        ],
                      ),
                      subtitle: Row(
                        children: [
                          Expanded(child: Text((c['lastMessageText'] as String?) ?? '', maxLines: 1, overflow: TextOverflow.ellipsis)),
                          if (isMuted) const Icon(Icons.volume_off, size: 14),
                          if (isPinned) const Icon(Icons.push_pin, size: 14),
                        ],
                      ),
                      onTap: () => _openChatRoom(c),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _buildUpdatesTab() {
    return ListView(
      children: [
        ListTile(
          leading: const CircleAvatar(child: Icon(Icons.add)),
          title: const Text('My status', style: TextStyle(fontWeight: FontWeight.w700)),
          subtitle: const Text('Tap to share a 24h status photo or text'),
          onTap: _showPostStatusDialog,
        ),
        ..._statuses.map((s) => ListTile(
              leading: _AvatarWidget(name: (s['authorName'] as String?) ?? 'U', photoUrl: (s['authorPhotoUrl'] as String?) ?? ''),
              title: Text((s['authorName'] as String?) ?? ''),
              subtitle: Text((s['caption'] as String?) ?? ''),
              trailing: Text('${(s['viewedBy'] as List?)?.length ?? 1} views', style: const TextStyle(fontSize: 11)),
              onTap: () {
                final viewers = List<String>.from(s['viewedBy'] ?? []);
                if (_user != null && !viewers.contains(_user!.uid) && viewers.length < 500) {
                  _db.collection('statusUpdates').doc(s['id'] as String).update({'viewedBy': FieldValue.arrayUnion([_user!.uid])}).catchError((_) {});
                }
                showDialog(
                  context: context,
                  builder: (_) => AlertDialog(
                    title: Text((s['authorName'] as String?) ?? 'Status'),
                    content: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (((s['mediaData'] as String?) ?? '').isNotEmpty) CachedBase64Image(src: s['mediaData'] as String, height: 220),
                        const SizedBox(height: 10),
                        Text((s['caption'] as String?) ?? ''),
                      ],
                    ),
                  ),
                );
              },
            )),
      ],
    );
  }

  Widget _buildCallsTab() {
    return ListView.builder(
      itemCount: _calls.length,
      itemBuilder: (_, i) {
        final c = _calls[i];
        final out = c['callerId'] == _user?.uid;
        final peerUid = out ? (c['calleeId'] as String? ?? '') : (c['callerId'] as String? ?? '');
        final peerName = out ? (c['calleeName'] as String? ?? 'User') : (c['callerName'] as String? ?? 'User');
        return ListTile(
          leading: _AvatarWidget(name: peerName),
          title: Text(peerName),
          subtitle: Text('${out ? "Outgoing" : "Incoming"} · ${c['status']} · ${_formatTime((c['createdAt'] as num?)?.toInt() ?? 0)}'),
          trailing: Icon(c['callType'] == 'video' ? Icons.videocam_outlined : Icons.call_outlined),
          onTap: () => _openCallScreen(peerUid: peerUid, peerName: peerName, callType: (c['callType'] as String?) ?? 'audio'),
        );
      },
    );
  }
}

class ChatRoomScreen extends StatefulWidget {
  const ChatRoomScreen({
    super.key,
    required this.chatId,
    required this.chatMeta,
    required this.chatDoc,
    required this.isGroup,
    required this.peerUid,
    required this.wallpaper,
    required this.wsClient,
    required this.wsTypingLabel,
    required this.blockedUids,
    required this.myProfile,
    required this.allUsers,
    required this.allChats,
    required this.resolveName,
    required this.onCall,
    required this.onOpenAuth,
  });

  final String chatId;
  final Map<String, dynamic> chatMeta;
  final Map<String, dynamic> chatDoc;
  final bool isGroup;
  final String peerUid;
  final String wallpaper;
  final XogWsClient wsClient;
  final String? wsTypingLabel;
  final List<String> blockedUids;
  final Map<String, dynamic>? myProfile;
  final List<Map<String, dynamic>> allUsers;
  final List<Map<String, dynamic>> allChats;
  final String Function(String uid) resolveName;
  final void Function(String callType) onCall;
  final Future<void> Function() onOpenAuth;

  @override
  State<ChatRoomScreen> createState() => _ChatRoomScreenState();
}

class _ChatRoomScreenState extends State<ChatRoomScreen> {
  final TextEditingController _msgCtrl = TextEditingController();
  final TextEditingController _searchCtrl = TextEditingController();
  final ScrollController _scrollCtrl = ScrollController();

  int _limit = 50;
  bool _hasText = false;
  bool _showSearch = false;
  bool _isRecording = false;
  int _recSec = 0;
  Timer? _recTimer;
  double _recAmp = 0.25;
  String? _statusNote;
  bool _cancelRequested = false;

  Map<String, dynamic>? _replyTo;
  Map<String, dynamic>? _editingMsg;
  final Set<String> _selectedIds = {};
  List<String> _smartReplies = [];
  final List<Map<String, dynamic>> _optimistic = [];

  FirebaseFirestore get _db =>
      FirebaseFirestore.instanceFor(app: FirebaseAuth.instance.app, databaseId: DefaultFirebaseOptions.databaseId);

  @override
  void dispose() {
    _recTimer?.cancel();
    _msgCtrl.dispose();
    _searchCtrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  void _snack(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg), behavior: SnackBarBehavior.floating));
  }

  void _emitTyping(bool typing) {
    final u = FirebaseAuth.instance.currentUser;
    if (u == null) return;
    final name = _clip((widget.myProfile?['displayName'] as String?) ?? u.displayName ?? 'User', 60);
    final parts = List<String>.from(widget.chatDoc['participantIds'] ?? []);
    widget.wsClient.sendTyping(widget.chatId, parts, name, typing);
    _db.collection('chats').doc(widget.chatId).collection('typing').doc(u.uid).set({
      'uid': u.uid,
      'displayName': name,
      'isTyping': typing,
      'updatedAt': DateTime.now().millisecondsSinceEpoch,
    }).catchError((_) {});
  }

  Future<String?> _sendMessage({
    String? overrideText,
    String messageType = 'text',
    String mediaData = '',
    String mediaName = '',
    String mediaMime = '',
    int mediaSize = 0,
    int mediaDurationMs = 0,
    int chunkCount = 0,
    double? lat,
    double? lng,
    String forwardedFrom = '',
    String? targetChatId,
  }) async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) {
      await widget.onOpenAuth();
      return null;
    }
    if (widget.blockedUids.contains(widget.peerUid)) {
      _snack('You blocked this user.');
      return null;
    }
    final text = _clip(overrideText ?? _msgCtrl.text, 2000);
    if (text.isEmpty) return null;
    final chatId = targetChatId ?? widget.chatId;
    final now = DateTime.now().millisecondsSinceEpoch;
    final senderName = _clip((widget.myProfile?['displayName'] as String?) ?? user.displayName ?? 'You', 80);

    if (_editingMsg != null && overrideText == null) {
      await _db.collection('chats').doc(chatId).collection('messages').doc(_editingMsg!['id'] as String).update({
        'text': text,
        'editedAt': now,
      });
      setState(() {
        _editingMsg = null;
        _msgCtrl.clear();
        _hasText = false;
      });
      return 'edited';
    }

    final optId = 'opt_${now}_${text.hashCode}';
    final payload = {
      'senderId': user.uid,
      'senderName': senderName,
      'text': text,
      'messageType': messageType,
      'replyToId': (_replyTo?['id'] as String?) ?? '',
      'replyToText': _clip(_replyTo?['text'] as String?, 200),
      'replyToSender': _clip(_replyTo?['senderName'] as String?, 80),
      'forwardedFrom': _clip(forwardedFrom, 80),
      'mediaData': mediaData,
      'mediaName': _clip(mediaName, 120),
      'mediaMime': _clip(mediaMime, 120),
      'mediaSize': mediaSize,
      'mediaDurationMs': mediaDurationMs.clamp(0, 3600000),
      'chunkCount': chunkCount,
      'lat': lat ?? 0.0,
      'lng': lng ?? 0.0,
      'reaction': '',
      'reactions': <String, String>{},
      'readBy': [user.uid],
      'deliveredTo': [user.uid],
      'deletedBy': <String>[],
      'deletedForAll': false,
      'editedAt': 0,
      'createdAt': now,
    };

    if (targetChatId == null) {
      setState(() {
        _optimistic.add({...payload, 'id': optId, 'pending': true});
        if (overrideText == null) {
          _msgCtrl.clear();
          _hasText = false;
        }
        _replyTo = null;
        _smartReplies = [];
      });
      _emitTyping(false);
    }

    try {
      final chatRef = _db.collection('chats').doc(chatId);
      final chatSnap = await chatRef.get();
      if (!chatSnap.exists) {
        final parts = chatId.startsWith('dm_') && widget.peerUid.isNotEmpty
            ? ([user.uid, widget.peerUid]..sort())
            : [user.uid];
        await chatRef.set({
          'isGroup': widget.isGroup,
          'title': _clip(widget.chatMeta['name']?.toString(), 80),
          'avatarUrl': widget.chatMeta['photoUrl']?.toString() ?? '',
          'ownerId': user.uid,
          'participantIds': parts,
          'lastMessageText': _clip(text, 500),
          'lastMessageSenderId': user.uid,
          'lastMessageAt': now,
          'pinnedBy': [],
          'archivedBy': [],
          'mutedBy': [],
          'createdAt': now,
        });
      }
      final ref = await chatRef.collection('messages').add(payload);
      await chatRef.update({
        'lastMessageText': _clip(text, 500),
        'lastMessageSenderId': user.uid,
        'lastMessageAt': now,
      });
      if (mounted) setState(() => _optimistic.removeWhere((m) => m['id'] == optId));
      XogPushService.instance.dispatchPush(
        chatId: chatId,
        messageId: ref.id,
        senderName: senderName,
        body: text,
        messageType: messageType,
      );
      return ref.id;
    } catch (e) {
      await XogLocalStore.instance.enqueueOfflineMessage(optId, chatId, payload);
      _snack('Queued offline — will retry automatically');
      return null;
    }
  }

  Future<void> _sendChunkedFile({
    required String filePath,
    required String name,
    required String mime,
    required String messageType,
    required String caption,
    String thumbDataUrl = '',
    int durationMs = 0,
  }) async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;
    _cancelRequested = false;
    final file = File(filePath);
    if (!await file.exists()) {
      return;
    }
    final size = await file.length();
    if (size <= 0) {
      _snack('Cannot send empty 0-byte file.');
      return;
    }
    const chunkBytes = 330 * 1024;
    final totalChunks = (size + chunkBytes - 1) ~/ chunkBytes;
    if (totalChunks < 1 || totalChunks > 65) {
      _snack('File exceeds 20 MB / 65 chunks limit.');
      return;
    }
    try {
      setState(() => _statusNote = 'Sending $name...');
      final msgId = await _sendMessage(
        overrideText: caption.isNotEmpty ? caption : name,
        messageType: messageType,
        mediaData: thumbDataUrl,
        mediaName: name,
        mediaMime: mime,
        mediaSize: size,
        mediaDurationMs: durationMs,
        chunkCount: totalChunks,
      );
      if (msgId == null) return;
      final now = DateTime.now().millisecondsSinceEpoch;
      for (int i = 0; i < totalChunks; i++) {
        if (_cancelRequested) {
          await _db.collection('chats').doc(widget.chatId).collection('messages').doc(msgId).delete().catchError((_) {});
          setState(() => _statusNote = null);
          _snack('Upload cancelled.');
          return;
        }
        setState(() => _statusNote = 'Uploading $name (${i + 1}/$totalChunks)...');
        final b64 = await XogNativeBridge.readFileChunk(filePath, i * chunkBytes, chunkBytes);
        await _db.collection('chats').doc(widget.chatId).collection('messages').doc(msgId).collection('chunks').doc('chunk_${i.toString().padLeft(3, '0')}').set({
          'index': i,
          'senderId': user.uid,
          'data': b64,
          'createdAt': now,
        });
      }
    } catch (e) {
      _snack('Upload failed: $e');
    } finally {
      if (mounted) setState(() => _statusNote = null);
    }
  }

  Future<void> _handleOpenCamera() async {
    final res = await XogNativeBridge.openCamera(videoMode: false);
    if (res == null || !mounted) return;
    final caption = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => MediaPreviewCaptionScreen(items: [res])),
    );
    if (caption == null) return;
    if (res['isVideo'] == true) {
      await _sendChunkedFile(
        filePath: res['filePath'] as String,
        name: (res['name'] as String?) ?? 'camera.mp4',
        mime: 'video/mp4',
        messageType: 'video',
        caption: caption.isNotEmpty ? caption : 'Camera Video',
        thumbDataUrl: (res['thumbDataUrl'] as String?) ?? '',
        durationMs: (res['durationMs'] as num?)?.toInt() ?? 0,
      );
    } else {
      await _sendMessage(
        overrideText: caption.isNotEmpty ? caption : 'Camera Photo',
        messageType: 'image',
        mediaData: (res['dataUrl'] as String?) ?? '',
        mediaName: (res['name'] as String?) ?? 'camera.jpg',
        mediaMime: 'image/jpeg',
        mediaSize: (res['size'] as num?)?.toInt() ?? 0,
      );
    }
  }

  Future<void> _startVoiceRec() async {
    try {
      final ok = await XogNativeBridge.startVoiceRecord();
      if (!ok || !mounted) return;
      setState(() {
        _isRecording = true;
        _recSec = 0;
      });
      _recTimer?.cancel();
      _recTimer = Timer.periodic(const Duration(seconds: 1), (_) async {
        final amp = await XogNativeBridge.getVoiceAmplitude();
        if (mounted) setState(() { _recSec++; _recAmp = amp; });
      });
    } catch (e) {
      _snack('Mic error: $e');
    }
  }

  Future<void> _stopAndSendVoice({bool cancel = false}) async {
    _recTimer?.cancel();
    setState(() => _isRecording = false);
    if (cancel) {
      await XogNativeBridge.cancelVoiceRecord();
      return;
    }
    final res = await XogNativeBridge.stopVoiceRecord();
    if (res == null) return;
    final path = (res['filePath'] as String?) ?? '';
    final durMs = (res['durationMs'] as num?)?.toInt() ?? 1000;
    final size = (res['sizeBytes'] as num?)?.toInt() ?? 0;
    final file = File(path);
    if (!await file.exists()) return;
    final label = 'Voice note (${durMs ~/ 60000}:${((durMs ~/ 1000) % 60).toString().padLeft(2, '0')})';
    if (size < 320000) {
      final b64 = base64Encode(await file.readAsBytes());
      await _sendMessage(
        overrideText: label,
        messageType: 'voice',
        mediaData: 'data:audio/mp4;base64,$b64',
        mediaName: 'voice_$durMs.m4a',
        mediaMime: 'audio/mp4',
        mediaSize: size,
        mediaDurationMs: durMs,
      );
    } else {
      await _sendChunkedFile(
        filePath: path,
        name: 'voice_$durMs.m4a',
        mime: 'audio/mp4',
        messageType: 'voice',
        caption: label,
        durationMs: durMs,
      );
    }
  }

  void _showAttachSheet() {
    showModalBottomSheet(
      context: context,
      builder: (ctx) => SafeArea(
        child: Wrap(
          children: [
            ListTile(
              leading: const Icon(Icons.camera_alt_outlined),
              title: const Text('Live Camera (Photo & Video)'),
              onTap: () { Navigator.pop(ctx); _handleOpenCamera(); },
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('Gallery Photos (Multi-Select)'),
              onTap: () async {
                Navigator.pop(ctx);
                final items = await XogNativeBridge.pickImages(multiple: true);
                if (items.isEmpty || !mounted) return;
                final cap = await Navigator.of(context).push<String>(MaterialPageRoute(builder: (_) => MediaPreviewCaptionScreen(items: items)));
                if (cap == null) return;
                for (final it in items) {
                  await _sendMessage(
                    overrideText: cap.isNotEmpty ? cap : ((it['name'] as String?) ?? 'Photo'),
                    messageType: 'image',
                    mediaData: (it['dataUrl'] as String?) ?? '',
                    mediaName: (it['name'] as String?) ?? 'photo.jpg',
                    mediaMime: 'image/jpeg',
                    mediaSize: (it['size'] as num?)?.toInt() ?? 0,
                  );
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.videocam_outlined),
              title: const Text('Gallery Videos (Multi-Select up to 20 MB)'),
              onTap: () async {
                Navigator.pop(ctx);
                final vids = await XogNativeBridge.pickVideos(multiple: true);
                if (vids.isEmpty || !mounted) return;
                final cap = await Navigator.of(context).push<String>(MaterialPageRoute(builder: (_) => MediaPreviewCaptionScreen(items: vids)));
                if (cap == null) return;
                for (final v in vids) {
                  await _sendChunkedFile(
                    filePath: v['filePath'] as String,
                    name: (v['name'] as String?) ?? 'video.mp4',
                    mime: (v['mimeType'] as String?) ?? 'video/mp4',
                    messageType: 'video',
                    caption: cap.isNotEmpty ? cap : ((v['name'] as String?) ?? 'Video'),
                    thumbDataUrl: (v['thumbDataUrl'] as String?) ?? '',
                    durationMs: (v['durationMs'] as num?)?.toInt() ?? 0,
                  );
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.insert_drive_file_outlined),
              title: const Text('Documents (PDF, DOCX, PPTX, XLSX, TXT, ZIP)'),
              onTap: () async {
                Navigator.pop(ctx);
                final docs = await XogNativeBridge.pickDocuments();
                for (final d in docs) {
                  await _sendChunkedFile(
                    filePath: d['filePath'] as String,
                    name: (d['name'] as String?) ?? 'Document',
                    mime: (d['mimeType'] as String?) ?? 'application/octet-stream',
                    messageType: 'file',
                    caption: (d['name'] as String?) ?? 'Document',
                  );
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.location_on_outlined),
              title: const Text('Share Live GPS Location'),
              onTap: () async {
                Navigator.pop(ctx);
                try {
                  final loc = await XogNativeBridge.getCurrentLocation();
                  await _sendMessage(
                    overrideText: '📍 Location (${loc['lat']!.toStringAsFixed(5)}, ${loc['lng']!.toStringAsFixed(5)})',
                    messageType: 'location',
                    lat: loc['lat'],
                    lng: loc['lng'],
                  );
                } catch (e) {
                  _snack('GPS error: $e');
                }
              },
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _downloadAndOpen(Map<String, dynamic> msg, {required bool openDoc, bool playVideo = false}) async {
    final msgId = msg['id'] as String;
    final name = (msg['mediaName'] as String?) ?? 'XOG_File';
    final mime = (msg['mediaMime'] as String?) ?? 'application/octet-stream';
    try {
      setState(() => _statusNote = 'Downloading $name...');
      final dir = await getTemporaryDirectory();
      final out = File('${dir.path}/dl_${msgId}_$name');
      if (!await out.exists() || await out.length() == 0) {
        final snap = await _db.collection('chats').doc(widget.chatId).collection('messages').doc(msgId).collection('chunks').orderBy('index').get();
        if (snap.docs.isEmpty) {
          _snack('File chunks unavailable.');
          return;
        }
        for (int i = 0; i < snap.docs.length; i++) {
          setState(() => _statusNote = 'Downloading $name (${i + 1}/${snap.docs.length})...');
          await XogNativeBridge.appendBase64ChunkToFile(out.path, (snap.docs[i].data()['data'] as String?) ?? '', append: i > 0);
        }
      }
      if (playVideo) {
        await XogNativeBridge.playVideoFile(out.path, name);
      } else if (openDoc) {
        await XogNativeBridge.openDocumentFile(out.path, mime);
      } else {
        final saved = await XogNativeBridge.saveToDownloads(filePath: out.path, fileName: name, mimeType: mime);
        _snack('Saved to ${saved ?? "Downloads"}');
      }
    } catch (e) {
      _snack('Download failed: $e');
    } finally {
      if (mounted) setState(() => _statusNote = null);
    }
  }

  Future<void> _runAi(String mode, {String? prompt, List<Map<String, dynamic>>? msgs}) async {
    try {
      setState(() => _statusNote = 'Asking Gemini AI...');
      final ctxList = (msgs ?? []).reversed.take(25).map((m) => {'sender': (m['senderName'] ?? 'User').toString(), 'text': (m['text'] ?? '').toString()}).toList();
      final res = await XogAiService.assist(mode: mode, prompt: prompt, targetLang: 'Hindi', messagesContext: ctxList);
      if (mode == 'smart_replies' && res['suggestions'] is List) {
        setState(() => _smartReplies = List<String>.from(res['suggestions'] as List));
      } else if (mode == 'grammar') {
        _msgCtrl.text = (res['answer'] as String?) ?? _msgCtrl.text;
        setState(() => _hasText = _msgCtrl.text.trim().isNotEmpty);
      } else if (mounted) {
        showDialog(
          context: context,
          builder: (_) => AlertDialog(title: const Text('XOG Gemini AI'), content: SingleChildScrollView(child: SelectableText((res['answer'] as String?) ?? '')), actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Close'))]),
        );
      }
    } catch (e) {
      _snack(e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _statusNote = null);
    }
  }

  void _showMsgOptions(Map<String, dynamic> m, bool isMine) {
    final msgId = m['id'] as String;
    showModalBottomSheet(
      context: context,
      builder: (ctx) => SafeArea(
        child: Wrap(
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: ['👍', '❤️', '😂', '🙏', '🔥', '😮'].map((e) => InkWell(
                  onTap: () {
                    Navigator.pop(ctx);
                    final uid = FirebaseAuth.instance.currentUser?.uid;
                    if (uid == null) {
                      return;
                    }
                    final prev = Map<String, dynamic>.from((m['reactions'] as Map?) ?? {});
                    final remove = prev[uid] == e;
                    _db.collection('chats').doc(widget.chatId).collection('messages').doc(msgId).update({
                      'reactions.$uid': remove ? FieldValue.delete() : e,
                    });
                  },
                  child: Text(e, style: const TextStyle(fontSize: 26)),
                )).toList(),
              ),
            ),
            ListTile(leading: const Icon(Icons.reply), title: const Text('Reply'), onTap: () { Navigator.pop(ctx); setState(() => _replyTo = m); }),
            ListTile(leading: const Icon(Icons.checklist), title: const Text('Select Multiple'), onTap: () { Navigator.pop(ctx); setState(() => _selectedIds.add(msgId)); }),
            ListTile(
              leading: const Icon(Icons.star_outline),
              title: const Text('Star Message'),
              onTap: () async {
                Navigator.pop(ctx);
                final uid = FirebaseAuth.instance.currentUser?.uid;
                if (uid == null) {
                  return;
                }
                final sName = _clip(m['senderName']?.toString(), 80);
                final sText = _clip(m['text']?.toString(), 500);
                await _db.collection('users').doc(uid).collection('starred').doc(msgId).set({
                  'ownerId': uid,
                  'chatId': widget.chatId,
                  'messageId': msgId,
                  'senderName': sName.isNotEmpty ? sName : 'User',
                  'text': sText.isNotEmpty ? sText : 'Media',
                  'messageType': m['messageType'] ?? 'text',
                  'createdAt': m['createdAt'] ?? 0,
                });
                _snack('Message starred');
              },
            ),
            if (m['messageType'] != 'system' && m['deletedForAll'] != true)
              ListTile(leading: const Icon(Icons.forward), title: const Text('Forward'), onTap: () { Navigator.pop(ctx); _forwardMessage(m); }),
            ListTile(leading: const Icon(Icons.translate), title: const Text('Translate with AI'), onTap: () { Navigator.pop(ctx); _runAi('translate', prompt: m['text']?.toString()); }),
            if (isMine && m['messageType'] == 'text' && m['deletedForAll'] != true)
              ListTile(
                leading: const Icon(Icons.edit),
                title: const Text('Edit Message'),
                onTap: () {
                  Navigator.pop(ctx);
                  setState(() {
                    _editingMsg = m;
                    _msgCtrl.text = (m['text'] as String?) ?? '';
                    _hasText = true;
                  });
                },
              ),
            ListTile(
              leading: const Icon(Icons.delete_outline),
              title: Text(isMine ? 'Delete for Everyone' : 'Delete for Me'),
              onTap: () {
                Navigator.pop(ctx);
                final uid = FirebaseAuth.instance.currentUser?.uid;
                if (uid == null) {
                  return;
                }
                if (isMine) {
                  _db.collection('chats').doc(widget.chatId).collection('messages').doc(msgId).update({
                    'text': 'This message was deleted',
                    'deletedForAll': true,
                    'mediaData': '',
                    'mediaName': '',
                    'mediaMime': '',
                    'mediaSize': 0,
                    'mediaDurationMs': 0,
                    'chunkCount': 0,
                    'editedAt': DateTime.now().millisecondsSinceEpoch,
                  });
                } else {
                  _db.collection('chats').doc(widget.chatId).collection('messages').doc(msgId).update({'deletedBy': FieldValue.arrayUnion([uid])});
                }
              },
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _forwardMessage(Map<String, dynamic> m) async {
    if (m['messageType'] == 'system' || m['deletedForAll'] == true) {
      return;
    }
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) {
      return;
    }
    await showModalBottomSheet(
      context: context,
      builder: (ctx) => ListView(
        children: widget.allChats.map((c) => ListTile(
          title: Text((c['title'] as String?) ?? 'Chat'),
          onTap: () async {
            Navigator.pop(ctx);
            final targetChatId = c['id'] as String;
            final srcChunks = ((m['chunkCount'] as num?)?.toInt() ?? 0) > 0
                ? await _db.collection('chats').doc(widget.chatId).collection('messages').doc(m['id'] as String).collection('chunks').orderBy('index').get()
                : null;
            final chunkCount = srcChunks?.docs.length ?? 0;
            final newMsgId = await _sendMessage(
              overrideText: m['text']?.toString(),
              messageType: (m['messageType'] as String?) ?? 'text',
              mediaData: (m['mediaData'] as String?) ?? '',
              mediaName: (m['mediaName'] as String?) ?? '',
              mediaMime: (m['mediaMime'] as String?) ?? '',
              mediaSize: (m['mediaSize'] as num?)?.toInt() ?? 0,
              mediaDurationMs: (m['mediaDurationMs'] as num?)?.toInt() ?? 0,
              chunkCount: chunkCount,
              lat: (m['lat'] as num?)?.toDouble(),
              lng: (m['lng'] as num?)?.toDouble(),
              forwardedFrom: (m['senderName'] as String?) ?? '',
              targetChatId: targetChatId,
            );
            if (newMsgId != null && chunkCount > 0 && srcChunks != null) {
              final now = DateTime.now().millisecondsSinceEpoch;
              for (int i = 0; i < srcChunks.docs.length; i++) {
                await _db.collection('chats').doc(targetChatId).collection('messages').doc(newMsgId).collection('chunks').doc('chunk_${i.toString().padLeft(3, '0')}').set({
                  'index': i,
                  'senderId': user.uid,
                  'data': (srcChunks.docs[i].data()['data'] as String?) ?? '',
                  'createdAt': now,
                });
              }
            }
            _snack('Forwarded!');
          },
        )).toList(),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final uid = FirebaseAuth.instance.currentUser?.uid ?? '';
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final subTitle = (widget.wsTypingLabel?.isNotEmpty == true)
        ? '${widget.wsTypingLabel} is typing...'
        : widget.isGroup
            ? '${(widget.chatDoc['participantIds'] as List?)?.length ?? 1} members'
            : (widget.chatMeta['online'] == true ? 'online' : 'offline');

    return Scaffold(
      appBar: _selectedIds.isNotEmpty
          ? AppBar(
              leading: IconButton(
                icon: const Icon(Icons.close),
                onPressed: () => setState(() => _selectedIds.clear()),
              ),
              title: Text('${_selectedIds.length} selected'),
              actions: [
                IconButton(
                  icon: const Icon(Icons.delete_outline),
                  tooltip: 'Delete Selected',
                  onPressed: () async {
                    final me = FirebaseAuth.instance.currentUser?.uid;
                    if (me == null || _selectedIds.isEmpty) {
                      return;
                    }
                    final ids = _selectedIds.toList();
                    setState(() => _selectedIds.clear());
                    for (final id in ids) {
                      final ref = _db.collection('chats').doc(widget.chatId).collection('messages').doc(id);
                      final snap = await ref.get();
                      final data = snap.data();
                      if (data != null && data['senderId'] == me) {
                        await ref.update({
                          'text': 'This message was deleted',
                          'deletedForAll': true,
                          'mediaData': '',
                          'mediaName': '',
                          'mediaMime': '',
                          'mediaSize': 0,
                          'mediaDurationMs': 0,
                          'chunkCount': 0,
                          'editedAt': DateTime.now().millisecondsSinceEpoch,
                        });
                      } else {
                        await ref.update({'deletedBy': FieldValue.arrayUnion([me])});
                      }
                    }
                    _snack('Deleted ${ids.length} message(s)');
                  },
                ),
              ],
            )
          : AppBar(
        titleSpacing: 0,
        title: InkWell(
          onTap: !widget.isGroup
              ? null
              : () async {
                  final res = await Navigator.of(context).push<String>(
                    MaterialPageRoute(
                      builder: (_) => GroupManagePage(chatId: widget.chatId, chatData: widget.chatDoc, allUsers: widget.allUsers, resolveName: widget.resolveName),
                    ),
                  );
                  if (res == 'left' && context.mounted) {
                    Navigator.pop(context);
                  }
                },
          child: Row(
            children: [
              _AvatarWidget(name: widget.chatMeta['name'] as String, photoUrl: widget.chatMeta['photoUrl'] as String, radius: 18),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(widget.chatMeta['name'] as String, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700), overflow: TextOverflow.ellipsis),
                    Text(subTitle, style: const TextStyle(fontSize: 11.5)),
                  ],
                ),
              ),
            ],
          ),
        ),
        actions: [
          IconButton(icon: const Icon(Icons.search), onPressed: () => setState(() => _showSearch = !_showSearch)),
          if (!widget.isGroup && widget.peerUid.isNotEmpty && widget.peerUid != uid) ...[
            IconButton(icon: const Icon(Icons.videocam_outlined), onPressed: () => widget.onCall('video')),
            IconButton(icon: const Icon(Icons.call_outlined), onPressed: () => widget.onCall('audio')),
          ],
          PopupMenuButton<String>(
            onSelected: (v) async {
              if (v == 'ai_sum') {
                _runAi('summarize');
              } else if (v == 'ai_reply') {
                _runAi('smart_replies');
              } else if (v == 'mute') {
                final list = List<String>.from(widget.chatDoc['mutedBy'] ?? []);
                if (list.contains(uid)) {
                  list.remove(uid);
                } else {
                  list.add(uid);
                }
                await _db.collection('chats').doc(widget.chatId).update({'mutedBy': list});
                _snack('Updated mute setting');
              } else if (v == 'pin') {
                final list = List<String>.from(widget.chatDoc['pinnedBy'] ?? []);
                if (list.contains(uid)) {
                  list.remove(uid);
                } else {
                  list.add(uid);
                }
                await _db.collection('chats').doc(widget.chatId).update({'pinnedBy': list});
              } else if (v == 'block' && widget.peerUid.isNotEmpty && widget.peerUid != uid) {
                final alreadyBlocked = widget.blockedUids.contains(widget.peerUid);
                if (alreadyBlocked) {
                  await _db.collection('users').doc(uid).collection('blocked').doc(widget.peerUid).delete();
                  await _db.collection('users_private').doc(uid).update({
                    'blockedUids': FieldValue.arrayRemove([widget.peerUid]),
                    'updatedAt': DateTime.now().millisecondsSinceEpoch,
                  }).catchError((_) {});
                  _snack('User unblocked');
                } else {
                  await _db.collection('users').doc(uid).collection('blocked').doc(widget.peerUid).set({
                    'ownerId': uid,
                    'blockedUid': widget.peerUid,
                    'displayName': _clip((widget.chatMeta['name']?.toString().trim().isNotEmpty == true ? widget.chatMeta['name']?.toString() : 'User'), 80),
                    'createdAt': DateTime.now().millisecondsSinceEpoch,
                  });
                  await _db.collection('users_private').doc(uid).set({
                    'uid': uid,
                    'blockedUids': FieldValue.arrayUnion([widget.peerUid]),
                    'updatedAt': DateTime.now().millisecondsSinceEpoch,
                  }, SetOptions(merge: true)).catchError((_) {});
                  _snack('User blocked');
                }
              } else if (v == 'report' && widget.peerUid.isNotEmpty && widget.peerUid != uid) {
                await _db.collection('reports').add({
                  'reporterId': uid,
                  'reportedUid': widget.peerUid,
                  'chatId': _clip(widget.chatId, 140),
                  'reason': 'Abuse or spam',
                  'createdAt': DateTime.now().millisecondsSinceEpoch,
                });
                _snack('Report submitted');
              }
            },
            itemBuilder: (_) => [
              const PopupMenuItem(value: 'ai_sum', child: Text('AI: Summarize Chat')),
              const PopupMenuItem(value: 'ai_reply', child: Text('AI: Suggest Replies')),
              const PopupMenuItem(value: 'mute', child: Text('Mute / Unmute Notifications')),
              const PopupMenuItem(value: 'pin', child: Text('Pin / Unpin Chat')),
              if (!widget.isGroup && widget.peerUid.isNotEmpty && widget.peerUid != uid) ...[
                PopupMenuItem(value: 'block', child: Text(widget.blockedUids.contains(widget.peerUid) ? 'Unblock User' : 'Block User')),
                const PopupMenuItem(value: 'report', child: Text('Report User')),
              ],
            ],
          ),
        ],
      ),
      body: Container(
        decoration: widget.wallpaper == 'grid'
            ? const BoxDecoration(color: Color(0xFF0A0A0C))
            : (widget.wallpaper == 'waves'
                ? const BoxDecoration(gradient: LinearGradient(colors: [Color(0xFF000000), Color(0xFF18181B)], begin: Alignment.topLeft, end: Alignment.bottomRight))
                : null),
        child: Column(
          children: [
            if (_showSearch)
              Padding(
                padding: const EdgeInsets.all(8),
                child: TextField(
                  controller: _searchCtrl,
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(
                    hintText: 'Search messages...',
                    isDense: true,
                    suffixIcon: IconButton(icon: const Icon(Icons.close), onPressed: () => setState(() { _searchCtrl.clear(); _showSearch = false; })),
                  ),
                ),
              ),
            if (_statusNote != null)
              Container(
                color: isDark ? const Color(0xFF18181B) : const Color(0xFFE4E4E7),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                child: Row(
                  children: [
                    const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)),
                    const SizedBox(width: 10),
                    Expanded(child: Text(_statusNote!, style: const TextStyle(fontSize: 12.5))),
                    TextButton(onPressed: () => _cancelRequested = true, child: const Text('Cancel')),
                  ],
                ),
              ),
            Expanded(
              child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                stream: _db.collection('chats').doc(widget.chatId).collection('messages').orderBy('createdAt', descending: false).limitToLast(_limit).snapshots(),
                builder: (context, snap) {
                  final q = _searchCtrl.text.trim().toLowerCase();
                  final rawDocs = snap.data?.docs ?? [];
                  final list = [
                    ...rawDocs.map((d) => {...d.data(), 'id': d.id}).where((m) => !List<String>.from(m['deletedBy'] ?? []).contains(uid)),
                    ..._optimistic,
                  ].where((m) => q.isEmpty || (m['text']?.toString().toLowerCase().contains(q) ?? false)).toList();

                  // Auto mark delivered & read receipts
                  for (final d in rawDocs) {
                    final m = d.data();
                    if (m['senderId'] != uid && m['deletedForAll'] != true) {
                      if (!List<String>.from(m['deliveredTo'] ?? []).contains(uid)) {
                        d.reference.update({'deliveredTo': FieldValue.arrayUnion([uid])}).catchError((_) {});
                      }
                      if (widget.myProfile?['readReceiptsEnabled'] != false && !List<String>.from(m['readBy'] ?? []).contains(uid)) {
                        d.reference.update({'readBy': FieldValue.arrayUnion([uid])}).catchError((_) {});
                      }
                    }
                  }

                  return ListView.builder(
                    controller: _scrollCtrl,
                    padding: const EdgeInsets.all(10),
                    itemCount: list.length + (rawDocs.length >= _limit ? 1 : 0),
                    itemBuilder: (_, idx) {
                      if (rawDocs.length >= _limit && idx == 0) {
                        return Center(
                          child: TextButton(onPressed: () => setState(() => _limit += 50), child: const Text('Load earlier messages')),
                        );
                      }
                      final mIdx = rawDocs.length >= _limit ? idx - 1 : idx;
                      final m = list[mIdx];
                      final isMine = m['senderId'] == uid;
                      final msgType = (m['messageType'] as String?) ?? 'text';
                      final createdAt = (m['createdAt'] as num?)?.toInt() ?? 0;
                      final prevDay = mIdx > 0 ? _formatDayDivider((list[mIdx - 1]['createdAt'] as num?)?.toInt() ?? 0) : '';
                      final curDay = _formatDayDivider(createdAt);
                      final showDay = curDay.isNotEmpty && curDay != prevDay;
                      final bubbleBg = isMine ? (isDark ? Colors.white : Colors.black) : (isDark ? const Color(0xFF141417) : Colors.white);
                      final bubbleFg = isMine ? (isDark ? Colors.black : Colors.white) : (isDark ? Colors.white : Colors.black);
                      final readByOther = List<String>.from(m['readBy'] ?? []).any((x) => x != uid);
                      final deliveredOther = List<String>.from(m['deliveredTo'] ?? []).any((x) => x != uid);
                      final reactionsMap = Map<String, dynamic>.from((m['reactions'] as Map?) ?? {});
                      final reactionIcons = reactionsMap.isNotEmpty ? reactionsMap.values.toSet().join(' ') : ((m['reaction'] as String?) ?? '');

                      return Column(
                        children: [
                          if (showDay)
                            Container(
                              margin: const EdgeInsets.symmetric(vertical: 8),
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                              decoration: BoxDecoration(color: isDark ? const Color(0xFF18181B) : const Color(0xFFE4E4E7), borderRadius: BorderRadius.circular(99)),
                              child: Text(curDay, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
                            ),
                          Align(
                            alignment: isMine ? Alignment.centerRight : Alignment.centerLeft,
                            child: GestureDetector(
                              onTap: _selectedIds.isEmpty
                                  ? null
                                  : () => setState(() {
                                        final id = m['id'] as String;
                                        if (_selectedIds.contains(id)) {
                                          _selectedIds.remove(id);
                                        } else {
                                          _selectedIds.add(id);
                                        }
                                      }),
                              onLongPress: msgType == 'system' ? null : () => _showMsgOptions(m, isMine),
                              child: Container(
                                margin: const EdgeInsets.only(bottom: 6),
                                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.78),
                                decoration: BoxDecoration(
                                  color: _selectedIds.contains(m['id']) ? Colors.blueGrey.withValues(alpha: 0.45) : bubbleBg,
                                  borderRadius: BorderRadius.circular(14),
                                  border: Border.all(color: Theme.of(context).dividerColor),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    if (widget.isGroup && !isMine) Text((m['senderName'] as String?) ?? '', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: bubbleFg.withValues(alpha: 0.75))),
                                    if (((m['forwardedFrom'] as String?) ?? '').isNotEmpty) Text('↪ Forwarded from ${m['forwardedFrom']}', style: TextStyle(fontSize: 11, fontStyle: FontStyle.italic, color: bubbleFg.withValues(alpha: 0.7))),
                                    if (((m['replyToText'] as String?) ?? '').isNotEmpty)
                                      Container(
                                        margin: const EdgeInsets.only(bottom: 4),
                                        padding: const EdgeInsets.all(6),
                                        decoration: BoxDecoration(color: bubbleFg.withValues(alpha: 0.08), borderRadius: BorderRadius.circular(6)),
                                        child: Text('${m['replyToSender']}: ${m['replyToText']}', maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, color: bubbleFg)),
                                      ),
                                    if (msgType == 'image' && ((m['mediaData'] as String?) ?? '').isNotEmpty)
                                      Padding(
                                        padding: const EdgeInsets.only(bottom: 4),
                                        child: GestureDetector(
                                          onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => Scaffold(
                                            backgroundColor: Colors.black,
                                            appBar: AppBar(backgroundColor: Colors.black, foregroundColor: Colors.white, actions: [
                                              IconButton(icon: const Icon(Icons.download), onPressed: () async {
                                                final saved = await XogNativeBridge.saveToDownloads(dataUrl: m['mediaData'] as String, fileName: (m['mediaName'] as String?) ?? 'XOG_Photo.jpg', mimeType: 'image/jpeg');
                                                _snack('Saved to ${saved ?? "Downloads"}');
                                              }),
                                            ]),
                                            body: Center(child: CachedBase64Image(src: m['mediaData'] as String, fit: BoxFit.contain)),
                                          ))),
                                          child: ClipRRect(borderRadius: BorderRadius.circular(10), child: CachedBase64Image(src: m['mediaData'] as String, width: 220, height: 190)),
                                        ),
                                      ),
                                    if (msgType == 'video')
                                      GestureDetector(
                                        onTap: () async {
                                          await _downloadAndOpen(m, openDoc: false, playVideo: true);
                                        },
                                        child: Container(
                                          width: 220,
                                          height: 135,
                                          margin: const EdgeInsets.only(bottom: 4),
                                          decoration: BoxDecoration(color: Colors.black, borderRadius: BorderRadius.circular(10)),
                                          child: Stack(
                                            alignment: Alignment.center,
                                            children: [
                                              if (((m['mediaData'] as String?) ?? '').isNotEmpty) CachedBase64Image(src: m['mediaData'] as String, width: 220, height: 135),
                                              const CircleAvatar(backgroundColor: Colors.white70, child: Icon(Icons.play_arrow, color: Colors.black)),
                                            ],
                                          ),
                                        ),
                                      ),
                                    if (msgType == 'voice')
                                      VoiceNotePlayerBubble(
                                        chatId: widget.chatId,
                                        msgId: m['id'] as String,
                                        mediaData: (m['mediaData'] as String?) ?? '',
                                        mediaName: (m['mediaName'] as String?) ?? 'voice.m4a',
                                        chunkCount: (m['chunkCount'] as num?)?.toInt() ?? 0,
                                        durationMs: (m['mediaDurationMs'] as num?)?.toInt() ?? 0,
                                        fgColor: bubbleFg,
                                        onSnack: _snack,
                                      ),
                                    if (msgType == 'file')
                                      Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          const Icon(Icons.insert_drive_file, size: 28),
                                          const SizedBox(width: 8),
                                          Flexible(child: Text('${m['mediaName'] ?? m['text']}\n${_formatBytes((m['mediaSize'] as num?)?.toInt() ?? 0)}', style: TextStyle(color: bubbleFg, fontSize: 12.5))),
                                          IconButton(icon: Icon(Icons.open_in_new, color: bubbleFg, size: 18), onPressed: () => _downloadAndOpen(m, openDoc: true)),
                                          IconButton(icon: Icon(Icons.download, color: bubbleFg, size: 18), onPressed: () => _downloadAndOpen(m, openDoc: false)),
                                        ],
                                      ),
                                    if (msgType != 'voice' && msgType != 'file')
                                      Text((m['text'] as String?) ?? '', style: TextStyle(color: bubbleFg, fontSize: 15, fontStyle: m['deletedForAll'] == true ? FontStyle.italic : FontStyle.normal)),
                                    const SizedBox(height: 2),
                                    Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        if (((m['editedAt'] as num?)?.toInt() ?? 0) > 0 && m['deletedForAll'] != true)
                                          Text('edited · ', style: TextStyle(fontSize: 10, color: bubbleFg.withValues(alpha: 0.65))),
                                        Text(_formatTime(createdAt), style: TextStyle(fontSize: 10.5, color: bubbleFg.withValues(alpha: 0.7))),
                                        if (isMine) ...[
                                          const SizedBox(width: 4),
                                          Icon(
                                            readByOther || deliveredOther ? Icons.done_all : Icons.done,
                                            size: 14,
                                            color: readByOther ? const Color(0xFF38BDF8) : bubbleFg.withValues(alpha: 0.7),
                                          ),
                                        ],
                                        if (reactionIcons.isNotEmpty) ...[
                                          const SizedBox(width: 6),
                                          Text(reactionIcons, style: const TextStyle(fontSize: 12)),
                                        ],
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ],
                      );
                    },
                  );
                },
              ),
            ),
            if (_smartReplies.isNotEmpty)
              SizedBox(
                height: 40,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                  children: _smartReplies
                      .map((r) => Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: ActionChip(label: Text('✨ $r'), onPressed: () => _sendMessage(overrideText: r)),
                          ))
                      .toList(),
                ),
              ),
            if (_replyTo != null || _editingMsg != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                color: isDark ? const Color(0xFF141417) : Colors.white,
                child: Row(
                  children: [
                    Expanded(child: Text(_editingMsg != null ? 'Editing: ${_editingMsg!['text']}' : 'Reply to ${_replyTo!['senderName']}: ${_replyTo!['text']}', maxLines: 1, overflow: TextOverflow.ellipsis)),
                    IconButton(icon: const Icon(Icons.close, size: 18), onPressed: () => setState(() { _replyTo = null; _editingMsg = null; _msgCtrl.clear(); _hasText = false; })),
                  ],
                ),
              ),
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
                child: _isRecording
                    ? Container(
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                        decoration: BoxDecoration(color: isDark ? const Color(0xFF18181B) : Colors.white, borderRadius: BorderRadius.circular(24), border: Border.all(color: Theme.of(context).dividerColor)),
                        child: Row(
                          children: [
                            const Icon(Icons.mic, color: Colors.red),
                            const SizedBox(width: 8),
                            Text('REC 0:${_recSec.toString().padLeft(2, '0')}'),
                            Expanded(
                              child: Padding(
                                padding: const EdgeInsets.symmetric(horizontal: 12),
                                child: LinearProgressIndicator(value: _recAmp),
                              ),
                            ),
                            IconButton(icon: const Icon(Icons.delete_outline), onPressed: () => _stopAndSendVoice(cancel: true)),
                            FilledButton(onPressed: () => _stopAndSendVoice(cancel: false), child: const Text('Send')),
                          ],
                        ),
                      )
                    : Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: _msgCtrl,
                              onChanged: (v) {
                                final h = v.trim().isNotEmpty;
                                if (h != _hasText) setState(() => _hasText = h);
                                _emitTyping(h);
                              },
                              decoration: InputDecoration(
                                hintText: 'Message...',
                                isDense: true,
                                filled: true,
                                border: OutlineInputBorder(borderRadius: BorderRadius.circular(26)),
                                suffixIcon: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    if (_hasText) IconButton(icon: const Icon(Icons.auto_fix_high, size: 19), tooltip: 'AI Grammar Fix', onPressed: () => _runAi('grammar', prompt: _msgCtrl.text)),
                                    IconButton(icon: const Icon(Icons.attach_file, size: 20), onPressed: _showAttachSheet),
                                    IconButton(icon: const Icon(Icons.camera_alt_outlined, size: 20), onPressed: _handleOpenCamera),
                                  ],
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 6),
                          GestureDetector(
                            onLongPressStart: (_) { if (!_hasText) _startVoiceRec(); },
                            onLongPressEnd: (_) { if (_isRecording) _stopAndSendVoice(cancel: false); },
                            child: FloatingActionButton.small(
                              onPressed: () {
                                if (_hasText) {
                                  _sendMessage();
                                } else {
                                  _startVoiceRec();
                                }
                              },
                              child: Icon(_hasText ? Icons.send : Icons.mic),
                            ),
                          ),
                        ],
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class ActiveCallPage extends StatefulWidget {
  const ActiveCallPage({
    super.key,
    this.existingCallId,
    required this.peerUid,
    required this.peerName,
    required this.callerDisplayName,
    required this.callType,
    this.incoming = false,
  });

  final String? existingCallId;
  final String peerUid;
  final String peerName;
  final String callerDisplayName;
  final String callType;
  final bool incoming;

  @override
  State<ActiveCallPage> createState() => _ActiveCallPageState();
}

class _ActiveCallPageState extends State<ActiveCallPage> {
  String? _callId;
  String _status = 'ringing';
  bool _muted = false;
  bool _speaker = false;
  int _sec = 0;
  Timer? _timer;
  StreamSubscription<DocumentSnapshot<Map<String, dynamic>>>? _sub;

  FirebaseFirestore get _db =>
      FirebaseFirestore.instanceFor(app: FirebaseAuth.instance.app, databaseId: DefaultFirebaseOptions.databaseId);

  @override
  void initState() {
    super.initState();
    _initCall();
  }

  Future<void> _initCall() async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;
    if (widget.existingCallId != null) {
      _callId = widget.existingCallId;
    } else {
      final ref = await _db.collection('calls').add({
        'callerId': user.uid,
        'callerName': _clip(widget.callerDisplayName, 80),
        'calleeId': widget.peerUid,
        'calleeName': _clip(widget.peerName, 80),
        'participantIds': {user.uid, widget.peerUid}.toList(),
        'callType': widget.callType,
        'status': 'ringing',
        'durationSeconds': 0,
        'createdAt': DateTime.now().millisecondsSinceEpoch,
      });
      _callId = ref.id;
    }
    _sub = _db.collection('calls').doc(_callId).snapshots().listen((snap) {
      if (!snap.exists || !mounted) return;
      final d = snap.data()!;
      final st = (d['status'] as String?) ?? 'ringing';
      setState(() => _status = st);
      if (st == 'answered' && _timer == null) {
        _timer = Timer.periodic(const Duration(seconds: 1), (_) => setState(() => _sec++));
      } else if (st == 'ended' || st == 'declined' || st == 'missed') {
        Navigator.maybePop(context);
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _sub?.cancel();
    XogNativeBridge.setCallAudioRoute(speaker: false, muted: false).catchError((_) {});
    super.dispose();
  }

  Future<void> _end({bool declined = false}) async {
    if (_callId != null) {
      await _db.collection('calls').doc(_callId).update({
        'status': declined ? 'declined' : (_sec > 0 ? 'ended' : 'missed'),
        'durationSeconds': _sec,
        'endedAt': DateTime.now().millisecondsSinceEpoch,
      }).catchError((_) {});
    }
    if (mounted) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      body: SafeArea(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 40),
              child: Column(
                children: [
                  Text(widget.callType == 'video' ? 'XOG Video Call' : 'XOG Voice Call', style: const TextStyle(color: Colors.white70)),
                  const SizedBox(height: 8),
                  Text(widget.peerName, style: const TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 6),
                  Text(_status == 'answered' ? '${_sec ~/ 60}:${(_sec % 60).toString().padLeft(2, '0')}' : (_status == 'ringing' && widget.incoming ? 'Incoming Call...' : 'Ringing...'), style: const TextStyle(color: Colors.white70)),
                ],
              ),
            ),
            CircleAvatar(radius: 54, backgroundColor: const Color(0xFF18181B), child: Text(_initials(widget.peerName), style: const TextStyle(fontSize: 36, color: Colors.white))),
            Padding(
              padding: const EdgeInsets.only(bottom: 42),
              child: widget.incoming && _status == 'ringing'
                  ? Row(
                      mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                      children: [
                        FloatingActionButton(heroTag: 'dec', backgroundColor: Colors.red, onPressed: () => _end(declined: true), child: const Icon(Icons.call_end, color: Colors.white)),
                        FloatingActionButton(heroTag: 'ans', backgroundColor: Colors.green, onPressed: () => _db.collection('calls').doc(_callId).update({'status': 'answered'}), child: const Icon(Icons.call, color: Colors.white)),
                      ],
                    )
                  : Row(
                      mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                      children: [
                        IconButton.filledTonal(
                          icon: Icon(_speaker ? Icons.volume_up : Icons.volume_down),
                          onPressed: () {
                            setState(() => _speaker = !_speaker);
                            XogNativeBridge.setCallAudioRoute(speaker: _speaker, muted: _muted);
                          },
                        ),
                        FloatingActionButton(heroTag: 'hang', backgroundColor: Colors.red, onPressed: () => _end(declined: false), child: const Icon(Icons.call_end, color: Colors.white)),
                        IconButton.filledTonal(
                          icon: Icon(_muted ? Icons.mic_off : Icons.mic),
                          onPressed: () {
                            setState(() => _muted = !_muted);
                            XogNativeBridge.setCallAudioRoute(speaker: _speaker, muted: _muted);
                          },
                        ),
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

class _AuthBottomSheet extends StatefulWidget {
  const _AuthBottomSheet({required this.onGoogleAuth, required this.onSuccessSnack});
  final Future<void> Function() onGoogleAuth;
  final void Function(String) onSuccessSnack;

  @override
  State<_AuthBottomSheet> createState() => _AuthBottomSheetState();
}

class _AuthBottomSheetState extends State<_AuthBottomSheet> {
  int _mode = 0; // 0 Phone, 1 Email, 2 Google
  bool _busy = false;
  bool _otpSent = false;
  bool _isSignUp = true;
  String? _verId;
  String? _errMsg;

  final _phoneCtrl = TextEditingController(text: '+91');
  final _otpCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();

  @override
  void dispose() {
    _phoneCtrl.dispose();
    _otpCtrl.dispose();
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  Future<void> _sendOtp() async {
    final phone = _phoneCtrl.text.trim();
    if (phone.length < 10) {
      setState(() => _errMsg = 'Enter valid mobile number with +91');
      return;
    }
    setState(() { _busy = true; _errMsg = null; });
    await FirebaseAuth.instance.verifyPhoneNumber(
      phoneNumber: phone.startsWith('+') ? phone : '+91$phone',
      verificationCompleted: (cred) async {
        await FirebaseAuth.instance.signInWithCredential(cred);
        if (mounted) Navigator.pop(context);
      },
      verificationFailed: (e) {
        if (mounted) {
          setState(() {
            _busy = false;
            _errMsg = e.code == 'operation-not-allowed' ? 'Phone OTP requires Starter Tier billing upgrade + Firebase Phone provider enable. Use Google login now.' : e.message;
          });
        }
      },
      codeSent: (verId, _) {
        if (mounted) setState(() { _busy = false; _otpSent = true; _verId = verId; });
      },
      codeAutoRetrievalTimeout: (verId) => _verId = verId,
    );
  }

  Future<void> _verifyOtp() async {
    if (_verId == null) return;
    setState(() { _busy = true; _errMsg = null; });
    try {
      await FirebaseAuth.instance.signInWithCredential(PhoneAuthProvider.credential(verificationId: _verId!, smsCode: _otpCtrl.text.trim()));
      if (mounted) Navigator.pop(context);
    } catch (e) {
      if (mounted) setState(() { _busy = false; _errMsg = 'Invalid OTP: $e'; });
    }
  }

  Future<void> _submitEmail() async {
    setState(() { _busy = true; _errMsg = null; });
    try {
      if (_isSignUp) {
        final cred = await FirebaseAuth.instance.createUserWithEmailAndPassword(email: _emailCtrl.text.trim(), password: _passCtrl.text);
        if (_nameCtrl.text.trim().isNotEmpty) await cred.user?.updateDisplayName(_nameCtrl.text.trim());
      } else {
        await FirebaseAuth.instance.signInWithEmailAndPassword(email: _emailCtrl.text.trim(), password: _passCtrl.text);
      }
      if (mounted) Navigator.pop(context);
    } on FirebaseAuthException catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _errMsg = e.code == 'operation-not-allowed' ? 'Enable Email/Password in Firebase Console or use Google Login.' : e.message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(context).viewInsets.bottom + 24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Sign In · WhatsChat XOG', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          const SizedBox(height: 12),
          SegmentedButton<int>(
            segments: const [
              ButtonSegment(value: 0, label: Text('Phone OTP')),
              ButtonSegment(value: 1, label: Text('Email')),
              ButtonSegment(value: 2, label: Text('Google')),
            ],
            selected: {_mode},
            onSelectionChanged: (s) => setState(() { _mode = s.first; _errMsg = null; }),
          ),
          if (_errMsg != null) ...[const SizedBox(height: 8), Text(_errMsg!, style: const TextStyle(color: Colors.redAccent, fontSize: 12.5))],
          const SizedBox(height: 12),
          if (_mode == 0) ...[
            TextField(controller: _phoneCtrl, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Mobile Number', border: OutlineInputBorder())),
            if (_otpSent) ...[
              const SizedBox(height: 8),
              TextField(controller: _otpCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: '6-digit OTP', border: OutlineInputBorder())),
            ],
            const SizedBox(height: 12),
            FilledButton(onPressed: _busy ? null : (_otpSent ? _verifyOtp : _sendOtp), child: Text(_otpSent ? 'Verify OTP' : 'Send Real-Time OTP')),
          ] else if (_mode == 1) ...[
            Row(
              children: [
                ChoiceChip(label: const Text('Sign Up'), selected: _isSignUp, onSelected: (_) => setState(() => _isSignUp = true)),
                const SizedBox(width: 8),
                ChoiceChip(label: const Text('Sign In'), selected: !_isSignUp, onSelected: (_) => setState(() => _isSignUp = false)),
              ],
            ),
            if (_isSignUp) ...[const SizedBox(height: 8), TextField(controller: _nameCtrl, decoration: const InputDecoration(labelText: 'Full Name', border: OutlineInputBorder()))],
            const SizedBox(height: 8),
            TextField(controller: _emailCtrl, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email', border: OutlineInputBorder())),
            const SizedBox(height: 8),
            TextField(controller: _passCtrl, obscureText: true, decoration: const InputDecoration(labelText: 'Password', border: OutlineInputBorder())),
            const SizedBox(height: 12),
            FilledButton(onPressed: _busy ? null : _submitEmail, child: Text(_isSignUp ? 'Create Account' : 'Sign In')),
          ] else ...[
            FilledButton.icon(onPressed: widget.onGoogleAuth, icon: const Icon(Icons.login), label: const Text('Continue with Google')),
          ],
        ],
      ),
    );
  }
}
