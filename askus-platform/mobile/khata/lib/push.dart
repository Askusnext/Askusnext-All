// The server sends to this phone's token. Firebase calls that the older way, but its newer one needs its own switch in every build and brings nothing here.
// ignore_for_file: deprecated_member_use
import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import 'api.dart';
import 'ui.dart';

const _kept = phoneStore;

/// The notification that was tapped, until the right shop is open and can show it.
final tapped = ValueNotifier<({String shop, String link})?>(null);
bool _able = false;

/// Notifications that arrive while the app is closed, through Firebase, which is free. Without its file in the project
/// (android/app/google-services.json, ios/Runner/GoogleService-Info.plist) the app works as before and the bell still shows everything.
Future<void> startPush(Api api, {required VoidCallback arrived}) async {
  try {
    await Firebase.initializeApp();
    _able = true;
    final m = FirebaseMessaging.instance;
    void open(RemoteMessage x) => tapped.value = (shop: '${x.data['shop'] ?? ''}', link: '${x.data['link'] ?? ''}');
    FirebaseMessaging.onMessageOpenedApp.listen(open);
    // With the app open nothing pops up. The bell gets its number instead.
    FirebaseMessaging.onMessage.listen((_) => arrived());
    m.onTokenRefresh.listen((t) async { if (await _on() && api.signedIn.value == true) await _tell(api, t); });
    final first = await m.getInitialMessage();
    if (first != null) open(first);
  } catch (_) { debugPrint('Push notifications are not set up in this build'); }
}

Future<bool> _on() async => _able && await _kept.read(key: 'push') == 'on';
Future<void> _tell(Api api, String token) => api.call<Object?>('POST', '/auth/push', {'kind': 'APP', 'token': token});

/// This phone stops getting the notifications of the person who logged out.
Future<void> endPush() async {
  if (!_able) return;
  try { await FirebaseMessaging.instance.deleteToken(); } catch (_) {} // the server also stops, because the login has ended
}

/// The phone asks the person for permission, and only after they press the button.
class PushSwitch extends ConsumerStatefulWidget {
  const PushSwitch({super.key});
  @override
  ConsumerState<PushSwitch> createState() => _PushSwitchState();
}

class _PushSwitchState extends ConsumerState<PushSwitch> {
  bool? on;
  bool busy = false;
  @override
  void initState() { super.initState(); _on().then((v) { if (mounted) setState(() => on = v); }, onError: (_) {}); }
  Future<void> turn() async {
    setState(() => busy = true);
    final m = FirebaseMessaging.instance, want = on != true;
    final ok = await act(context, ref, (a) async {
      try {
        if (!want) {
          final t = await m.getToken();
          if (t != null) await a.call<Object?>('POST', '/auth/push/remove', {'token': t});
          await m.deleteToken();
          return await _kept.delete(key: 'push');
        }
        final s = await m.requestPermission();
        if (s.authorizationStatus == AuthorizationStatus.denied) throw ApiError('Notifications are blocked for this app. Allow them in your phone’s settings, then try again.', 0);
        final t = await m.getToken();
        if (t == null) throw ApiError('This phone could not be reached by its notification service. Try again later.', 0);
        await _tell(a, t);
        await _kept.write(key: 'push', value: 'on');
      } on FirebaseException { throw ApiError('This phone could not be reached by its notification service. Try again later.', 0); }
    }, done: want ? 'This phone will get notifications' : 'Notifications are off on this phone');
    if (mounted) setState(() { busy = false; if (ok) on = want; });
  }

  @override
  Widget build(BuildContext context) => !_able || on == null ? const SizedBox() : Padding(padding: const EdgeInsets.only(top: 30), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    const Text('Notifications on this phone', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600)),
    const Hint('Get new online orders, approvals and answers from support even when the app is closed.', gap: 10),
    OutlinedButton(onPressed: busy ? null : turn, child: Text(on! ? 'Turn off notifications' : 'Turn on notifications')),
  ]));
}
