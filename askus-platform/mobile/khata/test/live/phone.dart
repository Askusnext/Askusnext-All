// What both live tests share: the app at a phone's size against the running server, and a picture of each screen.
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:khata/api.dart';
import 'package:khata/main.dart';
import 'package:khata/ui.dart' show fontFallback;
import 'package:material_ui/material_ui.dart';

class _Live extends LiveTestWidgetsFlutterBinding {
  @override
  bool get overrideHttpClient => false;
}

const shots = String.fromEnvironment('SHOTS');
/// A login made before the test, as the server gave it. Without it each test logs in with the test code, at most five in ten minutes.
const session = String.fromEnvironment('SESSION');

class Phone {
  Phone(this.t, this.name);
  final WidgetTester t;
  final String name;
  final frame = GlobalKey();
  int n = 0;

  static bool up = false;
  static void run(String what, String name, Future<void> Function(Phone) go, {List<Override> instead = const []}) {
    final live = Uri.parse(apiUrl).host == '127.0.0.1';
    if (live && !up) { up = true; _Live(); }
    testWidgets(what, skip: !live, timeout: const Timeout(Duration(minutes: 4)), (t) async {
      // ignore: invalid_use_of_visible_for_testing_member
      FlutterSecureStorage.setMockInitialValues({if (session.isNotEmpty) 'session': File(session).readAsStringSync()});
      for (final (family, files) in [for (final f in ['AnekLatin', ...fontFallback]) (f, ['${f}_400Regular', '${f}_600SemiBold', if (const ['AnekLatin', 'AnekDevanagari', 'AnekTamil'].contains(f)) '${f}_800ExtraBold'])]) {
        final l = FontLoader(family);
        for (final f in files) { l.addFont(rootBundle.load('assets/fonts/$f.ttf')); }
        await l.load();
      }
      await (FontLoader('MaterialIcons')..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'))).load();
      await t.binding.setSurfaceSize(const Size(390, 844)); // a common phone
      final phone = Phone(t, name);
      await t.pumpWidget(RepaintBoundary(key: phone.frame, child: ProviderScope(overrides: instead, child: const KhataApp())));
      await go(phone);
      await t.pumpWidget(const SizedBox());
      await phone.settle(300);
    });
  }

  Future<void> login(String mobile, {String home = 'Cash in hand'}) async {
    if (session.isNotEmpty && mobile == const String.fromEnvironment('LOGIN')) { await until(find.text(home)); return; }
    await until(find.byKey(const Key('mobile')));
    await shot('login');
    await t.enterText(find.byKey(const Key('mobile')), mobile);
    await t.tap(find.text('Send code'));
    await until(find.byKey(const Key('code')));
    await t.enterText(find.byKey(const Key('code')), '123456');
    await until(find.text(home));
    await shot('home');
  }

  Future<void> settle([int ms = 700]) async {
    final end = DateTime.now().add(Duration(milliseconds: ms));
    while (DateTime.now().isBefore(end)) { await t.pump(const Duration(milliseconds: 60)); }
  }

  Future<void> shot(String what) async {
    expect(t.takeException(), isNull, reason: what);
    if (shots.isEmpty) return;
    final image = await (frame.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage(pixelRatio: 1.5);
    final png = await image.toByteData(format: ui.ImageByteFormat.png);
    File('$shots/$name-${(n++).toString().padLeft(2, '0')}-$what.png').writeAsBytesSync(png!.buffer.asUint8List());
  }

  static bool _none(Finder f) => !f.tryEvaluate();
  Future<void> until(Finder f) async {
    for (var i = 0; i < 120 && _none(f); i++) { await t.pump(const Duration(milliseconds: 80)); }
    if (_none(f)) await shot('failed');
    expect(f, findsWidgets);
    await settle(350);
  }

  /// Waits for [f], brings it into view if needed, and taps it.
  Future<void> tap(Finder f) async {
    await until(f);
    await t.ensureVisible(f.last);
    await settle(150);
    await t.tap(f.last);
    await settle(450);
  }

  /// Scrolls a long page down until [f] is there. Only what is near the screen exists on such a page.
  Future<void> reach(Finder f) async {
    for (var i = 0; i < 40 && _none(f); i++) { final list = find.byType(ListView); if (!_none(list)) await t.drag(list.last, const Offset(0, -350)); await settle(150); }
    await until(f);
  }

  Future<void> press(String s) => tap(find.text(s));
  Future<void> type(String label, String s) async {
    final f = find.widgetWithText(TextFormField, label);
    await until(f);
    await t.enterText(f.last, s);
    await settle(200);
  }

  /// Waits until the open sheet has closed, which it does only when the server said yes.
  Future<void> closed() async {
    for (var i = 0; i < 120 && find.byType(BottomSheet).evaluate().isNotEmpty; i++) { await t.pump(const Duration(milliseconds: 80)); }
    if (find.byType(BottomSheet).evaluate().isNotEmpty) await shot('failed');
    expect(find.byType(BottomSheet), findsNothing);
    await settle(500);
  }

  /// Goes back once the page has finished sliding in, and waits until it has gone.
  Future<void> back() async {
    final b = find.byType(BackButton);
    await until(b);
    for (var i = 0; i < 60 && t.getCenter(b.last).dx > 40; i++) { await settle(60); }
    await t.tap(b.last);
    await settle(600);
  }

  Future<void> tab(String s) async { await t.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(s))); await settle(800); }
  /// Opens a line of the More tab and takes its picture.
  Future<void> more(String s) async {
    final f = find.widgetWithText(ListTile, s);
    if (_none(f)) { await t.drag(find.byType(ListView).last, const Offset(0, 3000)); await settle(400); await reach(f); }
    await tap(f);
    await settle(1000);
    await shot(s.toLowerCase().replaceAll(' ', '-'));
  }
}
