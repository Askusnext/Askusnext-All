import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'bills.dart';
import 'shell.dart';

/// Bills that are made again each month, for milk, tuition or rent.
class MonthlyBills extends ConsumerWidget {
  const MonthlyBills(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Load('${shop.base}/monthly-bills', builder: (context, raw) {
    final d = raw! as Json, rows = listOf(d['rows'], (j) => j);
    return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(top: 8, bottom: 100), children: [
      if (rows.isEmpty) const Empty('No monthly bills', text: 'For milk, tuition, rent or anything you sell every month. Open a sale bill and choose “Repeat every month”.'),
      for (final r in rows) () {
        final path = '${shop.base}/monthly-bills/${r['id']}', next = r['nextOn'] as String, due = next.compareTo(d['today'] as String) <= 0, last = r['lastBillId'] as String?, items = listOf(r['items'], (j) => j);
        return Container(decoration: const BoxDecoration(border: Border(top: BorderSide(color: line))), padding: const EdgeInsets.fromLTRB(16, 10, 4, 10), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(child: Typed(r['partyName'] as String, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600))),
            ConstrainedBox(constraints: const BoxConstraints(maxWidth: 120), child: Money(r['totalPaise'] as int)),
            PopupMenuButton<VoidCallback>(tooltip: tr('More'), onSelected: (f) => f(), itemBuilder: (_) => [
              PopupMenuItem(value: () => sheet<void>(context, 'Change monthly bill', MonthlyForm(shop, row: r)), child: const Text('Change')),
              if (last != null) ...[
                PopupMenuItem(value: () => push<void>(context, BillScreen(shop, last)), child: const Text('Open the last bill')),
                PopupMenuItem(value: () => act(context, ref, (a) => a.call<Object?>('PATCH', path, {'billId': last}), done: 'Next bills will be like the last one'), child: const Text('Copy from the last bill')),
              ],
              PopupMenuItem(value: () => act(context, ref, (a) => a.call<Object?>('POST', '$path/skip', {'dueOn': next}), done: 'This month was skipped'), child: const Text('Skip this month')),
              PopupMenuItem(value: () => ask(context, ref, title: 'Stop this monthly bill?', text: 'Bills already made stay as they are. No new ones are made.', action: 'Stop', done: 'Stopped', run: (a) => a.call<Object?>('DELETE', path)), child: const Text('Stop', style: TextStyle(color: gaveColor))),
            ]),
          ]),
          Typed([for (final i in items.take(3)) '${i['name']} ${qty(i['qtyMilli'] as int)} ${i['unit']}', if (items.length > 3) '+${items.length - 3}'].join(', '), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: muted, fontSize: 15)),
          Text('Next on ${niceDay(next)}${r['auto'] == true ? ', made by itself' : ', you make it'}', style: const TextStyle(color: muted, fontSize: 15)),
          if (r['problem'] != null) Padding(padding: const EdgeInsets.only(top: 8, right: 12), child: Notice(r['problem'] as String)),
          if (due) Padding(padding: const EdgeInsets.only(top: 8), child: Row(children: [
            FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(64, 44)), onPressed: () => act(context, ref, (a) => a.call<Object?>('POST', '$path/make', {'dueOn': next}), done: 'Bill made'), child: const Text('Make bill')), const SizedBox(width: 10),
            Tag(r['problem'] != null ? 'Not made' : 'Due today'),
          ])),
        ]));
      }(),
    ]);
  });
}

/// The same day of the next month, or its last day.
String nextMonth(String day) {
  final [y, m, d] = [for (final p in day.split('-')) int.parse(p)];
  final end = DateTime.utc(y, m + 2, 0);
  return isoDay(DateTime.utc(end.year, end.month, d < end.day ? d : end.day));
}

/// A new one is a copy of the bill it is started from.
class MonthlyForm extends StatefulWidget {
  const MonthlyForm(this.shop, {super.key, this.row, this.billId, this.first});
  final Shop shop;
  final Json? row;
  final String? billId, first;
  @override
  State<MonthlyForm> createState() => _MonthlyFormState();
}

class _MonthlyFormState extends State<MonthlyForm> {
  late String next = widget.row?['nextOn'] as String? ?? (widget.first == null || widget.first!.compareTo(today()) < 0 ? today() : widget.first!);
  late final within = TextEditingController(text: widget.row == null ? '7' : '${widget.row!['payWithin'] ?? ''}');
  late bool auto = widget.row?['auto'] as bool? ?? true;
  @override
  void dispose() { within.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final row = widget.row, days = int.tryParse(within.text), bad = within.text.isNotEmpty && (days == null || days > 90);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (row == null) const Hint('A bill just like this one is made every month, for the same customer, items and prices.'),
      DateBox('Next bill on', next, (v) => setState(() => next = v!), first: row != null && next.compareTo(today()) < 0 ? next : today()),
      if (int.parse(next.substring(8)) > 28) const Hint('In shorter months it is made on the last day.'),
      Padding(padding: const EdgeInsets.only(bottom: 16), child: TextField(controller: within, onChanged: (_) => setState(() {}), keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(3)], style: const TextStyle(fontSize: 17), decoration: InputDecoration(labelText: tr('Days to pay'), helperText: tr('Leave empty for no due date'), errorText: bad ? tr('Enter 0 to 90 days') : null))),
      Tick('Make it by itself', auto, (v) => setState(() => auto = v), hint: 'Early that morning. The customer’s khata and your stock are updated. Off means you get a reminder and make it with one tap.'),
      SaveButton<Object?>(row == null ? 'Repeat every month' : 'Save changes', enabled: !bad, onSave: (a) => a.call(row == null ? 'POST' : 'PATCH', '${widget.shop.base}/monthly-bills${row == null ? '' : '/${row['id']}'}', {'billId': ?widget.billId, 'nextOn': next, 'payWithin': days, 'auto': auto})),
    ]);
  }
}
