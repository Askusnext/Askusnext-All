import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:khata/contacts.dart';
import 'package:khata/format.dart';
import 'package:khata/lock.dart';
import 'package:khata/printer.dart';
import 'package:khata/screens/counter.dart' show notesFor;
import 'package:khata/screens/monthly.dart' show nextMonth;
import 'package:khata/screens/read.dart';
import 'package:khata/words.dart' as words;
import 'package:material_ui/material_ui.dart';

class _Someone implements Owner {
  bool itsMe = false;
  int asked = 0;
  @override
  Future<bool> get hasLock async => true;
  @override
  Future<bool> check() async { asked++; return itsMe; }
}

void main() {
  testWidgets('the app lock hides every screen until the owner unlocks it', (t) async {
    FlutterSecureStorage.setMockInitialValues({'lock': 'on'});
    final who = _Someone(), nav = GlobalKey<NavigatorState>();
    Future<void> goAway() async {
      for (final s in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused, AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) { t.binding.handleAppLifecycleStateChanged(s); }
      await t.pumpAndSettle();
    }
    Widget app(Duration away) => ProviderScope(overrides: [ownerProvider.overrideWithValue(who)], child: MaterialApp(navigatorKey: nav, builder: (_, child) => AppLock(away: away, child: child!), home: const Text('balance 500')));
    await t.pumpWidget(app(const Duration(minutes: 1)));
    expect(find.text('balance 500'), findsNothing); // not even for a moment while the setting is read
    await t.pumpAndSettle();
    expect(find.text('Your khata is locked'), findsOneWidget);
    expect(find.text('balance 500'), findsNothing);
    expect(who.asked, 1);
    who.itsMe = true;
    await t.tap(find.text('Unlock'));
    await t.pumpAndSettle();
    expect(find.text('balance 500'), findsOneWidget);
    // A quick look at another app does not ask again.
    nav.currentState!.push(MaterialPageRoute<void>(builder: (_) => const Text('a customer')));
    await t.pumpAndSettle();
    await goAway();
    expect(find.text('a customer'), findsOneWidget);
    // After a longer time it does, and the open screen is still there afterwards.
    await t.pumpWidget(app(Duration.zero));
    who.itsMe = false;
    await goAway();
    expect(find.text('Your khata is locked'), findsOneWidget);
    expect(find.text('a customer'), findsNothing);
    who.itsMe = true;
    await t.tap(find.text('Unlock'));
    await t.pumpAndSettle();
    expect(find.text('a customer'), findsOneWidget);
  });
  test('the words follow the same rules as the website', () {
    words.learn({'Items': 'वस्तुएँ', '{0} items': '{0} वस्तुएँ', 'Scan items': 'वस्तुएँ स्कैन करें', 'Sale {0}': 'बिक्री {0}', '{0} left': '{0} बाकी', 'cash': 'नकद', '{0} counted, {1} different': '{0} गिने, {1} अलग'});
    addTearDown(() => words.learn(const {}));
    expect(words.tr('Items'), 'वस्तुएँ');
    expect(words.tr('12 items'), '12 वस्तुएँ');
    expect(words.tr('Scan items'), 'वस्तुएँ स्कैन करें');
    expect(words.tr('Your items'), 'Your items'); // words are never taken for a number
    expect(words.tr('₹1,250 left'), '₹1,250 बाकी');
    expect(words.tr('Sale INV-4, 4 Jan 2027'), 'बिक्री INV-4, 4 Jan 2027');
    expect(words.tr('4 Jan 2027, cash, Ravi'), '4 Jan 2027, नकद, Ravi');
    expect(words.tr('10 counted, 2 different'), '10 गिने, 2 अलग');
    expect(words.tr('Something nobody translated'), 'Something nobody translated');
  });
  test('every language has every word, and keeps its numbers', () {
    Map<String, String> read(String l) => (jsonDecode(File('assets/lang/$l.json').readAsStringSync()) as Map).cast();
    final keys = read('hi').keys.toSet();
    for (final l in words.langs.keys.skip(1)) {
      final all = read(l);
      expect(all.keys.toSet(), keys, reason: l);
      for (final e in all.entries) { for (final n in ['{0}', '{1}']) { expect(e.value.contains(n), e.key.contains(n), reason: '$l: ${e.key}'); } }
    }
  });
  test('a receipt becomes one bit for each dot', () {
    // 24 dots wide and 200 tall; only the 16 in the middle fit. Black: the whole first row, and one dot at the left edge of what fits in row 130.
    final px = Uint8List(24 * 200 * 4)..fillRange(0, 24 * 200 * 4, 255);
    void black(int x, int y) { final i = (y * 24 + x) * 4; px..[i] = 0..[i + 1] = 0..[i + 2] = 0; }
    for (var x = 0; x < 24; x++) { black(x, 0); }
    black(4, 130);
    px.setRange(199 * 24 * 4, 200 * 24 * 4, List.filled(96, 0)); // see-through is paper, not ink
    final out = rasterOf((pixels: px, width: 24, height: 200), 16);
    expect(out.sublist(0, 2), [0x1b, 0x40]);
    expect(out.sublist(2, 10), [0x1d, 0x76, 0x30, 0, 2, 0, 128, 0]);
    expect(out.sublist(10, 14), [255, 255, 0, 0]);
    final second = 10 + 2 * 128;
    expect(out.sublist(second, second + 8), [0x1d, 0x76, 0x30, 0, 2, 0, 3, 0]); // stops at the last black row
    expect(out.sublist(second + 8, second + 14), [0, 0, 0, 0, 0x80, 0]);
    expect(out.sublist(second + 14), [0x1b, 0x64, 4]);
  });
  test('notes and months', () {
    expect(notesFor(12000), [15000, 20000, 50000]);
    expect(notesFor(50000), [60000]); // three notes of 200
    expect([nextMonth('2027-01-31'), nextMonth('2026-12-15'), nextMonth('2028-01-30')], ['2027-02-28', '2027-01-15', '2028-02-29']);
  });
  test('amounts become whole paise without rounding errors', () {
    expect(toPaise('1,250.5'), 125050);
    expect(toPaise('200+45.55-10'), 23555);
    expect(toPaise('0.29'), 29);
    for (final bad in ['', 'abc', '1.234', '5-10', '1+', '--2']) {
      expect(toPaise(bad), isNull, reason: bad);
    }
  });
  test('rupees use Indian grouping', () {
    expect(rupees(12345600), '₹1,23,456');
    expect(rupees(-9550), '-₹95.50');
  });
  test('quantities', () {
    expect(toMilli('1.25'), 1250);
    expect(toMilli('x'), isNull);
    expect(qty(1250), '1.25');
    expect(qty(-10000), '-10');
    expect(editPaise(100000), '1000');
    expect(editMilli(10000), '10');
  });
  test('GST matches the server sums', () {
    expect(taxLine(qtyMilli: 2000, price: 10000, discount: 0, inclusive: false, gstBps: 1800, interstate: false), (taxable: 20000, tax: 3600, total: 23600));
    expect(taxLine(qtyMilli: 1000, price: 11800, discount: 0, inclusive: true, gstBps: 1800, interstate: true), (taxable: 10000, tax: 1800, total: 11800));
  });
  test('only the reader of our own website opens inside the app', () {
    final page = readerPage('https://askus.example/khata');
    expect('$page', 'https://askus.example/khata/reader');
    expect(isReader(page, page), isTrue);
    for (final other in ['https://askus.example/reader', 'https://askus.example/khata/readers', 'https://askus.example/khata/reader/../app', 'http://askus.example/khata/reader', 'https://other.example/khata/reader']) {
      expect(isReader(page, Uri.parse(other)), isFalse, reason: other);
    }
  });
  test('days', () => expect(shiftDay('2026-12-31', 1), '2027-01-01'));
  test('a coupon comes off like it does on the server', () {
    expect(couponOff(percentBps: 1000, amount: null, most: 10000, total: 295000), 10000);
    expect(couponOff(percentBps: 1000, amount: null, most: null, total: 29500), 2950);
    expect(couponOff(percentBps: null, amount: 5000, most: null, total: 3000), 3000);
    // Shared over the lines so that what is paid falls by the whole coupon.
    final lines = [(net: 10000, total: 11800, inclusive: false, gstBps: 1800), (net: 5000, total: 5000, inclusive: true, gstBps: 500)];
    final shares = couponShares(lines, 1680);
    var paid = 0;
    for (final (i, l) in lines.indexed) { paid += taxLine(qtyMilli: 1000, price: l.net, discount: shares[i], gstBps: l.gstBps, inclusive: l.inclusive, interstate: false).total; }
    expect((16800 - paid - 1680).abs() <= 2, isTrue, reason: '$paid');
  });
  test('a list of names from a file', () {
    final r = readCsv('\uFEFFName,Mobile,Balance\r\n"Meena, Anna Nagar",98765 43210,1250\nRavi Traders,+91 9811122233,-800.50\n,9811122234,5\nKumar,12345,\nSelvi,,abc\n\nMani\n');
    expect([for (final c in r) (c.name, c.opening, c.problem)], [('Meena, Anna Nagar', 125000, null), ('Ravi Traders', -80050, null), ('', 500, 'No name'), ('Kumar', 0, 'Wrong mobile number'), ('Selvi', 0, 'Wrong balance'), ('Mani', 0, null)]);
    expect(readCsv(''), isEmpty);
  });
  test('contacts exported from a phone', () {
    final r = readVcf([
      'BEGIN:VCARD', 'VERSION:2.1', 'N:;Lakshmi;;;', 'FN:Lakshmi', 'TEL;CELL:+91-98765-43210', 'TEL;HOME:044 2345678', 'END:VCARD',
      'BEGIN:VCARD', 'VERSION:2.1', 'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=E0=AE=AE=E0=', '=AF=80=E0=AE=A9=E0=AE=BE', 'TEL;CELL:9811122233', 'END:VCARD',
      'BEGIN:VCARD', 'VERSION:3.0', r'N:Traders;Ravi\, Sons;;;', 'item1.TEL;TYPE=CELL:098111 22244', 'END:VCARD',
      'BEGIN:VCARD', 'FN:Office', 'TEL:04422334455', 'END:VCARD',
      'BEGIN:VCARD', 'FN:Lakshmi again', 'TEL:9876543210', 'END:VCARD',
      'BEGIN:VCARD', 'FN:A very long na', ' me', 'TEL:9811122255', 'END:VCARD',
    ].join('\r\n'));
    expect([for (final c in r) (c.name, c.mobile)], [('Lakshmi', '+919876543210'), ('மீனா', '9811122233'), ('Ravi, Sons Traders', '09811122244'), ('A very long name', '9811122255')]);
  });
}
