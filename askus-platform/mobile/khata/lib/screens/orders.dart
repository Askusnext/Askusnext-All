import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:share_plus/share_plus.dart';
import 'package:uuid/uuid.dart';

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'approvals.dart';
import 'bills.dart';
import 'pick.dart';
import 'shell.dart';

const _state = {'OPEN': 'Waiting for goods', 'PART': 'Part received', 'RECEIVED': 'Received', 'CANCELLED': 'Cancelled'};
bool _waits(Json o) => o['status'] == 'OPEN' || o['status'] == 'PART';
Tag _tag(Json o) => Tag(_state[o['status']]!, ground: _waits(o) ? marigoldSoft : paper);

/// What was ordered from suppliers, and what is still to come.
class OrdersScreen extends StatelessWidget {
  const OrdersScreen(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Purchase orders')),
    floatingActionButton: FloatingActionButton.extended(onPressed: () => push(context, OrderForm(shop)), icon: const Icon(Icons.add), label: const Text('New order', style: TextStyle(fontFamily: 'AnekLatin', fontSize: 16, fontWeight: FontWeight.w600))),
    body: Load('${shop.base}/purchase-orders', builder: (context, raw) => ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 90), children: [
      if ((raw! as List).isEmpty) const Empty('No purchase orders yet', text: 'Order from a supplier, send them the PDF, and receive the goods into stock when they come.'),
      for (final o in listOf(raw, (j) => j)) ListTile(
        shape: const Border(bottom: BorderSide(color: line)), onTap: () => push(context, OrderScreen(shop, o['id'] as String)),
        title: Typed(o['partyName'] as String), subtitle: Text([o['number'], niceDay(o['orderDate'] as String), if (o['expectedDate'] != null && _waits(o)) 'expected ${niceDay(o['expectedDate'] as String)}'].join(', ')),
        trailing: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 140), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [Flexible(child: Money(o['totalPaise'] as int)), Fit(_tag(o))])),
      ),
    ])),
  );
}

class OrderScreen extends ConsumerWidget {
  const OrderScreen(this.shop, this.id, {super.key});
  final Shop shop;
  final String id;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: const Text('Purchase order')),
    body: Load('${shop.base}/purchase-orders/$id', builder: (context, raw) {
      final o = raw! as Json;
      final path = '${shop.base}/purchase-orders/$id';
      final bills = listOf(o['bills'], (j) => j);
      return ListView(padding: const EdgeInsets.all(16), children: [
        Row(children: [Expanded(child: Text(o['number'] as String, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w600))), _tag(o)]),
        Facts({'Supplier': o['partyName'] as String, 'Mobile': o['partyMobile'] as String?, 'Ordered on': niceDay(o['orderDate'] as String), 'Expected by': niceDay(o['expectedDate'] as String?), 'Deliver to': o['locationName'] as String?, 'Note': o['notes'] as String?, 'Order total': rupees(o['totalPaise'] as int)}),
        const SizedBox(height: 16),
        if (_waits(o)) FilledButton(onPressed: () => sheet<void>(context, 'Receive goods', _Receive(shop, o)), child: const Text('Receive goods')),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(child: OutlinedButton(onPressed: () => act(context, ref, (a) async => SharePlus.instance.share(ShareParams(files: [XFile(await a.file('$path/pdf'), mimeType: 'application/pdf')]))), child: const Text('Send PDF'))),
          if (_waits(o)) ...[const SizedBox(width: 10), Expanded(child: OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask(context, ref, title: 'Cancel ${o['number']}?', text: '${o['status'] == 'PART' ? 'What already came stays in your stock. Nothing more is expected.' : 'Nothing more is expected from this order.'} Tell the supplier yourself.', action: 'Cancel order', done: 'Order cancelled', run: (a) => a.call<Object?>('POST', '$path/cancel')), child: const Text('Cancel order')))],
        ]),
        const SizedBox(height: 22), const Text('Items', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600)),
        for (final l in listOf(o['lines'], (j) => j)) ListTile(
          contentPadding: EdgeInsets.zero, shape: const Border(bottom: BorderSide(color: line)), title: Typed(l['name'] as String), subtitle: Text('${qty(l['qtyMilli'] as int)} ${l['unit']} at ${rupees(l['pricePaise'] as int)}'),
          trailing: Text('${qty(l['receivedMilli'] as int)} came', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
        ),
        if (bills.isNotEmpty) const Padding(padding: EdgeInsets.only(top: 22, bottom: 4), child: Text('Purchase bills', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600))),
        for (final b in bills) ListTile(contentPadding: EdgeInsets.zero, shape: const Border(bottom: BorderSide(color: line)), title: Text(b['number'] as String), subtitle: Text('${niceDay(b['billDate'] as String)}${b['cancelledAt'] != null ? ', cancelled' : ''}'), trailing: Money(b['totalPaise'] as int, strike: b['cancelledAt'] != null), onTap: () => push(context, BillScreen(shop, b['id'] as String))),
      ]);
    }),
  );
}

class _Come {
  _Come(this.l) : left = (l['qtyMilli'] as int) - (l['receivedMilli'] as int) {
    count.text = editMilli(left);
    price.text = editPaise(l['pricePaise'] as int);
  }
  final Json l;
  final int left;
  final count = TextEditingController(), price = TextEditingController(), batch = TextEditingController();
  String? expiry;
  int get got => count.text.trim().isEmpty ? 0 : toMilli(count.text) ?? -1;
}

class _Receive extends StatefulWidget {
  const _Receive(this.shop, this.o);
  final Shop shop;
  final Json o;
  @override
  State<_Receive> createState() => _ReceiveState();
}

class _ReceiveState extends State<_Receive> {
  final clientId = const Uuid().v4(), number = TextEditingController();
  late final rows = [for (final l in listOf(widget.o['lines'], (j) => j)) if ((l['receivedMilli'] as int) < (l['qtyMilli'] as int)) _Come(l)];
  String date = today(), pay = 'none';
  @override
  void dispose() {
    for (final r in rows) { r.count.dispose(); r.price.dispose(); r.batch.dispose(); }
    number.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final come = [for (final r in rows) if (r.got > 0) r];
    final ok = come.isNotEmpty && rows.every((r) => r.got >= 0 && r.got <= r.left && (r.price.text.trim().isEmpty || toPaise(r.price.text) != null));
    final total = (come.fold(0, (s, r) => s + taxLine(qtyMilli: r.got, price: toPaise(r.price.text) ?? 0, discount: 0, inclusive: false, gstBps: r.l['gstBps'] as int, interstate: false).total) / 100).round() * 100;
    return Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const Hint('Write what really came. Put 0 for anything that did not. A purchase bill is made from this.'),
      for (final r in rows) ...[
        Text(r.l['name'] as String, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
        Hint(r.got > r.left ? 'At most ${qty(r.left)} ${r.l['unit']} can come' : '${qty(r.left)} ${r.l['unit']} to come', gap: 10),
        Two(TextBox('Came', r.count, type: const TextInputType.numberWithOptions(decimal: true), onChanged: (_) => setState(() {})), AmountBox('Price', r.price, onChanged: (_) => setState(() {}))),
        if (r.l['trackBatches'] == true && r.got > 0) Two(TextBox('Batch number', r.batch, required: true, max: 40, caps: TextCapitalization.characters), DateBox('Expiry date', r.expiry, (v) => setState(() => r.expiry = v), clearable: true)),
      ],
      Two(DateBox('Bill date', date, (v) => setState(() => date = v!)), TextBox('Their bill number', number, max: 40)),
      Pick(pay, const {'none': 'Pay later', 'CASH': 'Paid cash', 'ONLINE': 'Paid online'}, (v) => setState(() => pay = v)),
      SumRow('Bill total', total, bold: true), const SizedBox(height: 12),
      SaveButton<Object?>('Receive and make bill', enabled: ok, onSave: (a) => a.call('POST', '${widget.shop.base}/purchase-orders/${widget.o['id']}/receive', {
        'clientId': clientId, 'billDate': date, 'referenceNo': number.text, if (pay != 'none') ...{'paidPaise': total, 'mode': pay},
        'lines': [for (final r in come) {'lineId': r.l['id'], 'qtyMilli': r.got, 'pricePaise': toPaise(r.price.text) ?? 0, if (r.batch.text.trim().isNotEmpty) ...{'batchNo': r.batch.text, 'expiryDate': ?r.expiry}}],
      })),
    ]));
  }
}

class OrderForm extends ConsumerStatefulWidget {
  const OrderForm(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<OrderForm> createState() => _OrderFormState();
}

class _OrderFormState extends ConsumerState<OrderForm> {
  final clientId = const Uuid().v4(), notes = TextEditingController();
  final lines = <Line>[];
  Party? party;
  String date = today();
  String? expected, place;
  @override
  void dispose() { notes.dispose(); super.dispose(); }

  Future<void> change([int? at]) async {
    final l = await sheet<Line>(context, at == null ? 'Add item' : 'Change item', LineForm(widget.shop, type: 'ORDER', line: at == null ? null : lines[at]));
    if (l != null) setState(() => at == null ? lines.add(l) : lines[at] = l);
  }

  @override
  Widget build(BuildContext context) {
    final base = widget.shop.base;
    final low = [for (final i in listOf(ref.watch(getProvider('$base/purchase-orders/reorder')).value, (j) => j)) if ((i['suggestedMilli'] as int) > 0 && !lines.any((l) => l.itemId == i['id'])) i];
    // Items last bought from the chosen supplier come first.
    final mine = party == null ? <Json>[] : [for (final i in low) if (i['lastSupplierId'] == party!.id) i];
    void add(List<Json> list) => setState(() => lines.addAll([for (final i in list) Line(itemId: i['id'] as String, name: i['name'] as String, hsn: i['hsn'] as String?, unit: i['unit'] as String, qtyMilli: i['suggestedMilli'] as int, price: i['purchasePricePaise'] as int, gstBps: i['gstBps'] as int)]));
    final sums = [for (final l in lines) l.sum(false, null).total];
    final total = (sums.fold(0, (s, x) => s + x) / 100).round() * 100;
    Json order() => {
      'clientId': clientId, 'partyId': party!.id, 'orderDate': date, 'expectedDate': ?expected, 'locationId': ?place, 'notes': notes.text,
      'lines': [for (final l in lines) {'itemId': l.itemId, 'name': l.name, 'hsn': l.hsn, 'unit': l.unit, 'qtyMilli': l.qtyMilli, 'pricePaise': l.price, 'gstBps': l.gstBps}],
    };
    return Scaffold(
      appBar: AppBar(title: const Text('New purchase order')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        OpenBox('Supplier', party?.name, () async { final p = await pickParty(context, widget.shop, 'SUPPLIER'); if (p != null) setState(() => party = p); }),
        Two(DateBox('Order date', date, (v) => setState(() => date = v!)), DateBox('Expected by', expected, (v) => setState(() => expected = v), clearable: true, first: date)),
        PlaceDrop(widget.shop, 'Deliver to', place, (v) => setState(() => place = v)),
        const Text('Items', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600)),
        for (final (i, l) in lines.indexed) ListTile(
          contentPadding: EdgeInsets.zero, shape: const Border(bottom: BorderSide(color: line)), title: Typed(l.name), subtitle: Text('${qty(l.qtyMilli)} ${l.unit} at ${rupees(l.price)}, GST ${percent(l.gstBps)}'), onTap: () => change(i),
          trailing: Row(mainAxisSize: MainAxisSize.min, children: [ConstrainedBox(constraints: const BoxConstraints(maxWidth: 110), child: Money(sums[i])), IconButton(tooltip: tr('Remove ${l.name}'), icon: const Icon(Icons.close), onPressed: () => setState(() => lines.removeAt(i)))]),
        ),
        const SizedBox(height: 12),
        OutlinedButton.icon(onPressed: change, icon: const Icon(Icons.add), label: const Text('Add item')),
        if (low.isNotEmpty) ...[
          const SizedBox(height: 22),
          Row(children: [const Expanded(child: Text('Running low', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600))), TextButton(onPressed: () => add(mine.isEmpty ? low : mine), child: Text(mine.isEmpty ? 'Add all' : 'Add ${mine.length} from ${party!.name.split(' ').first}'))]),
          for (final i in [...mine, for (final x in low) if (!mine.contains(x)) x].take(20)) ListTile(
            contentPadding: EdgeInsets.zero, shape: const Border(bottom: BorderSide(color: line)), title: Typed(i['name'] as String), subtitle: Text('${qty(i['stockMilli'] as int)} ${i['unit']} left${(i['onOrderMilli'] as int) > 0 ? ', ${qty(i['onOrderMilli'] as int)} on order' : ''}'),
            trailing: OutlinedButton(onPressed: () => add([i]), child: Text('Add ${qty(i['suggestedMilli'] as int)}')),
          ),
        ],
        const SizedBox(height: 20),
        TextBox('Note to supplier', notes, max: 500),
        SumRow('Total', total, bold: true),
        const Hint('An order does not change your khata or stock. Receiving the goods does.'),
        SaveButton<Json>('Save order', enabled: party != null && lines.isNotEmpty, close: false, refused: (e) { if (e.code != 'APPROVAL') return false; askApproval(context, widget.shop, kind: 'PURCHASE_ORDER', reason: e.message, body: {'order': order()}); return true; }, then: (o) { if (context.mounted) Navigator.pushReplacement<void, void>(context, MaterialPageRoute(builder: (_) => OrderScreen(widget.shop, o['id'] as String))); }, onSave: (a) => a.call('POST', '$base/purchase-orders', order())),
      ]),
    );
  }
}
