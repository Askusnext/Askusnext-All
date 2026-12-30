import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'lock.dart';
import 'push.dart';
import 'screens/login.dart';
import 'screens/shell.dart';
import 'ui.dart';

void main() {
  // A release that talks to the server without encryption would show every khata to anyone on the same Wi-Fi.
  if (kReleaseMode && !apiUrl.startsWith('https://')) throw StateError('Build the release with --dart-define=API_URL=https://...');
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const ProviderScope(child: KhataApp()));
}

class KhataApp extends ConsumerStatefulWidget {
  const KhataApp({super.key});
  @override
  ConsumerState<KhataApp> createState() => _KhataAppState();
}

class _KhataAppState extends ConsumerState<KhataApp> {
  final nav = GlobalKey<NavigatorState>();
  late final api = ref.read(apiProvider);
  @override
  void initState() {
    super.initState();
    api.signedIn.addListener(changed);
    api.restore();
    startPush(api, arrived: () { if (mounted) ref.invalidate(getProvider); });
  }

  void changed() {
    // Signed out, here or by the server: drop every open screen and everything that was loaded.
    if (api.signedIn.value == false) {
      nav.currentState?.popUntil((r) => r.isFirst);
      ref.read(shopProvider.notifier).set(null);
      ref.invalidate(getProvider);
      tapped.value = null;
      endPush();
    }
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    api.signedIn.removeListener(changed);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Askus Khata',
    navigatorKey: nav,
    builder: (_, child) => AppLock(child: child!), // around every screen, sheet and question
    debugShowCheckedModeBanner: false,
    theme: appTheme(),
    home: switch (api.signedIn.value) {
      null => const Scaffold(backgroundColor: petrolDeep, body: Center(child: CircularProgressIndicator(color: Colors.white))),
      false => const LoginScreen(),
      true => const ShopGate(),
    },
  );
}
