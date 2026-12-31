import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:local_auth/local_auth.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import 'api.dart';
import 'ui.dart';

const _kept = phoneStore;

/// Asks for the phone's own fingerprint, face, PIN or pattern. Nothing about it reaches this app or the server.
abstract class Owner {
  Future<bool> get hasLock;
  Future<bool> check();
}

class PhoneOwner implements Owner {
  final _phone = LocalAuthentication();
  @override
  Future<bool> get hasLock async { try { return await _phone.isDeviceSupported(); } catch (_) { return false; } }
  @override
  Future<bool> check() async {
    try { return await _phone.authenticate(localizedReason: 'Open your khata', persistAcrossBackgrounding: true); } on LocalAuthException { return false; }
  }
}

final ownerProvider = Provider<Owner>((_) => PhoneOwner());

/// Covers the whole app until the phone's owner says it is them: when the app starts, and after it was away for a minute.
class AppLock extends ConsumerStatefulWidget {
  const AppLock({super.key, required this.child, this.away = const Duration(minutes: 1)});
  final Widget child;
  /// A shorter look at another app does not lock.
  final Duration away;
  @override
  ConsumerState<AppLock> createState() => _AppLockState();
}

class _AppLockState extends ConsumerState<AppLock> with WidgetsBindingObserver {
  /// null while it is not yet known whether the lock is on.
  bool? locked;
  bool asking = false;
  DateTime? left;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _on().then((on) { if (mounted) { setState(() => locked = on); if (on) ask(); } });
  }
  @override
  void dispose() { WidgetsBinding.instance.removeObserver(this); super.dispose(); }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (asking) return; // the phone's own question also puts the app in the back for a moment
    if (state == AppLifecycleState.hidden || state == AppLifecycleState.paused) left ??= DateTime.now();
    if (state != AppLifecycleState.resumed) return;
    final gone = left;
    left = null;
    if (locked == true) { ask(); return; }
    if (gone == null || DateTime.now().difference(gone) < widget.away) return;
    _on().then((on) { if (mounted && on) { setState(() => locked = true); ask(); } });
  }

  Future<void> ask() async {
    if (asking) return;
    setState(() => asking = true);
    final owner = ref.read(ownerProvider);
    // Without a PIN on the phone any more there is nothing to ask for, and the shopkeeper must not be shut out.
    final ok = !await _on() || !await owner.hasLock || await owner.check();
    if (mounted) setState(() { asking = false; left = null; if (ok) locked = false; });
  }

  @override
  Widget build(BuildContext context) => Stack(children: [
    // Kept alive behind the cover, so a half-written bill is still there after unlocking.
    ExcludeFocus(excluding: locked != false, child: Offstage(offstage: locked != false, child: TickerMode(enabled: locked == false, child: widget.child))),
    if (locked == null) const ColoredBox(color: petrolDeep, child: SizedBox.expand()),
    if (locked == true) Scaffold(backgroundColor: petrolDeep, body: Center(child: Padding(padding: const EdgeInsets.all(32), child: Column(mainAxisSize: MainAxisSize.min, children: [
      const Icon(Icons.lock_outline, color: Colors.white, size: 44),
      const SizedBox(height: 18),
      const Text('Your khata is locked', textAlign: TextAlign.center, style: TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w700)),
      const SizedBox(height: 26),
      FilledButton(style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: petrolDeep), onPressed: asking ? null : ask, child: const Text('Unlock')),
      TextButton(style: TextButton.styleFrom(foregroundColor: Colors.white), onPressed: () async { await ref.read(apiProvider).signOut(); if (mounted) setState(() => locked = false); }, child: const Text('Log out instead')),
    ])))),
  ]);
}

/// Logging out clears everything saved, so the next person starts without a lock.
Future<bool> _on() async { try { return await _kept.read(key: 'lock') == 'on'; } catch (_) { return false; } }

class LockSwitch extends ConsumerStatefulWidget {
  const LockSwitch({super.key});
  @override
  ConsumerState<LockSwitch> createState() => _LockSwitchState();
}

class _LockSwitchState extends ConsumerState<LockSwitch> {
  bool? on;
  @override
  void initState() { super.initState(); _on().then((v) { if (mounted) setState(() => on = v); }); }

  Future<void> turn() async {
    final want = on != true, owner = ref.read(ownerProvider);
    final ok = await act(context, ref, (_) async {
      if (!await owner.hasLock) throw ApiError('This phone has no screen lock. Set a PIN or fingerprint in the phone’s settings first.', 0);
      if (!await owner.check()) throw ApiError(want ? 'The lock was not turned on' : 'The lock is still on', 0);
      want ? await _kept.write(key: 'lock', value: 'on') : await _kept.delete(key: 'lock');
    }, done: want ? 'The app will ask who you are when it opens' : 'The app lock is off');
    if (ok && mounted) setState(() => on = want);
  }

  @override
  Widget build(BuildContext context) => on == null ? const SizedBox() : Padding(padding: const EdgeInsets.only(top: 30), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    const Text('App lock', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600)),
    const Hint('Ask for this phone’s fingerprint, face or PIN before showing your khata. Useful when others also use the phone.', gap: 10),
    OutlinedButton(onPressed: turn, child: Text(on! ? 'Turn off the app lock' : 'Turn on the app lock')),
  ]));
}
