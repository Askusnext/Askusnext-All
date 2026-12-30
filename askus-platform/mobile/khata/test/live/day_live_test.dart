// Closing a day and ordering from a supplier, against the local demo shop of app_live_test.dart.
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'phone.dart';

/// The amount written beside a label, in rupees without commas.
String amountBeside(WidgetTester t, String label) {
  final row = find.ancestor(of: find.text(label), matching: find.byType(Row)).first;
  return [for (final x in t.widgetList<Text>(find.descendant(of: row, matching: find.byType(Text)))) x.data!].last.replaceAll(RegExp('[₹,]'), '');
}

void main() => Phone.run('a day is closed, and ordered goods come in', 'e', (p) async {
  final t = p.t;
  await p.settle(2500); // app_live_test asks for a code for the same number
  await p.login('9999900001');
  await p.tab('More');
  // Today's cash is counted 5 short, the day is closed, and then opened again.
  await p.more('Daily closing');
  final book = amountBeside(t, 'Cash that should be there');
  await t.enterText(find.widgetWithText(TextField, 'Cash you counted'), '$book-5');
  await p.settle(300);
  await p.until(find.text('₹5 short'));
  await p.shot('closing-count');
  await p.tap(find.textContaining(RegExp(r'^Close \d')));
  await p.until(find.text('₹5 short, and written in the cashbook'));
  await p.shot('closing-closed');
  await p.press('Open this day again');
  await p.press('Open again');
  await p.until(find.text('Cash you counted'));
  expect(amountBeside(t, 'Cash that should be there'), book);
  await p.back();

  // An order goes to a supplier. Part of it comes in and makes a purchase bill, and the rest is cancelled.
  await p.more('Purchase orders');
  await p.press('New order');
  await p.press('Supplier');
  await p.tap(find.textContaining('Thanjavur Rice Mill'));
  await p.shot('order-form');
  await p.press('Add item');
  await p.type('Item', 'Ponni');
  await p.tap(find.byType(ActionChip));
  await p.type('Quantity', '40');
  await p.shot('order-item');
  await p.press('Add to order');
  await p.press('Save order');
  await p.until(find.text('Receive goods'));
  await p.shot('order');
  await p.press('Receive goods');
  await p.type('Came', '25');
  await p.shot('order-receive');
  await p.press('Receive and make bill');
  await p.closed();
  await p.until(find.text('25 came'));
  await p.until(find.text('Part received'));
  await p.shot('order-part');
  await p.press('Cancel order');
  await p.press('Cancel order');
  await p.until(find.text('Cancelled'));
  await p.back();
  await p.back();
});
