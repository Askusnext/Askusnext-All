import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:share_plus/share_plus.dart';
import 'package:uuid/uuid.dart';

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../printer.dart';
import '../ui.dart';
import 'approvals.dart';
import 'counter.dart';
import 'khata.dart';
import 'monthly.dart';
import 'old.dart';
import 'orders.dart';
import 'pick.dart';
import 'read.dart';
import 'scan.dart';
import 'links.dart';
import 'shell.dart';
import 'tell.dart';

class BillsTab extends ConsumerStatefulWidget {
  const BillsTab(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<BillsTab> createState() => _BillsTabState();
}

class _BillsTabState extends ConsumerState<BillsTab> {
  String type = 'ALL', status = 'all', text = '';
  int offset = 0;
  void change(VoidCallback f) => setState(() { f(); offset = 0; });
  @override
  Widget build(BuildContext context) => Scaffold(
    floatingActionButton: type == 'REPEAT' || type == 'OLD' ? null : Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [
      FloatingActionButton.extended(heroTag: 'counter', backgroundColor: petrolSoft, foregroundColor: petrol, elevation: 1, onPressed: () => push(context, CounterScreen(widget.shop)), icon: const Icon(Icons.point_of_sale_outlined), label: const Text('Counter', style: TextStyle(fontFamily: 'AnekLatin', fontSize: 16, fontWeight: FontWeight.w600))), const SizedBox(height: 10),
      FloatingActionButton.extended(backgroundColor: petrol, foregroundColor: Colors.white, onPressed: () => push(context, BillForm(widget.shop, type: billLabel.containsKey(type) ? type : 'SALE')), icon: const Icon(Icons.add), label: const Text('New bill', style: TextStyle(fontFamily: 'AnekLatin', fontSize: 16, fontWeight: FontWeight.w600))),
    ]),
    body: Column(children: [
      const SizedBox(height: 8),
      Chips(type, {'ALL': 'All', 'SALE': 'Sales', 'PURCHASE': 'Purchases', 'DRAFTS': 'Drafts', if (widget.shop.can('bills')) 'REPEAT': 'Monthly', 'SALE_RETURN': 'Sale returns', 'PURCHASE_RETURN': 'Purchase returns', 'ESTIMATE': 'Estimates', 'OLD': 'Old bills'}, (v) => change(() => type = v)),
      if (!const {'DRAFTS', 'REPEAT', 'OLD'}.contains(type)) ...[
        SearchBox('Search bill number or name', (v) => change(() => text = v)),
        Chips(status, const {'all': 'Any status', 'unpaid': 'Not paid', 'paid': 'Paid', 'cancelled': 'Cancelled'}, (v) => change(() => status = v)),
      ],
      Expanded(child: switch (type) { 'DRAFTS' => drafts(), 'REPEAT' => MonthlyBills(widget.shop), 'OLD' => OldBills(widget.shop), _ => bills() }),
    ]),
  );

  Widget bills() => Load('${widget.shop.base}/bills?${query({'type': type == 'ALL' ? null : type, 'status': status, 'q': text, 'offset': '$offset'})}', keep: true, builder: (context, raw) {
    final rows = listOf((raw! as Json)['rows'], Bill.new);
    return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 150), children: [
      if (rows.isEmpty) text.isNotEmpty || type != 'ALL' || status != 'all' ? const Empty('No bills match', text: 'Try another search or filter.') : const Empty('No bills yet', text: 'Make a bill and the khata, stock and cashbook are updated with it.'),
      for (final b in rows) BillTile(widget.shop, b),
      Pages(offset, rows.length, (v) => setState(() => offset = v)),
    ]);
  });

  Widget drafts() => Load('${widget.shop.base}/drafts', builder: (context, raw) => ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(top: 8, bottom: 150), children: [
    if ((raw! as List).isEmpty) const Empty('No drafts', text: 'Start a bill and choose Save as draft to finish it later. A draft does not touch the khata, stock or cashbook.'),
    for (final d in listOf(raw, (j) => j)) ListTile(
      shape: const Border(top: BorderSide(color: line)), title: Typed(d['title'] as String, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text([billLabel[d['type']]!, niceDay(d['updatedAt'] as String), ?d['byName'] as String?].join(', ')),
      trailing: Row(mainAxisSize: MainAxisSize.min, children: [
        ConstrainedBox(constraints: const BoxConstraints(maxWidth: 110), child: Money(d['totalPaise'] as int)),
        IconButton(tooltip: tr('Delete draft'), icon: const Icon(Icons.delete_outline), onPressed: () => ask(context, ref, title: 'Delete this draft?', text: '${d['title']}, ${rupees(d['totalPaise'] as int)}.', action: 'Delete', done: 'Draft deleted', run: (a) => a.call<Object?>('DELETE', '${widget.shop.base}/drafts/${d['id']}'))),
      ]),
      // The draft is read first, so the form never changes under someone's hands.
      onTap: () => act(context, ref, (a) async { final full = await a.call<Json>('GET', '${widget.shop.base}/drafts/${d['id']}'); if (context.mounted) push<void>(context, BillForm(widget.shop, draft: full)).ignore(); }),
    ),
  ]));
}

class BillTile extends StatelessWidget {
  const BillTile(this.shop, this.b, {super.key, this.named = true});
  final Shop shop;
  final Bill b;
  final bool named;
  @override
  Widget build(BuildContext context) => ListTile(
    shape: const Border(top: BorderSide(color: line)), title: Text(named ? b.partyName : '${b.label} ${b.number}', maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text(named ? '${b.label} ${b.number}, ${niceDay(b.date)}' : niceDay(b.date)),
    trailing: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 120), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [Flexible(child: Money(b.total, strike: b.cancelled)), Fit(BillState(b))])),
    onTap: () => push(context, BillScreen(shop, b.id)),
  );
}

class BillState extends StatelessWidget {
  const BillState(this.b, {super.key});
  final Bill b;
  @override
  Widget build(BuildContext context) {
    return b.cancelled ? const Tag('Cancelled', ground: paper, color: muted) : b.type == 'ESTIMATE' ? const Tag('Estimate', ground: paper, color: muted) : b.left == 0 ? const Tag('Paid', ground: gotSoft, color: gotColor) : Tag('${rupees(b.left)} left');
  }
}

class BillScreen extends ConsumerWidget {
  const BillScreen(this.shop, this.id, {super.key});
  final Shop shop;
  final String id;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Load('${shop.base}/bills/$id', scroll: false, page: 'Bill', builder: (context, raw) {
    final b = Bill(raw! as Json);
    final j = b.j;
    // Someone whose role cannot change bills can still ask for it.
    final may = shop.can('bills');
    final orderId = j['purchaseOrderId'] as String?;
    void open(Widget w) => push<void>(context, w);
    return Scaffold(
      appBar: AppBar(title: const Text('Bill'), actions: [PopupMenuButton<VoidCallback>(tooltip: tr('More'), onSelected: (f) => f(), itemBuilder: (_) => [
        if (!b.cancelled && orderId == null) PopupMenuItem(value: () => open(BillForm(shop, edit: b)), child: const Text('Change')),
        if (b.type != 'ESTIMATE') PopupMenuItem(value: () => open(BillForm(shop, type: b.type, from: b)), child: const Text('Copy')),
        if (j['editedAt'] != null) PopupMenuItem(value: () => sheet<void>(context, 'Earlier versions', _Past(shop, id)), child: const Text('Earlier versions')),
        if (orderId != null && shop.can('orders')) PopupMenuItem(value: () => open(OrderScreen(shop, orderId)), child: const Text('Open its purchase order')),
        PopupMenuItem(value: () => act(context, ref, (a) => a.openFile('${shop.base}/bills/$id/pdf')), child: const Text('Open PDF')),
        if (b.type == 'SALE' && !b.cancelled && b.partyId != null && may) PopupMenuItem(value: () => sheet<void>(context, 'Repeat every month', MonthlyForm(shop, billId: id, first: nextMonth(b.date))), child: const Text('Repeat every month')),
        if (!b.cancelled) PopupMenuItem(value: () => !may ? askApproval(context, shop, kind: 'BILL_CANCEL', reason: 'Cancelling ${b.number} needs approval. When it is approved, its amount, payments and stock are taken back.', body: {'billId': id}) : ask(context, ref, title: 'Cancel ${b.number}?', text: 'The bill stays on record as cancelled. Its amount, payments and stock are taken back. This cannot be undone.', action: 'Cancel bill', done: 'Bill cancelled', run: (a) => a.call<Object?>('POST', '${shop.base}/bills/$id/cancel')), child: const Text('Cancel bill', style: TextStyle(color: gaveColor))),
      ])]),
      body: RefreshIndicator(onRefresh: () async => ref.invalidate(getProvider), child: ListView(padding: const EdgeInsets.all(16), children: [
        Text('${b.label} ${b.number}', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w600)),
        Text([niceDay(b.date), if (j['dueDate'] != null) 'due ${niceDay(j['dueDate'] as String)}', if (j['locationName'] != null) 'stock at ${j['locationName']}', if (j['editedAt'] != null) 'changed on ${niceDay(j['editedAt'] as String)}'].join(', '), style: const TextStyle(color: muted, fontSize: 16)),
        if (b.cancelled) const Padding(padding: EdgeInsets.only(top: 8), child: Text('Cancelled. It no longer counts in the khata, stock or cashbook.', style: TextStyle(color: gaveColor, fontWeight: FontWeight.w600, fontSize: 16))),
        const SizedBox(height: 10),
        InkWell(onTap: b.partyId == null ? null : () => push(context, PartyScreen(shop, b.partyId!)), child: Typed(b.partyName, style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600, color: b.partyId == null ? body : petrol))),
        if (j['referenceNo'] != null) Text('Their bill ${j['referenceNo']}', style: const TextStyle(color: muted, fontSize: 16)),
        const SizedBox(height: 10),
        for (final l in listOf(j['lines'], (x) => x)) Container(
          decoration: const BoxDecoration(border: Border(top: BorderSide(color: line))), padding: const EdgeInsets.symmetric(vertical: 9),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Typed(l['name'] as String, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
            Text('${qty(l['qtyMilli'] as int)} ${l['unit']} at ${rupees(l['pricePaise'] as int)}${(l['discountPaise'] as int) > 0 ? ', less ${rupees(l['discountPaise'] as int)}' : ''}, GST ${percent(l['gstBps'] as int)}', style: const TextStyle(color: muted)),
            if (l['batchNo'] != null) Text('Batch ${l['batchNo']}${l['expiryDate'] == null ? '' : ', expires ${niceDay(l['expiryDate'] as String)}'}', style: const TextStyle(color: muted)),
          ])), const SizedBox(width: 10), Money(l['totalPaise'] as int)]),
        ),
        const Divider(color: body, thickness: 2), const SizedBox(height: 6),
        if (j['couponCode'] != null) SumRow('Coupon ${j['couponCode']}, in the prices above', j['couponPaise'] as int),
        SumRow('Taxable amount', j['taxablePaise'] as int),
        for (final (k, f) in const [('IGST', 'igstPaise'), ('CGST', 'cgstPaise'), ('SGST', 'sgstPaise'), ('Round off', 'roundOffPaise')]) if (j[f] != 0) SumRow(k, j[f] as int),
        SumRow('Total', b.total, bold: true),
        if (b.type != 'ESTIMATE' && !b.cancelled) ...[
          for (final p in listOf(j['payments'], (x) => x)) SumRow('Paid ${niceDay(p['entryDate'] as String)}, ${p['mode'] == 'CASH' ? 'cash' : 'online'}', p['amountPaise'] as int),
          if (b.left > 0) SumRow('Left to pay', b.left, bold: true, color: gaveColor),
        ],
        if (j['notes'] != null) Padding(padding: const EdgeInsets.only(top: 10), child: Typed(j['notes'] as String, style: const TextStyle(color: muted, fontSize: 16))),
        if (j['fileId'] != null) ...[const SizedBox(height: 16), const Text('The bill on paper', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600)), const SizedBox(height: 8), Align(alignment: Alignment.centerLeft, child: Photo(shop, j['fileId'] as String))],
        const SizedBox(height: 16),
        if (b.left > 0 && b.type != 'ESTIMATE' && !b.cancelled) Padding(padding: const EdgeInsets.only(bottom: 10), child: FilledButton(onPressed: () => sheet<void>(context, 'Record payment', PayBill(shop, b)), child: const Text('Record payment'))),
        if (b.left > 0 && b.type == 'SALE' && b.partyId != null && !b.cancelled && linksReady(ref, shop)) Padding(padding: const EdgeInsets.only(bottom: 10), child: OutlinedButton(onPressed: () => sheet<void>(context, 'Payment link for ${b.number}', PayLinkForm(shop, billId: id, max: b.left)), child: const Text('Payment link'))),
        if (b.type == 'ESTIMATE') Padding(padding: const EdgeInsets.only(bottom: 10), child: FilledButton(onPressed: () => open(BillForm(shop, type: 'SALE', from: b)), child: const Text('Turn into sale bill'))),
        Row(children: [
          if (const {'SALE', 'ESTIMATE'}.contains(b.type) && !b.cancelled) ...[Expanded(child: OutlinedButton(onPressed: () => tell(context, shop, 'bills', id, always: true), child: const Text('Send message', textAlign: TextAlign.center))), const SizedBox(width: 10)],
          Expanded(child: OutlinedButton(onPressed: () => sheet<void>(context, 'Print bill', PrintBill(shop, id)), child: const Text('Print'))),
        ]),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(child: OutlinedButton(onPressed: () => act(context, ref, (a) async => SharePlus.instance.share(ShareParams(files: [XFile(await a.file('${shop.base}/bills/$id/pdf'), mimeType: 'application/pdf')]))), child: const Text('Share PDF'))),
          if (b.type == 'SALE' && !b.cancelled) ...[const SizedBox(width: 10), Expanded(child: OutlinedButton(onPressed: () => open(BillForm(shop, type: 'SALE_RETURN', from: b)), child: const Text('Return items')))],
        ]),
      ])),
    );
  });
}

/// What the bill said before each change.
class _Past extends StatelessWidget {
  const _Past(this.shop, this.id);
  final Shop shop;
  final String id;
  @override
  Widget build(BuildContext context) => Load('${shop.base}/bills/$id/revisions', scroll: false, builder: (context, raw) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    for (final r in listOf(raw, (j) => j)) ...[
      Text('Until ${when(r['createdAt'] as String)}, changed by ${r['byName'] ?? 'someone'}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
      Text('${(r['snapshot'] as Json)['partyName']}, dated ${niceDay((r['snapshot'] as Json)['billDate'] as String)}', style: const TextStyle(color: muted)),
      const SizedBox(height: 6),
      for (final l in listOf((r['snapshot'] as Json)['lines'], (j) => j)) SumRow('${l['name']}, ${qty(l['qtyMilli'] as int)} ${l['unit']}', l['totalPaise'] as int),
      SumRow('Total', (r['snapshot'] as Json)['totalPaise'] as int, bold: true),
      const SizedBox(height: 22),
    ],
  ]));
}

class PayBill extends StatefulWidget {
  const PayBill(this.shop, this.b, {super.key});
  final Shop shop;
  final Bill b;
  @override
  State<PayBill> createState() => _PayBillState();
}

class _PayBillState extends State<PayBill> {
  final clientId = const Uuid().v4();
  late final amount = TextEditingController(text: editPaise(widget.b.left));
  String mode = 'CASH', date = today();
  late final page = Navigator.of(context).context;
  @override
  void didChangeDependencies() { super.didChangeDependencies(); page; }
  @override
  void dispose() { amount.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    AmountBox('Amount', amount, big: true, required: true),
    Pick(mode, const {'CASH': 'Cash', 'ONLINE': 'Online'}, (v) => setState(() => mode = v)),
    DateBox('Date', date, (v) => setState(() => date = v!)),
    SaveButton<Object?>('Record payment', then: (_) { if (widget.b.type == 'SALE') tell(page, widget.shop, 'bills', widget.b.id); }, onSave: (a) => a.call('POST', '${widget.shop.base}/bills/${widget.b.id}/payments', {'clientId': clientId, 'amountPaise': toPaise(amount.text), 'mode': mode, 'entryDate': date})),
  ]));
}

class Line {
  Line({this.itemId, required this.name, this.hsn, required this.unit, required this.qtyMilli, required this.price, this.discount = 0, this.gstBps = 0, this.inclusive = false, this.batches = false, this.batchNo, this.expiry, this.sold, this.stock, this.usual, this.auto = false, this.doubt = false, this.paper});
  /// From a saved bill. [incoming] keeps the batch; otherwise it is only shown as where the goods were sold from.
  /// The coupon's part is taken out of the discount, because the coupon is worked out again. A return keeps it: that is what was paid.
  Line.of(Json l, {bool incoming = false, bool coupon = false}) : this(
    itemId: l['itemId'] as String?, name: l['name'] as String, hsn: l['hsn'] as String?, unit: l['unit'] as String, qtyMilli: l['qtyMilli'] as int, price: l['pricePaise'] as int, discount: (l['discountPaise'] as int) - (coupon ? 0 : l['couponPaise'] as int? ?? 0), gstBps: l['gstBps'] as int, inclusive: l['taxInclusive'] as bool,
    batches: l['trackBatches'] == true || l['batchNo'] != null, batchNo: incoming ? l['batchNo'] as String? : null, expiry: incoming ? l['expiryDate'] as String? : null, sold: incoming ? null : l['batchNo'] as String?,
  );
  /// Drafts are shared with the website, which keeps what was typed as text.
  Line.draft(Json l) : this(
    itemId: l['itemId'] as String?, name: l['name'] as String, hsn: l['hsn'] as String?, unit: l['unit'] as String, qtyMilli: toMilli(l['qty'] as String) ?? 0, price: toPaise(l['price'] as String) ?? 0, discount: toPaise(l['discount'] as String) ?? 0, gstBps: l['gstBps'] as int, inclusive: l['taxInclusive'] as bool,
    batches: l['batches'] == true, batchNo: _full(l['batchNo']), expiry: _full(l['expiryDate']), sold: _full(l['sold']), stock: l['stockMilli'] as int?, usual: l['base'] as int?, auto: l['auto'] == true, doubt: l['doubt'] == true, paper: _full(l['paper']),
  );
  /// Read from a photo of a supplier's bill.
  Line.read(Json l) : this(
    itemId: l['itemId'] as String?, name: l['itemName'] as String? ?? l['name'] as String, hsn: l['hsn'] as String?, unit: l['unit'] as String, qtyMilli: l['qtyMilli'] as int, price: l['pricePaise'] as int, discount: l['discountPaise'] as int, gstBps: l['gstBps'] as int, inclusive: l['taxInclusive'] as bool,
    batches: l['trackBatches'] == true || l['batchNo'] != null, batchNo: l['batchNo'] as String?, expiry: l['expiryDate'] as String?, doubt: l['doubtful'] == true,
    paper: l['itemName'] != null && (l['itemName'] as String).toLowerCase() != (l['name'] as String).toLowerCase() ? l['name'] as String : null,
  );
  /// One of an item, at the price it is sold or bought for.
  Line.item(Item i, {required bool sells}) : this(itemId: i.id, name: i.name, hsn: i.hsn, unit: i.unit, qtyMilli: 1000, price: sells ? i.sale : i.buy, usual: sells ? i.sale : i.buy, auto: true, gstBps: i.gstBps, inclusive: sells && i.taxInclusive, batches: i.trackBatches, stock: i.product ? i.stock : null);
  Line copy({int? qtyMilli, String? itemId, bool? batches}) => Line(itemId: itemId ?? this.itemId, name: name, hsn: hsn, unit: unit, qtyMilli: qtyMilli ?? this.qtyMilli, price: price, discount: discount, gstBps: gstBps, inclusive: inclusive, batches: batches ?? this.batches, batchNo: batchNo, expiry: expiry, sold: sold, stock: stock, usual: usual, auto: auto, doubt: doubt, paper: paper);
  static String? _full(Object? s) => s is String && s.isNotEmpty ? s : null;
  final String? itemId, hsn, batchNo, expiry, sold;
  final String name, unit;
  final int qtyMilli, price, discount, gstBps;
  /// The item's own price and stock, and whether the price still comes from there, so a price list may replace it.
  final int? stock, usual;
  final bool inclusive, batches, auto;
  /// Read from a photo and not sure, and what the paper says when our item has another name.
  final bool doubt;
  final String? paper;

  int priceIn(Map<String, int>? list) => !auto || itemId == null ? price : (list?[itemId]) ?? usual ?? price;
  int net(Map<String, int>? list) => (qtyMilli * priceIn(list) / 1000).round() - discount;
  bool fits(Map<String, int>? list) => qtyMilli > 0 && net(list) >= 0;
  ({int taxable, int tax, int total}) sum(bool inter, Map<String, int>? list, [int coupon = 0]) => taxLine(qtyMilli: qtyMilli, price: priceIn(list), discount: discount + coupon, inclusive: inclusive, gstBps: gstBps, interstate: inter);
  Json json(Map<String, int>? list, bool incoming) => {'itemId': itemId, 'name': name, 'hsn': hsn, 'unit': unit, 'qtyMilli': qtyMilli, 'pricePaise': priceIn(list), 'discountPaise': discount, 'gstBps': gstBps, 'taxInclusive': inclusive, if (incoming && batches && batchNo != null) ...{'batchNo': batchNo, 'expiryDate': ?expiry}};
  Json draft(Map<String, int>? list) => {'key': 0, 'itemId': itemId, 'name': name, 'hsn': hsn, 'unit': unit, 'qty': editMilli(qtyMilli), 'price': editPaise(priceIn(list)), 'discount': editPaise(discount), 'gstBps': gstBps, 'taxInclusive': inclusive, 'batches': batches, 'batchNo': batchNo ?? '', 'expiryDate': expiry ?? '', 'sold': sold ?? '', 'stockMilli': stock, 'base': usual, 'auto': auto, 'doubt': doubt, 'paper': ?paper};
}

bool sellsIn(String type) => type == 'SALE' || type == 'SALE_RETURN' || type == 'ESTIMATE';

/// A new bill, a copy or return [from] another one, an [edit] of a saved bill, or a [draft] taken up again.
class BillForm extends ConsumerStatefulWidget {
  const BillForm(this.shop, {super.key, this.type = 'SALE', this.party, this.from, this.edit, this.draft, this.read = false});
  final Shop shop;
  /// Starts with the photo of a supplier's bill.
  final bool read;
  final String type;
  final Party? party;
  final Bill? from, edit;
  final Json? draft;
  @override
  ConsumerState<BillForm> createState() => _BillFormState();
}

class _BillFormState extends ConsumerState<BillForm> {
  final clientId = const Uuid().v4();
  final walkIn = TextEditingController(), number = TextEditingController(), notes = TextEditingController(), part = TextEditingController(), code = TextEditingController();
  late String type = widget.type;
  late Party? picked = widget.party;
  late String? partyId = widget.party?.id;
  List<Line> lines = [];
  String date = today(), pay = 'full', mode = 'CASH';
  String? due, state, place;
  Coupon? coupon;
  /// The total before the coupon, kept from the last time the page was drawn.
  int before = 0;
  /// What was read from a photo, and the photo or PDF itself, which is saved with the bill.
  Json? read;
  ({Uint8List bytes, String type})? original;
  String? fileId;
  bool get sells => sellsIn(type);
  bool get incoming => type == 'PURCHASE' || type == 'SALE_RETURN';
  Bill? get edit => widget.edit;

  @override
  void initState() {
    super.initState();
    final source = widget.edit ?? widget.from, d = widget.draft?['data'] as Json?;
    String? full(String k) => d![k] is String && (d[k] as String).isNotEmpty ? d[k] as String : null;
    if (source != null) {
      final j = source.j;
      if (edit != null) { type = source.type; date = source.date; due = j['dueDate'] as String?; number.text = j['referenceNo'] as String? ?? ''; fileId = j['fileId'] as String?; code.text = j['couponCode'] as String? ?? ''; }
      partyId = source.partyId; place = j['locationId'] as String?; state = j['stateCode'] as String?;
      notes.text = j['notes'] as String? ?? '';
      if (partyId == null) walkIn.text = source.partyName;
      lines = listOf(j['lines'], (l) => Line.of(l, incoming: edit != null && incoming, coupon: type == 'SALE_RETURN'));
    } else if (d != null) {
      type = d['type'] as String; partyId = full('partyId'); date = full('billDate') ?? today(); due = full('dueDate'); state = full('stateCode'); place = full('locationId');
      walkIn.text = full('walkIn') ?? ''; number.text = full('referenceNo') ?? ''; notes.text = full('notes') ?? ''; part.text = full('part') ?? '';
      pay = full('pay') ?? 'full'; mode = full('mode') ?? 'CASH';
      lines = [for (final l in listOf(d['lines'], Line.draft)) if (l.name.trim().isNotEmpty) l];
      fileId = full('fileId'); read = d['read'] as Json?; coupon = d['coupon'] == null ? null : Coupon(d['coupon'] as Json); code.text = coupon?.code ?? '';
    }
    // A bill being changed keeps its coupon. The rule is fetched so the total follows the lines.
    WidgetsBinding.instance.addPostFrameCallback((_) { if (widget.read) { fromPaper(); } else if (edit != null && code.text.isNotEmpty) { apply(); } });
  }

  Future<void> apply() async {
    try {
      final k = Coupon(await ref.read(apiProvider).call<Json>('POST', '${widget.shop.base}/coupons/check', {'code': code.text.trim(), 'partyId': ?partyId, 'totalPaise': before, 'billId': ?edit?.id}));
      if (mounted) setState(() { coupon = k; code.text = k.code; });
    } on ApiError catch (e) { if (mounted) say(context, e.message, problem: true); }
  }

  /// What was read becomes an ordinary form: every value can be changed, and nothing is saved yet.
  Future<void> fromPaper() async {
    final r = await push<ReadPaper>(context, ReadScreen(widget.shop));
    if (r == null || !mounted) return;
    final j = r.read, supplier = j['supplier'] as Json?;
    setState(() {
      type = 'PURCHASE'; read = j; original = (bytes: r.bytes, type: r.type);
      if (supplier != null) { partyId = supplier['id'] as String; picked = null; }
      number.text = j['referenceNo'] as String? ?? number.text; date = j['billDate'] as String? ?? date; due = j['dueDate'] as String? ?? due;
      final got = listOf(j['lines'], Line.read);
      if (got.isNotEmpty) lines = got;
    });
  }

  /// Goods the shop has not had before. As items they are counted in stock from this bill on.
  Future<void> addAll(Api a) async {
    for (final l in [...lines]) {
      if (l.itemId != null) continue;
      final i = Item(await a.call<Json>('POST', '${widget.shop.base}/items', {'name': l.name, 'kind': 'PRODUCT', 'unit': l.unit, 'hsn': l.hsn, 'gstBps': l.gstBps, 'taxInclusive': false, 'trackBatches': l.batchNo != null, 'salePricePaise': 0, 'purchasePricePaise': l.price}));
      if (mounted) setState(() => lines = [for (final x in lines) identical(x, l) ? x.copy(itemId: i.id, batches: i.trackBatches) : x]);
    }
  }

  Future<(String, bool)> scanned(String barcode) async {
    try {
      final i = await byBarcode(ref.read(apiProvider), widget.shop, barcode);
      if (i == null) return ('No item has the barcode $barcode', false);
      final at = lines.indexWhere((l) => l.itemId == i.id), l = at < 0 ? Line.item(i, sells: sells) : lines[at].copy(qtyMilli: lines[at].qtyMilli + 1000);
      setState(() => at < 0 ? lines.add(l) : lines[at] = l);
      return ('${i.name}, ${qty(l.qtyMilli)} ${i.unit}', true);
    } on ApiError catch (e) { return (e.message, false); }
  }

  @override
  void dispose() {
    for (final c in [walkIn, number, notes, part, code]) { c.dispose(); }
    super.dispose();
  }

  Future<void> change(Map<String, int>? prices, [int? at]) async {
    final l = await sheet<Line>(context, at == null ? 'Add item' : 'Change item', LineForm(widget.shop, type: type, prices: prices, line: at == null ? null : lines[at]));
    if (l != null) setState(() => at == null ? lines.add(l) : lines[at] = l);
  }

  void setType(String t) => setState(() {
    if (sellsIn(t) != sells) {
      partyId = null; picked = null;
      // Purchase and sale prices differ, so items are chosen again.
      if (lines.isNotEmpty) { lines = []; say(context, 'Add the items again: purchase and sale prices are different.'); }
    }
    type = t;
    if (t != 'SALE') { coupon = null; code.clear(); }
  });

  @override
  Widget build(BuildContext context) {
    final shop = widget.shop, base = shop.base;
    final known = partyId == null || picked?.id == partyId ? null : ref.watch(getProvider('$base/parties/$partyId')).value as Json?;
    final party = partyId == null ? null : picked?.id == partyId ? picked : known == null ? null : Party(known);
    final listId = sells ? party?.priceListId : null;
    final list = listId == null ? null : ref.watch(getProvider('$base/price-lists/$listId')).value as Json?;
    final prices = list == null ? null : {for (final i in listOf(list['items'], (j) => j)) i['itemId'] as String: i['pricePaise'] as int};
    final where = state ?? party?.stateCode ?? shop.stateCode;
    final inter = where != null && shop.stateCode != null && where != shop.stateCode;
    final sums = [for (final l in lines) l.sum(inter, prices)];
    before = sums.fold(0, (s, x) => s + x.total);
    final k = type == 'SALE' ? coupon : null;
    final off = k != null && before >= k.least ? couponOff(percentBps: k.percentBps, amount: k.amount, most: k.most, total: before) : 0;
    final shares = couponShares([for (final (i, l) in lines.indexed) (net: l.net(prices), total: sums[i].total, inclusive: l.inclusive, gstBps: l.gstBps)], off);
    final after = off == 0 ? sums : [for (final (i, l) in lines.indexed) l.sum(inter, prices, shares[i])];
    final taxable = after.fold(0, (s, x) => s + x.taxable), tax = after.fold(0, (s, x) => s + x.tax);
    final total = ((taxable + tax) / 100).round() * 100;
    final paid = edit != null ? edit!.paid : type == 'ESTIMATE' || pay == 'none' ? 0 : pay == 'full' ? total : toPaise(part.text);
    final wrong = lines.where((l) => !l.fits(prices)).firstOrNull, noBatch = incoming ? lines.where((l) => l.batches && l.batchNo == null).firstOrNull : null;
    final problem = lines.isEmpty ? 'Add at least one item.'
      : wrong != null ? 'Check the quantity and discount of ${wrong.name}.'
      : noBatch != null ? 'Open ${noBatch.name} and write its batch number.'
      : partyId == null && !sells ? 'Choose a supplier.'
      : type == 'SALE' && code.text.trim().isNotEmpty && k == null ? 'Press Apply to use the coupon, or clear the box.'
      : k != null && before < k.least ? 'The coupon ${k.code} needs a bill of at least ${rupees(k.least)}.'
      : edit != null && total < edit!.paid ? '${rupees(edit!.paid)} is already paid, so the total cannot be less than that.'
      : paid == null || paid > total ? 'The amount paid must be between 0 and the bill total.'
      : partyId == null && type != 'ESTIMATE' && paid != total ? 'Choose a customer to leave an amount unpaid.' : null;
    final title = party?.name ?? (walkIn.text.trim().isEmpty ? lines.firstOrNull?.name ?? 'No name yet' : walkIn.text.trim());
    Json? sent;
    Future<String?> file(Api a) async => type != 'PURCHASE' || original == null ? fileId : await a.photo(base, original!.bytes, name: original!.type == 'application/pdf' ? 'bill.pdf' : 'bill.jpg');
    Future<Json> body(Api a) async => sent = {
      'couponCode': ?k?.code, 'fileId': ?await file(a), 'type': type, 'partyId': ?partyId, if (partyId == null) 'partyName': walkIn.text, 'billDate': date, 'dueDate': ?due, 'stateCode': ?state, 'referenceNo': number.text, 'notes': notes.text, 'locationId': ?place,
      if (edit == null) ...{'clientId': clientId, 'paidPaise': paid, if ((paid ?? 0) > 0) 'mode': mode, 'draftId': ?widget.draft?['id'] as String?},
      'lines': [for (final l in lines) l.json(prices, incoming)],
    };
    Future<Json> draft(Api a) async => {'type': type, 'title': title, 'totalPaise': total, 'data': {
      'type': type, 'partyId': partyId ?? '', 'walkIn': walkIn.text, 'billDate': date, 'dueDate': due ?? '', 'stateCode': state ?? '', 'referenceNo': number.text, 'notes': notes.text, 'locationId': place ?? '',
      'lines': [for (final l in lines) l.draft(prices)], 'pay': pay, 'part': part.text, 'mode': mode, 'coupon': k?.j, 'fileId': ?await file(a), if (type == 'PURCHASE') 'read': ?read,
    }};
    final found = type == 'PURCHASE' ? read : null, unknown = found == null ? 0 : lines.where((l) => l.itemId == null).length;
    final onPaper = found?['totalPaise'] as int?, from = found?['supplierName'] as String?;
    return Scaffold(
      appBar: AppBar(title: Text(edit != null ? 'Change ${edit!.number}' : type == 'ESTIMATE' ? 'New estimate' : 'New ${billLabel[type]!.toLowerCase()} bill'), actions: [
        if (edit == null) TextButton(onPressed: partyId == null && lines.isEmpty ? null : () async {
          final nav = Navigator.of(context), id = widget.draft?['id'];
          if (await act(context, ref, (a) async => a.call<Object?>(id == null ? 'POST' : 'PUT', '$base/drafts${id == null ? '' : '/$id'}', await draft(a)), done: 'Draft saved') && nav.mounted) nav.pop();
        }, child: const Text('Save as draft')),
      ]),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (edit == null) Drop('Bill type', type, billLabel, (v) => setType(v!)),
        if (type == 'PURCHASE' && edit == null && found == null) Padding(padding: const EdgeInsets.only(bottom: 16), child: OutlinedButton.icon(onPressed: fromPaper, icon: const Icon(Icons.photo_camera_outlined), label: const Text('Read from a photo'))),
        if (found != null) Container(
          margin: const EdgeInsets.only(bottom: 16), padding: const EdgeInsets.all(14), decoration: BoxDecoration(color: marigoldSoft, borderRadius: BorderRadius.circular(12)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            const Text('Check every line against the paper before you save', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
            Text('${lines.any((l) => l.doubt) ? 'Lines marked “Check this” were hard to read. ' : ''}Handwriting and creased paper are often read wrong.', style: const TextStyle(fontSize: 16)),
            for (final w in (found['warnings'] as List? ?? const []).cast<String>()) Padding(padding: const EdgeInsets.only(top: 6), child: Text(w, style: const TextStyle(fontSize: 16))),
            const SizedBox(height: 10),
            Wrap(spacing: 8, runSpacing: 8, children: [
              if (original != null && original!.type != 'application/pdf') OutlinedButton(style: OutlinedButton.styleFrom(backgroundColor: Colors.white), onPressed: () => push<void>(context, _Paper(original!.bytes)), child: const Text('See the photo')),
              OutlinedButton(style: OutlinedButton.styleFrom(backgroundColor: Colors.white), onPressed: fromPaper, child: const Text('Read another photo')),
            ]),
            if (unknown > 0 && shop.can('items')) ...[
              const SizedBox(height: 12),
              Text('${unknown == 1 ? 'One of these is' : '$unknown of these are'} not in your items, so stock is not counted. Correct the names first, then add them.', style: const TextStyle(fontSize: 16)), const SizedBox(height: 8),
              SaveButton<void>('Add to my items', busyLabel: 'Adding…', close: false, onSave: addAll, then: (_) { if (context.mounted) say(context, 'Added to your items. Set their sale prices in Items.'); }),
            ],
          ]),
        ),
        OpenBox(sells ? 'Customer' : 'Supplier', partyId == null ? null : party?.name ?? '…', hint: sells ? 'Walk-in customer' : null, onClear: sells ? () => setState(() { partyId = null; picked = null; }) : null, () async {
          final p = await pickParty(context, shop, sells ? 'CUSTOMER' : 'SUPPLIER', known: _details(found));
          if (p != null) setState(() { picked = p; partyId = p.id; });
        }),
        if (from != null && partyId == null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Align(alignment: Alignment.centerLeft, child: TextButton(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: () async {
          final p = await sheet<Party>(context, 'Add supplier', PartyForm(shop, type: 'SUPPLIER', known: _details(found)));
          if (p != null && mounted) setState(() { picked = p; partyId = p.id; });
        }, child: Text('Add $from as a new supplier')))),
        if (partyId == null && sells) TextBox('Name on bill', walkIn, hint: 'Cash sale', max: 120, caps: TextCapitalization.words),
        if (!sells) TextBox('Supplier’s bill number', number, max: 40),
        Two(DateBox('Bill date', date, (v) => setState(() { date = v!; if (due != null && due!.compareTo(date) < 0) due = null; })), DateBox('Due date', due, (v) => setState(() => due = v), clearable: true)),
        Drop<String?>('Place of supply', state, {null: states[party?.stateCode ?? shop.stateCode] ?? 'Same state', ...states}, (v) => setState(() => state = v)),
        if (type != 'ESTIMATE') PlaceDrop(shop, incoming ? 'Stock goes to' : 'Stock comes from', place, (v) => setState(() => place = v)),
        if (prices != null) Notice('Using the price list ${list!['name']}.'),
        const Text('Items', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600)),
        for (final (i, l) in lines.indexed) ListTile(
          contentPadding: EdgeInsets.zero, shape: const Border(bottom: BorderSide(color: line)), title: Typed(l.name),
          subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(['${qty(l.qtyMilli)} ${l.unit} at ${rupees(l.priceIn(prices))}', if (l.discount > 0) 'less ${rupees(l.discount)}', 'GST ${percent(l.gstBps)}', if (incoming && l.batchNo != null) 'batch ${l.batchNo}'].join(', ')),
            if (l.paper != null) Text('The paper says “${l.paper}”'),
            if (l.doubt) const Padding(padding: EdgeInsets.only(top: 3), child: Tag('Check this')),
            if (type == 'SALE' && edit == null && l.stock != null && l.qtyMilli > l.stock!) Padding(padding: const EdgeInsets.only(top: 3), child: Tag('Only ${qty(l.stock! < 0 ? 0 : l.stock!)} in stock')),
          ]), onTap: () => change(prices, i),
          trailing: Row(mainAxisSize: MainAxisSize.min, children: [ConstrainedBox(constraints: const BoxConstraints(maxWidth: 110), child: Money(sums[i].total)), IconButton(tooltip: tr('Remove ${l.name}'), icon: const Icon(Icons.close), onPressed: () => setState(() => lines.removeAt(i)))]),
        ),
        const SizedBox(height: 12),
        Two(OutlinedButton.icon(onPressed: () => change(prices), icon: const Icon(Icons.add), label: const Text('Add item')), OutlinedButton.icon(onPressed: () => push<void>(context, ScanScreen(onCode: scanned)), icon: const Icon(Icons.qr_code_scanner), label: const Text('Scan items'))),
        const SizedBox(height: 18),
        if (type == 'PURCHASE') ...[
          if (fileId != null && original == null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Align(alignment: Alignment.centerLeft, child: Photo(shop, fileId!, height: 90))),
          if (original?.type == 'application/pdf') Row(children: [const Expanded(child: Text('The PDF is saved with this bill', style: TextStyle(fontSize: 16))), TextButton(onPressed: () => setState(() => original = null), child: const Text('Remove'))])
          else PhotoBox(fileId == null ? 'Photo of the bill' : 'Replace the photo of the bill', original?.bytes, (v) => setState(() => original = v == null ? null : (bytes: v, type: 'image/jpeg'))),
        ],
        TextBox('Note on bill', notes, max: 500),
        if (type == 'SALE') k != null
          ? Padding(padding: const EdgeInsets.only(bottom: 16), child: Row(children: [Expanded(child: Text(off > 0 ? '${k.code} takes off ${rupees(off)}' : '${k.code} takes off nothing yet', style: const TextStyle(fontSize: 17))), TextButton(onPressed: () => setState(() { coupon = null; code.clear(); }), child: const Text('Remove'))]))
          : Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(child: TextBox('Coupon', code, max: 20, caps: TextCapitalization.characters, onChanged: (_) => setState(() {}))), const SizedBox(width: 10),
              SizedBox(height: 54, child: OutlinedButton(onPressed: code.text.trim().isEmpty || before == 0 ? null : apply, child: const Text('Apply'))),
            ]),
        Container(padding: const EdgeInsets.all(16), decoration: BoxDecoration(color: paper, borderRadius: BorderRadius.circular(12)), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SumRow('Taxable amount', taxable),
          if (tax > 0) SumRow(inter ? 'IGST' : 'CGST and SGST', tax),
          if (total != taxable + tax) SumRow('Round off', total - taxable - tax),
          const SizedBox(height: 6),
          Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [const Text('Total', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600)), const SizedBox(width: 16), Flexible(child: Money(total, size: 30, weight: FontWeight.w800))]),
          if (onPaper != null && (onPaper - total).abs() > 100) Padding(padding: const EdgeInsets.only(top: 10), child: Notice('The paper says ${rupees(onPaper)}. Look for a line that was read wrong or missed.', warn: true)),
          const SizedBox(height: 12),
          if (edit != null) Hint('${edit!.paid > 0 ? '${rupees(edit!.paid)} is already paid and stays as it is. ' : ''}The khata and stock are corrected when you save. The version from before is kept.')
          else if (type != 'ESTIMATE') ...[
            Pick(pay, const {'full': 'Fully paid', 'part': 'Part', 'none': 'Not paid'}, (v) => setState(() => pay = v)),
            if (pay == 'part') AmountBox('Amount paid', part, onChanged: (_) => setState(() {})),
            if (pay != 'none') Pick(mode, const {'CASH': 'Cash', 'ONLINE': 'Online'}, (v) => setState(() => mode = v)),
          ],
          if (problem != null) Hint(problem, gap: 10),
          SaveButton<Json>(edit != null ? 'Save changes' : 'Save bill', enabled: problem == null, close: edit != null, then: (b) { if (edit != null || !context.mounted) return; if (b['type'] == 'SALE') tell(context, shop, 'bills', b['id'] as String); Navigator.pushReplacement<void, void>(context, MaterialPageRoute(builder: (_) => BillScreen(shop, b['id'] as String))); },
            refused: (e) { if (e.code != 'APPROVAL') return false; askApproval(context, shop, kind: edit == null ? 'BILL' : 'BILL_EDIT', reason: e.message, body: {'bill': sent, 'billId': ?edit?.id}); return true; },
            onSave: (a) async => a.call(edit != null ? 'PUT' : 'POST', '$base/bills${edit == null ? '' : '/${edit!.id}'}', await body(a))),
        ])),
      ]),
    );
  }
}

Map<String, String?>? _details(Json? read) => read == null ? null : {'name': read['supplierName'] as String?, 'mobile': read['supplierMobile'] as String?, 'gstin': read['supplierGstin'] as String?};

/// The photo that was read, large enough to check the numbers against.
class _Paper extends StatelessWidget {
  const _Paper(this.bytes);
  final Uint8List bytes;
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('The bill on paper')), body: InteractiveViewer(maxScale: 6, child: Center(child: Image.memory(bytes))));
}

class LineForm extends ConsumerStatefulWidget {
  const LineForm(this.shop, {super.key, required this.type, this.prices, this.line});
  final Shop shop;
  final String type;
  final Map<String, int>? prices;
  final Line? line;
  @override
  ConsumerState<LineForm> createState() => _LineFormState();
}

class _LineFormState extends ConsumerState<LineForm> {
  // The same form also writes the lines of a purchase order.
  bool get order => widget.type == 'ORDER';
  final form = GlobalKey<FormState>();
  late final l = widget.line;
  late String? itemId = l?.itemId, hsn = l?.hsn, expiry = l?.expiry;
  late int gst = l?.gstBps ?? 0;
  late int? stock = l?.stock, usual = l?.usual;
  late bool inclusive = l?.inclusive ?? false, batches = l?.batches ?? false, auto = l?.auto ?? false;
  late String find = l?.name ?? '';
  late final name = TextEditingController(text: l?.name), unit = TextEditingController(text: l?.unit ?? 'pcs'), count = TextEditingController(text: l == null ? '1' : editMilli(l!.qtyMilli)), price = TextEditingController(text: editPaise(l?.priceIn(widget.prices))), discount = TextEditingController(text: editPaise(l?.discount)), batch = TextEditingController(text: l?.batchNo);
  bool get sells => sellsIn(widget.type);
  bool get incoming => widget.type == 'PURCHASE' || widget.type == 'SALE_RETURN';
  @override
  void dispose() {
    for (final c in [name, unit, count, price, discount, batch]) { c.dispose(); }
    super.dispose();
  }

  Future<void> scan() async {
    final code = await scanOne(context);
    if (code == null || !mounted) return;
    try {
      final i = await byBarcode(ref.read(apiProvider), widget.shop, code);
      if (!mounted) return;
      i == null ? say(context, 'No item has the barcode $code', problem: true) : choose(i);
    } on ApiError catch (e) { if (mounted) say(context, e.message, problem: true); }
  }

  int cost(Item i) => widget.prices?[i.id] ?? (sells ? i.sale : i.buy);
  void choose(Item i) => setState(() {
    itemId = i.id; hsn = i.hsn; name.text = i.name; unit.text = i.unit; gst = i.gstBps; inclusive = sells && i.taxInclusive;
    stock = i.product ? i.stock : null; usual = sells ? i.sale : i.buy; auto = true; batches = i.trackBatches; price.text = editPaise(cost(i));
  });

  @override
  Widget build(BuildContext context) {
    final short = widget.type == 'SALE' && stock != null && (toMilli(count.text) ?? 0) > stock!;
    return Form(key: form, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      TextBox('Item', name, required: true, max: 160, hint: 'Type a name, barcode or HSN', end: IconButton(tooltip: tr('Scan a barcode'), icon: const Icon(Icons.qr_code_scanner), onPressed: scan), onChanged: (v) => setState(() { find = v.trim(); itemId = null; stock = null; usual = null; auto = false; batches = false; })),
      if (itemId == null) Load('${widget.shop.base}/items?${query({'q': find, 'limit': '6'})}', scroll: false, keep: true, builder: (context, raw) {
        final match = listOf(raw, Item.new);
        return match.isEmpty ? const SizedBox() : Padding(padding: const EdgeInsets.only(bottom: 14), child: Wrap(spacing: 8, runSpacing: 4, children: [for (final i in match) ActionChip(label: Text('${i.name}, ${rupees(cost(i))}'), side: const BorderSide(color: line), onPressed: () => choose(i))]));
      }),
      Two(QtyBox('Quantity', count, required: true, onChanged: (_) => setState(() {})), TextBox('Unit', unit, required: true, max: 12, caps: TextCapitalization.none)),
      if (short) Notice('Only ${qty(stock! < 0 ? 0 : stock!)} ${unit.text} in stock${widget.shop.allowNegativeStock ? '' : ', so the bill cannot be saved with this many'}', warn: true),
      if (order) AmountBox('Price before GST', price, required: true, onChanged: (_) => auto = false) else Two(AmountBox('Price', price, required: true, onChanged: (_) => auto = false), AmountBox('Discount', discount)),
      Drop('GST', gst, {for (final r in {...gstRates, gst}) r: percent(r)}, (v) => setState(() => gst = v!)),
      if (batches && incoming) Two(TextBox('Batch number', batch, required: true, max: 40, caps: TextCapitalization.characters, help: widget.type == 'SALE_RETURN' && l?.sold != null ? 'Sold from ${l!.sold}' : null), DateBox('Expiry date', expiry, (v) => setState(() => expiry = v), clearable: true)),
      if (!order) Tick('Price includes GST', inclusive, (v) => setState(() => inclusive = v)),
      FilledButton(onPressed: () {
        if (!form.currentState!.validate()) return;
        final q = toMilli(count.text)!, p = toPaise(price.text)!, d = toPaise(discount.text) ?? 0;
        if (d > (q * p / 1000).round()) return say(context, 'The discount is more than the price.', problem: true);
        Navigator.pop(context, Line(itemId: itemId, name: name.text.trim(), hsn: hsn, unit: unit.text.trim(), qtyMilli: q, price: p, discount: d, gstBps: gst, inclusive: inclusive, batches: batches, batchNo: batch.text.trim().isEmpty ? null : batch.text.trim(), expiry: expiry, sold: l?.sold, stock: stock, usual: usual, auto: auto));
      }, child: Text(l != null ? 'Save item' : order ? 'Add to order' : 'Add to bill')),
    ]));
  }
}
