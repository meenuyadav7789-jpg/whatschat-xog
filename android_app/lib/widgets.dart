import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:material_ui/material_ui.dart';
import 'package:local_auth/local_auth.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:path_provider/path_provider.dart';
import 'package:qr_flutter/qr_flutter.dart';

import 'firebase_options.dart';
import 'local_store.dart';
import 'services.dart';

class CachedBase64Image extends StatelessWidget {
  const CachedBase64Image({super.key, required this.src, this.fit = BoxFit.cover, this.width, this.height});
  final String src;
  final BoxFit fit;
  final double? width;
  final double? height;

  @override
  Widget build(BuildContext context) {
    if (src.startsWith('http://') || src.startsWith('https://')) {
      return Image.network(src, fit: fit, width: width, height: height, errorBuilder: (_, _, _) => const SizedBox.shrink());
    }
    final bytes = XogLocalStore.instance.decodeBase64Cached(src);
    if (bytes == null) return const SizedBox.shrink();
    return Image.memory(bytes, fit: fit, width: width, height: height, gaplessPlayback: true);
  }
}

class VoiceNotePlayerBubble extends StatefulWidget {
  const VoiceNotePlayerBubble({
    super.key,
    required this.chatId,
    required this.msgId,
    required this.mediaData,
    required this.mediaName,
    required this.chunkCount,
    required this.durationMs,
    required this.fgColor,
    required this.onSnack,
  });

  final String chatId;
  final String msgId;
  final String mediaData;
  final String mediaName;
  final int chunkCount;
  final int durationMs;
  final Color fgColor;
  final void Function(String) onSnack;

  @override
  State<VoiceNotePlayerBubble> createState() => _VoiceNotePlayerBubbleState();
}

class _VoiceNotePlayerBubbleState extends State<VoiceNotePlayerBubble> {
  static String? _activePlayingId;
  bool _playing = false;
  bool _loading = false;
  double _speed = 1.0;
  int _posMs = 0;
  late int _durMs = widget.durationMs;
  Timer? _poller;
  String? _cachedFilePath;

  @override
  void dispose() {
    _poller?.cancel();
    super.dispose();
  }

  Future<String?> _prepareLocalAudioFile() async {
    if (_cachedFilePath != null && await File(_cachedFilePath!).exists()) {
      return _cachedFilePath;
    }
    final dir = await getTemporaryDirectory();
    final safeName = widget.mediaName.isNotEmpty ? widget.mediaName : 'voice_${widget.msgId}.m4a';
    final outFile = File('${dir.path}/xog_aud_${widget.msgId}_$safeName');
    if (await outFile.exists() && await outFile.length() > 100) {
      _cachedFilePath = outFile.path;
      return _cachedFilePath;
    }
    if (widget.mediaData.startsWith('data:')) {
      final comma = widget.mediaData.indexOf(',');
      final b64 = comma >= 0 ? widget.mediaData.substring(comma + 1) : widget.mediaData;
      await outFile.writeAsBytes(base64Decode(b64), flush: true);
      _cachedFilePath = outFile.path;
      return _cachedFilePath;
    }
    final db = FirebaseFirestore.instanceFor(app: FirebaseAuth.instance.app, databaseId: DefaultFirebaseOptions.databaseId);
    final snap = await db.collection('chats').doc(widget.chatId).collection('messages').doc(widget.msgId).collection('chunks').orderBy('index').get();
    if (snap.docs.isEmpty) return null;
    for (int i = 0; i < snap.docs.length; i++) {
      final b64 = (snap.docs[i].data()['data'] as String?) ?? '';
      await XogNativeBridge.appendBase64ChunkToFile(outFile.path, b64, append: i > 0);
    }
    _cachedFilePath = outFile.path;
    return _cachedFilePath;
  }

  Future<void> _togglePlay() async {
    if (_playing) {
      await XogNativeBridge.pauseAudioFile();
      _poller?.cancel();
      setState(() => _playing = false);
      return;
    }
    setState(() => _loading = true);
    try {
      final path = await _prepareLocalAudioFile();
      if (path == null) {
        widget.onSnack('Audio file unavailable yet.');
        return;
      }
      _activePlayingId = widget.msgId;
      final d = await XogNativeBridge.playAudioFile(path, speed: _speed);
      if (d > 0) _durMs = d;
      setState(() => _playing = true);
      _poller?.cancel();
      _poller = Timer.periodic(const Duration(milliseconds: 220), (_) async {
        if (_activePlayingId != widget.msgId) {
          _poller?.cancel();
          if (mounted) setState(() => _playing = false);
          return;
        }
        final st = await XogNativeBridge.getAudioPosition();
        if (!mounted) return;
        setState(() {
          _posMs = (st['posMs'] as num?)?.toInt() ?? 0;
          final td = (st['durationMs'] as num?)?.toInt() ?? 0;
          if (td > 0) _durMs = td;
          if (st['isPlaying'] == false) {
            _playing = false;
            _posMs = 0;
            _poller?.cancel();
          }
        });
      });
    } catch (e) {
      widget.onSnack('Audio playback error: $e');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final pct = _durMs > 0 ? (_posMs / _durMs).clamp(0.0, 1.0) : 0.0;
    final showSec = (_playing ? _posMs : _durMs) ~/ 1000;
    final durStr = '${showSec ~/ 60}:${(showSec % 60).toString().padLeft(2, '0')}';

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        IconButton(
          padding: EdgeInsets.zero,
          constraints: const BoxConstraints(minWidth: 34, minHeight: 34),
          icon: _loading
              ? SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: widget.fgColor))
              : Icon(_playing ? Icons.pause_circle_filled : Icons.play_circle_fill, color: widget.fgColor, size: 30),
          onPressed: _togglePlay,
        ),
        SizedBox(
          width: 120,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SliderTheme(
                data: SliderTheme.of(context).copyWith(
                  trackHeight: 3,
                  thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 5),
                  overlayShape: SliderComponentShape.noOverlay,
                ),
                child: Slider(
                  value: pct,
                  activeColor: widget.fgColor,
                  inactiveColor: widget.fgColor.withValues(alpha: 0.25),
                  onChanged: (v) async {
                    if (_durMs > 0 && _playing) {
                      await XogNativeBridge.seekAudioFile((v * _durMs).round());
                    }
                  },
                ),
              ),
              Text(durStr, style: TextStyle(fontSize: 10.5, color: widget.fgColor.withValues(alpha: 0.78))),
            ],
          ),
        ),
        TextButton(
          style: TextButton.styleFrom(
            padding: const EdgeInsets.symmetric(horizontal: 6),
            minimumSize: const Size(34, 26),
            foregroundColor: widget.fgColor,
          ),
          onPressed: () async {
            final next = _speed == 1.0 ? 1.5 : (_speed == 1.5 ? 2.0 : 1.0);
            setState(() => _speed = next);
            if (_playing) await XogNativeBridge.setAudioSpeed(next);
          },
          child: Text('${_speed == 1.0 ? "1" : _speed}x', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700)),
        ),
        IconButton(
          padding: EdgeInsets.zero,
          constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
          icon: Icon(Icons.download_outlined, size: 17, color: widget.fgColor),
          onPressed: () async {
            final path = await _prepareLocalAudioFile();
            if (path != null) {
              final saved = await XogNativeBridge.saveToDownloads(
                filePath: path,
                fileName: widget.mediaName.isNotEmpty ? widget.mediaName : 'XOG_Voice.m4a',
                mimeType: 'audio/mp4',
              );
              widget.onSnack('Saved to ${saved ?? "Downloads"}');
            }
          },
        ),
      ],
    );
  }
}

class MediaPreviewCaptionScreen extends StatefulWidget {
  const MediaPreviewCaptionScreen({super.key, required this.items});
  final List<Map<String, dynamic>> items;

  @override
  State<MediaPreviewCaptionScreen> createState() => _MediaPreviewCaptionScreenState();
}

class _MediaPreviewCaptionScreenState extends State<MediaPreviewCaptionScreen> {
  final TextEditingController _captionCtrl = TextEditingController();
  int _idx = 0;

  @override
  void dispose() {
    _captionCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final cur = widget.items[_idx];
    final isVid = cur['isVideo'] == true || cur['thumbDataUrl'] != null;
    final imgSrc = (isVid ? cur['thumbDataUrl'] : cur['dataUrl'])?.toString() ?? '';

    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: Text('${widget.items.length} item(s) preview'),
      ),
      body: Column(
        children: [
          Expanded(
            child: Center(
              child: imgSrc.isNotEmpty
                  ? Stack(
                      alignment: Alignment.center,
                      children: [
                        CachedBase64Image(src: imgSrc, fit: BoxFit.contain),
                        if (isVid) const Icon(Icons.play_circle_fill, size: 56, color: Colors.white),
                      ],
                    )
                  : const Icon(Icons.insert_drive_file, size: 64, color: Colors.white),
            ),
          ),
          if (widget.items.length > 1)
            SizedBox(
              height: 54,
              child: ListView.builder(
                scrollDirection: Axis.horizontal,
                itemCount: widget.items.length,
                itemBuilder: (_, i) => GestureDetector(
                  onTap: () => setState(() => _idx = i),
                  child: Container(
                    width: 48,
                    margin: const EdgeInsets.all(4),
                    decoration: BoxDecoration(
                      border: Border.all(color: i == _idx ? Colors.white : Colors.grey, width: 2),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Center(child: Text('${i + 1}', style: const TextStyle(color: Colors.white))),
                  ),
                ),
              ),
            ),
          Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _captionCtrl,
                    style: const TextStyle(color: Colors.white),
                    decoration: InputDecoration(
                      hintText: 'Add a caption...',
                      hintStyle: const TextStyle(color: Colors.grey),
                      filled: true,
                      fillColor: const Color(0xFF18181B),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(24)),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                FloatingActionButton.small(
                  backgroundColor: Colors.white,
                  foregroundColor: Colors.black,
                  onPressed: () => Navigator.pop(context, _captionCtrl.text.trim()),
                  child: const Icon(Icons.send),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class QrShareAndScanPage extends StatefulWidget {
  const QrShareAndScanPage({super.key, required this.uid, required this.displayName});
  final String uid;
  final String displayName;

  @override
  State<QrShareAndScanPage> createState() => _QrShareAndScanPageState();
}

class _QrShareAndScanPageState extends State<QrShareAndScanPage> {
  bool _scanning = false;
  bool _handled = false;

  @override
  Widget build(BuildContext context) {
    final qrPayload = jsonEncode({'app': 'XOG', 'uid': widget.uid, 'name': widget.displayName});
    return Scaffold(
      appBar: AppBar(title: const Text('My XOG QR & Scanner')),
      body: _scanning
          ? MobileScanner(
              onDetect: (capture) {
                if (_handled) return;
                final raw = capture.barcodes.isNotEmpty ? capture.barcodes.first.rawValue : null;
                if (raw == null || raw.isEmpty) return;
                _handled = true;
                Navigator.pop(context, raw);
              },
            )
          : Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(18)),
                      child: QrImageView(data: qrPayload, size: 210),
                    ),
                    const SizedBox(height: 16),
                    Text(widget.displayName, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 16),
                    Wrap(
                      spacing: 10,
                      children: [
                        FilledButton.icon(
                          icon: const Icon(Icons.qr_code_scanner),
                          label: const Text('Scan QR Code'),
                          onPressed: () => setState(() => _scanning = true),
                        ),
                        OutlinedButton.icon(
                          icon: const Icon(Icons.share),
                          label: const Text('Share Invite Link'),
                          onPressed: () => XogNativeBridge.shareText(
                            'Join me on WhatsChat XOG!\nAPK: https://whatschat-apk-352485274709.asia-east1.run.app\nWeb: https://whatschat-352485274709.asia-east1.run.app/?addUid=${widget.uid}',
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
    );
  }
}

class BiometricHelper {
  static final LocalAuthentication _auth = LocalAuthentication();

  static Future<bool> authenticate(String reason) async {
    try {
      final supported = await _auth.isDeviceSupported();
      if (!supported) return false;
      return await _auth.authenticate(localizedReason: reason, persistAcrossBackgrounding: true);
    } catch (_) {
      return false;
    }
  }
}
