// The newer screens, against a local demo shop that has batches, places, price lists and a purchase order.
// Each part logs in by itself, so they can run at the same time.
//   flutter test test/live/stock_live_test.dart --dart-define=API_URL=http://127.0.0.1:4000/api/khata --dart-define=LOGIN=<owner's number>
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'phone.dart';

const login = String.fromEnvironment('LOGIN');

void main() {
  if (login.isEmpty) return;
  Phone.run('stock: batches, places, prices, labels and online shop', 'c', (p) async {
    final t = p.t;
    await p.settle(2501); // the same number cannot ask for two codes at once
    await p.login(login);
    await p.tab('Items');
    await p.reach(find.widgetWithText(ListTile, 'Dolo 650 tablets'));
    await p.tap(find.widgetWithText(ListTile, 'Dolo 650 tablets'));
    await p.until(find.text('Stock in'));
    await p.shot('item-batches');
    await p.press('Stock in');
    await p.until(find.text('Batch number'));
    await p.shot('stock-form');
    await t.tap(find.byTooltip('Close'));
    await p.settle(400);
    await p.back();
    for (final (name, shot) in [('Stock places', 'places'), ('Price lists', 'prices')]) {
      await t.tap(find.byTooltip('More').last);
      await p.press(name);
      await p.settle(900);
      await p.shot(shot);
      if (shot == 'places') {
        await p.press('Move stock');
        await p.until(find.text('From'));
        await p.shot('move-stock');
        await p.back();
      } else {
        await p.press('Clinics');
        await p.until(find.text('Save price list'));
        await p.settle(800);
        await p.shot('price-form');
        await p.back();
      }
      await p.back();
    }
    await t.tap(find.byTooltip('More').last);
    await p.press('Barcode labels');
    await p.settle(500);
    await p.tap(find.byType(Checkbox));
    await p.settle(300);
    await p.shot('labels');
    await p.press('Stop');

    await p.tab('More');
    await p.more('Purchase orders');
    await t.tap(find.byType(ListTile).first);
    await p.until(find.text('Order total'));
    await p.shot('order-after');
    await p.back();
    await p.back();
    await p.more('Online shop');
    await p.press('Shop settings');
    await p.settle(900);
    await p.shot('online-settings');
    await p.back();
  });
}
