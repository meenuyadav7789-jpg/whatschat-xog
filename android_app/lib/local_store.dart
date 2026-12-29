import 'dart:convert';
import 'dart:typed_data';

import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

class XogLocalStore {
  XogLocalStore._();
  static final XogLocalStore instance = XogLocalStore._();

  Database? _db;
  final Map<String, Uint8List> _imgCache = {};

  Future<void> init() async {
    if (_db != null) return;
    final dbPath = await getDatabasesPath();
    final full = p.join(dbPath, 'xog_local_v2.db');
    _db = await openDatabase(
      full,
      version: 1,
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE kv_prefs (
            k TEXT PRIMARY KEY,
            v TEXT NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE cached_chats (
            id TEXT PRIMARY KEY,
            json_data TEXT NOT NULL,
            updated_at INTEGER NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE cached_messages (
            id TEXT PRIMARY KEY,
            chat_id TEXT NOT NULL,
            json_data TEXT NOT NULL,
            created_at INTEGER NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE offline_queue (
            id TEXT PRIMARY KEY,
            chat_id TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            status TEXT NOT NULL,
            created_at INTEGER NOT NULL
          )
        ''');
      },
    );
  }

  Uint8List? decodeBase64Cached(String dataUrl) {
    if (dataUrl.isEmpty || !dataUrl.startsWith('data:')) return null;
    final existing = _imgCache[dataUrl];
    if (existing != null) return existing;
    try {
      final comma = dataUrl.indexOf(',');
      if (comma < 0) return null;
      final bytes = base64Decode(dataUrl.substring(comma + 1));
      if (_imgCache.length > 180) {
        _imgCache.remove(_imgCache.keys.first);
      }
      _imgCache[dataUrl] = bytes;
      return bytes;
    } catch (_) {
      return null;
    }
  }

  Future<String?> getPref(String key) async {
    await init();
    final rows = await _db!.query('kv_prefs', where: 'k = ?', whereArgs: [key]);
    if (rows.isEmpty) return null;
    return rows.first['v'] as String?;
  }

  Future<void> setPref(String key, String value) async {
    await init();
    await _db!.insert(
      'kv_prefs',
      {'k': key, 'v': value},
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<void> enqueueOfflineMessage(String id, String chatId, Map<String, dynamic> payload) async {
    await init();
    await _db!.insert(
      'offline_queue',
      {
        'id': id,
        'chat_id': chatId,
        'payload_json': jsonEncode(payload),
        'status': 'queued',
        'created_at': DateTime.now().millisecondsSinceEpoch,
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<List<Map<String, dynamic>>> getOfflineQueue() async {
    await init();
    final rows = await _db!.query('offline_queue', orderBy: 'created_at ASC');
    return rows.map((r) {
      final payload = jsonDecode(r['payload_json'] as String) as Map<String, dynamic>;
      return {
        'id': r['id'] as String,
        'chatId': r['chat_id'] as String,
        'payload': payload,
      };
    }).toList();
  }

  Future<void> removeOfflineMessage(String id) async {
    await init();
    await _db!.delete('offline_queue', where: 'id = ?', whereArgs: [id]);
  }

  Future<void> saveCachedMessages(String chatId, List<Map<String, dynamic>> msgs) async {
    await init();
    final batch = _db!.batch();
    for (final m in msgs) {
      final id = m['id']?.toString() ?? '';
      if (id.isEmpty) continue;
      batch.insert(
        'cached_messages',
        {
          'id': id,
          'chat_id': chatId,
          'json_data': jsonEncode(m),
          'created_at': (m['createdAt'] as num?)?.toInt() ?? 0,
        },
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
    }
    await batch.commit(noResult: true);
  }

  Future<List<Map<String, dynamic>>> loadCachedMessages(String chatId) async {
    await init();
    final rows = await _db!.query(
      'cached_messages',
      where: 'chat_id = ?',
      whereArgs: [chatId],
      orderBy: 'created_at ASC',
      limit: 60,
    );
    return rows.map((r) => jsonDecode(r['json_data'] as String) as Map<String, dynamic>).toList();
  }

  Future<int> estimateStorageBytes() async {
    await init();
    final rows = await _db!.rawQuery('SELECT SUM(LENGTH(json_data)) AS s FROM cached_messages');
    final msgsBytes = (rows.first['s'] as num?)?.toInt() ?? 0;
    return msgsBytes + _imgCache.values.fold<int>(0, (acc, b) => acc + b.length);
  }

  Future<void> clearCache() async {
    await init();
    _imgCache.clear();
    await _db!.delete('cached_messages');
    await _db!.delete('cached_chats');
  }
}
