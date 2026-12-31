// Sizes and colours, coupons, scanning, reading a bill, importing, reminding many, searching, approvals and help.
// The camera, the web view and the file chooser only exist on a phone, so a stand-in gives what they would give. The words are what the
// website's reader really found in bill.jpg.
//   flutter test test/live/extras_live_test.dart --dart-define=API_URL=http://127.0.0.1:4000/api/khata --dart-define=LOGIN=<owner's number> --name <part>
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:khata/screens/read.dart';
import 'package:khata/screens/scan.dart';
import 'package:khata/ui.dart';
import 'package:material_ui/material_ui.dart';

import 'phone.dart';

const login = String.fromEnvironment('LOGIN');
final tag = '${DateTime.now().millisecondsSinceEpoch % 1000000}';
late void Function(String) camera;
var file = (name: '', bytes: utf8.encode(''));

class _Reader extends StatefulWidget {
  const _Reader(this.paper, this.done);
  final Paper? paper;
  final ValueChanged<Words> done;
  @override
  State<_Reader> createState() => _ReaderState();
}

class _ReaderState extends State<_Reader> {
  @override
  void didUpdateWidget(_Reader old) {
    super.didUpdateWidget(old);
    if (widget.paper == null || identical(widget.paper, old.paper)) return;
    final words = jsonDecode(File('test/live/bill-words.json').readAsStringSync().replaceFirst('LT/26-27/0418', 'LT/$tag')) as List;
    Future.delayed(const Duration(milliseconds: 900), () => widget.done((cells: words, small: null)));
  }
  @override
  Widget build(BuildContext context) => const SizedBox(height: 1);
}

final stand = [
  cameraProvider.overrideWithValue((seen) { camera = seen; return const ColoredBox(color: Color(0xFF3A4454)); }),
  readerProvider.overrideWithValue(({required paper, required done, required failed}) => _Reader(paper, done)),
  photoProvider.overrideWithValue((_, _, _) async => File('test/live/bill.jpg').readAsBytesSync()),
  fileProvider.overrideWithValue((_) async => file),
];

void main() {
  if (login.isEmpty) return;
  Finder box(String hint) => find.byWidgetPredicate((w) => w is TextField && w.decoration?.hintText == hint);

  Phone.run('goods', 'x', instead: stand, (p) async {
    final t = p.t;
    await p.login(login);
    await p.tab('Items');
    await t.tap(find.byTooltip('More').last);
    await p.press('Add sizes or colours');
    await p.type('Name', 'Cotton shirt $tag');
    await t.enterText(box('S, M, L, XL').last, 'M, L');
    await t.enterText(box('Red, Blue').last, 'White, Blue');
    await p.type('Sale price', '499');
    await p.type('Purchase price', '310');
    await p.shot('set-form');
    await p.tap(find.text('M, White'));
    await p.shot('set-kinds');
    await p.reach(find.text('Add 3 items'));
    await p.press('Add 3 items');
    await p.until(find.text('Cotton shirt $tag'));
    await p.shot('items-folded');
    await p.press('Cotton shirt $tag');
    await p.until(find.textContaining('L, Blue'));
    await p.shot('set');
    await p.back();

    // One scan finds an item; a number nobody has starts a new one.
    await t.tap(find.byTooltip('Scan a barcode'));
    await p.until(find.text('Or type the number'));
    camera('2000000000022');
    await p.until(find.text('Baby soap'));
    await p.shot('scanned-item');
    await p.back();
    await t.tap(find.byTooltip('Scan a barcode'));
    await p.until(find.text('Or type the number'));
    camera('89012$tag');
    await p.until(find.text('New item with this barcode'));
    expect(find.text('89012$tag'), findsOneWidget);
    await p.shot('scanned-new');
    await t.tap(find.byTooltip('Close'));
    await p.settle(500);

    // A coupon, then a bill made by scanning, with that coupon.
    await p.tab('More');
    await p.reach(find.widgetWithText(ListTile, 'Coupons'));
    await p.more('Coupons');
    await p.press('Add coupon');
    await p.type('Code', 'TEN$tag');
    await p.type('Takes off', '10');
    await p.shot('coupon-form');
    await p.press('Save coupon');
    await p.closed();
    await p.until(find.text('TEN$tag'));
    await p.shot('coupons');
    await p.back();
    await p.tab('Bills');
    await t.tap(find.byType(FloatingActionButton).last);
    await p.press('Scan items');
    camera('2000000000022');
    await p.until(find.text('Baby soap, 1 pcs'));
    for (var i = 0; i < 5; i++) { camera('2000000000022'); await p.settle(150); } // held still
    await p.settle(1100);
    camera('2000000000022');
    await p.until(find.text('Baby soap, 2 pcs'));
    camera('999');
    await p.until(find.text('No item has the barcode 999'));
    await p.shot('scanning');
    await p.press('Done');
    await p.reach(find.widgetWithText(TextFormField, 'Coupon'));
    await p.type('Coupon', 'ten$tag');
    await p.shot('coupon-typed');
    await p.press('Apply');
    await p.until(find.textContaining('takes off ₹13'));
    await p.reach(find.text('Save bill'));
    await t.ensureVisible(find.text('Save bill'));
    await p.shot('coupon-on');
    await p.press('Save bill');
    await p.until(find.textContaining('Coupon TEN$tag'));
    expect(find.text('₹117'), findsWidgets); // 2 x 65 less 10%
    await p.shot('bill-coupon');
    await t.tap(find.byType(PopupMenuButton<VoidCallback>).last);
    await p.press('Change');
    await p.until(find.textContaining('takes off ₹13')); // the coupon is not taken twice
    await p.shot('bill-change');
  });

  Phone.run('paper', 'y', instead: stand, (p) async {
    final t = p.t;
    await p.settle(2600); // the same number cannot ask for two codes at once
    await p.login(login);
    await t.tap(find.byTooltip('Search everything'));
    await p.until(find.text('Go to'));
    await p.shot('search');
    await t.enterText(find.byType(TextField).last, 'soap');
    await p.until(find.text('Baby soap'));
    await p.shot('search-found');
    await t.enterText(find.byType(TextField).last, 'photo');
    await p.press('Read a supplier’s bill from a photo');
    await p.until(find.text('Take a photo'));
    await p.shot('read-start');
    await p.press('Take a photo');
    await p.settle(200);
    await p.shot('reading');
    await p.until(find.text('Check every line against the paper before you save'));
    await p.shot('read-top');
    await p.reach(find.text('LT/$tag'));
    if (find.textContaining('as a new supplier').evaluate().isNotEmpty) {
      await p.tap(find.textContaining('as a new supplier'));
      await p.until(find.text('Add supplier'));
      await p.shot('read-supplier');
      await p.press('Add supplier');
      await p.closed();
    }
    await t.drag(find.byType(ListView).last, const Offset(0, 3000));
    await p.settle(300);
    if (find.text('Add to my items').evaluate().isNotEmpty) {
      await p.press('Add to my items');
      await p.until(find.textContaining('Added to your items'));
    }
    await p.reach(find.textContaining('Surf Excel'));
    await p.shot('read-lines');
    await p.tap(find.textContaining('Surf Excel'));
    await p.until(find.text('Quantity'));
    await p.shot('read-line');
    await t.tap(find.byTooltip('Close'));
    await p.settle(500);
    await p.reach(find.text('Save bill'));
    await t.ensureVisible(find.text('Save bill'));
    await p.settle(400);
    await p.shot('read-end');
    await p.press('Save bill');
    await p.until(find.text('LAKSHMI TRADERS'));
    expect(find.text('₹10,354'), findsWidgets);
    await p.reach(find.text('The bill on paper'));
    await t.ensureVisible(find.text('The bill on paper'));
    await p.settle(900);
    await p.shot('bill-paper');
  });

  Phone.run('people', 'z', instead: stand, (p) async {
    final t = p.t;
    await p.settle(5200);
    await p.login(login);
    await p.tab('Khata');
    Future<void> import() async { await t.tap(find.byTooltip('More').last); await p.press('Import from a file'); await p.until(find.text('Choose a file')); }
    await import();
    await p.shot('import');
    file = (name: 'list.csv', bytes: utf8.encode('Name,Mobile,Balance\n"Meena, $tag",9${tag.padLeft(9, '1')},1250.50\nRavi $tag,,-800\nWrong,12345,10\n'));
    await p.press('Choose a file');
    await p.until(find.text('Import 2 customers'));
    await p.shot('import-list');
    await p.press('Import 2 customers');
    await p.until(find.textContaining('2 customers were added'));
    await p.press('Done');
    await p.until(find.text('Meena, $tag'));
    await import();
    file = (name: 'contacts.vcf', bytes: utf8.encode('BEGIN:VCARD\nFN:Asha $tag\nTEL;CELL:+91 8${tag.padLeft(9, '2')}\nEND:VCARD\nBEGIN:VCARD\nFN:Meena again\nTEL:9${tag.padLeft(9, '1')}\nEND:VCARD\n'));
    await p.press('Choose a file');
    await p.until(find.text('Tick who to add'));
    await p.press('All 2');
    await p.shot('import-contacts');
    await p.press('Import 2 customers');
    await p.until(find.textContaining('1 customer was added'));
    await p.shot('import-done');
    await p.press('Done');
    await t.tap(find.byTooltip('More').last);
    await p.press('Remind many');
    await p.until(find.textContaining('Start with'));
    await p.shot('remind-many');
    await p.back();

    await p.tab('More');
    await p.shot('more');
    await p.reach(find.widgetWithText(ListTile, 'Help'));
    await p.more('Help');
    await p.press('Ask Askus');
    await p.type('In a few words', 'How do I print $tag');
    await t.enterText(find.byType(TextFormField).last, 'My printer is not in the list.');
    await p.shot('ask');
    await p.press('Send');
    await p.until(find.text('Your question'));
    await p.shot('ticket');
  });

  // The owner of the other demo shop, and Kavin who works there.
  Phone.run('approvals', 'w', instead: stand, (p) async {
    final t = p.t;
    await p.login('9999900021', home: 'Bills');
    await p.tab('Bills');
    await t.tap(find.byType(FloatingActionButton).last);
    await p.press('Add item');
    await p.type('Item', 'Sandal $tag');
    await p.type('Price', '200');
    await p.type('Discount', '100');
    await p.press('Add to bill');
    await p.closed();
    await p.type('Name on bill', 'Walk in $tag');
    await p.reach(find.text('Save bill'));
    await p.press('Save bill');
    await p.until(find.text('Why is it needed?'));
    await p.type('Why is it needed?', 'Last piece $tag');
    await p.shot('ask-approval');
    await p.press('Ask for approval');
    await p.until(find.text('Approvals'));
    await p.until(find.textContaining('Last piece $tag'));
    await p.shot('asked');
    await p.back();
    await p.tab('More');
    await p.more('My account');
    await t.tap(find.text('Log out').first);
    await p.login('9999900001');
    await p.shot('owner-home');
    await p.tap(find.textContaining('to approve'));
    await p.until(find.textContaining('Last piece $tag'));
    await p.shot('to-approve');
    await p.tap(find.text('Approve').first);
    await p.until(find.text('Message'));
    await t.tap(find.descendant(of: find.byType(BottomSheet), matching: find.text('Approve')).last);
    await p.closed();
    await p.shot('approved');
    await p.press('Set limits');
    await p.until(find.text('Save limits'));
    await p.shot('limits');
  });
}
