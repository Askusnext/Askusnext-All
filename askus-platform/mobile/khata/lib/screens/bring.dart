import 'dart:convert';

import 'package:dio/dio.dart' show FormData, MultipartFile;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'card.dart' show Heading2;

const _names = {
  'name': 'Item name', 'salePrice': 'Sale price', 'purchasePrice': 'Purchase price', 'stock': 'Stock now', 'unit': 'Unit', 'hsn': 'HSN code', 'gst': 'GST rate', 'barcode': 'Barcode', 'sku': 'Item code', 'category': 'Category', 'lowStock': 'Low stock level',
  'number': 'Bill number', 'date': 'Bill date', 'party': 'Customer or supplier', 'total': 'Bill total', 'paid': 'Amount paid', 'left': 'Amount left', 'item': 'Item name', 'qty': 'Quantity', 'rate': 'Price of one',
};

/// Items or old bills from another app: choose a file, check what was found, then save. [kind] is items or bills.
class BringScreen extends ConsumerStatefulWidget {
  const BringScreen(this.shop, this.kind, {super.key});
  final Shop shop;
  final String kind;
  @override
  ConsumerState<BringScreen> createState() => _BringScreenState();
}

class _BringScreenState extends ConsumerState<BringScreen> {
  ({String name, Uint8List bytes})? file;
  String type = 'SALE';
  Json? found;
  bool reading = false;
  bool get items => widget.kind == 'items';
  String get path => '${widget.shop.base}/import/${widget.kind}';

  FormData form([Json? columns, bool save = false]) => FormData.fromMap({'file': MultipartFile.fromBytes(file!.bytes, filename: 'sheet'), if (columns != null) 'columns': jsonEncode(columns), if (save) 'save': 'true', if (!items) 'type': type});
  Future<void> look([Json? columns]) async {
    setState(() => reading = true);
    Json? got;
    await act(context, ref, (a) async => got = await a.call<Json>('POST', path, form(columns)));
    if (mounted) setState(() { reading = false; if (got != null) { found = got; } else if (columns == null) { file = null; found = null; } });
  }

  Future<void> choose() async {
    try { final f = await ref.read(fileProvider)(const ['xlsx', 'csv']); if (f == null || !mounted) return; file = f; found = null; } catch (_) { if (mounted) say(context, 'The file could not be opened', problem: true); return; }
    await look();
  }

  Widget row(Json r) => items
    ? ListTile(shape: const Border(top: BorderSide(color: line)), title: Typed(r['name'] as String), subtitle: Typed([?r['category'] as String?, if (r['hsn'] != null) 'HSN ${r['hsn']}', ?r['barcode'] as String?, '${qty(r['openingMilli'] as int? ?? 0)} ${r['unit']}', percent(r['gstBps'] as int? ?? 0)].join(', ')), trailing: Money(r['salePricePaise'] as int? ?? 0, size: 16))
    : ListTile(shape: const Border(top: BorderSide(color: line)), title: Typed(r['partyName'] as String), subtitle: Text(['${r['number']}', niceDay(r['billDate'] as String), if (r['partyId'] == null) 'Not in your khata'].join(', ')), trailing: Money(r['totalPaise'] as int, size: 16));

  @override
  Widget build(BuildContext context) {
    final f = found, done = f?['saved'] as int?;
    return Scaffold(
      appBar: AppBar(title: Text(items ? 'Bring items from a file' : 'Bring old bills from a file')),
      body: done != null
        ? Center(child: Empty(done == 0 ? 'Nothing new was added' : items ? '$done ${done == 1 ? 'item' : 'items'} added' : '$done old ${done == 1 ? 'bill' : 'bills'} added', text: f!['problemCount'] == 0 ? 'Everything in the file is here now.' : 'Rows left out: ${f['problemCount']}', action: Column(spacing: 10, children: [FilledButton(onPressed: () => Navigator.pop(context), child: const Text('Done')), OutlinedButton(onPressed: () => setState(() { file = null; found = null; }), child: const Text('Another file'))])))
        : ListView(padding: const EdgeInsets.all(16), children: [
          Hint(items ? 'In your old app, download the item list or stock report as Excel or CSV. Then choose that file here.' : 'In your old app, download the sale or purchase report as Excel or CSV. The bills are kept to look up. They do not change balances or stock, so nothing is counted twice.'),
          if (!items) Pick(type, const {'SALE': 'Sale bills', 'PURCHASE': 'Purchase bills'}, (v) { setState(() => type = v); if (file != null) look(); }),
          if (reading) const Padding(padding: EdgeInsets.only(bottom: 12), child: Text('Reading the file…', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
          if (f == null) FilledButton(onPressed: reading ? null : choose, child: const Text('Choose a file'))
          else ...[
            Row(children: [const Icon(Icons.description_outlined, color: muted), const SizedBox(width: 8), Expanded(child: Typed(file!.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16))), TextButton(onPressed: reading ? null : choose, child: const Text('Other file'))]),
            ..._found(f),
          ],
        ]),
    );
  }

  List<Widget> _found(Json f) {
    final heads = (f['headings'] as List).cast<String>(), columns = f['columns'] as Json, must = f['must'] as List, need = f['need'] as List, ready = listOf(f['ready'], (j) => j), n = f['readyCount'] as int, wrong = listOf(f['problems'], (j) => j), bad = f['problemCount'] as int;
    return [
      const Heading2('1. Which column is what?'), const Hint('We matched the headings we know. Correct any that are wrong.', gap: 12),
      for (final k in (f['fields'] as List).cast<String>()) IgnorePointer(ignoring: reading, child: Drop<int?>(_names[k]!, columns[k] as int?, {null: need.contains(k) ? 'Choose a column' : must.contains(k) ? 'Choose' : 'Not in the file', for (final (i, h) in heads.indexed) if (h.isNotEmpty) i: h}, (v) { final c = {...columns}; if (v == null) { c.remove(k); } else { c[k] = v; } look(c); })),
      if (need.isEmpty) ...[
        const Heading2('2. Check what was read'), Text('$n ready.', style: const TextStyle(fontSize: 16)), if (n > ready.length) Text('The first ${ready.length} are shown', style: const TextStyle(color: muted)),
        const SizedBox(height: 8), for (final r in ready.take(50)) row(r),
        if (bad > 0) ...[
          Heading2(bad == 1 ? 'Look at this row' : 'Look at these $bad rows'),
          for (final p in wrong) Notice(['Row ${p['row']}', if (p['name'] != '') p['name'], p['reason']].join(': ')),
        ],
        const SizedBox(height: 16),
        SaveButton<Json>(items ? 'Add $n ${n == 1 ? 'item' : 'items'}' : 'Add $n old ${n == 1 ? 'bill' : 'bills'}', enabled: n > 0 && !reading, close: false, onSave: (a) => a.call('POST', path, form(columns, true)), then: (r) { if (mounted) setState(() => found = r); }),
      ],
    ];
  }
}
