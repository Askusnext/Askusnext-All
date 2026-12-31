import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'items.dart';
import 'scan.dart';
import 'shell.dart';

/// One product that comes in sizes or colours. Every kind is an item of its own, with its own price, stock and barcode.
class GroupScreen extends StatelessWidget {
  const GroupScreen(this.shop, this.id, {super.key});
  final Shop shop;
  final String id;
  @override
  Widget build(BuildContext context) => Load('${shop.base}/item-groups/$id', scroll: false, page: 'Item', builder: (context, raw) {
    final g = ItemGroup(raw! as Json), items = g.items, first = items.firstOrNull;
    return Scaffold(
      appBar: AppBar(title: Typed(g.name)),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (first?.photoId != null) Padding(padding: const EdgeInsets.only(bottom: 14), child: Photo(shop, first!.photoId!, height: 180, key: ValueKey(first.photoId))),
        const Text('In stock, all together', style: TextStyle(color: muted, fontSize: 16)),
        Text('${qty(items.fold(0, (s, i) => s + (i.stock > 0 ? i.stock : 0)))} ${first?.unit ?? ''}', style: const TextStyle(fontSize: 32, height: 1.2, fontWeight: FontWeight.w800)),
        const SizedBox(height: 12),
        for (final i in items) ListTile(
          contentPadding: EdgeInsets.zero, shape: const Border(top: BorderSide(color: line)), title: Text(i.options.join(', ')), subtitle: Text(rupees(i.sale)), onTap: () => push(context, ItemScreen(shop, i.id)),
          trailing: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [Text(qty(i.stock), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)), if (i.low) const Tag('Low stock')]),
        ),
        const Divider(), const SizedBox(height: 14),
        if (shop.can('items')) OutlinedButton(onPressed: () => push(context, GroupForm(shop, group: g)), child: const Text('Change sizes, colours and prices')),
      ]),
    );
  });
}

/// What is typed for one kind. Empty means the same as the price at the top.
class _Own {
  _Own(this.options, [this.item]) : sale = TextEditingController(text: editPaise(item?.sale)), buy = TextEditingController(text: editPaise(item?.buy)), count = TextEditingController(text: item == null ? '' : editMilli(item.lowAt)), barcode = TextEditingController(text: item?.barcode);
  final List<String> options;
  final Item? item;
  final TextEditingController sale, buy, barcode;
  /// The stock now for a new kind, or when to warn for one that is already there.
  final TextEditingController count;
  bool? on;
  void dispose() { sale.dispose(); buy.dispose(); count.dispose(); barcode.dispose(); }
}

/// Name what differs, list the choices, and there is one line for each mix of them. A line can be switched off when it is not sold.
class GroupForm extends StatefulWidget {
  const GroupForm(this.shop, {super.key, this.group});
  final Shop shop;
  final ItemGroup? group;
  @override
  State<GroupForm> createState() => _GroupFormState();
}

class _GroupFormState extends State<GroupForm> {
  static const _hints = [('Size', 'S, M, L, XL'), ('Colour', 'Red, Blue'), ('Material', 'Cotton, Silk')];
  static String _key(List<String> o) => o.join('\u0001').toLowerCase();
  static List<String> _words(String s) { final seen = <String>{}; return [for (final w in s.split(',')) if (w.trim().isNotEmpty && seen.add(w.trim().toLowerCase())) w.trim()]; }
  late final g = widget.group;
  late final Item? first = g?.items.firstOrNull;
  late final t = {for (final k in ['name', 'unit', 'hsn', 'category', 'description']) k: TextEditingController(text: k == 'name' ? g?.name : first?.j[k] as String? ?? (k == 'unit' ? 'pcs' : null))};
  final sale = TextEditingController(), buy = TextEditingController();
  late final names = [
    if (g != null) for (final (x, n) in g!.optionNames.indexed) (TextEditingController(text: n), TextEditingController(text: {for (final i in g!.items) i.options[x]}.join(', ')))
    else ...[(TextEditingController(text: 'Size'), TextEditingController()), (TextEditingController(text: 'Colour'), TextEditingController())],
  ];
  late final own = {for (final i in g?.items ?? const <Item>[]) _key(i.options): _Own(i.options, i)};
  late final before = [for (final (x, _) in (g?.optionNames ?? const <String>[]).indexed) {for (final i in g!.items) i.options[x].toLowerCase()}];
  late int gst = first?.gstBps ?? 0;
  late bool inclusive = first?.taxInclusive ?? false, batches = first?.trackBatches ?? false, online = first?.online ?? false, more = first?.hsn != null || first?.photoId != null || first?.j['category'] != null || first?.j['description'] != null;
  Uint8List? photo;
  @override
  void dispose() {
    for (final c in [...t.values, sale, buy, for (final n in names) ...[n.$1, n.$2]]) { c.dispose(); }
    for (final o in own.values) { o.dispose(); }
    super.dispose();
  }

  void again() => setState(() {});
  /// In a set that is already there, a mix nobody added before starts switched off, unless its size or colour is new.
  bool isOn(_Own o) => o.on ?? (g == null || o.item != null || [for (final (x, w) in o.options.indexed) x >= before.length || !before[x].contains(w.toLowerCase())].contains(true));
  int? price(TextEditingController c, TextEditingController all) => toPaise(c.text.trim().isNotEmpty ? c.text : all.text.trim().isNotEmpty ? all.text : '0');
  int? count(_Own o) => o.count.text.trim().isEmpty ? 0 : toMilli(o.count.text);

  @override
  Widget build(BuildContext context) {
    final used = [for (final n in names) if (n.$1.text.trim().isNotEmpty || _words(n.$2.text).isNotEmpty) (name: n.$1.text.trim(), values: _words(n.$2.text))];
    var mixes = used.isEmpty || used.any((u) => u.values.isEmpty) ? <List<String>>[] : [<String>[]];
    final size = used.fold(1, (n, u) => n * (u.values.isEmpty ? 1 : u.values.length));
    if (mixes.isNotEmpty && size <= 100) { for (final u in used) { mixes = [for (final m in mixes) for (final v in u.values) [...m, v]]; } } else { mixes = []; }
    final rows = [for (final m in mixes) own.putIfAbsent(_key(m), () => _Own(m))];
    final live = [for (final r in rows) if (isOn(r)) r], gone = [for (final i in g?.items ?? const <Item>[]) if (!live.any((r) => r.item?.id == i.id)) i];
    final empty = used.where((u) => u.values.isEmpty).firstOrNull;
    final problem = used.any((u) => u.name.isEmpty) ? 'Say what differs, such as Size.'
      : empty != null && used.length == names.length ? 'List the choices for ${empty.name}, with commas between.'
      : mixes.isEmpty && size > 100 ? 'That makes $size kinds. A set can have up to 100.'
      : mixes.isEmpty ? 'Say what differs, such as Size, and list the choices. Clear a row you do not need.'
      : live.isEmpty ? 'Leave at least one kind switched on.'
      : live.any((r) => price(r.sale, sale) == null || price(r.buy, buy) == null || count(r) == null) ? 'One of the prices or numbers is not right.' : null;
    return Scaffold(
      appBar: AppBar(title: Text(g == null ? 'Sizes and colours' : 'Change ${g!.name}')),
      body: Form(child: ListView(padding: const EdgeInsets.all(16), children: [
        TextBox('Name', t['name']!, required: true, max: 80, hint: 'Cotton T-shirt', auto: g == null),
        const Text('What differs, and the choices', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600)), const SizedBox(height: 10),
        for (final (x, n) in names.indexed) Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(flex: 2, child: Padding(padding: const EdgeInsets.only(bottom: 12), child: TextFormField(controller: n.$1, enabled: g == null, onChanged: (_) => again(), textCapitalization: TextCapitalization.sentences, inputFormatters: [LengthLimitingTextInputFormatter(30)], style: const TextStyle(fontSize: 17), decoration: InputDecoration(hintText: _hints[x].$1, isDense: true)))), const SizedBox(width: 8),
          Expanded(flex: 4, child: Padding(padding: const EdgeInsets.only(bottom: 12), child: TextFormField(controller: n.$2, onChanged: (_) => again(), textCapitalization: TextCapitalization.words, style: const TextStyle(fontSize: 17), decoration: InputDecoration(hintText: _hints[x].$2, isDense: true)))),
        ]),
        Hint('Put a comma between choices. ${g != null ? 'Taking a choice out archives those items; their history stays.' : 'Clear a row if only one thing differs.'}', gap: 6),
        if (g == null && names.length < 3) Align(alignment: Alignment.centerLeft, child: TextButton(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: () => setState(() => names.add((TextEditingController(), TextEditingController()))), child: const Text('Add something else that differs'))),
        const SizedBox(height: 10),
        Two(AmountBox(g == null ? 'Sale price' : 'Price for new ones', sale, onChanged: (_) => again()), AmountBox(g == null ? 'Purchase price' : 'Cost of new ones', buy, onChanged: (_) => again())),
        Two(TextBox('Unit', t['unit']!, required: true, max: 12, caps: TextCapitalization.none), Drop('GST', gst, {for (final r in {...gstRates, gst}) r: percent(r)}, (v) => setState(() => gst = v!))),
        if (rows.isNotEmpty) ...[
          Text('${live.length} ${live.length == 1 ? 'kind' : 'kinds'}', style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w600)),
          const Hint('Fill in a price only where it is different. Untick what you do not sell.', gap: 6),
          for (final r in rows) Container(key: ObjectKey(r), decoration: const BoxDecoration(border: Border(top: BorderSide(color: line))), padding: const EdgeInsets.only(top: 4, bottom: 6), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Material(type: MaterialType.transparency, child: CheckboxListTile(contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, value: isOn(r), onChanged: (v) => setState(() => r.on = v), title: Text(r.options.join(', '), style: TextStyle(color: isOn(r) ? body : muted)), secondary: r.item == null ? null : Text('${qty(r.item!.stock)} in stock', style: const TextStyle(color: muted)))),
            if (isOn(r)) ...[
              Two(AmountBox('Price', r.sale, gap: 10, onChanged: (_) => again()), AmountBox('Cost', r.buy, gap: 10, onChanged: (_) => again())),
              Two(QtyBox(r.item == null ? 'Stock now' : 'Warn at', r.count, gap: 10, onChanged: (_) => again()), Padding(padding: const EdgeInsets.only(bottom: 10), child: BarcodeBox(r.barcode, gap: 0))),
            ],
          ])),
          const Divider(), const SizedBox(height: 10),
        ],
        Tick('Sale price includes GST', inclusive, (v) => setState(() => inclusive = v)),
        Tick('Show in my online shop', online, (v) => setState(() => online = v)),
        Tick('Track batches and expiry dates', batches, (v) => setState(() => batches = v)),
        if (!more) TextButton(onPressed: () => setState(() => more = true), child: const Text('Add photo, HSN or category')),
        if (more) ...[
          PhotoBox(first?.photoId == null ? 'Photo' : 'Replace the photo', photo, (v) => setState(() => photo = v), size: 900),
          Two(TextBox('HSN or SAC', t['hsn']!, max: 8, type: TextInputType.number), TextBox('Category', t['category']!, max: 60)),
          TextBox('Description', t['description']!, max: 500, help: 'Shown to buyers in your online shop'),
        ],
        if (gone.isNotEmpty && problem == null) Notice('${[for (final i in gone) i.options.join(', ')].join('; ')} will be archived.', warn: true),
        if (problem != null && (t['name']!.text.isNotEmpty || g != null)) Hint(problem, gap: 10),
        SaveButton<Object?>(g != null ? 'Save changes' : 'Add ${live.isEmpty ? '' : '${live.length} '}${live.length == 1 ? 'item' : 'items'}', enabled: problem == null, onSave: (a) async => a.call(g == null ? 'POST' : 'PUT', '${widget.shop.base}/item-groups${g == null ? '' : '/${g!.id}'}', {
          for (final e in t.entries) e.key: e.value.text, 'optionNames': [for (final u in used) u.name], 'gstBps': gst, 'taxInclusive': inclusive, 'trackBatches': batches, 'online': online,
          'photoFileId': photo != null ? await a.photo(widget.shop.base, photo!) : first?.photoId,
          'variants': [for (final r in live) {
            'itemId': ?r.item?.id, 'options': r.item?.options ?? r.options, 'salePricePaise': price(r.sale, sale), 'purchasePricePaise': price(r.buy, buy), 'barcode': r.barcode.text, 'sku': r.item?.j['sku'] ?? '',
            'lowStockMilli': r.item == null ? 0 : count(r), if (r.item == null) 'openingMilli': count(r),
          }],
          if (gone.isNotEmpty) 'removeIds': [for (final i in gone) i.id],
        })),
      ])),
    );
  }
}
