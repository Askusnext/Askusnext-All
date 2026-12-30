import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' show DateFormat;
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'bills.dart';
import 'khata.dart';
import 'pick.dart';
import 'shell.dart';

const _modes = {'CASH': 'Cash', 'ONLINE': 'Online'};
const _costs = ['Rent', 'Electricity', 'Phone and internet', 'Water', 'Loan repayment'];
String _short(String day) => DateFormat('d MMM').format(DateTime.parse(day));

/// One thing to pay: a cost that comes back every month, or a payment planned for a supplier.
class _Due {
  _Due.repeat(this.j) : repeat = true, on = j['nextOn'] as String, name = j['category'] as String;
  _Due.plan(this.j) : repeat = false, on = j['dueOn'] as String, name = j['partyName'] as String;
  final Json j;
  final bool repeat;
  final String on, name;
  int get paise => j['amountPaise'] as int;
  bool get auto => j['auto'] == true;
}

/// What the shop has to pay in the coming weeks.
class UpcomingScreen extends ConsumerWidget {
  const UpcomingScreen(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final base = '${shop.base}/upcoming';
    void add() => sheet<void>(context, 'Add a monthly cost', RepeatForm(shop));
    void plan() => sheet<void>(context, 'Plan a supplier payment', PlanForm(shop));
    return Scaffold(
      appBar: AppBar(title: const Text('Payments to come')),
      body: Load(base, builder: (context, raw) {
        final d = raw! as Json, now = d['today'] as String;
        final all = [...listOf(d['repeats'], _Due.repeat), ...listOf(d['planned'], _Due.plan)]..sort((a, b) => a.on.compareTo(b.on));
        final paid = listOf(d['paid'], (j) => j);
        int until(String day) => all.where((x) => x.on.compareTo(day) <= 0).fold(0, (s, x) => s + x.paise);
        final due = [for (final x in all) if (x.on.compareTo(now) <= 0) x], later = [for (final x in all) if (x.on.compareTo(now) > 0) x];
        Widget row(_Due x) => Container(
          decoration: const BoxDecoration(border: Border(top: BorderSide(color: line))),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            ListTile(
              title: Text(x.name), trailing: Money(x.paise),
              subtitle: Text([_short(x.on), if (x.repeat) 'every month${x.auto ? ', adds itself' : ''}' else x.j['billNumber'] != null ? 'bill ${x.j['billNumber']}' : 'supplier', ?x.j['note'] as String?].join(', ')),
              onTap: () => x.repeat ? sheet<void>(context, x.name, RepeatForm(shop, r: x.j)) : sheet<void>(context, x.name, _ChangeForm(shop, x.j)),
            ),
            if (!x.auto) Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 12), child: Row(children: [
              if (x.on.compareTo(now) < 0) const Tag('Late'),
              const Spacer(),
              if (x.repeat && x.on.compareTo(now) <= 0) TextButton(onPressed: () => act(context, ref, (a) => a.call<Object?>('POST', '$base/repeats/${x.j['id']}/skip', {'dueOn': x.on}), done: 'Skipped for this month'), child: const Text('Skip')),
              const SizedBox(width: 8),
              OutlinedButton(onPressed: () => sheet<void>(context, 'Paid to ${x.name}', _PayForm(shop, x)), child: const Text('Paid')),
            ])),
          ]),
        );
        return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 30), children: [
          if (all.isEmpty && paid.isEmpty) const Empty('Nothing planned yet', text: 'Add rent, electricity or a loan once and it comes back every month. Plan what you owe suppliers, so no date is missed.')
          else Figures([('To pay now', until(now)), ('Until ${_short(shiftDay(now, 7))}', until(shiftDay(now, 7))), ('Until ${_short(shiftDay(now, 30))}', until(shiftDay(now, 30)))]),
          Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 0), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            FilledButton(onPressed: add, child: const Text('Add a monthly cost')), const SizedBox(height: 10),
            OutlinedButton(onPressed: plan, child: const Text('Plan a supplier payment')),
          ])),
          if (due.isNotEmpty) ...[const Heading('To pay now'), for (final x in due) row(x)],
          for (final m in {for (final x in later) x.on.substring(0, 7)}) ...[Heading(DateFormat('MMMM yyyy').format(DateTime.parse('$m-01'))), for (final x in later) if (x.on.startsWith(m)) row(x)],
          if (paid.isNotEmpty) const Heading('Paid to suppliers'),
          for (final p in paid) ListTile(
            shape: const Border(top: BorderSide(color: line)), title: Text(p['partyName'] as String), trailing: Money(p['amountPaise'] as int),
            subtitle: Text(['Paid ${when(p['paidAt'] as String)}', if (p['billNumber'] != null) 'bill ${p['billNumber']}', ?p['note'] as String?].join(', ')),
            onTap: () => push(context, p['billId'] != null ? BillScreen(shop, p['billId'] as String) : PartyScreen(shop, p['partyId'] as String)),
          ),
        ]);
      }),
    );
  }
}

class RepeatForm extends ConsumerStatefulWidget {
  const RepeatForm(this.shop, {super.key, this.r});
  final Shop shop;
  final Json? r;
  @override
  ConsumerState<RepeatForm> createState() => _RepeatFormState();
}

class _RepeatFormState extends ConsumerState<RepeatForm> {
  late final r = widget.r;
  late final name = TextEditingController(text: r?['category'] as String?), amount = TextEditingController(text: editPaise(r?['amountPaise'] as int?)), note = TextEditingController(text: r?['note'] as String?);
  late String mode = r?['mode'] as String? ?? 'CASH', next = r?['nextOn'] as String? ?? today();
  late bool auto = r?['auto'] == true;
  @override
  void dispose() { name.dispose(); amount.dispose(); note.dispose(); super.dispose(); }
  static String nth(int n) => '$n${const {1: 'st', 2: 'nd', 3: 'rd', 21: 'st', 22: 'nd', 23: 'rd', 31: 'st'}[n] ?? 'th'}';
  @override
  Widget build(BuildContext context) {
    final path = '${widget.shop.base}/upcoming/repeats${r == null ? '' : '/${r!['id']}'}', was = r?['nextOn'] as String?;
    final day = was == next ? r!['monthDay'] as int : int.parse(next.substring(8));
    return Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (r == null && name.text.isEmpty) Padding(padding: const EdgeInsets.only(bottom: 12), child: Wrap(spacing: 8, children: [for (final c in _costs) ActionChip(backgroundColor: Colors.white, label: Text(c, style: const TextStyle(fontSize: 15)), onPressed: () => setState(() => name.text = c))])),
      TextBox('What for', name, required: true, max: 60, onChanged: (_) => setState(() {}), help: 'Loan repayments, bank deposits and owner withdrawals are not counted as expenses'),
      AmountBox('Amount', amount, required: true),
      DateBox('Next due on', next, (v) => setState(() => next = v!), first: was != null && was.compareTo(today()) < 0 ? was : today()),
      Hint('Then on the ${nth(day)} of every month${day > 28 ? ', or the last day of a shorter one' : ''}. You can change the amount each time you pay.'),
      Pick(mode, _modes, (v) => setState(() => mode = v)),
      Tick('Add it to the cashbook by itself', auto, (v) => setState(() => auto = v), hint: 'For costs that always go out on their day, like a bank instalment. Off means it waits until you press Paid.'),
      TextBox('Details', note, max: 300),
      SaveButton<Object?>(r == null ? 'Add monthly cost' : 'Save changes', onSave: (a) => a.call(r == null ? 'POST' : 'PUT', path, {'category': name.text.trim(), 'amountPaise': toPaise(amount.text), 'mode': mode, 'nextOn': next, 'auto': auto, 'note': note.text})),
      if (r != null) TextButton(style: TextButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask(context, ref, title: 'Stop ${r!['category']}?', text: 'It no longer comes back. What you already paid stays in the cashbook.', action: 'Stop it', leave: true, run: (a) => a.call<Object?>('DELETE', path)), child: const Text('Stop it')),
    ]));
  }
}

/// Whole rupees in every part, and what is left over in the last one.
List<int> splitPaise(int total, int n) {
  final each = total ~/ n ~/ 100 * 100;
  return [for (var i = 0; i < n; i++) i == n - 1 ? total - each * (n - 1) : each];
}

/// The same day of a later month, or that month's last day.
String monthsOn(String day, int n) {
  final d = DateTime.parse('${day}T00:00:00Z'), last = DateTime.utc(d.year, d.month + n + 1, 0).day;
  return isoDay(DateTime.utc(d.year, d.month + n, d.day < last ? d.day : last));
}

class PlanForm extends ConsumerStatefulWidget {
  const PlanForm(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<PlanForm> createState() => _PlanFormState();
}

class _PlanFormState extends ConsumerState<PlanForm> {
  final clientId = const Uuid().v4(), amount = TextEditingController(), times = TextEditingController(text: '1'), note = TextEditingController();
  Party? party;
  String? billId;
  String gap = 'month', first = shiftDay(today(), 7);
  @override
  void dispose() { amount.dispose(); times.dispose(); note.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final raw = party == null ? null : ref.watch(getProvider('${widget.shop.base}/bills?${query({'partyId': party!.id, 'type': 'PURCHASE', 'status': 'unpaid'})}')).value as Json?;
    final open = listOf(raw?['rows'], Bill.new);
    final paise = toPaise(amount.text) ?? 0, n = (int.tryParse(times.text) ?? 1).clamp(1, 36);
    final parts = [for (final (i, p) in splitPaise(paise, n).indexed) {'amountPaise': p, 'dueOn': gap == 'month' ? monthsOn(first, i) : shiftDay(first, (gap == 'week' ? 7 : 14) * i)}];
    return Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      OpenBox('Supplier', party?.name, () async {
        final p = await pickParty(context, widget.shop, 'SUPPLIER');
        if (p != null && mounted) setState(() { party = p; billId = null; if (p.balance < 0) amount.text = editPaise(-p.balance); });
      }),
      if (open.isNotEmpty) Drop<String?>('For which bill', billId, {null: 'No bill, just their khata', for (final b in open) b.id: '${b.j['referenceNo'] ?? b.number}, ${rupees(b.left)} left'}, (v) => setState(() { billId = v; if (v != null) amount.text = editPaise(open.firstWhere((b) => b.id == v).left); })),
      AmountBox('Amount in all', amount, required: true, onChanged: (_) => setState(() {})),
      Two(TextBox('Payments', times, type: TextInputType.number, max: 2, onChanged: (_) => setState(() {})), DateBox(n > 1 ? 'First one on' : 'Pay on', first, (v) => setState(() => first = v!), first: today())),
      if (n > 1) ...[
        Pick(gap, const {'week': 'Weekly', 'two': '2 weeks', 'month': 'Monthly'}, (v) => setState(() => gap = v)),
        if (paise > 0) Container(margin: const EdgeInsets.only(bottom: 16), padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8), decoration: BoxDecoration(color: paper, borderRadius: BorderRadius.circular(10)), child: Column(children: [for (final p in parts) SumRow(niceDay(p['dueOn']! as String), p['amountPaise']! as int)])),
      ],
      TextBox('Details', note, max: 300),
      SaveButton<Object?>(n > 1 ? 'Plan $n payments' : 'Plan payment', enabled: party != null && parts.every((p) => (p['amountPaise']! as int) > 0), onSave: (a) => a.call('POST', '${widget.shop.base}/upcoming/payments', {'clientId': clientId, 'partyId': party!.id, 'billId': ?billId, 'note': note.text, 'parts': parts})),
    ]));
  }
}

class _ChangeForm extends ConsumerStatefulWidget {
  const _ChangeForm(this.shop, this.p);
  final Shop shop;
  final Json p;
  @override
  ConsumerState<_ChangeForm> createState() => _ChangeFormState();
}

class _ChangeFormState extends ConsumerState<_ChangeForm> {
  late final amount = TextEditingController(text: editPaise(widget.p['amountPaise'] as int)), note = TextEditingController(text: widget.p['note'] as String?);
  late String due = widget.p['dueOn'] as String;
  @override
  void dispose() { amount.dispose(); note.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final p = widget.p, path = '${widget.shop.base}/upcoming/payments/${p['id']}', was = p['dueOn'] as String;
    return Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      AmountBox('Amount', amount, required: true),
      DateBox('Pay on', due, (v) => setState(() => due = v!), first: was.compareTo(today()) < 0 ? was : today()),
      TextBox('Details', note, max: 300),
      SaveButton<Object?>('Save changes', onSave: (a) => a.call('PUT', path, {'amountPaise': toPaise(amount.text), 'dueOn': due, 'note': note.text})), const SizedBox(height: 10),
      OutlinedButton(onPressed: () { Navigator.pop(context); push(context, p['billId'] != null ? BillScreen(widget.shop, p['billId'] as String) : PartyScreen(widget.shop, p['partyId'] as String)); }, child: Text(p['billId'] != null ? 'Open bill ${p['billNumber']}' : 'Open their khata')),
      TextButton(style: TextButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask(context, ref, title: 'Take it off the plan?', text: 'Nothing changes in ${p['partyName']}’s khata.', action: 'Take it off', leave: true, run: (a) => a.call<Object?>('DELETE', path)), child: const Text('Take it off the plan')),
    ]));
  }
}

class _PayForm extends StatefulWidget {
  const _PayForm(this.shop, this.d);
  final Shop shop;
  final _Due d;
  @override
  State<_PayForm> createState() => _PayFormState();
}

class _PayFormState extends State<_PayForm> {
  late final amount = TextEditingController(text: editPaise(widget.d.paise));
  late String mode = widget.d.j['mode'] as String? ?? 'CASH';
  String date = today();
  @override
  void dispose() { amount.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final d = widget.d, bill = d.j['billNumber'];
    return Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Hint(d.repeat ? 'It goes into the cashbook, and comes back next month.' : 'It goes into ${d.name}’s khata and the cashbook${bill == null ? '' : ', and on bill $bill'}.'),
      AmountBox('Amount', amount, big: true, required: true),
      Pick(mode, _modes, (v) => setState(() => mode = v)),
      DateBox('Date', date, (v) => setState(() => date = v!), last: today()),
      SaveButton<Object?>('Record payment', onSave: (a) => a.call('POST', '${widget.shop.base}/upcoming/${d.repeat ? 'repeats/${d.j['id']}/add' : 'payments/${d.j['id']}/pay'}', {if (d.repeat) 'dueOn': d.on, 'amountPaise': toPaise(amount.text), 'mode': mode, 'entryDate': date})),
    ]));
  }
}
