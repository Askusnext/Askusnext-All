// The newer screens, against a local demo shop that has batches, places, price lists and a purchase order.
// Each part logs in by itself, so they can run at the same time.
//   flutter test test/live/office_live_test.dart --dart-define=API_URL=http://127.0.0.1:4000/api/khata --dart-define=LOGIN=<owner's number>
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'phone.dart';

const login = String.fromEnvironment('LOGIN');

void main() {
  if (login.isEmpty) return;
  Phone.run('money, reports, shop rules, roles and devices', 'd', (p) async {
    final t = p.t;
    await p.settle(5001); // the same number cannot ask for two codes at once
    await p.login(login);
    await p.tab('More');
    await p.more('Cashbook');
    await t.tap(find.byType(ListTile).first);
    await p.settle(700);
    await p.shot('cash-entry');
    await t.tap(find.byTooltip('Close'));
    await p.settle(400);
    await p.back();

    await p.more('Daily closing');
    await p.back();

    await p.more('Insights');
    await t.drag(find.byType(ListView).last, const Offset(0, -700));
    await p.settle(600);
    await p.shot('insights-lower');
    await p.back();
    await p.more('Reports');
    await p.press('Downloads');
    await p.settle(900);
    await p.shot('downloads');
    await p.back();
    await p.back();
    await p.more('Staff');
    await p.back();
    await p.more('Shop details');
    await t.drag(find.byType(SingleChildScrollView).last, const Offset(0, -900));
    await p.settle(500);
    await p.shot('shop-lower');
    await t.drag(find.byType(SingleChildScrollView).last, const Offset(0, -900));
    await p.settle(500);
    await p.shot('shop-rules');
    await p.back();

    // A role made here can be deleted while nobody has it.
    await p.more('Team');
    final role = 'Till ${DateTime.now().second}';
    await p.press('Make your own role');
    await p.type('Name', role);
    await p.shot('role-form');
    await p.press('Save role');
    await p.closed();
    await p.until(find.text(role));
    await p.shot('team-role');
    await p.tap(find.byTooltip('Delete $role'));
    await p.press('Delete');
    await p.settle(1500);
    expect(find.text(role), findsNothing);
    await p.back();
    await p.more('Plan');
    await p.back();
    await p.more('My account');
    await t.drag(find.byType(ListView).last, const Offset(0, -500));
    await p.settle(500);
    await p.shot('devices');
  });
}
