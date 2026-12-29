import 'dart:async';
import 'dart:convert';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:http/http.dart' as http;
import 'package:web_socket_channel/web_socket_channel.dart';

const String kXogApiBaseUrl = 'https://whatschat-352485274709.asia-east1.run.app';
const String kXogWsBaseUrl = 'wss://whatschat-352485274709.asia-east1.run.app/ws';

class XogNativeBridge {
  static const MethodChannel _media = MethodChannel('com.whatschat.app/media');
  static const MethodChannel _audio = MethodChannel('com.whatschat.app/audio');

  static Future<Map<String, dynamic>?> openCamera({bool videoMode = false, int maxChars = 410000}) async {
    final raw = await _media.invokeMethod('openCameraScreen', {
      'videoMode': videoMode,
      'maxDim': 960,
      'maxChars': maxChars,
      'maxBytes': 20 * 1024 * 1024,
    });
    if (raw == null) return null;
    return Map<String, dynamic>.from(raw as Map);
  }

  static Future<List<Map<String, dynamic>>> pickImages({bool multiple = true, int maxDim = 960, int maxChars = 410000}) async {
    final raw = await _media.invokeMethod('pickImage', {
      'source': 'gallery',
      'multiple': multiple,
      'maxDim': maxDim,
      'maxChars': maxChars,
    });
    if (raw == null) return [];
    if (raw is List) return raw.map((e) => Map<String, dynamic>.from(e as Map)).toList();
    return [Map<String, dynamic>.from(raw as Map)];
  }

  static Future<List<Map<String, dynamic>>> pickVideos({bool multiple = true}) async {
    final raw = await _media.invokeMethod('pickVideo', {
      'source': 'gallery',
      'multiple': multiple,
      'maxBytes': 20 * 1024 * 1024,
    });
    if (raw == null) return [];
    if (raw is List) return raw.map((e) => Map<String, dynamic>.from(e as Map)).toList();
    return [Map<String, dynamic>.from(raw as Map)];
  }

  static Future<List<Map<String, dynamic>>> pickDocuments() async {
    final raw = await _media.invokeMethod('pickDocuments', {'maxBytes': 20 * 1024 * 1024});
    if (raw is List) return raw.map((e) => Map<String, dynamic>.from(e as Map)).toList();
    return [];
  }

  static Future<String> readFileChunk(String filePath, int offset, int length) async {
    final res = await _media.invokeMethod<String>('readFileChunk', {
      'filePath': filePath,
      'offset': offset,
      'length': length,
    });
    return res ?? '';
  }

  static Future<void> appendBase64ChunkToFile(String filePath, String b64, {bool append = true}) async {
    await _media.invokeMethod('appendBase64ChunkToFile', {
      'filePath': filePath,
      'b64': b64,
      'append': append,
    });
  }

  static Future<void> openDocumentFile(String filePath, String mimeType) async {
    await _media.invokeMethod('openDocumentFile', {'filePath': filePath, 'mimeType': mimeType});
  }

  static Future<void> playVideoFile(String filePath, String title) async {
    await _media.invokeMethod('playVideoFile', {'filePath': filePath, 'title': title});
  }

  static Future<String?> saveToDownloads({
    String? filePath,
    String? dataUrl,
    required String fileName,
    String mimeType = 'application/octet-stream',
  }) async {
    return _media.invokeMethod<String>('saveToDownloads', {
      'filePath': filePath,
      'dataUrl': dataUrl,
      'fileName': fileName,
      'mimeType': mimeType,
    });
  }

  static Future<Map<String, double>> getCurrentLocation() async {
    final raw = await _media.invokeMethod('getCurrentLocation');
    final map = Map<String, dynamic>.from(raw as Map);
    return {
      'lat': (map['lat'] as num).toDouble(),
      'lng': (map['lng'] as num).toDouble(),
    };
  }

  static Future<List<Map<String, String>>> getPhoneContacts({bool askPermission = true}) async {
    final raw = await _media.invokeMethod('getPhoneContacts', {'askPermission': askPermission});
    if (raw is List) {
      return raw.map((e) => Map<String, String>.from(e as Map)).toList();
    }
    return [];
  }

  static Future<String> computePhoneHash(String phone) async {
    return (await _media.invokeMethod<String>('computePhoneHash', {'phone': phone})) ?? '';
  }

  static Future<void> shareText(String text, {String subject = 'WhatsChat XOG'}) async {
    await _media.invokeMethod('shareText', {'text': text, 'subject': subject});
  }

  static Future<void> setCallAudioRoute({required bool speaker, required bool muted}) async {
    await _media.invokeMethod('setCallAudioRoute', {'speaker': speaker, 'muted': muted});
  }

  static Future<bool> startVoiceRecord() async {
    return (await _audio.invokeMethod<bool>('startVoiceRecord')) ?? false;
  }

  static Future<double> getVoiceAmplitude() async {
    return (await _audio.invokeMethod<double>('getVoiceAmplitude')) ?? 0.2;
  }

  static Future<Map<String, dynamic>?> stopVoiceRecord() async {
    final raw = await _audio.invokeMethod('stopVoiceRecord');
    if (raw == null) return null;
    return Map<String, dynamic>.from(raw as Map);
  }

  static Future<void> cancelVoiceRecord() async {
    await _audio.invokeMethod('cancelVoiceRecord');
  }

  static Future<int> playAudioFile(String filePath, {double speed = 1.0}) async {
    final raw = await _audio.invokeMethod('playAudioFile', {'filePath': filePath, 'speed': speed});
    if (raw is Map) return (raw['durationMs'] as num?)?.toInt() ?? 0;
    return 0;
  }

  static Future<void> pauseAudioFile() async => _audio.invokeMethod('pauseAudioFile');
  static Future<void> seekAudioFile(int posMs) async => _audio.invokeMethod('seekAudioFile', {'posMs': posMs});
  static Future<void> setAudioSpeed(double speed) async => _audio.invokeMethod('setAudioSpeed', {'speed': speed});

  static Future<Map<String, dynamic>> getAudioPosition() async {
    final raw = await _audio.invokeMethod('getAudioPosition');
    return Map<String, dynamic>.from((raw as Map?) ?? {});
  }
}

@pragma('vm:entry-point')
Future<void> xogFcmBackgroundHandler(RemoteMessage message) async {
  // Handled natively by Android notification channel xog_messages
}

class XogPushService {
  XogPushService._();
  static final XogPushService instance = XogPushService._();

  final FlutterLocalNotificationsPlugin _localNotifs = FlutterLocalNotificationsPlugin();
  bool _initialized = false;
  void Function(String chatId)? onOpenChat;
  bool soundEnabled = true;
  bool vibrationEnabled = true;
  bool showPreview = true;

  Future<void> init(void Function(String chatId) handleOpenChat) async {
    onOpenChat = handleOpenChat;
    if (_initialized) return;
    _initialized = true;

    try {
      FirebaseMessaging.onBackgroundMessage(xogFcmBackgroundHandler);
      const androidInit = AndroidInitializationSettings('@mipmap/ic_launcher');
      await _localNotifs.initialize(
        settings: const InitializationSettings(android: androidInit),
        onDidReceiveNotificationResponse: (resp) {
          final payload = resp.payload;
          if (payload != null && payload.isNotEmpty) {
            onOpenChat?.call(payload);
          }
        },
      );

      final androidImpl = _localNotifs.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
      await androidImpl?.requestNotificationsPermission();
      await androidImpl?.createNotificationChannel(
        const AndroidNotificationChannel(
          'xog_messages',
          'WhatsChat XOG Messages',
          description: 'Instant alerts for new chats and group messages',
          importance: Importance.max,
          playSound: true,
          enableVibration: true,
        ),
      );

      await FirebaseMessaging.instance.requestPermission(alert: true, badge: true, sound: true);

      FirebaseMessaging.onMessage.listen((msg) {
        final chatId = msg.data['chatId']?.toString() ?? '';
        final title = msg.notification?.title ?? 'WhatsChat XOG';
        final body = showPreview ? (msg.notification?.body ?? 'New message') : 'New message received';
        _localNotifs.show(
          id: DateTime.now().millisecondsSinceEpoch ~/ 1000,
          title: title,
          body: body,
          payload: chatId,
          notificationDetails: NotificationDetails(
            android: AndroidNotificationDetails(
              'xog_messages',
              'WhatsChat XOG Messages',
              importance: Importance.max,
              priority: Priority.high,
              playSound: soundEnabled,
              enableVibration: vibrationEnabled,
            ),
          ),
        );
      });

      FirebaseMessaging.onMessageOpenedApp.listen((msg) {
        final chatId = msg.data['chatId']?.toString() ?? '';
        if (chatId.isNotEmpty) onOpenChat?.call(chatId);
      });

      final initial = await FirebaseMessaging.instance.getInitialMessage();
      final initChat = initial?.data['chatId']?.toString() ?? '';
      if (initChat.isNotEmpty) onOpenChat?.call(initChat);
    } catch (e) {
      debugPrint('Push init non-fatal: $e');
    }
  }

  Future<void> registerUserToken(FirebaseFirestore db, User user) async {
    try {
      // ignore: deprecated_member_use
      final token = await FirebaseMessaging.instance.getToken();
      if (token == null || token.isEmpty) return;
      await db.collection('users_private').doc(user.uid).set({
        'uid': user.uid,
        'email': user.email ?? '',
        'fcmTokens': FieldValue.arrayUnion([token]),
        'updatedAt': DateTime.now().millisecondsSinceEpoch,
      }, SetOptions(merge: true));
    } catch (_) {}
  }

  Future<void> dispatchPush({
    required String chatId,
    required String messageId,
    required String senderName,
    required String body,
    required String messageType,
  }) async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;
    try {
      final idToken = await user.getIdToken();
      await http.post(
        Uri.parse('$kXogApiBaseUrl/api/push/notify'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $idToken',
        },
        body: jsonEncode({
          'chatId': chatId,
          'messageId': messageId,
          'senderName': senderName,
          'body': body,
          'messageType': messageType,
        }),
      );
    } catch (_) {}
  }
}

class XogWsClient {
  WebSocketChannel? _channel;
  Timer? _pingTimer;
  Timer? _reconnectTimer;
  bool _manualClose = false;
  void Function(Map<String, dynamic>)? onEvent;

  Future<void> connect(void Function(Map<String, dynamic>) handler) async {
    onEvent = handler;
    _manualClose = false;
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;
    try {
      final token = await user.getIdToken();
      _channel?.sink.close();
      _channel = WebSocketChannel.connect(Uri.parse('$kXogWsBaseUrl?token=${Uri.encodeComponent(token ?? '')}'));
      _pingTimer?.cancel();
      _pingTimer = Timer.periodic(const Duration(seconds: 25), (_) {
        _channel?.sink.add(jsonEncode({'type': 'ping'}));
      });
      _channel!.stream.listen(
        (raw) {
          try {
            final map = jsonDecode(raw.toString()) as Map<String, dynamic>;
            onEvent?.call(map);
          } catch (_) {}
        },
        onDone: () {
          if (!_manualClose && FirebaseAuth.instance.currentUser != null) {
            _reconnectTimer = Timer(const Duration(seconds: 4), () => connect(handler));
          }
        },
        onError: (_) {},
      );
    } catch (_) {}
  }

  void sendTyping(String chatId, List<String> recipients, String senderName, bool isTyping) {
    try {
      _channel?.sink.add(jsonEncode({
        'type': 'typing',
        'chatId': chatId,
        'recipientIds': recipients,
        'senderName': senderName,
        'isTyping': isTyping,
      }));
    } catch (_) {}
  }

  void dispose() {
    _manualClose = true;
    _pingTimer?.cancel();
    _reconnectTimer?.cancel();
    _channel?.sink.close();
  }
}

class XogAiService {
  static Future<Map<String, dynamic>> getStatus() async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) throw Exception('Sign in required');
    final tok = await user.getIdToken();
    final res = await http.get(
      Uri.parse('$kXogApiBaseUrl/api/ai/status'),
      headers: {'Authorization': 'Bearer $tok'},
    );
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) throw Exception(data['error'] ?? 'AI status error');
    return data;
  }

  static Future<Map<String, dynamic>> assist({
    required String mode,
    String? prompt,
    String? targetLang,
    List<Map<String, String>>? messagesContext,
    String? imageDataUrl,
    String? documentText,
    String? attachmentName,
    String? model,
  }) async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) throw Exception('Please sign in first.');
    final tok = await user.getIdToken();
    final res = await http.post(
      Uri.parse('$kXogApiBaseUrl/api/ai/assist'),
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer $tok',
      },
      body: jsonEncode({
        'mode': mode,
        'prompt': ?prompt,
        'targetLang': ?targetLang,
        'messagesContext': ?messagesContext,
        'imageDataUrl': ?imageDataUrl,
        'documentText': ?documentText,
        'attachmentName': ?attachmentName,
        'model': ?model,
      }),
    );
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) {
      throw Exception(data['error'] ?? 'Gemini AI request failed (${res.statusCode})');
    }
    return data;
  }

  static Future<void> deleteAccount() async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;
    final tok = await user.getIdToken();
    final res = await http.post(
      Uri.parse('$kXogApiBaseUrl/api/account/delete'),
      headers: {'Authorization': 'Bearer $tok'},
    );
    if (res.statusCode >= 400) {
      throw Exception('Account deletion failed (${res.statusCode})');
    }
  }
}
