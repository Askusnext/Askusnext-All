// The counter, printing, telling the customer, counting stock, monthly bills, bringing things in, deleted entries, the business card,
// the accountant's files and the languages. Printing, WhatsApp and the file chooser only exist on a phone, so a stand-in takes their place.
//   flutter test test/live/shop_live_test.dart --dart-define=API_URL=http://127.0.0.1:4000/api/khata --dart-define=LOGIN=<owner's number> --name <part>
// The shop needs items called "Atta 5 kg" and "Sugar", a GSTIN and a UPI ID.
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:khata/printer.dart';
import 'package:khata/screens/scan.dart';
import 'package:khata/ui.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import 'phone.dart';

const login = String.fromEnvironment('LOGIN');
final tag = '${DateTime.now().millisecondsSinceEpoch % 1000000}';
late void Function(String) camera;
var file = (name: '', bytes: utf8.encode(''));

class _Pretend implements Printer {
  final sent = <(String, Uint8List)>[];
  final windows = <String>[];
  final pages = <double>[];
  @override
  bool get bluetooth => true;
  @override
  Future<Map<String, String>> paired() async => {'11:22': 'MTP-II', '33:44': 'Car stereo'};
  @override
  Future<void> send(String address, Uint8List data) async => sent.add((address, data));
  @override
  Future<Dots> draw(Uint8List pdf, double dpi) async {
    expectSync(latin1.decode(pdf.sublist(0, 5)), '%PDF-');
    pages.add(dpi);
    // A dark band across a page as wide as the roll.
    final px = Uint8List(464 * 280 * 4)..fillRange(0, 464 * 280 * 4, 255)..fillRange(464 * 40 * 4, 464 * 60 * 4, 60);
    for (var i = 464 * 40 * 4 + 3; i < 464 * 60 * 4; i += 4) { px[i] = 255; }
    return (pixels: px, width: 464, height: 280);
  }
  @override
  Future<void> window(Uint8List pdf, String name) async => windows.add(latin1.decode(pdf.sublist(0, 5)));
}

final printer = _Pretend();
final stand = [
  cameraProvider.overrideWithValue((seen) { camera = seen; return const ColoredBox(color: Color(0xFF3A4454)); }),
  fileProvider.overrideWithValue((_) async => file),
  printerProvider.overrideWithValue(printer),
];

void main() {
  if (login.isEmpty) return;
  Finder box(String hint) => find.byWidgetPredicate((w) => w is TextField && w.decoration?.hintText == hint);
  Finder key(String k) => find.byKey(Key(k));

  Phone.run('counter', 'c', instead: stand, (p) async {
    final t = p.t;
    String? copied;
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (c) async { if (c.method == 'Clipboard.setData') copied = (c.arguments as Map)['text'] as String; return null; });
    await p.login(login);
    await p.tab('Bills');
    await p.press('Counter');
    await p.until(find.text('Atta 5 kg'));
    await p.shot('counter');
    await p.press('Sugar');
    await p.press('Sugar');
    // Without a first match nothing is added; with one, Enter takes it.
    await t.enterText(key('counter'), 'nothing like this');
    await t.testTextInput.receiveAction(TextInputAction.done);
    await p.until(find.text('Nothing found for nothing like this'));
    await p.settle(4800); // the message goes away by itself
    await t.enterText(key('counter'), 'atta');
    await t.testTextInput.receiveAction(TextInputAction.done);
    await p.until(find.text('2 items'));
    await p.press('Add an amount without an item');
    await p.type('Amount', '12+8');
    await p.type('What is it?', 'Carry bag');
    await p.press('Add to bill');
    await p.until(find.text('3 items'));
    await p.press('3 items');
    await p.until(find.text('This bill'));
    await p.shot('cart');
    // Two sugar at 44, one atta at 260 and a bag at 20. The first quantity is set to 1.5 by hand, and 6 comes off.
    await t.enterText(key('qty').first, '1.5');
    await p.settle();
    await p.until(find.text('₹66'));
    await t.enterText(key('less'), '6');
    await p.settle();
    await p.until(find.text('₹340'));
    await p.tap(find.byTooltip('One more').last);
    await p.until(find.text('₹360'));
    await p.shot('cart-changed');
    // On hold, another customer, and back again.
    await p.press('Hold');
    await p.until(find.text('On hold'));
    expect(find.text('3 items'), findsNothing);
    await p.shot('held');
    await p.tap(find.byType(ActionChip));
    await p.press('3 items');
    await p.press('Cash');
    await p.until(find.text('Take cash'));
    await t.enterText(find.widgetWithText(TextFormField, 'Cash given').last, '300');
    await p.until(find.text('Enter at least ₹360'));
    await p.press('₹500');
    await p.until(find.text('₹140'));
    await p.shot('cash');
    await p.press('Cash received');
    await p.until(find.text('Next customer'));
    expect(find.text('₹140'), findsOneWidget);
    await p.shot('saved');
    await p.press('Print');
    await p.shot('print');
    await p.press('Print on a Bluetooth printer');
    await p.press('MTP-II');
    await p.until(find.text('Next customer'));
    expect(printer.sent.single.$1, '11:22');
    expect(printer.sent.single.$2.sublist(0, 10), [0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 48, 0, 60, 0]); // 384 dots, as far as the last dark row
    // The second time it goes straight to the same printer.
    await p.press('Print');
    await p.until(find.text('MTP-II'));
    await p.press('Print on a Bluetooth printer');
    await p.until(find.text('Next customer'));
    expect(printer.sent.length, 2);
    await p.press('Print');
    await p.press('Open the full bill to print');
    await p.until(find.text('Next customer'));
    expect(printer.windows, ['%PDF-']);
    await p.press('Send');
    await p.until(find.text('Tell the customer?')); // nobody was named on this bill
    await p.shot('tell');
    await p.press('Copy');
    await p.settle();
    expect(copied, contains('360'));
    expect(find.text('WhatsApp'), findsNothing);
    // A customer who pays later must be chosen first. Then the bill opens.
    await p.press('Sugar');
    await p.press('1 item');
    await p.press('Write in their khata');
    await p.until(find.text('Choose customer'));
    await p.tap(find.byType(ListTile).first);
    await p.until(find.text('Save bill'));
    await p.shot('later');
    await p.press('Save bill');
    await p.press('Open bill');
    await p.until(find.text('Record payment'));
    await p.shot('bill');
    await p.back();
    // The camera adds to the same bill.
    await p.tap(find.byTooltip('Scan items'));
    camera('8902222222228');
    await p.until(find.text('Atta 5 kg'));
    camera('0000');
    await p.until(find.text('No item has the barcode 0000'));
    await p.press('Done');
    await p.press('1 item');
    await p.tap(find.text('UPI'));
    await p.until(find.textContaining('This app is not told'));
    await p.shot('upi');
  });

  Phone.run('stock', 's', instead: stand, (p) async {
    final t = p.t;
    await p.login(login);
    // Items from a file, with one row that is wrong.
    file = (name: 'items.csv', bytes: utf8.encode('Item,Rate,Qty,HSN\nBiscuit $tag,10,40,1905\nTea $tag,120.50,12,0902\nBad $tag,abc,1,\n'));
    await p.tab('Items');
    await t.tap(find.byTooltip('More').last);
    await p.press('Bring items from a file');
    await p.shot('bring');
    await p.press('Choose a file');
    await p.until(find.text('1. Which column is what?'));
    await p.shot('columns');
    await p.reach(find.text('Add 2 items'));
    await p.shot('ready');
    await p.press('Add 2 items');
    await p.until(find.text('2 items added'));
    expect(find.text('Rows left out: 1'), findsOneWidget);
    await p.press('Done');
    // Count one of them.
    await t.tap(find.byTooltip('More').last);
    await p.press('Count stock');
    await p.press('Start counting');
    await p.until(find.text('Counting stock'));
    await t.enterText(box('Name, barcode or shelf'), 'Biscuit $tag');
    await p.until(find.text('In the books: 40 pcs'));
    await p.press('Count');
    await t.enterText(key('counted'), '38');
    await p.until(find.text('2 missing'));
    await p.shot('count');
    await p.press('Save count');
    await p.closed();
    await p.until(find.text('−2'));
    await p.shot('counted');
    await p.press('Finish');
    await p.until(find.textContaining('The stock of 1 item is corrected'));
    await p.press('Finish and correct');
    await p.closed();
    await p.until(find.text('Stock count'));
    await p.shot('finished');
    await p.back();
    await p.until(find.text('missing'));
    await p.shot('counts');
    await p.back();
    await t.enterText(box('Search name, barcode or HSN').last, 'Biscuit $tag');
    await p.until(find.textContaining('38 pcs'));
  });

  Phone.run('bills', 'b', instead: stand, (p) async {
    final t = p.t;
    await p.login(login);
    // Old bills from a file.
    file = (name: 'sales.csv', bytes: utf8.encode('Invoice No,Date,Party Name,Total,Paid\nOLD-$tag,05/03/2025,Meena Test,1250,250\n'));
    await p.tab('Bills');
    final chips = find.descendant(of: find.byType(SingleChildScrollView), matching: find.text('Old bills'));
    await p.tap(chips);
    await p.settle();
    await p.reach(find.text('Bring old bills from a file'));
    await p.press('Bring old bills from a file');
    await p.press('Choose a file');
    await p.reach(find.text('Add 1 old bill'));
    await p.shot('old-ready');
    await p.press('Add 1 old bill');
    await p.until(find.text('1 old bill added'));
    await p.press('Done');
    await t.enterText(box('Bill number or name').last, 'OLD-$tag');
    await p.until(find.text('₹1,000 left'));
    await p.shot('old');
    await p.tap(find.text('Meena Test'));
    await p.until(find.text('Left to pay'));
    await p.shot('old-open');
    await p.tap(find.byTooltip('Close'));
    await p.tap(find.text('Take out'));
    await p.until(find.text('Take out these old bills?'));
    await t.tap(find.widgetWithText(FilledButton, 'Take out'));
    await p.until(find.text('Old bills taken out'));
    // A bill that repeats every month.
    await t.drag(find.byType(SingleChildScrollView).first, const Offset(600, 0));
    await p.press('Sales');
    await p.settle(1200);
    await p.press('Not paid');
    await p.settle(1500);
    await p.tap(find.byType(ListTile).first);
    await p.until(find.text('Send message'));
    await p.shot('bill');
    await t.tap(find.byTooltip('More').last);
    await p.press('Repeat every month');
    await p.until(find.text('Days to pay'));
    await p.shot('repeat');
    await t.enterText(find.widgetWithText(TextField, 'Days to pay').last, '99');
    await p.until(find.text('Enter 0 to 90 days'));
    await t.enterText(find.widgetWithText(TextField, 'Days to pay').last, '10');
    await p.settle();
    await t.tap(find.widgetWithText(FilledButton, 'Repeat every month'));
    await p.closed();
    await p.back();
    await p.press('Monthly');
    await p.until(find.textContaining('Next on'));
    await p.shot('monthly');
    final many = find.byTooltip('More').evaluate().length;
    await t.tap(find.byTooltip('More').last);
    await p.press('Skip this month');
    await p.until(find.text('This month was skipped'));
    await t.tap(find.byTooltip('More').last);
    await p.press('Stop');
    await p.until(find.text('Stop this monthly bill?'));
    await t.tap(find.widgetWithText(FilledButton, 'Stop'));
    await p.until(find.text('Stopped'));
    await p.settle(1200);
    expect(find.byTooltip('More').evaluate().length, many - 1);
  });

  Phone.run('entries', 'e', instead: stand, (p) async {
    final t = p.t;
    await p.login(login);
    await p.tab('Khata');
    await p.until(find.byType(ListTile));
    await p.tap(find.byType(ListTile).first);
    await p.press('You gave ₹');
    await p.type('Amount', '77');
    await p.type('Details', 'Test $tag');
    await p.press('Save entry');
    await p.closed();
    await p.until(find.text('WhatsApp')); // this shop offers it after each entry
    await p.shot('offer');
    await p.tap(find.byTooltip('Close'));
    await p.press('Test $tag');
    await p.until(find.text('Send message'));
    await p.shot('entry');
    await p.press('Delete');
    await t.tap(find.widgetWithText(FilledButton, 'Delete entry'));
    await p.until(find.text('Entry deleted'));
    expect(find.text('Test $tag'), findsNothing);
    await p.back();
    await p.tab('More');
    await p.more('Deleted entries');
    await t.enterText(box('Name or details').last, 'Test $tag');
    await p.until(find.textContaining('Test $tag'));
    await p.shot('deleted');
    await p.press('Bring back');
    await p.until(find.text('Brought back'));
    await p.until(find.text('Nothing deleted matches'));
    await p.press('Cashbook');
    await p.settle(1200);
    await p.shot('deleted-cash');
    await p.back();
    await p.more('Business card');
    await p.until(find.text('Share picture'));
    expect(printer.pages.last, 305);
    await p.press('Full colour');
    await p.settle(1500);
    await p.shot('card');
    await p.type('What they do', 'Owner $tag');
    await p.press('Save card');
    await p.until(find.text('Card saved'));
    await p.back();
    await p.more('Reports');
    await p.reach(find.text('GST return file (GSTR-1)'));
    await p.press('GST return file (GSTR-1)');
    await p.settle(1500);
    await p.shot('gst');
    await p.tap(find.text('Month'));
    await p.shot('gst-months');
    await p.tap(find.byType(DropdownMenuItem<String>).first);
    await p.settle(1500);
    await p.until(find.text('Share Excel'));
    await p.shot('gst-month');
    await p.back();
    await p.reach(find.text('Files for Tally'));
    await p.press('Files for Tally');
    await p.until(find.text('1. Accounts'));
    await p.shot('tally');
  });

  Phone.run('languages', 'l', instead: stand, (p) async {
    final t = p.t;
    await p.login(login);
    for (final (name, home, khata, more) in const [('हिन्दी', 'होम', null, null), ('தமிழ்', null, null, null), ('ગુજરાતી', null, null, null), ('English', 'Home', 'Khata', 'More')]) {
      await t.tap(find.descendant(of: find.byType(NavigationBar), matching: find.byIcon(Icons.menu)));
      await p.settle(800);
      final mine = find.widgetWithIcon(ListTile, Icons.person_outline);
      await p.reach(mine);
      await p.tap(mine);
      await p.tap(find.byIcon(Icons.translate));
      await p.tap(find.text(name).last);
      await p.settle(1200);
      await p.shot('account');
      await p.back();
      final bar = find.byType(NavigationBar);
      for (final (i, icon) in const [Icons.home_outlined, Icons.vertical_split_outlined, Icons.receipt_long_outlined, Icons.inventory_2_outlined, Icons.menu].indexed) {
        await t.tap(find.descendant(of: bar, matching: find.byIcon(icon)));
        await p.settle(1100);
        await p.shot('$i');
      }
      if (home != null) expect(find.descendant(of: bar, matching: find.text(home)), findsOneWidget);
      if (khata != null) expect(find.text(khata), findsWidgets);
      if (more != null) expect(find.text(more), findsWidgets);
    }
    await expectLater(debugDefaultTargetPlatformOverride, isNull);
  });
}
