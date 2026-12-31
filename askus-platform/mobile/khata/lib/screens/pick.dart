import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'khata.dart';

/// Finds a customer or supplier, or adds a new one. [type] is null when either will do.
/// [known] is what a new one starts with, when it was read from a bill.
Future<Party?> pickParty(BuildContext context, Shop shop, String? type, {Map<String, String?>? known}) {
  final noun = type == 'SUPPLIER' ? 'supplier' : type == 'CUSTOMER' ? 'customer' : 'customer or supplier';
  return Navigator.push<Party>(context, MaterialPageRoute(builder: (_) => FindPage<Party>(
    title: 'Choose $noun', hint: 'Search name or number', empty: 'No $noun found',
    path: (q) => '${shop.base}/parties?${query({'type': type, 'q': q, 'sort': q.isEmpty ? 'recent' : 'name', 'limit': '50'})}',
    rows: (raw) => listOf((raw! as Json)['rows'], Party.new),
    tile: (p) => (p.name, p.mobile, p.balance == 0 ? null : Money(p.balance.abs(), size: 16, color: balanceColor(p.balance))),
    add: type == null ? null : Builder(builder: (context) => TextButton(onPressed: () async {
      final p = await sheet<Party>(context, 'Add $noun', PartyForm(shop, type: type, known: known));
      if (p != null && context.mounted) Navigator.pop(context, p);
    }, child: const Text('Add new'))),
  )));
}

/// Finds an item by name, barcode, code or HSN.
Future<Item?> pickItem(BuildContext context, Shop shop, {bool products = true, bool sells = false}) => Navigator.push<Item>(context, MaterialPageRoute(builder: (_) => FindPage<Item>(
  title: 'Choose item', hint: 'Search name, barcode or HSN', empty: 'No item found',
  path: (q) => '${shop.base}/items?${query({'q': q, 'limit': '50'})}',
  rows: (raw) => [for (final i in listOf(raw, Item.new)) if (!products || i.product) i],
  tile: (i) => (i.name, rupees(sells ? i.sale : i.buy), i.product ? Text('${qty(i.stock)} ${i.unit}', style: const TextStyle(fontSize: 16)) : null),
)));

/// The item that carries this barcode, or null.
Future<Item?> byBarcode(Api a, Shop shop, String code) async => listOf(await a.call<Object?>('GET', '${shop.base}/items?${query({'q': code, 'limit': '1'})}'), Item.new).where((i) => i.barcode == code).firstOrNull;

/// The shop itself and the other places that hold stock. Null is the shop. Shown only when there are other places.
class PlaceDrop extends ConsumerWidget {
  const PlaceDrop(this.shop, this.label, this.value, this.onChanged, {super.key, this.always = false});
  final Shop shop;
  final String label;
  final String? value;
  final ValueChanged<String?> onChanged;
  final bool always;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final places = listOf(ref.watch(getProvider('${shop.base}/locations')).value, (j) => j);
    if (places.isEmpty && !always) return const SizedBox();
    final all = <String?, String>{null: 'Shop', for (final p in places) p['id'] as String: p['name'] as String};
    return Drop<String?>(label, all.containsKey(value) ? value : null, all, onChanged);
  }
}
