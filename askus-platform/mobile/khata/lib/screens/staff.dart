import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:uuid/uuid.dart';

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import '../words.dart' show dates;
import 'shell.dart';
import 'shifts.dart';

const _marks = {'PRESENT': ('Present', petrol, Colors.white), 'HALF': ('Half', marigold, body), 'ABSENT': ('Absent', body, Colors.white), 'LEAVE': ('Leave', paperDeep, body)};

class StaffScreen extends ConsumerStatefulWidget {
  const StaffScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<StaffScreen> createState() => _StaffScreenState();
}

class _StaffScreenState extends ConsumerState<StaffScreen> {
  String day = today(), tab = 'marks';
  bool busy = false;
  Future<void> mark(List<Json> marks) async {
    if (busy) return;
    busy = true;
    await act(context, ref, (a) => a.call<Object?>('POST', '${widget.shop.base}/staff/attendance', {'dayDate': day, 'marks': marks}));
    busy = false;
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Staff')),
    floatingActionButton: FloatingActionButton.extended(backgroundColor: petrol, foregroundColor: Colors.white, onPressed: () => sheet<void>(context, 'Add staff', StaffForm(widget.shop)), icon: const Icon(Icons.person_add_alt), label: const Text('Add staff', style: TextStyle(fontFamily: 'AnekLatin', fontSize: 16, fontWeight: FontWeight.w600))),
    body: Column(children: [Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 8), child: Pick(tab, const {'marks': 'Attendance', 'shifts': 'Shifts and times'}, (v) => setState(() => tab = v), gap: 0)), Expanded(child: tab == 'shifts' ? ShiftsView(widget.shop) : Load('${widget.shop.base}/staff?to=$day', builder: (context, raw) {
      final all = listOf(raw, Employee.new);
      final left = [for (final e in all) if (e.status == null && e.joinedOn.compareTo(day) <= 0) e];
      return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(top: 14, bottom: 90), children: [
        Padding(padding: const EdgeInsets.symmetric(horizontal: 8), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          IconButton(tooltip: tr('Previous day'), onPressed: () => setState(() => day = shiftDay(day, -1)), icon: const Icon(Icons.chevron_left)),
          Expanded(child: DateBox('Attendance for', day, (v) => setState(() => day = v!), last: today())),
          IconButton(tooltip: tr('Next day'), onPressed: day.compareTo(today()) >= 0 ? null : () => setState(() => day = shiftDay(day, 1)), icon: const Icon(Icons.chevron_right)),
        ])),
        if (left.length > 1) Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 12), child: OutlinedButton(onPressed: () => mark([for (final e in left) {'employeeId': e.id, 'status': 'PRESENT'}]), child: Text('Mark ${left.length} present'))),
        if (all.isEmpty) const Empty('No staff yet', text: 'Mark attendance each day and the salary due is worked out for you.'),
        for (final e in all) DecoratedBox(
          decoration: const BoxDecoration(border: Border(top: BorderSide(color: line))),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            ListTile(title: Typed(e.name), subtitle: Text(e.due >= 0 ? 'Salary due ${rupees(e.due)}' : 'Paid ahead ${rupees(-e.due)}'), trailing: const Icon(Icons.chevron_right), onTap: () => push(context, EmployeeScreen(widget.shop, e.id))),
            Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 12), child: e.joinedOn.compareTo(day) > 0 ? Text('Joined ${niceDay(e.joinedOn)}', style: const TextStyle(color: muted)) : Row(spacing: 6, children: [
              for (final m in _marks.entries) Expanded(child: Semantics(selected: e.status == m.key, child: OutlinedButton(
                style: OutlinedButton.styleFrom(padding: EdgeInsets.zero, backgroundColor: e.status == m.key ? m.value.$2 : null, foregroundColor: e.status == m.key ? m.value.$3 : muted),
                onPressed: () => mark([{'employeeId': e.id, 'status': e.status == m.key ? null : m.key}]),
                child: FittedBox(child: Text(m.value.$1)),
              ))),
            ])),
          ]),
        ),
      ]);
    }))]),
  );
}

class EmployeeScreen extends ConsumerStatefulWidget {
  const EmployeeScreen(this.shop, this.id, {super.key});
  final Shop shop;
  final String id;
  @override
  ConsumerState<EmployeeScreen> createState() => _EmployeeScreenState();
}

class _EmployeeScreenState extends ConsumerState<EmployeeScreen> {
  DateTime month = DateTime.parse('${today().substring(0, 7)}-01');
  String get base => '${widget.shop.base}/staff';
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Staff')),
    body: Load('$base/${widget.id}?to=${isoDay(month)}', builder: (context, raw) {
      final e = Employee(raw! as Json);
      final count = e.j['month'] as Json;
      final marks = {for (final m in listOf(e.j['marks'], (j) => j)) int.parse((m['dayDate'] as String).substring(8, 10)): m['status'] as String};
      final days = DateTime(month.year, month.month + 1, 0).day, lead = month.weekday % 7;
      final now = isoDay(month).substring(0, 7) == today().substring(0, 7);
      return ListView(padding: const EdgeInsets.all(16), children: [
        Typed(e.name, style: const TextStyle(fontSize: 23, height: 1.25, fontWeight: FontWeight.w600)),
        Text('${rupees(e.salary)} a ${e.monthly ? 'month' : 'day'}, joined ${niceDay(e.joinedOn)}', style: const TextStyle(color: muted, fontSize: 16)),
        const SizedBox(height: 8),
        Text(e.due >= 0 ? 'Salary due today' : 'Paid ahead', style: const TextStyle(color: muted, fontSize: 16)),
        Align(alignment: Alignment.centerLeft, child: Money(e.due.abs(), size: 34, weight: FontWeight.w800)),
        const SizedBox(height: 12),
        FilledButton(onPressed: () => sheet<void>(context, 'Pay or adjust', PayForm(widget.shop, e)), child: const Text('Pay or adjust')),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(child: OutlinedButton(onPressed: () => sheet<void>(context, 'Edit staff', StaffForm(widget.shop, e: e)), child: const Text('Edit'))), const SizedBox(width: 12),
          Expanded(child: OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: gaveColor), onPressed: () async {
            final nav = Navigator.of(context);
            if (!await confirm(context, 'Remove ${e.name}?', 'Past payments stay in your reports.', 'Remove') || !context.mounted) return;
            if (await act(context, ref, (a) => a.call<Object?>('DELETE', '$base/${e.id}'), done: 'Removed') && nav.mounted) nav.pop();
          }, child: const Text('Remove'))),
        ]),
        const SizedBox(height: 10),
        OutlinedButton(onPressed: () => act(context, ref, (a) => a.openFile('$base/${e.id}/slip?month=${isoDay(month).substring(0, 7)}')), child: Text('Salary slip for ${dates('MMMM').format(month)}')),
        const SizedBox(height: 18),
        Row(children: [
          IconButton(tooltip: tr('Previous month'), onPressed: () => setState(() => month = DateTime(month.year, month.month - 1)), icon: const Icon(Icons.chevron_left)),
          Expanded(child: Text(dates('MMMM yyyy').format(month), textAlign: TextAlign.center, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600))),
          IconButton(tooltip: tr('Next month'), onPressed: now ? null : () => setState(() => month = DateTime(month.year, month.month + 1)), icon: const Icon(Icons.chevron_right)),
        ]),
        GridView.count(crossAxisCount: 7, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), mainAxisSpacing: 4, crossAxisSpacing: 4, childAspectRatio: 1.25, children: [
          for (var i = 0; i < lead; i++) const SizedBox(),
          for (var d = 1; d <= days; d++) Semantics(label: _marks[marks[d]]?.$1, child: Container(alignment: Alignment.center, decoration: BoxDecoration(color: _marks[marks[d]]?.$2 ?? paper, borderRadius: BorderRadius.circular(5)), child: Text('$d', style: TextStyle(fontSize: 15, color: _marks[marks[d]]?.$3 ?? muted)))),
        ]),
        Padding(padding: const EdgeInsets.symmetric(vertical: 10), child: Text('Present ${count['present']}, half days ${count['half']}, absent ${count['absent']}, paid leave ${count['leave']}', style: const TextStyle(color: muted))),
        for (final p in listOf(e.j['payments'], (j) => j)) ListTile(
          contentPadding: EdgeInsets.zero, shape: const Border(top: BorderSide(color: line)),
          title: Text(const {'SALARY': 'Salary paid', 'ADVANCE': 'Advance', 'BONUS': 'Bonus added', 'DEDUCTION': 'Deduction'}[p['kind']]!), subtitle: Text([niceDay(p['payDate'] as String), ?p['note'] as String?].join(', ')),
          trailing: Row(mainAxisSize: MainAxisSize.min, children: [Money(p['amountPaise'] as int), IconButton(tooltip: tr('Delete payment'), icon: const Icon(Icons.delete_outline), onPressed: () async {
            if (await confirm(context, 'Delete this payment?', 'The salary due changes, and any cashbook entry for it is taken back.', 'Delete') && context.mounted) await act(context, ref, (a) => a.call<Object?>('DELETE', '$base/payments/${p['id']}'), done: 'Payment deleted');
          })]),
        ),
      ]);
    }),
  );
}

class PayForm extends StatefulWidget {
  const PayForm(this.shop, this.e, {super.key});
  final Shop shop;
  final Employee e;
  @override
  State<PayForm> createState() => _PayFormState();
}

class _PayFormState extends State<PayForm> {
  final clientId = const Uuid().v4();
  late final amount = TextEditingController(text: widget.e.due > 0 ? editPaise(widget.e.due) : ''), note = TextEditingController();
  String kind = 'SALARY', mode = 'CASH', date = today();
  @override
  void dispose() { amount.dispose(); note.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final cash = kind == 'SALARY' || kind == 'ADVANCE';
    return Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Pick(kind, const {'SALARY': 'Salary', 'ADVANCE': 'Advance', 'BONUS': 'Bonus', 'DEDUCTION': 'Cut'}, (v) => setState(() => kind = v)),
      AmountBox('Amount', amount, big: true, required: true),
      if (cash) Pick(mode, const {'CASH': 'Cash', 'ONLINE': 'Online'}, (v) => setState(() => mode = v)) else Padding(padding: const EdgeInsets.only(bottom: 16), child: Text(kind == 'BONUS' ? 'Adds to the salary you owe. No money moves yet.' : 'Lowers the salary you owe. No money moves.', style: const TextStyle(color: muted, fontSize: 16))),
      DateBox('Date', date, (v) => setState(() => date = v!)),
      TextBox('Note', note, max: 300),
      SaveButton<Object?>('Save', onSave: (a) => a.call('POST', '${widget.shop.base}/staff/${widget.e.id}/payments', {'clientId': clientId, 'kind': kind, 'amountPaise': toPaise(amount.text), if (cash) 'mode': mode, 'payDate': date, 'note': note.text})),
    ]));
  }
}

class StaffForm extends StatefulWidget {
  const StaffForm(this.shop, {super.key, this.e});
  final Shop shop;
  final Employee? e;
  @override
  State<StaffForm> createState() => _StaffFormState();
}

class _StaffFormState extends State<StaffForm> {
  late final e = widget.e;
  late final name = TextEditingController(text: e?.name), mobile = TextEditingController(text: e?.j['mobile'] as String?), salary = TextEditingController(text: editPaise(e?.salary));
  late String type = e == null || e!.monthly ? 'MONTHLY' : 'DAILY', joined = e?.joinedOn ?? today();
  @override
  void dispose() { name.dispose(); mobile.dispose(); salary.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    TextBox('Name', name, required: true, max: 120, auto: e == null, caps: TextCapitalization.words),
    TextBox('Mobile number', mobile, type: TextInputType.phone),
    Pick(type, const {'MONTHLY': 'Monthly salary', 'DAILY': 'Daily wage'}, (v) => setState(() => type = v)),
    AmountBox(type == 'MONTHLY' ? 'Salary for a month' : 'Wage for a day', salary, required: true),
    Padding(padding: const EdgeInsets.only(bottom: 16), child: Text(type == 'MONTHLY' ? 'Days without a mark count as worked. Mark absent to cut a day.' : 'Only days marked present, half or leave are paid.', style: const TextStyle(color: muted, fontSize: 15))),
    DateBox('Joined on', joined, (v) => setState(() => joined = v!)),
    SaveButton<Object?>(e == null ? 'Add staff' : 'Save changes', onSave: (a) {
      final m = mobile.text.trim();
      return a.call(e == null ? 'POST' : 'PATCH', '${widget.shop.base}/staff${e == null ? '' : '/${e!.id}'}', {'name': name.text, if (m.isNotEmpty || e != null) 'mobile': m.isEmpty ? null : m, 'salaryType': type, 'salaryPaise': toPaise(salary.text), 'joinedOn': joined});
    }),
  ]));
}
