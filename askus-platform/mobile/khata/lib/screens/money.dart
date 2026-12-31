import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:uuid/uuid.dart';

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'khata.dart';
import 'shell.dart';

const _in = ['Cash sale', 'Owner added money', 'Loan taken', 'Other income'];
const _expense = ['Rent', 'Electricity', 'Transport', 'Tea and food', 'Repairs', 'Phone and internet', 'Other'];
const _moved = ['Owner withdrawal', 'Bank deposit', 'Loan repayment'];

class RangeBar extends StatelessWidget {
  const RangeBar(this.from, this.to, this.onChanged, {super.key});
  final String from, to;
  final void Function(String, String) onChanged;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
    child: Row(children: [
      Expanded(child: DateBox('From', from, (v) => onChanged(v!, v.compareTo(to) > 0 ? v : to))), const SizedBox(width: 12),
      Expanded(child: DateBox('To', to, (v) => onChanged(v!.compareTo(from) < 0 ? v : from, v))),
    ]),
  );
}

class CashScreen extends ConsumerStatefulWidget {
  const CashScreen(this.shop, {super.key, this.expenses = false});
  final Shop shop;
  final bool expenses;
  @override
  ConsumerState<CashScreen> createState() => _CashScreenState();
}

class _CashScreenState extends ConsumerState<CashScreen> {
  String from = '${today().substring(0, 7)}-01', to = today();
  int offset = 0;
  @override
  Widget build(BuildContext context) {
    final x = widget.expenses;
    void add(bool into) => sheet<void>(context, into ? 'Money in' : x ? 'Add expense' : 'Money out', CashForm(widget.shop, into: into, expenses: x));
    return Scaffold(
      appBar: AppBar(title: Text(x ? 'Expenses' : 'Cashbook'), actions: [if (!x) TextButton(onPressed: () => push(context, ClosingScreen(widget.shop)), child: const Text('Daily closing'))]),
      bottomNavigationBar: SafeArea(child: Padding(padding: const EdgeInsets.all(12), child: Row(children: [
        if (!x) ...[Expanded(child: FilledButton(style: FilledButton.styleFrom(backgroundColor: gotColor), onPressed: () => add(true), child: const Text('Money in'))), const SizedBox(width: 12)],
        Expanded(child: FilledButton(style: FilledButton.styleFrom(backgroundColor: gaveColor), onPressed: () => add(false), child: Text(x ? 'Add expense' : 'Money out'))),
      ]))),
      body: Load('${widget.shop.base}/cash?${query({'from': from, 'to': to, 'offset': '$offset', if (x) 'kind': 'expense'})}', builder: (context, raw) {
        final d = raw! as Json;
        int v(String k) => d[k] as int;
        final rows = listOf(d['rows'], (j) => j);
        return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 20), children: [
          if (!x) Pair(('Cash in hand', v('cashInHandPaise'), null), ('Online balance', v('onlineBalancePaise'), null)),
          RangeBar(from, to, (a, b) => setState(() { from = a; to = b; offset = 0; })),
          Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 10), child: Row(spacing: 20, children: [
            if (!x) Text('In ${rupees(v('cashInPaise') + v('onlineInPaise'))}', style: const TextStyle(fontSize: 16, color: gotColor, fontWeight: FontWeight.w600)),
            Text('${x ? 'Spent' : 'Out'} ${rupees(v('cashOutPaise') + v('onlineOutPaise'))}', style: const TextStyle(fontSize: 16, color: gaveColor, fontWeight: FontWeight.w600)),
          ])),
          if (rows.isEmpty) Empty(x ? 'No expenses in this period' : 'No entries in this period', text: x ? 'Add rent, electricity, transport and other costs. They also go into your cashbook and profit report.' : 'Payments on bills and khata entries marked cash or online come here by themselves.'),
          for (final e in rows) ListTile(
            shape: const Border(top: BorderSide(color: line)), onTap: () => sheet<void>(context, e['category'] as String? ?? 'Cashbook entry', CashView(widget.shop, e, expenses: x)),
            title: Text(e['category'] as String? ?? (e['direction'] == 'IN' ? 'Money in' : 'Money out')),
            subtitle: Text([niceDay(e['entryDate'] as String), e['mode'] == 'CASH' ? 'cash' : 'online', ?e['note'] as String?, if (e['fileId'] != null) 'receipt'].join(', ')),
            trailing: Money(e['amountPaise'] as int, color: e['direction'] == 'IN' ? gotColor : gaveColor),
          ),
          Pages(offset, rows.length, (v) => setState(() => offset = v)),
        ]);
      }),
    );
  }
}

class CashView extends ConsumerWidget {
  const CashView(this.shop, this.e, {super.key, this.expenses = false});
  final Shop shop;
  final Json e;
  final bool expenses;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final into = e['direction'] == 'IN', source = e['source'] as String;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Align(alignment: Alignment.centerLeft, child: Money(e['amountPaise'] as int, size: 36, weight: FontWeight.w800, color: into ? gotColor : gaveColor)),
      Facts({'Date': niceDay(e['entryDate'] as String), 'Paid by': e['mode'] == 'CASH' ? 'Cash' : 'Online', 'Note': e['note'] as String?, 'Changed': e['replacesId'] == null ? null : 'This entry was edited'}),
      const SizedBox(height: 16),
      if (e['fileId'] != null) Padding(padding: const EdgeInsets.only(bottom: 16), child: Photo(shop, e['fileId'] as String)),
      if (source == 'MANUAL') Row(children: [
        Expanded(child: OutlinedButton(onPressed: () { final c = Navigator.of(context).context; Navigator.pop(context); sheet<void>(c, 'Edit entry', CashForm(shop, into: into, expenses: expenses, entry: e)); }, child: const Text('Edit'))), const SizedBox(width: 12),
        Expanded(child: OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask(context, ref, title: 'Delete this ${expenses ? 'expense' : 'entry'}?', text: 'It is taken out of the cashbook and the reports.', action: 'Delete', done: 'Deleted', leave: true, run: (a) => a.call<Object?>('DELETE', '${shop.base}/cash/${e['id']}')), child: const Text('Delete'))),
      ]) else if (source == 'CLOSING') OutlinedButton(onPressed: () { Navigator.pop(context); push(context, ClosingScreen(shop, day: e['entryDate'] as String)); }, child: const Text('Open that daily closing'))
      else Hint('This came from a ${source == 'BILL' ? 'bill' : source == 'STAFF' ? 'staff payment' : 'khata entry'}. Change it there and it changes here.'),
    ]);
  }
}

class CashForm extends StatefulWidget {
  const CashForm(this.shop, {super.key, required this.into, this.expenses = false, this.entry});
  final Shop shop;
  final bool into, expenses;
  final Json? entry;
  @override
  State<CashForm> createState() => _CashFormState();
}

class _CashFormState extends State<CashForm> {
  final clientId = const Uuid().v4();
  late final e = widget.entry;
  late final amount = TextEditingController(text: editPaise(e?['amountPaise'] as int?)), note = TextEditingController(text: e?['note'] as String?);
  late String category = e?['category'] as String? ?? (widget.into ? _in.first : _expense.first), mode = e?['mode'] as String? ?? 'CASH', date = e?['entryDate'] as String? ?? today();
  Uint8List? photo;
  @override
  void dispose() { amount.dispose(); note.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    AmountBox('Amount', amount, big: true, required: true),
    Drop('Type', category, {for (final c in {...widget.into ? _in : [..._expense, if (!widget.expenses) ..._moved], category}) c: c}, (v) => setState(() => category = v!)),
    Pick(mode, const {'CASH': 'Cash', 'ONLINE': 'Online'}, (v) => setState(() => mode = v)),
    DateBox('Date', date, (v) => setState(() => date = v!)),
    TextBox('Note', note, max: 500),
    PhotoBox(e?['fileId'] == null ? 'Photo of the receipt' : 'Replace the photo', photo, (v) => setState(() => photo = v)),
    SaveButton<Object?>(widget.expenses && e == null ? 'Add expense' : 'Save entry', color: widget.into ? gotColor : gaveColor, onSave: (a) async {
      final file = photo == null ? e == null ? null : e!['fileId'] as String? : await a.photo(widget.shop.base, photo!);
      return a.call(e == null ? 'POST' : 'PATCH', '${widget.shop.base}/cash${e == null ? '' : '/${e!['id']}'}', {
      if (e == null) 'clientId': clientId, 'direction': widget.into ? 'IN' : 'OUT', 'mode': mode, 'amountPaise': toPaise(amount.text), 'entryDate': date, 'category': category, 'note': note.text, 'fileId': ?file,
      });
    }),
  ]));
}

String _gap(int p) => p == 0 ? 'Matches' : '${rupees(p.abs())} ${p > 0 ? 'extra' : 'short'}';

/// Count the cash in the drawer and see if it matches the book.
class ClosingScreen extends ConsumerStatefulWidget {
  const ClosingScreen(this.shop, {super.key, this.day});
  final Shop shop;
  final String? day;
  @override
  ConsumerState<ClosingScreen> createState() => _ClosingScreenState();
}

class _ClosingScreenState extends ConsumerState<ClosingScreen> {
  late String day = widget.day ?? today();
  @override
  Widget build(BuildContext context) {
    final base = widget.shop.base;
    return Scaffold(
      appBar: AppBar(title: const Text('Daily closing')),
      body: ListView(padding: const EdgeInsets.only(top: 14, bottom: 30), children: [
        Padding(padding: const EdgeInsets.symmetric(horizontal: 8), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          IconButton(tooltip: tr('Previous day'), onPressed: () => setState(() => day = shiftDay(day, -1)), icon: const Icon(Icons.chevron_left)),
          Expanded(child: DateBox('Day', day, (v) => setState(() => day = v!), last: today())),
          IconButton(tooltip: tr('Next day'), onPressed: day.compareTo(today()) >= 0 ? null : () => setState(() => day = shiftDay(day, 1)), icon: const Icon(Icons.chevron_right)),
        ])),
        Load('$base/closings/$day', key: ValueKey(day), scroll: false, builder: (context, raw) {
          final d = raw! as Json, closed = d['closed'] as Json?;
          final out = d['cashOutPaise'] as int, moved = closed?['changedPaise'] as int? ?? 0;
          return Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            SumRow('Cash at the start', d['openingPaise'] as int), SumRow('Cash in', d['cashInPaise'] as int), SumRow('Cash out', -out),
            const Divider(color: body, thickness: 2, height: 14),
            SumRow('Cash that should be there', d['expectedPaise'] as int, bold: true),
            const SizedBox(height: 6),
            Hint('Online that day: ${rupees(d['onlineInPaise'] as int)} in, ${rupees(d['onlineOutPaise'] as int)} out. Check it against your bank app.'),
            if (closed == null) _Count(widget.shop, day, d['expectedPaise'] as int) else ...[
              SumRow('Counted', closed['countedPaise'] as int, bold: true),
              Text('${_gap((closed['countedPaise'] as int) - (closed['expectedPaise'] as int))}${closed['adjusted'] == true ? ', and written in the cashbook' : ''}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
              Hint(['Closed${closed['byName'] == null ? '' : ' by ${closed['byName']}'}', ?closed['note'] as String?].join('. ')),
              if (moved != 0) Notice('Entries of this day were changed after it was closed. The book moved by ${rupees(moved.abs())} ${moved > 0 ? 'up' : 'down'}.', warn: true),
              OutlinedButton(onPressed: () => ask(context, ref, title: 'Open this day again?', text: 'The count is taken back${closed['adjusted'] == true ? ', with the difference written in the cashbook' : ''}. You can then count again.', action: 'Open again', done: 'Day opened again', run: (a) => a.call<Object?>('DELETE', '$base/closings/$day')), child: const Text('Open this day again')),
            ],
          ]));
        }),
        const Heading('Days closed'),
        Load('$base/closings', scroll: false, builder: (context, raw) => (raw! as List).isEmpty ? const Empty('No day closed yet', text: 'Close each evening. A shortage is then found the same day, not at the end of the month.') : Column(children: [
          for (final p in listOf(raw, (j) => j)) ListTile(shape: const Border(top: BorderSide(color: line)), selected: p['dayDate'] == day, selectedTileColor: petrolSoft, title: Text(niceDay(p['dayDate'] as String)), subtitle: Text(_gap((p['countedPaise'] as int) - (p['expectedPaise'] as int))), trailing: Money(p['countedPaise'] as int), onTap: () => setState(() => day = p['dayDate'] as String)),
        ])),
      ]),
    );
  }
}

class _Count extends StatefulWidget {
  const _Count(this.shop, this.day, this.expected);
  final Shop shop;
  final String day;
  final int expected;
  @override
  State<_Count> createState() => _CountState();
}

class _CountState extends State<_Count> {
  final amount = TextEditingController(), note = TextEditingController();
  bool adjust = true;
  @override
  void dispose() { amount.dispose(); note.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final counted = toPaise(amount.text), diff = counted == null ? 0 : counted - widget.expected;
    return Container(padding: const EdgeInsets.all(16), decoration: BoxDecoration(color: paper, borderRadius: BorderRadius.circular(12)), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      TextField(controller: amount, onChanged: (_) => setState(() {}), keyboardType: TextInputType.phone, style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800), decoration: InputDecoration(labelText: tr('Cash you counted'), prefixText: '₹ ', helperText: tr('You can add up here, like 2000+350+45'))),
      const SizedBox(height: 14),
      if (counted != null) Semantics(liveRegion: true, child: Text(_gap(diff), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600))),
      if (diff != 0) Tick('Write the difference in the cashbook', adjust, (v) => setState(() => adjust = v), hint: 'Tomorrow then starts from the cash you really have'),
      const SizedBox(height: 10),
      TextBox('Note', note, max: 300),
      SaveButton<Object?>('Close ${niceDay(widget.day)}', enabled: counted != null, close: false, onSave: (a) => a.call('POST', '${widget.shop.base}/closings', {'dayDate': widget.day, 'countedPaise': counted, 'note': note.text, 'adjust': adjust && diff != 0})),
    ]));
  }
}
