import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:uuid/uuid.dart';

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'bills.dart';
import 'orders.dart';
import 'shell.dart';

const _word = {'WAITING': 'Waiting', 'APPROVED': 'Approved', 'REJECTED': 'Rejected', 'WITHDRAWN': 'Taken back'};

/// Opens when the server says a thing needs someone's yes. The same form is sent as a request instead of being saved.
/// True when it was sent. With [stay] the page that asked stays open.
Future<bool> askApproval(BuildContext context, Shop shop, {required String kind, required String reason, required Json body, bool stay = false}) async {
  final sent = await sheet<bool>(context, 'This needs approval', _Ask(shop, kind, reason, body));
  if (sent != true || !context.mounted) return false;
  say(context, 'Sent for approval');
  if (stay) return true;
  // The bill or order is waiting now, so its form is left behind.
  final page = MaterialPageRoute<void>(builder: (_) => ApprovalsScreen(shop));
  if (kind == 'BILL_CANCEL') { await Navigator.push(context, page); } else { await Navigator.pushReplacement(context, page); }
  return true;
}

class _Ask extends StatefulWidget {
  const _Ask(this.shop, this.kind, this.reason, this.body);
  final Shop shop;
  final String kind, reason;
  final Json body;
  @override
  State<_Ask> createState() => _AskState();
}

class _AskState extends State<_Ask> {
  final clientId = const Uuid().v4(), note = TextEditingController();
  @override
  void dispose() { note.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Text(widget.reason, style: const TextStyle(fontSize: 17)), const SizedBox(height: 6),
    Hint(widget.kind == 'BILL_CANCEL' ? 'Nothing changes until it is approved.' : 'It is sent just as you filled it in. Nothing is saved until it is approved.'),
    TextBox('Why is it needed?', note, max: 300, auto: true, hint: 'Regular customer, bought ten'),
    SaveButton<Object?>('Ask for approval', busyLabel: 'Sending…', close: false, onSave: (a) => a.call('POST', '${widget.shop.base}/approvals', {'clientId': clientId, 'kind': widget.kind, 'note': note.text, ...widget.body}), then: (_) { if (context.mounted) Navigator.pop(context, true); }),
  ]);
}

/// What the team has asked for. Whoever may approve decides here; the others see their own requests.
class ApprovalsScreen extends StatelessWidget {
  const ApprovalsScreen(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Approvals'), actions: [if (shop.can('approve')) TextButton(onPressed: () => push(context, LimitsScreen(shop)), child: const Text('Set limits'))]),
    body: Load('${shop.base}/approvals', builder: (context, raw) {
      final d = raw! as Json, may = d['canApprove'] == true, rows = listOf(d['rows'], (j) => j);
      final past = [for (final r in rows) if (r['status'] != 'WAITING') r];
      return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 30), children: [
        if (rows.isEmpty) Empty('Nothing to approve', text: may ? 'When someone on your team goes above a limit you set, or wants to change or cancel a bill, it shows here.' : 'When something you do needs a yes from the owner, you can ask, and it shows here.'),
        for (final r in rows) if (r['status'] == 'WAITING') _Request(shop, r, may),
        if (past.isNotEmpty) const Heading('Decided'),
        for (final r in past) ListTile(
          shape: const Border(top: BorderSide(color: line)), title: Typed(r['title'] as String),
          subtitle: Text(['${r['askedByName'] ?? 'Someone'} asked${r['decidedAt'] == null ? '' : ', ${r['status'] == 'WITHDRAWN' ? 'taken back' : '${r['decidedByName'] ?? 'someone'} decided'} ${when(r['decidedAt'] as String)}'}', if (r['answer'] != null) '“${r['answer']}”'].join('\n')),
          trailing: Tag(_word[r['status']]!, ground: paper),
          onTap: r['billNumber'] != null && r['billId'] != null ? () => push(context, BillScreen(shop, r['billId'] as String)) : r['purchaseOrderId'] != null && shop.can('orders') ? () => push(context, OrderScreen(shop, r['purchaseOrderId'] as String)) : null,
        ),
      ]);
    }),
  );
}

class _Request extends ConsumerWidget {
  const _Request(this.shop, this.a, this.may);
  final Shop shop;
  final Json a;
  final bool may;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = a['payload'] as Json? ?? const {}, lines = listOf(p['lines'], (j) => j), kind = a['kind'] as String;
    final day = (p['billDate'] ?? p['orderDate']) as String?, mine = a['mine'] == true;
    void decide(bool yes) => sheet<void>(context, yes ? 'Approve this?' : 'Reject this?', _Decide(shop, a, yes));
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 14, 16, 0), padding: const EdgeInsets.all(16), decoration: BoxDecoration(border: Border.all(color: line), borderRadius: BorderRadius.circular(12)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Typed(a['title'] as String, style: const TextStyle(fontSize: 18, height: 1.3, fontWeight: FontWeight.w600)),
        Text('${mine ? 'You' : a['askedByName'] ?? 'Someone'} asked, ${when(a['createdAt'] as String)}', style: const TextStyle(color: muted)),
        const SizedBox(height: 8), Text(a['reason'] as String, style: const TextStyle(fontSize: 16)),
        if (a['note'] != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text('“${a['note']}”', style: const TextStyle(fontSize: 16))),
        if (kind != 'BILL' && kind != 'PURCHASE_ORDER' && a['billId'] != null) Align(alignment: Alignment.centerLeft, child: TextButton(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: () => push(context, BillScreen(shop, a['billId'] as String)), child: const Text('See the bill as it is now'))),
        if (lines.isNotEmpty) ...[
          Padding(padding: const EdgeInsets.only(top: 10, bottom: 4), child: Text([kind == 'BILL_EDIT' ? 'How it will be' : 'What is on it', if (day != null) 'dated ${niceDay(day)}', if (p['couponCode'] != null) 'coupon ${p['couponCode']}'].join(', '), style: const TextStyle(color: muted))),
          const Divider(),
          for (final l in lines) Padding(padding: const EdgeInsets.symmetric(vertical: 5), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: Text('${l['name']}, ${qty(l['qtyMilli'] as int)} ${l['unit']}', style: const TextStyle(fontSize: 16))), const SizedBox(width: 12),
            Text('${rupees(l['pricePaise'] as int)} each${(l['discountPaise'] as int? ?? 0) > 0 ? '\n${rupees(l['discountPaise'] as int)} off' : ''}', textAlign: TextAlign.right, style: const TextStyle(fontSize: 16)),
          ])),
          SumRow('Total with GST', a['amountPaise'] as int, bold: true),
        ],
        const SizedBox(height: 12),
        Row(spacing: 10, children: [
          if (may) ...[Expanded(child: FilledButton(onPressed: () => decide(true), child: const Text('Approve'))), Expanded(child: OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: gaveColor), onPressed: () => decide(false), child: const Text('Reject')))],
          if (mine) Expanded(child: OutlinedButton(onPressed: () => act(context, ref, (x) => x.call<Object?>('POST', '${shop.base}/approvals/${a['id']}/withdraw'), done: 'Request taken back'), child: const Text('Take back'))),
        ]),
      ]),
    );
  }
}

class _Decide extends StatefulWidget {
  const _Decide(this.shop, this.a, this.yes);
  final Shop shop;
  final Json a;
  final bool yes;
  @override
  State<_Decide> createState() => _DecideState();
}

class _DecideState extends State<_Decide> {
  final note = TextEditingController();
  @override
  void dispose() { note.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Text(widget.a['title'] as String, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)), const SizedBox(height: 4),
    Hint(widget.yes ? 'It is carried out right away, just as shown.' : '${widget.a['askedByName'] ?? 'They'} will be told. Nothing is saved.'),
    TextBox('Message', note, max: 300),
    SaveButton<Object?>(widget.yes ? 'Approve' : 'Reject', color: widget.yes ? null : gaveColor, onSave: (a) => a.call('POST', '${widget.shop.base}/approvals/${widget.a['id']}/${widget.yes ? 'approve' : 'reject'}', {'note': note.text})),
  ]);
}

/// Above these, someone without the right to approve has to ask first.
class LimitsScreen extends StatefulWidget {
  const LimitsScreen(this.shop, {super.key});
  final Shop shop;
  @override
  State<LimitsScreen> createState() => _LimitsScreenState();
}

class _LimitsScreenState extends State<LimitsScreen> {
  late final j = widget.shop.j;
  // A limit of 0 is a real choice here ("always ask"), so it is not shown as empty.
  static TextEditingController _c(Object? v) => TextEditingController(text: v == null ? '' : v == 0 ? '0' : editPaise(v as int));
  late final discount = _c(j['approveDiscountBps']), back = _c(j['approveReturnPaise']), buy = _c(j['approvePurchasePaise']);
  @override
  void dispose() { discount.dispose(); back.dispose(); buy.dispose(); super.dispose(); }
  int? of(TextEditingController c) => c.text.trim().isEmpty ? null : toPaise(c.text);
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Approval limits')),
    body: Form(child: ListView(padding: const EdgeInsets.all(20), children: [
      const Hint('When someone on your team goes above a limit, they can ask. You get a notification and decide. Owners, managers and roles with “Approve requests” are never stopped. Leave a box empty for no limit.'),
      Padding(padding: const EdgeInsets.only(bottom: 16), child: TextFormField(
        // A percentage has two decimals at most, the same as an amount.
        controller: discount, keyboardType: const TextInputType.numberWithOptions(decimal: true), style: const TextStyle(fontSize: 17),
        validator: (v) => v!.trim().isEmpty || (toPaise(v) ?? 10001) <= 10000 ? null : 'Enter a percentage from 0 to 100',
        decoration: InputDecoration(labelText: tr('Discount above'), suffixText: '%', helperText: tr('Counts both a discount and a price lower than the one saved for the item. Coupons do not count.'), helperMaxLines: 3),
      )),
      AmountBox('Sale return above', back), AmountBox('Purchase or purchase order above', buy),
      const Hint('Changing or cancelling a saved bill always needs approval from people who cannot do it themselves.'),
      SaveButton<Object?>('Save limits', close: false, then: (_) { if (context.mounted) say(context, 'Limits saved'); }, onSave: (a) => a.call('PATCH', widget.shop.base, {'approveDiscountBps': of(discount), 'approveReturnPaise': of(back), 'approvePurchasePaise': of(buy)})),
    ])),
  );
}
