import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:material_ui/material_ui.dart';

import 'firebase_options.dart';
import 'services.dart';

class AiAssistantScreen extends StatefulWidget {
  const AiAssistantScreen({super.key, required this.onOpenAuth});
  final Future<void> Function() onOpenAuth;

  @override
  State<AiAssistantScreen> createState() => _AiAssistantScreenState();
}

class _AiAssistantScreenState extends State<AiAssistantScreen> {
  final TextEditingController _promptCtrl = TextEditingController();
  final ScrollController _scrollCtrl = ScrollController();

  bool _busy = false;
  String? _error;
  bool _configured = false;
  String _selectedModel = 'gemini-2.5-flash';
  List<String> _models = const ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'];
  int _remaining = 40;
  int _limit = 40;
  String? _imgDataUrl;
  String? _imgName;
  String? _docText;
  String? _docName;

  FirebaseFirestore get _db =>
      FirebaseFirestore.instanceFor(app: FirebaseAuth.instance.app, databaseId: DefaultFirebaseOptions.databaseId);

  @override
  void initState() {
    super.initState();
    _loadStatus();
  }

  @override
  void dispose() {
    _promptCtrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadStatus() async {
    if (FirebaseAuth.instance.currentUser == null) return;
    try {
      final st = await XogAiService.getStatus();
      if (!mounted) return;
      final q = st['quota'] as Map<String, dynamic>?;
      setState(() {
        _configured = st['configured'] == true;
        _selectedModel = (st['model'] as String?) ?? _selectedModel;
        final avail = st['availableModels'];
        if (avail is List) _models = avail.map((e) => e.toString()).toList();
        if (q != null) {
          _remaining = (q['remaining'] as num?)?.toInt() ?? 40;
          _limit = (q['limit'] as num?)?.toInt() ?? 40;
        }
      });
    } catch (_) {}
  }

  Future<void> _send([String? override]) async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) {
      await widget.onOpenAuth();
      return;
    }
    final q = (override ?? _promptCtrl.text).trim();
    if (q.isEmpty && _imgDataUrl == null && _docText == null) return;

    setState(() {
      _busy = true;
      _error = null;
    });

    try {
      final mode = (_imgDataUrl != null || _docText != null) ? 'analyze' : 'chat';
      final res = await XogAiService.assist(
        mode: mode,
        prompt: q.isNotEmpty ? q : 'Analyze this attachment cleanly.',
        imageDataUrl: _imgDataUrl,
        documentText: _docText,
        attachmentName: _imgName ?? _docName,
        model: _selectedModel,
      );

      if (mode == 'analyze') {
        final col = _db.collection('users').doc(user.uid).collection('aiMessages');
        final now = DateTime.now().millisecondsSinceEpoch;
        String clip(String s, int max) => s.length <= max ? s : s.substring(0, max);
        final rawAttach = (_imgName ?? _docName ?? '').trim();
        final safeAttach = clip(rawAttach, 120);
        final rawUser = q.isNotEmpty ? q : 'Analyze ${safeAttach.isNotEmpty ? safeAttach : "attachment"}';
        final rawAns = ((res['answer'] as String?) ?? '').trim();
        final safeModel = clip(((res['model'] as String?) ?? _selectedModel), 80);
        await col.add({
          'ownerId': user.uid,
          'role': 'user',
          'text': clip(rawUser, 12000),
          'model': safeModel,
          'attachmentName': safeAttach,
          'createdAt': now,
        });
        await col.add({
          'ownerId': user.uid,
          'role': 'assistant',
          'text': clip(rawAns.isNotEmpty ? rawAns : 'No response generated.', 12000),
          'model': safeModel,
          'attachmentName': '',
          'createdAt': now + 1,
        });
      }

      final quota = res['quota'] as Map<String, dynamic>?;
      if (!mounted) return;
      setState(() {
        if (override == null) _promptCtrl.clear();
        _imgDataUrl = null;
        _imgName = null;
        _docText = null;
        _docName = null;
        if (quota != null) {
          _remaining = ((quota['limit'] as num?)?.toInt() ?? 40) - ((quota['used'] as num?)?.toInt() ?? 0);
        }
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pickImageForAi() async {
    final items = await XogNativeBridge.pickImages(multiple: false);
    if (items.isNotEmpty && mounted) {
      setState(() {
        _imgDataUrl = items.first['dataUrl'] as String?;
        _imgName = items.first['name'] as String?;
      });
    }
  }

  Future<void> _pickTextDocForAi() async {
    final docs = await XogNativeBridge.pickDocuments();
    if (docs.isEmpty) return;
    final first = docs.first;
    final file = File(first['filePath'] as String);
    if (await file.exists()) {
      try {
        final raw = await file.readAsString();
        if (mounted) {
          setState(() {
            _docText = raw.length > 14000 ? raw.substring(0, 14000) : raw;
            _docName = first['name'] as String?;
          });
        }
      } catch (_) {
        if (mounted) {
          setState(() => _error = 'For AI doc reading, select a UTF-8 .txt/.csv/.json file or send an image.');
        }
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.auto_awesome, size: 42),
              const SizedBox(height: 12),
              const Text('XOG Gemini AI Assistant', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
              const SizedBox(height: 8),
              const Text('Sign in to ask Gemini questions, summarize chats, translate, and analyze images.', textAlign: TextAlign.center),
              const SizedBox(height: 16),
              FilledButton(onPressed: widget.onOpenAuth, child: const Text('Sign In to Use XOG AI')),
            ],
          ),
        ),
      );
    }

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('XOG Gemini AI', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                    Text(
                      _configured
                          ? '$_selectedModel · $_remaining/$_limit free today'
                          : 'Server GEMINI_API_KEY needed for AI replies',
                      style: TextStyle(fontSize: 11.5, color: Theme.of(context).colorScheme.onSurfaceVariant),
                    ),
                  ],
                ),
              ),
              DropdownButton<String>(
                value: _models.contains(_selectedModel) ? _selectedModel : _models.first,
                underline: const SizedBox.shrink(),
                items: _models.map((m) => DropdownMenuItem(value: m, child: Text(m, style: const TextStyle(fontSize: 12)))).toList(),
                onChanged: (v) {
                  if (v != null) setState(() => _selectedModel = v);
                },
              ),
            ],
          ),
        ),
        if (_error != null)
          Container(
            width: double.infinity,
            color: Colors.red.withValues(alpha: 0.14),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Row(
              children: [
                Expanded(child: Text(_error!, style: const TextStyle(fontSize: 12.5))),
                IconButton(icon: const Icon(Icons.close, size: 16), onPressed: () => setState(() => _error = null)),
              ],
            ),
          ),
        Expanded(
          child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
            stream: _db.collection('users').doc(user.uid).collection('aiMessages').orderBy('createdAt', descending: false).snapshots(),
            builder: (context, snap) {
              final docs = snap.data?.docs ?? [];
              if (docs.isEmpty) {
                return ListView(
                  padding: const EdgeInsets.all(20),
                  children: [
                    const SizedBox(height: 20),
                    const Icon(Icons.auto_awesome, size: 38),
                    const SizedBox(height: 10),
                    const Text('Ask anything from XOG Gemini AI', textAlign: TextAlign.center, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 14),
                    Wrap(
                      alignment: WrapAlignment.center,
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        'Translate to English: Kal shaam 6 baje milte hain',
                        'Correct grammar: i going home today morning',
                        'Write a friendly Diwali wish in Hindi',
                      ]
                          .map((s) => ActionChip(label: Text(s, style: const TextStyle(fontSize: 12)), onPressed: () => _send(s)))
                          .toList(),
                    ),
                  ],
                );
              }
              return ListView.builder(
                controller: _scrollCtrl,
                padding: const EdgeInsets.all(12),
                itemCount: docs.length,
                itemBuilder: (_, i) {
                  final m = docs[i].data();
                  final isUser = m['role'] == 'user';
                  final isDark = Theme.of(context).brightness == Brightness.dark;
                  return Align(
                    alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
                    child: Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(12),
                      constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.78),
                      decoration: BoxDecoration(
                        color: isUser
                            ? (isDark ? Colors.white : Colors.black)
                            : (isDark ? const Color(0xFF141417) : Colors.white),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: Theme.of(context).dividerColor),
                      ),
                      child: SelectableText(
                        (m['text'] as String?) ?? '',
                        style: TextStyle(
                          color: isUser ? (isDark ? Colors.black : Colors.white) : Theme.of(context).colorScheme.onSurface,
                        ),
                      ),
                    ),
                  );
                },
              );
            },
          ),
        ),
        if (_imgName != null || _docName != null)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            child: Row(
              children: [
                Text('Attached: ${_imgName ?? _docName}', style: const TextStyle(fontSize: 12)),
                const Spacer(),
                TextButton(
                  onPressed: () => setState(() {
                    _imgDataUrl = null;
                    _imgName = null;
                    _docText = null;
                    _docName = null;
                  }),
                  child: const Text('Clear'),
                ),
              ],
            ),
          ),
        Padding(
          padding: const EdgeInsets.fromLTRB(8, 6, 8, 12),
          child: Row(
            children: [
              IconButton(icon: const Icon(Icons.image_outlined), onPressed: _pickImageForAi),
              IconButton(icon: const Icon(Icons.description_outlined), onPressed: _pickTextDocForAi),
              Expanded(
                child: TextField(
                  controller: _promptCtrl,
                  decoration: InputDecoration(
                    hintText: _busy ? 'Gemini thinking...' : 'Ask Gemini AI...',
                    isDense: true,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(24)),
                  ),
                ),
              ),
              const SizedBox(width: 6),
              CircleAvatar(
                child: IconButton(
                  icon: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.send),
                  onPressed: _busy ? null : () => _send(),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
