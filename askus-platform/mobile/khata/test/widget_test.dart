import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:khata/contacts.dart';
import 'package:khata/format.dart';
import 'package:khata/lock.dart';
import 'package:khata/screens/read.dart';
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
