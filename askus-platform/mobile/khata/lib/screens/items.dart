import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'bills.dart';
import 'bring.dart';
import 'counting.dart';
import 'groups.dart';
import 'khata.dart' show PartyScreen, query;
import 'pick.dart';
import 'scan.dart';
import 'shell.dart';
import 'stock.dart';

class ItemsTab extends ConsumerStatefulWidget {
  const ItemsTab(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<ItemsTab> createState() => _ItemsTabState();
}

class _ItemsTabState extends ConsumerState<ItemsTab> {
  String tab = 'all', text = '';
  int limit = 200;
  /// The items ticked for barcode labels, or null when not choosing.
  Set<String>? chosen;

  Future<void> labels() async {
    final want = await sheet<(int, String)>(context, 'Barcode labels', const _Copies());
    if (want == null || !mounted) return;
    final (copies, code) = want;
    final base = widget.shop.base, ids = [...chosen!];
    final ok = await act(context, ref, (a) async {
      // An item without a barcode gets one of the shop's own first. One that has a barcode keeps it.
      for (final id in ids) { await a.call<Object?>('POST', '$base/items/$id/barcode'); }
      await a.openFile('$base/items/labels', {'code': code, 'rows': [for (final id in ids) {'itemId': id, 'copies': copies}]});
    });
    if (ok && mounted) setState(() => chosen = null);
  }

  Future<void> scan() async {
    final code = await scanOne(context);
    if (code == null || !mounted) return;
    Item? found;
    if (!await act(context, ref, (a) async => found = await byBarcode(a, widget.shop, code)) || !mounted) return;
    if (found != null) { await push<void>(context, ItemScreen(widget.shop, found!.id)); }
    else if (widget.shop.can('items')) { await sheet<void>(context, 'New item with this barcode', ItemForm(widget.shop, barcode: code)); }
    else { say(context, 'No item has the barcode $code'); }
  }

  @override
  Widget build(BuildContext context) {
    final may = widget.shop.can('items'), all = tab == 'low' || tab == 'service'; // filters the server does not know
    return Scaffold(
      floatingActionButton: may && chosen == null ? FloatingActionButton.extended(backgroundColor: petrol, foregroundColor: Colors.white, onPressed: () => sheet<void>(context, 'Add item', ItemForm(widget.shop)), icon: const Icon(Icons.add), label: const Text('Add item', style: TextStyle(fontFamily: 'AnekLatin', fontSize: 16, fontWeight: FontWeight.w600))) : null,
      bottomNavigationBar: chosen == null ? null : Padding(padding: const EdgeInsets.all(12), child: Row(children: [
        Expanded(child: FilledButton(onPressed: chosen!.isEmpty || chosen!.length > 100 ? null : labels, child: Text(chosen!.isEmpty ? 'Tick items for labels' : 'Make labels for ${chosen!.length}'))), const SizedBox(width: 10),
        OutlinedButton(onPressed: () => setState(() => chosen = null), child: const Text('Stop')),
      ])),
      body: Column(children: [
        Row(children: [
          Expanded(child: SearchBox('Search name, barcode or HSN', (v) => setState(() { text = v; limit = 200; }))),
          IconButton(tooltip: tr('Scan a barcode'), icon: const Icon(Icons.qr_code_scanner), onPressed: scan),
          if (may) PopupMenuButton<VoidCallback>(tooltip: tr('More'), onSelected: (f) => f(), itemBuilder: (_) => [
            PopupMenuItem(value: () => push<void>(context, GroupForm(widget.shop)), child: const Text('Add sizes or colours')),
            PopupMenuItem(value: () => push<void>(context, CountsScreen(widget.shop)), child: const Text('Count stock')),
            PopupMenuItem(value: () => push<void>(context, BringScreen(widget.shop, 'items')), child: const Text('Bring items from a file')),
            PopupMenuItem(value: () => push<void>(context, PlacesScreen(widget.shop)), child: const Text('Stock places')),
            PopupMenuItem(value: () => push<void>(context, PricesScreen(widget.shop)), child: const Text('Price lists')),
            PopupMenuItem(value: () => setState(() => chosen = {}), child: const Text('Barcode labels')),
          ]),
          const SizedBox(width: 6),
        ]),
        Chips(tab, const {'all': 'All', 'low': 'Low stock', 'service': 'Services', 'archived': 'Archived'}, (v) => setState(() { tab = v; limit = 200; })),
        Expanded(child: Load('${widget.shop.base}/items?${query({'archived': '${tab == 'archived'}', 'q': text, 'limit': all ? '5000' : '$limit'})}', keep: true, builder: (context, raw) {
          final got = listOf(raw, Item.new);
          final rows = [for (final i in got) if ((tab != 'low' || i.low) && (tab != 'service' || !i.product)) i];
          if (rows.isEmpty) {
            return ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
              text.isNotEmpty || tab != 'all' ? Empty('No items here', text: tab == 'low' ? 'Every item is above its low stock level.' : 'Try another search or filter.') : const Empty('No items yet', text: 'Add what you sell once, then pick it on bills. Stock goes down as you sell.'),
            ]);
          }
          final more = !all && got.length == limit && limit < 5000;
          // One line for a product and all its sizes. When looking for something or making labels, every size has its own.
          final fold = chosen == null && text.isEmpty && tab == 'all', sets = <String, List<Item>>{};
          for (final i in rows) { sets.putIfAbsent(fold ? i.groupId ?? i.id : i.id, () => []).add(i); }
          final list = [...sets.values];
          return ListView.builder(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 90), itemCount: list.length + (more ? 1 : 0), itemBuilder: (context, n) {
            if (n == list.length) return Padding(padding: const EdgeInsets.all(16), child: OutlinedButton(onPressed: () => setState(() => limit = limit + 400 > 5000 ? 5000 : limit + 400), child: const Text('Show more items')));
            final set = list[n], i = set.first, on = chosen?.contains(i.id) ?? false;
            if (set.length > 1) {
              final prices = [for (final x in set) x.sale]..sort();
              return ListTile(
                shape: const Border(top: BorderSide(color: line)), title: Typed(i.groupName ?? i.name), subtitle: Text(['${set.length} kinds', prices.first == prices.last ? rupees(prices.first) : '${rupees(prices.first)} to ${rupees(prices.last)}', if (i.online) 'in online shop'].join(', ')),
                trailing: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [Text('${qty(set.fold(0, (s, x) => s + x.stock))} ${i.unit}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)), if (set.any((x) => x.low)) const Tag('Low stock')]),
                onTap: () => push(context, GroupScreen(widget.shop, i.groupId!)),
              );
            }
            void tick() => setState(() { if (!chosen!.remove(i.id)) chosen!.add(i.id); });
            return ListTile(
              shape: const Border(top: BorderSide(color: line)), leading: chosen == null ? null : Checkbox(value: on, onChanged: (_) => tick()),
              title: Typed(i.name), subtitle: Text(['Sells at ${rupees(i.sale)}', if (i.online) 'in online shop'].join(', ')),
              trailing: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [Text(i.product ? '${qty(i.stock)} ${i.unit}' : 'Service', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: i.product ? body : muted)), if (i.low) const Tag('Low stock')]),
              onTap: chosen != null ? tick : () => push(context, ItemScreen(widget.shop, i.id)),
            );
          });
        })),
      ]),
    );
  }
}

class _Copies extends StatefulWidget {
  const _Copies();
  @override
  State<_Copies> createState() => _CopiesState();
}

class _CopiesState extends State<_Copies> {
  final count = TextEditingController(text: '1');
  String code = 'BAR';
  @override
  void dispose() { count.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final n = int.tryParse(count.text) ?? 0;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const Hint('Prints 24 to an A4 sheet, with name, code and price. Items without a barcode get one. A QR code holds the same number and is easier to scan with a phone.'),
      Pick(code, const {'BAR': 'Barcode', 'QR': 'QR code'}, (v) => setState(() => code = v)),
      TextBox('Labels for each item', count, type: TextInputType.number, max: 3, auto: true, onChanged: (_) => setState(() {})),
      FilledButton(onPressed: n < 1 || n > 200 ? null : () => Navigator.pop(context, (n, code)), child: const Text('Make PDF')),
    ]);
  }
}

class ItemScreen extends ConsumerWidget {
  const ItemScreen(this.shop, this.id, {super.key});
  final Shop shop;
  final String id;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: const Text('Item')),
    body: Load('${shop.base}/items/$id', builder: (context, raw) {
      final i = Item(raw! as Json);
      final archived = i.j['archivedAt'] != null, may = shop.can('items');
      final moves = listOf(i.j['moves'], (j) => j), levels = listOf(i.j['levels'], (j) => j);
      final split = levels.length > 1 || levels.any((l) => l['locationId'] != null || l['batchNo'] != null);
      String about(Json l) => 'Batch ${l['batchNo']}${l['expiryDate'] == null ? '' : ', ${(l['expiryDate'] as String).compareTo(today()) <= 0 ? 'expired' : 'expires'} ${niceDay(l['expiryDate'] as String)}'}';
      return ListView(padding: const EdgeInsets.all(16), children: [
        if (i.photoId != null) Padding(padding: const EdgeInsets.only(bottom: 14), child: Photo(shop, i.photoId!, height: 180, key: ValueKey(i.photoId))),
        Typed(i.name, style: const TextStyle(fontSize: 23, height: 1.25, fontWeight: FontWeight.w600)),
        if (i.product) ...[const SizedBox(height: 6), const Text('In stock', style: TextStyle(color: muted, fontSize: 16)), Text('${qty(i.stock)} ${i.unit}', style: const TextStyle(fontSize: 32, height: 1.2, fontWeight: FontWeight.w800)), if (i.low) const Align(alignment: Alignment.centerLeft, child: Tag('Low stock'))],
        if (split) Padding(padding: const EdgeInsets.only(top: 10), child: Column(children: [for (final l in levels) ListTile(contentPadding: EdgeInsets.zero, visualDensity: VisualDensity.compact, shape: const Border(top: BorderSide(color: line)), title: Text(l['locationName'] as String? ?? 'Shop'), subtitle: l['batchNo'] == null ? null : Text(about(l)), trailing: Text(qty(l['qtyMilli'] as int), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)))])),
        const SizedBox(height: 10),
        Facts({'Sale price': '${rupees(i.sale)}${i.taxInclusive ? ', GST included' : ''}', 'Purchase price': rupees(i.buy), 'GST': percent(i.gstBps), 'Barcode': i.barcode, 'HSN or SAC': i.hsn, 'Code': i.j['sku'] as String?, 'Category': i.j['category'] as String?, 'Online shop': i.online ? 'Shown' : null}),
        const SizedBox(height: 16),
        if (may && archived) FilledButton(onPressed: () => act(context, ref, (a) => a.call<Object?>('POST', '${shop.base}/items/$id/restore'), done: 'Restored'), child: const Text('Restore')),
        if (may && !archived) ...[
          if (i.product) Row(children: [
            Expanded(child: FilledButton(onPressed: () => sheet<void>(context, 'Stock in', StockForm(shop, i, 'IN')), child: const Text('Stock in'))), const SizedBox(width: 12),
            Expanded(child: OutlinedButton(onPressed: () => sheet<void>(context, 'Stock out', StockForm(shop, i, 'OUT')), child: const Text('Stock out'))),
          ]),
          const SizedBox(height: 10),
          Row(children: [
            Expanded(child: OutlinedButton(onPressed: () => sheet<void>(context, 'Edit item', ItemForm(shop, item: i)), child: const Text('Edit'))), const SizedBox(width: 12),
            Expanded(child: OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask(context, ref, title: 'Archive ${i.name}?', text: 'Old bills keep it, and you can restore it from the Archived filter.', action: 'Archive', done: 'Archived', run: (a) => a.call<Object?>('DELETE', '${shop.base}/items/$id')), child: const Text('Archive'))),
          ]),
          if (i.groupId != null) TextButton(onPressed: () => push(context, GroupScreen(shop, i.groupId!)), child: const Text('All sizes and colours')),
          if (i.product && i.barcode == null) TextButton(onPressed: () => act(context, ref, (a) => a.call<Object?>('POST', '${shop.base}/items/$id/barcode'), done: 'Barcode made'), child: const Text('Make a barcode')),
        ],
        if (i.product && shop.can('orders')) _Suppliers(shop, i),
        if (moves.isNotEmpty) const Padding(padding: EdgeInsets.only(top: 22, bottom: 4), child: Text('Stock history', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600))),
        for (final m in moves) ListTile(
          contentPadding: EdgeInsets.zero, shape: const Border(top: BorderSide(color: line)), onTap: m['billId'] == null ? null : () => push(context, BillScreen(shop, m['billId'] as String)),
          title: Text(m['billNumber'] != null ? 'Bill ${m['billNumber']}' : m['note'] as String? ?? const {'IN': 'Stock in', 'TRANSFER': 'Moved', 'OPENING': 'Opening stock'}[m['reason']] ?? 'Stock out'),
          subtitle: Text([niceDay(m['moveDate'] as String), ?m['locationName'] as String?, if (m['batchNo'] != null) 'batch ${m['batchNo']}'].join(', ')),
          trailing: Text('${(m['qtyMilli'] as int) > 0 ? '+' : ''}${qty(m['qtyMilli'] as int)}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: body)),
        ),
      ]);
    }),
  );
}

/// What each supplier last charged, cheapest first.
class _Suppliers extends ConsumerWidget {
  const _Suppliers(this.shop, this.i);
  final Shop shop;
  final Item i;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final rows = listOf(ref.watch(getProvider('${shop.base}/items/${i.id}/suppliers')).value, (j) => j);
    if (rows.isEmpty) return const SizedBox();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Padding(padding: const EdgeInsets.only(top: 22, bottom: 4), child: Text(rows.length > 1 ? 'Which supplier is cheaper' : 'Bought from', style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w600))),
      for (final r in rows) ListTile(
        contentPadding: EdgeInsets.zero, shape: const Border(top: BorderSide(color: line)), onTap: () => push(context, PartyScreen(shop, r['partyId'] as String)),
        title: Typed(r['partyName'] as String), trailing: Money(r['lastPaise'] as int),
        subtitle: Wrap(spacing: 8, children: [Text(['Last on ${niceDay(r['lastDate'] as String)}', if ((r['lowestPaise'] as int) < (r['lastPaise'] as int)) 'once at ${rupees(r['lowestPaise'] as int)}'].join(', ')), if (r['lastPaise'] == r['cheapestPaise'] && rows.any((x) => (x['lastPaise'] as int) > (r['lastPaise'] as int))) const Tag('Cheapest', ground: paper)]),
      ),
      Hint('Price for 1 ${i.unit}, before GST', gap: 0),
    ]);
  }
}

class StockForm extends StatefulWidget {
  const StockForm(this.shop, this.item, this.reason, {super.key});
  final Shop shop;
  final Item item;
  final String reason;
  @override
  State<StockForm> createState() => _StockFormState();
}

class _StockFormState extends State<StockForm> {
  final count = TextEditingController(), note = TextEditingController(), batch = TextEditingController();
  String date = today();
  String? place, expiry, from;
  @override
  void dispose() { count.dispose(); note.dispose(); batch.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final into = widget.reason == 'IN', i = widget.item;
    final batches = {for (final l in listOf(i.j['levels'], (j) => j)) ?l['batchNo'] as String?};
    return Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      QtyBox('Quantity to ${into ? 'add' : 'take out'}, in ${i.unit}', count, required: true, auto: true),
      PlaceDrop(widget.shop, 'Place', place, (v) => setState(() => place = v)),
      if (i.trackBatches && into) Two(TextBox('Batch number', batch, required: true, max: 40, caps: TextCapitalization.characters), DateBox('Expiry date', expiry, (v) => setState(() => expiry = v), clearable: true)),
      if (i.trackBatches && !into) Drop<String?>('Batch', from, {null: 'The one that expires first', for (final b in batches) b: b}, (v) => setState(() => from = v)),
      TextBox('Reason', note, max: 300, hint: into ? 'Found in recount' : 'Damaged, used in shop'),
      DateBox('Date', date, (v) => setState(() => date = v!)),
      SaveButton<Object?>(into ? 'Add stock' : 'Take out stock', onSave: (a) => a.call('POST', '${widget.shop.base}/items/${i.id}/stock', {'reason': widget.reason, 'qtyMilli': toMilli(count.text), 'note': note.text, 'moveDate': date, 'locationId': ?place, if (into && batch.text.trim().isNotEmpty) ...{'batchNo': batch.text, 'expiryDate': ?expiry}, if (!into) 'batchNo': ?from})),
    ]));
  }
}

class ItemForm extends StatefulWidget {
  const ItemForm(this.shop, {super.key, this.item, this.barcode});
  final Shop shop;
  /// Of goods that were just scanned and are not in the list yet.
  final String? barcode;
  final Item? item;
  @override
  State<ItemForm> createState() => _ItemFormState();
}

class _ItemFormState extends State<ItemForm> {
  late final i = widget.item;
  late final t = {for (final k in ['name', 'unit', 'hsn', 'sku', 'category', 'barcode', 'description']) k: TextEditingController(text: i?.j[k] as String? ?? (k == 'unit' ? 'pcs' : k == 'barcode' ? widget.barcode : null))};
  late final sale = TextEditingController(text: editPaise(i?.sale)), buy = TextEditingController(text: editPaise(i?.buy)), opening = TextEditingController(), low = TextEditingController(text: editMilli(i?.lowAt)), order = TextEditingController(text: editMilli(i?.orderQty));
  late String kind = i == null || i!.product ? 'PRODUCT' : 'SERVICE';
  late int gst = i?.gstBps ?? 0;
  late bool inclusive = i?.taxInclusive ?? false, batches = i?.trackBatches ?? false, online = i?.online ?? false, more = i != null || widget.barcode != null;
  Uint8List? photo;
  @override
  void dispose() {
    for (final c in [...t.values, sale, buy, opening, low, order]) { c.dispose(); }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final product = kind == 'PRODUCT';
    return Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (i == null) Pick(kind, const {'PRODUCT': 'Product', 'SERVICE': 'Service'}, (v) => setState(() => kind = v)),
      TextBox('Name', t['name']!, required: true, max: 160, auto: i == null, enabled: i?.groupId == null, help: i?.groupId == null ? null : 'Named after its set. Change it under All sizes and colours.'),
      if (i == null && product && widget.barcode == null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Align(alignment: Alignment.centerLeft, child: TextButton(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: () { final nav = Navigator.of(context); nav.pop(); nav.push<void>(MaterialPageRoute(builder: (_) => GroupForm(widget.shop))); }, child: const Text('It comes in sizes or colours')))),
      Two(AmountBox('Sale price', sale), AmountBox('Purchase price', buy)),
      Two(TextBox('Unit', t['unit']!, required: true, max: 12, caps: TextCapitalization.none), Drop('GST', gst, {for (final r in {...gstRates, gst}) r: percent(r)}, (v) => setState(() => gst = v!))),
      if (product && i == null) QtyBox('Stock now', opening),
      if (product) Two(QtyBox('Warn when stock is', low), QtyBox('Then order', order)),
      Tick('Sale price includes GST', inclusive, (v) => setState(() => inclusive = v)),
      if (product) Tick('Track batches and expiry dates', batches, (v) => setState(() => batches = v), hint: 'For medicine, food and other goods with a date'),
      Tick('Show in my online shop', online, (v) => setState(() => online = v)),
      if (!more) TextButton(onPressed: () => setState(() => more = true), child: const Text('Add photo, barcode, HSN or category')),
      if (more) ...[
        PhotoBox(i?.photoId == null ? 'Photo' : 'Replace the photo', photo, (v) => setState(() => photo = v), size: 900),
        BarcodeBox(t['barcode']!),
        Two(TextBox('HSN or SAC', t['hsn']!, max: 8, type: TextInputType.number), TextBox('Item code', t['sku']!, max: 60, caps: TextCapitalization.characters)),
        TextBox('Category', t['category']!, max: 60), TextBox('Description', t['description']!, max: 500, help: 'Shown to buyers in your online shop'),
      ],
      SaveButton<Object?>(i == null ? 'Add item' : 'Save changes', onSave: (a) async {
        final b = {for (final e in t.entries) e.key: e.value.text, 'gstBps': gst, 'taxInclusive': inclusive, 'trackBatches': product && batches, 'online': online, 'salePricePaise': toPaise(sale.text) ?? 0, 'purchasePricePaise': toPaise(buy.text) ?? 0, 'lowStockMilli': toMilli(low.text) ?? 0, 'reorderMilli': toMilli(order.text) ?? 0, if (photo != null) 'photoFileId': await a.photo(widget.shop.base, photo!)};
        return i != null ? a.call('PATCH', '${widget.shop.base}/items/${i!.id}', b) : a.call('POST', '${widget.shop.base}/items', {...b, 'kind': kind, 'openingMilli': product ? toMilli(opening.text) ?? 0 : 0});
      }),
    ]));
  }
}
