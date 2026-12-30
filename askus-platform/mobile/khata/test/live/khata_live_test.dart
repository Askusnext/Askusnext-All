// The newer screens, against a local demo shop that has batches, places, price lists and a purchase order.
// Each part logs in by itself, so they can run at the same time.
//   flutter test test/live/khata_live_test.dart --dart-define=API_URL=http://127.0.0.1:4000/api/khata --dart-define=LOGIN=<owner's number>
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'phone.dart';

const login = String.fromEnvironment('LOGIN');

void main() {
  if (login.isEmpty) return;
  Phone.run('a customer: notes, price list and reminders', 'b', (p) async {
    final t = p.t;
    await p.settle(1); // the same number cannot ask for two codes at once
    await p.login(login);
    await t.tap(find.byTooltip(RegExp('Notifications')).last);
    await p.settle(1000);
    await p.shot('notifications');
    await p.back();

    // A note is added to a customer, marked done, and deleted.
    await p.tab('Khata');
    await p.reach(find.text('Arogya Clinic')); // a shop with many customers has it further down
    await p.press('Arogya Clinic');
    await p.shot('ledger');
    await p.press('Notes and bills');
    await p.settle(800);
    await p.shot('about');
    final note = 'App note ${DateTime.now().millisecondsSinceEpoch}';
    await p.press('Add note');
    await p.type('Note', note);
    await p.shot('note-form');
    await p.press('Save note');
    await p.closed();
    await p.until(find.text(note));
    await t.tap(find.descendant(of: find.widgetWithText(ListTile, note), matching: find.byTooltip('Change note')));
    await p.press('Delete');
    await p.press('Delete');
    await p.settle(1500);
    expect(find.text(note), findsNothing);
    await p.back();

    // The clinic has its own price list: Dolo costs it 27 instead of 30.
    await p.press('New bill');
    await p.until(find.text('Using the price list Clinics.'));
    await p.press('Add item');
    await p.type('Item', 'Dolo');
    await p.until(find.text('Dolo 650 tablets, ₹27'));
    await p.tap(find.text('Dolo 650 tablets, ₹27'));
    await p.shot('price-list-item');
    await p.press('Add to bill');
    await p.until(find.textContaining('at ₹27'));
    await p.shot('price-list-bill');
    await p.back();
    await p.back();

    await p.tab('More');
    await p.more('Reminders');
    for (final s in ['Follow-ups', 'Sent', 'Automatic']) {
      await p.press(s);
      await p.settle(700);
      await p.shot('reminders-${s.toLowerCase()}');
    }
    await p.back();
  });
}
