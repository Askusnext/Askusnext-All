// Drives the real app against a running local API with the demo shop, and saves a picture of each screen.
//   cd backend && npm run start:dev, node scripts/demo.mjs
//   flutter test test/live --dart-define=API_URL=http://127.0.0.1:4000/api/khata --dart-define=SHOTS=some/folder
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'phone.dart';

void main() => Phone.run('one entry goes from the app to the server and back', 'a', (p) async {
  final t = p.t;
  await p.login('9999900001');
  await p.tab('Khata');
  await p.until(find.text('Lakshmi'));
  await p.shot('khata');
  await p.press('Lakshmi');
  await p.until(find.text('You gave ₹'));
  await p.shot('ledger');

  // Write 12+0.50 from the app, see it in the ledger, then take it back.
  final note = 'App check ${DateTime.now().millisecondsSinceEpoch}';
  await p.press('You gave ₹');
  await p.type('Amount', '12+0.50');
  await p.type('Details', note);
  await p.shot('entry-form');
  await p.press('Save entry');
  await p.closed();
  await p.until(find.text(note));
  expect(find.text('₹12.50'), findsWidgets);
  await p.press(note);
  await p.until(find.text('Delete'));
  await p.shot('entry');
  await p.press('Delete');
  await p.press('Delete entry');
  await p.settle(2000);
  expect(find.text(note), findsNothing);

  // A draft saved from the app comes back with the same lines, and is then thrown away.
  await p.press('New bill');
  await p.press('Add item');
  await p.until(find.byType(ActionChip));
  await t.tap(find.byType(ActionChip).first);
  await p.settle(300);
  await p.type('Quantity', '3');
  await p.shot('bill-item');
  await p.press('Add to bill');
  await p.shot('new-bill');
  await p.press('Save as draft');
  await p.until(find.text('You gave ₹'));
  await p.back();
  await p.tab('Bills');
  await p.shot('bills');
  await p.press('Drafts');
  await p.until(find.byTooltip('Delete draft'));
  await p.shot('drafts');
  await t.tap(find.text('Lakshmi').last);
  await p.until(find.textContaining('3 '));
  await p.shot('draft-open');
  await p.back();
  await t.tap(find.byTooltip('Delete draft').first);
  await p.press('Delete');
  await p.until(find.text('No drafts'));
  await p.press('All');
  await p.until(find.textContaining('INV/'));
  await t.tap(find.textContaining('INV/').first);
  await p.until(find.text('Share PDF'));
  await p.shot('bill');
  await t.tap(find.byTooltip('More'));
  await p.until(find.text('Open PDF'));
  await p.shot('bill-menu');
  // Changing a bill keeps the version from before.
  final old = find.text('Earlier versions').evaluate().isEmpty;
  await p.press('Change');
  await p.type('Note on bill', old ? 'Checked from the app' : 'Checked again');
  await p.press('Save changes');
  await p.until(find.textContaining('changed on'));
  await p.until(find.text('Share PDF'));
  expect(find.text(old ? 'Checked from the app' : 'Checked again'), findsOneWidget);
  await t.tap(find.byTooltip('More'));
  await p.press('Earlier versions');
  await p.until(find.textContaining('changed by'));
  await p.shot('bill-versions');
  await t.tap(find.byTooltip('Close'));
  await p.settle(400);
  await p.back();

  await p.tab('Items');
  await p.shot('items');
  await t.tap(find.descendant(of: find.byType(Scaffold), matching: find.byType(ListTile)).first);
  await p.until(find.text('Stock in'));
  await p.shot('item');
  await p.press('Edit');
  await p.shot('item-form');
  await t.tap(find.byTooltip('Close'));
  await p.settle(400);
  await p.back();
  await p.tab('More');
  await p.shot('more');
  for (final name in ['Expenses', 'Staff', 'My UPI QR', 'Activity', 'My account']) {
    await p.more(name);
    if (name == 'Staff') {
      await t.tap(find.byType(ListTile).first);
      await p.settle(1000);
      await p.shot('employee');
      await p.back();
    }
    await p.back();
  }
  await p.more('Reports');
  await t.scrollUntilVisible(find.widgetWithText(ListTile, 'Profit and loss'), 200);
  await t.tap(find.widgetWithText(ListTile, 'Profit and loss'));
  await p.settle(1200);
  await p.shot('profit');
});
