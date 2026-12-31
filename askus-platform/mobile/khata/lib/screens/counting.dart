import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'khata.dart' show query;
import 'pick.dart';
import 'scan.dart';
import 'shell.dart';

/// Counting what is really on the shelf. When a count is finished the stock is corrected.
class CountsScreen extends ConsumerStatefulWidget {
  const CountsScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<CountsScreen> createState() => _CountsScreenState();
}

class _CountsScreenState extends ConsumerState<CountsScreen> {
  String? place;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Count stock')),
    body: Load('${widget.shop.base}/stock-counts', builder: (context, raw) {
      final rows = listOf(raw, (j) => j);
      return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 24), children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 20), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Hint('Count what is really on the shelf. When you finish, the stock here is corrected.'),
          PlaceDrop(widget.shop, 'Where are you counting?', place, (v) => setState(() => place = v)),
          SaveButton<Json>('Start counting', close: false, onSave: (a) => a.call('POST', '${widget.shop.base}/stock-counts', {'locationId': place}), then: (c) { if (context.mounted) push<void>(context, CountScreen(widget.shop, c['id'] as String)); }),
          const SizedBox(height: 12), const Hint('You can keep selling while you count, and more than one person can count together.', gap: 0),
        ])),
        if (rows.isEmpty) const Empty('No counts yet', text: 'Many shops count once a month, or one shelf each week.'),
        for (final c in rows) ListTile(
          shape: const Border(top: BorderSide(color: line)), onTap: () => push(context, CountScreen(widget.shop, c['id'] as String)),
          title: Typed('${niceDay(c['createdAt'] as String)}, ${c['locationName'] ?? tr('Shop')}'), subtitle: Text('${c['countedCount']} counted, ${c['differCount']} different'),
          trailing: c['status'] == 'OPEN' ? const Tag('Not finished') : _Worth(c['worthPaise'] as int, same: c['differCount'] == 0),
        ),
      ]);
    }),
  );
}

/// More or less than the books said, at purchase price.
class _Worth extends StatelessWidget {
  const _Worth(this.paise, {required this.same});
  final int paise;
  /// False with a worth of nothing is an item that has no purchase price.
  final bool same;
  @override
  Widget build(BuildContext context) => ConstrainedBox(constraints: const BoxConstraints(maxWidth: 120), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [
    Flexible(child: Money(paise.abs())), if (paise != 0 || same) Fit(Text(paise < 0 ? 'missing' : paise > 0 ? 'extra' : 'no difference', style: const TextStyle(color: muted))),
  ]));
}

class CountScreen extends ConsumerStatefulWidget {
  const CountScreen(this.shop, this.id, {super.key});
  final Shop shop;
  final String id;
  @override
  ConsumerState<CountScreen> createState() => _CountScreenState();
}

class _CountScreenState extends ConsumerState<CountScreen> {
  String show = 'all', text = '';
  int offset = 0;
  String get path => '${widget.shop.base}/stock-counts/${widget.id}';
  void change(VoidCallback f) => setState(() { f(); offset = 0; });

  Future<void> scan() async {
    final code = await scanOne(context);
    if (code == null || !mounted) return;
    Json? hit;
    if (!await act(context, ref, (a) async => hit = listOf((await a.call<Json>('GET', '$path?${query({'q': code})}'))['rows'], (j) => j).where((r) => r['barcode'] == code).firstOrNull) || !mounted) return;
    if (hit == null) { say(context, 'No item has the barcode $code'); } else { enter(hit!); }
  }

  void enter(Json row) => sheet<void>(context, row['name'] as String, _Enter(path, row));

  @override
  Widget build(BuildContext context) => Load('$path?${query({'show': show, 'q': text, 'offset': '$offset'})}', scroll: false, keep: true, page: 'Stock count', builder: (context, raw) {
    final c = raw! as Json, open = c['status'] == 'OPEN', rows = listOf(c['rows'], (j) => j);
    final counted = c['countedCount'] as int, differ = c['differCount'] as int, worth = c['worthPaise'] as int, left = (c['itemCount'] as int) - counted;
    return Scaffold(
      appBar: AppBar(title: Text(open ? 'Counting stock' : 'Stock count'), actions: [if (open) ...[IconButton(tooltip: tr('Scan a barcode'), icon: const Icon(Icons.qr_code_scanner), onPressed: scan), TextButton(onPressed: () => ask(context, ref, title: 'Stop this count?', text: 'What you counted is thrown away and the stock stays as it is.', action: 'Stop counting', done: 'Count stopped. Nothing was changed.', leave: true, run: (a) => a.call<Object?>('POST', '$path/drop')), child: const Text('Stop'))]]),
      bottomNavigationBar: !open ? null : SafeArea(child: Padding(padding: const EdgeInsets.all(12), child: FilledButton(onPressed: counted == 0 ? null : () => sheet<void>(context, 'Finish this count?', Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(differ == 0 ? 'Everything you counted is the same as in the books.' : 'The stock of $differ ${differ == 1 ? 'item' : 'items'} is corrected to what you counted.', style: const TextStyle(fontSize: 17)),
        if (left > 0) Text('$left not counted stay as they are.', style: const TextStyle(fontSize: 17)),
        const SizedBox(height: 16),
        SaveButton<Object?>('Finish and correct', onSave: (a) => a.call('POST', '$path/finish'), then: (_) { if (mounted) say(this.context, 'Stock corrected'); }),
      ])), child: const Text('Finish')))),
      body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 14, 16, 8), child: Wrap(spacing: 24, runSpacing: 8, children: [
          for (final (n, v) in [('Counted', open ? '$counted / ${c['itemCount']}' : '$counted'), ('Different', '$differ'), (worth < 0 ? 'Missing, at purchase price' : 'Extra, at purchase price', rupees(worth.abs()))])
            Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(n, style: const TextStyle(color: muted, fontSize: 14)), Typed(v, style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w800))]),
        ])),
        if (open) ...[
          SearchBox('Name, barcode or shelf', (v) => change(() => text = v)),
          Chips(show, const {'all': 'All', 'left': 'Not counted', 'done': 'Counted', 'differ': 'Different'}, (v) => change(() => show = v)),
        ],
        Expanded(child: Material(type: MaterialType.transparency, clipBehavior: Clip.hardEdge, child: ListView(padding: const EdgeInsets.only(bottom: 16), children: [
          if (rows.isEmpty) Empty(text.isNotEmpty ? 'No items match' : show == 'left' ? 'Everything is counted' : show == 'differ' ? 'No differences' : 'Nothing here yet', text: show == 'left' && text.isEmpty ? 'Press Finish to correct the stock.' : null),
          for (final r in rows) () {
            final n = r['countedMilli'] as int?, off = n == null ? 0 : n - (r['seenMilli'] as int);
            return ListTile(
              shape: const Border(top: BorderSide(color: line)), onTap: open ? () => enter(r) : null, title: Typed(r['name'] as String),
              subtitle: Text('In the books: ${qty((n == null ? r['stockMilli'] : r['seenMilli']) as int)} ${r['unit']}'),
              trailing: n == null ? (open ? const Text('Count', style: TextStyle(color: petrol, fontSize: 16, fontWeight: FontWeight.w600)) : null) : Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [
                Typed('${qty(n)} ${r['unit']}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)), if (off != 0) Tag('${off > 0 ? '+' : '−'}${qty(off.abs())}') else const Text('Same', style: TextStyle(color: muted)),
              ]),
            );
          }(),
          if (offset > 0 || rows.length == 100) Padding(padding: const EdgeInsets.all(16), child: Row(children: [
            if (offset > 0) OutlinedButton(onPressed: () => setState(() => offset -= 100), child: const Text('Back')), const Spacer(), if (rows.length == 100) OutlinedButton(onPressed: () => setState(() => offset += 100), child: const Text('Next')),
          ])),
        ]))),
      ]),
    );
  });
}

class _Enter extends StatefulWidget {
  const _Enter(this.path, this.row);
  final String path;
  final Json row;
  @override
  State<_Enter> createState() => _EnterState();
}

class _EnterState extends State<_Enter> {
  late final n = TextEditingController(text: widget.row['countedMilli'] == null ? '' : qty(widget.row['countedMilli'] as int));
  @override
  void initState() { super.initState(); n.selection = TextSelection(baseOffset: 0, extentOffset: n.text.length); }
  @override
  void dispose() { n.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final r = widget.row, unit = r['unit'], stock = r['stockMilli'] as int, v = toMilli(n.text), off = v == null ? 0 : v - stock, to = '${widget.path}/items/${r['id']}';
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Padding(padding: const EdgeInsets.only(bottom: 14), child: TextField(
        key: const Key('counted'), controller: n, autofocus: true, onChanged: (_) => setState(() {}), keyboardType: const TextInputType.numberWithOptions(decimal: true), inputFormatters: [LengthLimitingTextInputFormatter(10)], style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800),
        decoration: InputDecoration(labelText: tr('How many are there? ($unit)'), errorText: n.text.isNotEmpty && v == null ? tr('Enter a number like 12 or 2.5') : null),
      )),
      Notice('In the books: ${qty(stock)} $unit', warn: off != 0),
      if (off != 0) Padding(padding: const EdgeInsets.only(bottom: 14), child: Text(off > 0 ? '${qty(off)} extra' : '${qty(-off)} missing', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600))),
      SaveButton<Object?>('Save count', enabled: v != null, onSave: (a) => a.call('PUT', to, {'countedMilli': v})),
      if (r['countedMilli'] != null) Padding(padding: const EdgeInsets.only(top: 10), child: Consumer(builder: (context, ref, _) => OutlinedButton(onPressed: () async { final nav = Navigator.of(context); if (await act(context, ref, (a) => a.call<Object?>('PUT', to, {'countedMilli': null})) && nav.mounted) nav.pop(); }, child: const Text('Not counted')))),
    ]);
  }
}
