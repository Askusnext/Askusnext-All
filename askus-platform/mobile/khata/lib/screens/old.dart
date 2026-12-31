import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'bring.dart';
import 'khata.dart';
import 'shell.dart';

/// Bills from the app used before. They are here to look things up and never change a balance, stock or a report.
class OldBills extends ConsumerStatefulWidget {
  const OldBills(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<OldBills> createState() => _OldBillsState();
}

class _OldBillsState extends ConsumerState<OldBills> {
  String text = '';
  int offset = 0;
  @override
  Widget build(BuildContext context) => Column(children: [
    SearchBox('Bill number or name', (v) => setState(() { text = v; offset = 0; })),
    Expanded(child: Load('${widget.shop.base}/old-bills?${query({'q': text, 'offset': '$offset'})}', keep: true, builder: (context, raw) {
      final d = raw! as Json, rows = listOf(d['rows'], (j) => j), loads = listOf(d['loads'], (j) => j), may = widget.shop.can('bills');
      final bring = OutlinedButton(onPressed: () => push(context, BringScreen(widget.shop, 'bills')), child: const Text('Bring old bills from a file'));
      return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 100), children: [
        if (loads.isEmpty) Empty('No old bills', text: 'Bring the bills of your earlier app here, to look them up when a customer asks.', action: may ? bring : null)
        else ...[
          const Padding(padding: EdgeInsets.fromLTRB(16, 4, 16, 0), child: Hint('These came from another app. They do not count in balances, stock or reports.', gap: 10)),
          if (rows.isEmpty) const Empty('No old bills match'),
          for (final b in rows) ListTile(
            shape: const Border(top: BorderSide(color: line)), title: Typed(b['partyName'] as String, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text('${b['kind'] == 'SALE' ? 'Sale' : 'Purchase'} ${b['number']}, ${niceDay(b['billDate'] as String)}'),
            trailing: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 120), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [Flexible(child: Money(b['totalPaise'] as int)), Fit(Text(_left(b) > 0 ? '${rupees(_left(b))} left' : 'Paid', style: const TextStyle(color: muted)))])),
            onTap: () => sheet<void>(context, b['number'] as String, _Old(widget.shop, b)),
          ),
          Pages(offset, rows.length, (v) => setState(() => offset = v)),
          if (may) ...[
            const Heading('Files you brought in'),
            for (final l in loads) ListTile(
              shape: const Border(top: BorderSide(color: line)), title: Text('${l['billCount']} ${l['kind'] == 'SALE' ? 'sale' : 'purchase'} ${l['billCount'] == 1 ? 'bill' : 'bills'}'), subtitle: Typed('${when(l['createdAt'] as String)}, ${rupees(l['totalPaise'] as int)}'),
              trailing: OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask(context, ref, title: 'Take out these old bills?', text: '${l['billCount']} old bills from this file are removed. You can bring the file in again. Balances and stock do not change.', action: 'Take out', done: 'Old bills taken out', run: (a) => a.call<Object?>('DELETE', '${widget.shop.base}/old-bills/loads/${l['id']}')), child: const Text('Take out')),
            ),
            Padding(padding: const EdgeInsets.all(16), child: bring),
          ],
        ],
      ]);
    })),
  ]);
}

int _left(Json b) => (b['totalPaise'] as int) - (b['paidPaise'] as int);

class _Old extends StatelessWidget {
  const _Old(this.shop, this.b);
  final Shop shop;
  final Json b;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Align(alignment: Alignment.centerLeft, child: Money(b['totalPaise'] as int, size: 34, weight: FontWeight.w800)),
    Facts({'Name': b['partyName'] as String, 'Date': niceDay(b['billDate'] as String), 'Paid': rupees(b['paidPaise'] as int), 'Left to pay': _left(b) > 0 ? rupees(_left(b)) : null}),
    for (final l in listOf(b['lines'], (j) => j)) Padding(padding: const EdgeInsets.only(top: 10), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: Typed(l['name'] as String, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))), const SizedBox(width: 12), Typed([if (l['qtyMilli'] != null) qty(l['qtyMilli'] as int), if (l['pricePaise'] != null) rupees(l['pricePaise'] as int)].join(' × '), style: const TextStyle(fontSize: 16, color: muted))])),
    if (b['partyId'] != null) Padding(padding: const EdgeInsets.only(top: 18), child: OutlinedButton(onPressed: () { final nav = Navigator.of(context)..pop(); nav.push(MaterialPageRoute<void>(builder: (_) => PartyScreen(shop, b['partyId'] as String))); }, child: const Text('Open khata'))),
  ]);
}
