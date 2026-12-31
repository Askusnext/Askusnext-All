import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';

import 'models.dart';
import 'words.dart';

/// 10.0.2.2 is this computer as seen from the Android emulator.
/// For a real phone or release: --dart-define=API_URL=https://your-api/api/khata
const apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:4000/api/khata');

/// The phone's protected storage. What is in it stays on this phone and is not copied to another one with a backup.
const phoneStore = FlutterSecureStorage(iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device));

class ApiError implements Exception {
  ApiError(this.message, this.status, [this.code]);
  final String message;
  final int status;
  /// APPROVAL means that someone else has to say yes first.
  final String? code;
  @override
  String toString() => message;
}

class Api {
  Api({Dio? dio, FlutterSecureStorage? store}) : _dio = dio ?? Dio(), _store = store ?? phoneStore {
    _dio.options = BaseOptions(baseUrl: apiUrl, connectTimeout: const Duration(seconds: 15), receiveTimeout: const Duration(seconds: 40), validateStatus: (_) => true, headers: {'User-Agent': 'AskusKhata (${defaultTargetPlatform == TargetPlatform.iOS ? 'iPhone' : 'Android'})'});
  }
  final Dio _dio;
  final FlutterSecureStorage _store;
  String? _access, _refresh;

  /// null while the saved login is being read.
  final signedIn = ValueNotifier<bool?>(null);

  Future<void> restore() async {
    try {
      final raw = await _store.read(key: 'session');
      if (raw != null) _apply(jsonDecode(raw) as Json);
    } catch (_) {
      await _forget(); // keys lost, for example after restoring a phone backup
    }
    signedIn.value = _refresh != null;
  }

  Future<void> _forget() async {
    await _store.deleteAll();
    await keepLang(_store);
  }

  void _apply(Json s) {
    _access = s['accessToken'] as String;
    _refresh = s['refreshToken'] as String;
  }

  Future<void> signIn(Json s) async {
    _apply(s);
    await _store.write(key: 'session', value: jsonEncode(s));
    signedIn.value = true;
  }

  Future<void> signOut({bool tellServer = true}) async {
    final token = _refresh;
    _access = _refresh = null;
    await _forget();
    try { await (await _saved()).delete(recursive: true); } catch (_) {} // nothing was saved
    signedIn.value = false;
    if (tellServer && token != null) {
      try {
        await _dio.post<Object?>('/auth/logout', data: {'refreshToken': token});
      } catch (_) {} // signed out on this phone anyway
    }
  }

  Future<bool>? _refreshing;

  /// Many requests can find the token expired at once; they all wait for one refresh.
  Future<bool> _renew() => _refreshing ??= () async {
    try {
      final r = await _dio.post<Object?>('/auth/refresh', data: {'refreshToken': _refresh});
      if (r.statusCode == 200) {
        await signIn(r.data! as Json);
        return true;
      }
      if (r.statusCode == 401) await signOut(tellServer: false);
      return false;
    } finally {
      _refreshing = null;
    }
  }();

  Future<Response<Object?>> _send(String method, String path, Object? body, ResponseType type) async {
    Future<Response<Object?>> go() => _dio.request<Object?>(
      path,
      // A form can only be read once, so a retry needs a copy.
      data: body is FormData ? body.clone() : body,
      // Loading a large shop back takes longer than anything else. Giving up early would make people load it twice.
      options: Options(method: method, responseType: type, receiveTimeout: path == '/businesses/restore' ? const Duration(minutes: 4) : null, headers: {if (_access != null) 'Authorization': 'Bearer $_access'}),
    );
    try {
      var r = await go();
      if (r.statusCode == 401 && _refresh != null && await _renew()) r = await go();
      final code = r.statusCode ?? 0;
      if (code >= 200 && code < 300) return r;
      var data = r.data;
      if (data is List<int>) data = jsonDecode(utf8.decode(data));
      final m = data is Map ? data['message'] : null;
      throw ApiError(
        code == 429
            ? 'Too many tries. Wait a minute and try again.'
            : code >= 500 && code != 503
            ? 'Something went wrong on the server. Try again.'
            : m is List
            ? '${m.first}'
            : '${m ?? 'The request failed'}',
        code,
        data is Map ? data['code'] as String? : null,
      );
    } on DioException {
      throw ApiError('The server did not answer. Check your internet, or try again in a few seconds.', 0);
    } on FormatException {
      throw ApiError('The request failed', 0);
    }
  }

  /// Saves a photo with the shop and returns its id.
  Future<String> photo(String base, Uint8List bytes, {String name = 'photo.jpg'}) async =>
      (await call<Json>('POST', '$base/files', FormData.fromMap({'file': MultipartFile.fromBytes(bytes, filename: name)})))['id'] as String;

  Future<T> call<T>(String method, String path, [Object? body]) async => (await _send(method, path, body, ResponseType.json)).data as T;

  Future<Uint8List> bytes(String path, [Object? body]) async => Uint8List.fromList((await _send(body == null ? 'GET' : 'POST', path, body, ResponseType.bytes)).data! as List<int>);

  /// Reports and bills opened on this phone. Only this app can read the folder, and logging out empties it.
  Future<Directory> _saved() async => Directory('${(await getTemporaryDirectory()).path}/khata');

  /// Downloads a PDF or Excel file and returns where it was saved. Some files, such as labels, are asked for with a [body].
  Future<String> file(String path, [Object? body]) async {
    final r = await _send(body == null ? 'GET' : 'POST', path, body, ResponseType.bytes);
    if (r.statusCode == 202) throw ApiError('This report is long. It will be under Downloads in a minute.', 202);
    final name = RegExp('filename="([^"]+)"').firstMatch(r.headers.value('content-disposition') ?? '')?.group(1) ?? 'file.pdf';
    final f = File('${(await (await _saved()).create(recursive: true)).path}/$name');
    await f.writeAsBytes(r.data! as List<int>);
    return f.path;
  }

  Future<void> openFile(String path, [Object? body]) async {
    final r = await OpenFilex.open(await file(path, body));
    if (r.type != ResultType.done) throw ApiError('No app on this phone can open this file', 0);
  }
}

final apiProvider = Provider<Api>((_) => Api());

/// Reads one address. After any save the whole family is refreshed, because one entry can change balances, cash and stock.
final getProvider = FutureProvider.autoDispose.family<Object?, String>((ref, path) => ref.watch(apiProvider).call<Object?>('GET', path), retry: (_, _) => null);

class ShopNotifier extends Notifier<Shop?> {
  @override
  Shop? build() => null;
  void set(Shop? s) => state = s;
}

final shopProvider = NotifierProvider<ShopNotifier, Shop?>(ShopNotifier.new);
