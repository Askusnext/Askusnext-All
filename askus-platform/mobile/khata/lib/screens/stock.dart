import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:uuid/uuid.dart';

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'khata.dart' show query;
import 'pick.dart';
import 'shell.dart';

/// The shop, the godowns, and the stock moved between them.
class PlacesScreen extends ConsumerWidget {
  const PlacesScreen(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final may = shop.can('items'), base = shop.base;
    return Scaffold(
      appBar: AppBar(title: const Text('Stock places')),
      body: Load('$base/locations', builder: (context, raw) {
        final places = listOf(raw, (j) => j);
        return ListView(padding: const EdgeInsets.only(bottom: 30), children: [
          const Padding(padding: EdgeInsets.fromLTRB(16, 14, 16, 0), child: Hint('Your shop is always there. Add a godown, a second counter or a van.', gap: 8)),
          const ListTile(shape: Border(top: BorderSide(color: line)), title: Text('Shop')),
          for (final p in places) ListTile(
            shape: const Border(top: BorderSide(color: line)), title: Typed(p['name'] as String),
            trailing: !may ? null : PopupMenuButton<String>(tooltip: 'Change ${p['name']}', onSelected: (v) => v == 'name'
              ? sheet<void>(context, 'Rename place', _PlaceForm(shop, place: p))
              : ask(context, ref, title: 'Remove ${p['name']}?', text: 'Move its stock to another place first.', action: 'Remove', done: 'Place removed', run: (a) => a.call<Object?>('DELETE', '$base/locations/${p['id']}')),
              itemBuilder: (_) => const [PopupMenuItem(value: 'name', child: Text('Rename')), PopupMenuItem(value: 'drop', child: Text('Remove'))]),
          ),
          if (may) Padding(padding: const EdgeInsets.fromLTRB(16, 14, 16, 0), child: Row(children: [
            Expanded(child: OutlinedButton(onPressed: () => sheet<void>(context, 'Add place', _PlaceForm(shop)), child: const Text('Add place'))), const SizedBox(width: 12),
            Expanded(child: FilledButton(onPressed: places.isEmpty ? null : () => push(context, _MoveForm(shop)), child: const Text('Move stock'))),
          ])),
          const Heading('Stock moved'),
          Load('$base/transfers', scroll: false, builder: (context, raw) => (raw! as List).isEmpty
            ? Empty('Nothing moved yet', text: places.isEmpty ? 'Add a place first.' : 'Move stock when goods go from one place to another.')
            : Column(children: [for (final t in listOf(raw, (j) => j)) ListTile(
                shape: const Border(top: BorderSide(color: line)), title: Text('${t['fromName'] ?? 'Shop'} to ${t['toName'] ?? 'Shop'}'),
                subtitle: Text([[for (final l in listOf(t['lines'], (j) => j)) '${l['name']} ${qty(l['qtyMilli'] as int)} ${l['unit']}'].join(', '), [niceDay(t['moveDate'] as String), ?t['note'] as String?, ?t['byName'] as String?].join(', ')].join('\n')),
              )])),
        ]);
      }),
    );
  }
}

class _PlaceForm extends StatefulWidget {
  const _PlaceForm(this.shop, {this.place});
  final Shop shop;
  final Json? place;
  @override
  State<_PlaceForm> createState() => _PlaceFormState();
}

class _PlaceFormState extends State<_PlaceForm> {
  late final name = TextEditingController(text: widget.place?['name'] as String?);
  @override
  void dispose() { name.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    TextBox('Name', name, required: true, auto: true, max: 60, hint: 'Godown'),
    SaveButton<Object?>('Save place', onSave: (a) => a.call(widget.place == null ? 'POST' : 'PATCH', '${widget.shop.base}/locations${widget.place == null ? '' : '/${widget.place!['id']}'}', {'name': name.text})),
  ]));
}

class _MoveForm extends StatefulWidget {
  const _MoveForm(this.shop);
  final Shop shop;
  @override
  State<_MoveForm> createState() => _MoveFormState();
}

class _MoveFormState extends State<_MoveForm> {
  final clientId = const Uuid().v4(), note = TextEditingController();
  final rows = <(Item, TextEditingController)>[];
  String? from, to;
  String date = today();
  @override
  void dispose() {
    for (final r in rows) { r.$2.dispose(); }
    note.dispose();
    super.dispose();
  }

  Future<void> add() async {
    final i = await pickItem(context, widget.shop);
    if (i == null || !mounted) return;
    if (rows.any((r) => r.$1.id == i.id)) return say(context, '${i.name} is already on the list');
    setState(() => rows.add((i, TextEditingController(text: '1'))));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Move stock')),
    body: Form(child: ListView(padding: const EdgeInsets.all(16), children: [
      PlaceDrop(widget.shop, 'From', from, (v) => setState(() => from = v), always: true),
      PlaceDrop(widget.shop, 'To', to, (v) => setState(() => to = v), always: true),
      if (from == to) const Hint('Choose two different places.'),
      DateBox('Date', date, (v) => setState(() => date = v!)),
      for (final (n, r) in rows.indexed) Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(flex: 3, child: Padding(padding: const EdgeInsets.only(top: 14), child: Typed(r.$1.name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)))), const SizedBox(width: 10),
        Expanded(flex: 2, child: QtyBox(r.$1.unit, r.$2, required: true)),
        IconButton(tooltip: tr('Remove ${r.$1.name}'), icon: const Icon(Icons.close), onPressed: () => setState(() => rows.removeAt(n).$2.dispose())),
      ]),
      OutlinedButton.icon(onPressed: add, icon: const Icon(Icons.add), label: const Text('Add item')),
      const SizedBox(height: 18),
      TextBox('Note', note, max: 300),
      SaveButton<Object?>('Move stock', enabled: from != to && rows.isNotEmpty, onSave: (a) => a.call('POST', '${widget.shop.base}/transfers', {'clientId': clientId, 'fromLocationId': from, 'toLocationId': to, 'moveDate': date, 'note': note.text, 'lines': [for (final r in rows) {'itemId': r.$1.id, 'qtyMilli': toMilli(r.$2.text)}]})),
    ])),
  );
}

/// Special prices for some customers, such as hotels or wholesale buyers.
class PricesScreen extends ConsumerWidget {
  const PricesScreen(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final may = shop.can('items'), base = shop.base;
    return Scaffold(
      appBar: AppBar(title: const Text('Price lists')),
      floatingActionButton: may ? FloatingActionButton.extended(onPressed: () => push(context, _PriceForm(shop)), icon: const Icon(Icons.add), label: const Text('New price list', style: TextStyle(fontFamily: 'AnekLatin', fontSize: 16, fontWeight: FontWeight.w600))) : null,
      body: Load('$base/price-lists', builder: (context, raw) => ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 90), children: [
        if ((raw! as List).isEmpty) const Empty('No price lists yet', text: 'Make one, then choose it for a customer under Edit. Its prices fill in on their bills by themselves.'),
        for (final l in listOf(raw, (j) => j)) ListTile(
          shape: const Border(bottom: BorderSide(color: line)), title: Typed(l['name'] as String), subtitle: Text('${l['itemCount']} special ${l['itemCount'] == 1 ? 'price' : 'prices'}, used by ${l['partyCount']} ${l['partyCount'] == 1 ? 'customer' : 'customers'}'),
          onTap: !may ? null : () => act(context, ref, (a) async { final full = await a.call<Json>('GET', '$base/price-lists/${l['id']}'); if (context.mounted) push<void>(context, _PriceForm(shop, list: full)).ignore(); }),
          trailing: !may ? null : IconButton(tooltip: 'Delete ${l['name']}', icon: const Icon(Icons.delete_outline), onPressed: () => ask(context, ref, title: 'Delete ${l['name']}?', text: 'Its customers go back to the usual prices. Old bills do not change.', action: 'Delete', done: 'Price list deleted', run: (a) => a.call<Object?>('DELETE', '$base/price-lists/${l['id']}'))),
        ),
      ])),
    );
  }
}

class _PriceForm extends StatefulWidget {
  const _PriceForm(this.shop, {this.list});
  final Shop shop;
  final Json? list;
  @override
  State<_PriceForm> createState() => _PriceFormState();
}

class _PriceFormState extends State<_PriceForm> {
  late final name = TextEditingController(text: widget.list?['name'] as String?), off = TextEditingController();
  late final prices = {for (final i in listOf(widget.list?['items'], (j) => j)) i['itemId'] as String: TextEditingController(text: editPaise(i['pricePaise'] as int))};
  String find = '';
  @override
  void dispose() {
    for (final c in [name, off, ...prices.values]) { c.dispose(); }
    super.dispose();
  }

  TextEditingController of(Item i) => prices.putIfAbsent(i.id, TextEditingController.new);
  @override
  Widget build(BuildContext context) {
    // Tenths of a percent, worked out in whole paise.
    final cut = RegExp(r'^\d{1,2}(\.\d)?$').hasMatch(off.text) ? toMilli(off.text)! ~/ 100 : null;
    return Scaffold(
      appBar: AppBar(title: Text(widget.list == null ? 'New price list' : 'Change price list')),
      body: Form(child: Column(children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 0), child: TextBox('Name', name, required: true, max: 60, hint: 'Hotels')),
        SearchBox('Find an item', (v) => setState(() => find = v)),
        Expanded(child: Load('${widget.shop.base}/items?${query({'q': find, 'limit': '100'})}', scroll: false, keep: true, builder: (context, raw) {
          final items = listOf(raw, Item.new);
          return ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 16), children: [
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(child: TextBox('Percent off', off, type: const TextInputType.numberWithOptions(decimal: true), max: 4, onChanged: (_) => setState(() {}))), const SizedBox(width: 12),
              Expanded(child: Padding(padding: const EdgeInsets.only(top: 4), child: OutlinedButton(onPressed: cut == null || items.isEmpty ? null : () => setState(() { for (final i in items) { of(i).text = editPaise((i.sale * (1000 - cut) / 1000).round()); } }), child: Text(find.isEmpty ? 'Fill all shown' : 'Fill these')))),
            ]),
            if (items.isEmpty) const Empty('No items match'),
            for (final i in items) Padding(padding: const EdgeInsets.only(bottom: 12), child: Row(children: [
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Typed(i.name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)), Text('Usual price ${rupees(i.sale)}', style: const TextStyle(color: muted))])), const SizedBox(width: 12),
              SizedBox(width: 130, child: AmountBox('Price', of(i), key: ValueKey(i.id), hint: 'Usual', gap: 0)),
            ])),
            if (items.length == 100) const Hint('Showing the first 100 items. Search to reach the others.'),
          ]);
        })),
        SafeArea(child: Padding(padding: const EdgeInsets.fromLTRB(16, 10, 16, 12), child: SaveButton<Object?>('Save price list', onSave: (a) => a.call(widget.list == null ? 'POST' : 'PUT', '${widget.shop.base}/price-lists${widget.list == null ? '' : '/${widget.list!['id']}'}', {'name': name.text, 'items': [for (final e in prices.entries) if (e.value.text.trim().isNotEmpty) {'itemId': e.key, 'pricePaise': toPaise(e.value.text)}]})))),
      ])),
    );
  }
}
