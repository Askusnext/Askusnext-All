import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' show DateFormat;
import 'package:material_ui/material_ui.dart' hide Text;

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';
import '../words.dart' show dates;

String mondayOf(String day) => shiftDay(day, 1 - DateTime.parse('${day}T00:00:00Z').weekday);
DateTime _india(String t) => DateTime.parse(t).toUtc().add(const Duration(hours: 5, minutes: 30));
String _clock(String t) => dates('h:mm a').format(_india(t));
String? _for24(String? t) => t == null ? null : DateFormat('HH:mm').format(_india(t));
/// 21:30 in the words people use.
String _hour(String t) => dates('h:mm a').format(DateTime.parse('2000-01-01 $t'));
String _day(String day, String how) => dates(how).format(DateTime.parse(day));

/// Who works when, and when they came and left. One day at a time, because a week does not fit on a phone.
class ShiftsView extends ConsumerStatefulWidget {
  const ShiftsView(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<ShiftsView> createState() => _ShiftsViewState();
}

class _ShiftsViewState extends ConsumerState<ShiftsView> {
  String day = today();
  @override
  Widget build(BuildContext context) {
    final from = mondayOf(day), base = '${widget.shop.base}/shifts';
    void go(int n) => setState(() => day = shiftDay(day, n));
    void shifts(List<Json> rows) => sheet<void>(context, 'Shifts', _Shifts(widget.shop, rows.isEmpty));
    Future<void> copyWeek() => act(context, ref, (a) async {
      final before = await a.call<Json>('GET', '$base?from=${shiftDay(from, -7)}');
      final live = {for (final s in listOf(before['shifts'], (j) => j)) s['id']};
      final cells = [for (final p in listOf(before['people'], (j) => j)) for (final x in listOf(p['days'], (j) => j)) if (live.contains(x['shiftId'])) {'employeeId': p['id'], 'dayDate': shiftDay(x['dayDate'] as String, 7), 'shiftId': x['shiftId']}];
      if (cells.isEmpty) throw ApiError('The week before has no shifts', 0);
      await a.call<Object?>('PUT', '$base/week?from=$from', {'cells': cells});
    }, done: 'Copied from the week before');
    return Load('$base?from=$from', keep: true, builder: (context, raw) {
      final w = raw! as Json, all = listOf(w['shifts'], (j) => j), people = listOf(w['people'], (j) => j), now = w['today'] as String;
      if (people.isEmpty) return ListView(children: const [Empty('No staff yet', text: 'Add your staff first. Then plan their shifts here.')]);
      if (all.isEmpty) return ListView(children: [Empty('No shifts yet', text: 'Name your working hours once, like Morning from 9 to 2. Then choose who works when.', action: FilledButton(onPressed: () => shifts(all), child: const Text('Add a shift')))]);
      return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 90), children: [
        Row(children: [
          IconButton(tooltip: tr('Week before'), onPressed: () => go(-7), icon: const Icon(Icons.chevron_left)),
          Expanded(child: Text('${_day(from, 'd MMM')} to ${_day(shiftDay(from, 6), 'd MMM')}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600))),
          IconButton(tooltip: tr('Week after'), onPressed: () => go(7), icon: const Icon(Icons.chevron_right)),
        ]),
        Padding(padding: const EdgeInsets.fromLTRB(12, 4, 12, 14), child: Row(spacing: 4, children: [for (var i = 0; i < 7; i++) () {
          final d = shiftDay(from, i), on = d == day;
          return Expanded(child: Semantics(selected: on, button: true, label: _day(d, 'EEEE d MMMM'), excludeSemantics: true, child: InkWell(borderRadius: BorderRadius.circular(10), onTap: () => setState(() => day = d), child: Ink(
            padding: const EdgeInsets.symmetric(vertical: 8), decoration: BoxDecoration(color: on ? petrol : paper, borderRadius: BorderRadius.circular(10), border: Border.all(color: d == now ? petrol : Colors.transparent)),
            child: Column(children: [Text(_day(d, 'EEE'), style: TextStyle(fontSize: 13, color: on ? Colors.white : muted)), Text(_day(d, 'd'), style: TextStyle(fontSize: 17, height: 1.2, fontWeight: FontWeight.w600, color: on ? Colors.white : body))]),
          ))));
        }()])),
        for (final p in people) () {
          final x = listOf(p['days'], (j) => j).where((k) => k['dayDate'] == day).firstOrNull, s = all.where((k) => k['id'] == x?['shiftId']).firstOrNull;
          final came = x?['inAt'] as String?, left = x?['outAt'] as String?;
          void clock(String what) => act(context, ref, (a) => a.call<Object?>('POST', '$base/clock', {'employeeId': p['id'], 'what': what}));
          return ListTile(
            shape: const Border(top: BorderSide(color: line)), contentPadding: const EdgeInsets.fromLTRB(16, 4, 12, 4),
            title: Typed(p['name'] as String),
            subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(s != null ? '${s['name']}, ${_hour(s['startsAt'] as String)} to ${_hour(s['endsAt'] as String)}' : x?['shiftName'] as String? ?? (day == now ? 'No shift today' : 'Off')),
              if (came != null) Padding(padding: const EdgeInsets.only(top: 3), child: Wrap(spacing: 8, children: [Text('In ${_clock(came)}${left == null ? '' : ', left ${_clock(left)}'}', style: const TextStyle(color: body, fontWeight: FontWeight.w600)), if (x!['late'] == true) const Tag('Late')])),
            ]),
            trailing: day == now && came == null ? FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(48, 44)), onPressed: () => clock('IN'), child: const Text('Came in')) : day == now && left == null ? OutlinedButton(onPressed: () => clock('OUT'), child: const Text('Left')) : const Icon(Icons.chevron_right),
            onTap: () => sheet<void>(context, p['name'] as String, _DayForm(widget.shop, p, x, day, all, now)),
          );
        }(),
        Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 0), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [Expanded(child: OutlinedButton(onPressed: () => shifts(all), child: const Text('Shifts'))), const SizedBox(width: 10), Expanded(child: OutlinedButton(onPressed: copyWeek, child: const FittedBox(child: Text('Copy week before'))))]),
          const SizedBox(height: 14),
          const Hint('Tap a name to change the shift or the times. Late means more than 10 minutes after the shift starts. Salary follows attendance, not these times.'),
        ])),
      ]);
    });
  }
}

class _TimeBox extends StatelessWidget {
  const _TimeBox(this.label, this.value, this.onChanged, {this.clear = true});
  final String label;
  final String? value;
  final ValueChanged<String?> onChanged;
  final bool clear;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.only(bottom: 16), child: InkWell(
    borderRadius: BorderRadius.circular(10),
    onTap: () async {
      final [h, m] = (value ?? DateFormat('HH:mm').format(_india(DateTime.now().toIso8601String()))).split(':');
      final t = await showTimePicker(context: context, initialTime: TimeOfDay(hour: int.parse(h), minute: int.parse(m)));
      if (t != null) onChanged('${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}');
    },
    child: InputDecorator(isEmpty: value == null, decoration: InputDecoration(labelText: label, suffixIcon: clear && value != null ? IconButton(tooltip: tr('Clear time'), icon: const Icon(Icons.close), onPressed: () => onChanged(null)) : const Icon(Icons.schedule, size: 20)), child: value == null ? null : Text(_hour(value!), style: const TextStyle(fontSize: 17))),
  ));
}

/// One person on one day: the shift, and the times when the day has come.
class _DayForm extends StatefulWidget {
  const _DayForm(this.shop, this.p, this.x, this.day, this.shifts, this.now);
  final Shop shop;
  final Json p;
  final Json? x;
  final String day, now;
  final List<Json> shifts;
  @override
  State<_DayForm> createState() => _DayFormState();
}

class _DayFormState extends State<_DayForm> {
  late String? shift = widget.x?['shiftId'] as String?, came = _for24(widget.x?['inAt'] as String?), left = _for24(widget.x?['outAt'] as String?);
  @override
  Widget build(BuildContext context) {
    final x = widget.x, was = x?['shiftId'] as String?;
    final gone = was != null && !widget.shifts.any((s) => s['id'] == was);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Hint(_day(widget.day, 'EEEE, d MMMM')),
      Drop<String?>('Shift', shift, {null: 'Off', if (gone) was: '${x!['shiftName']}', for (final s in widget.shifts) s['id'] as String: '${s['name']}, ${_hour(s['startsAt'] as String)} to ${_hour(s['endsAt'] as String)}'}, (v) => setState(() => shift = v)),
      if (widget.day.compareTo(widget.now) <= 0) ...[
        Two(_TimeBox('Came in', came, (v) => setState(() => came = v)), _TimeBox('Left', left, (v) => setState(() => left = v))),
        if (came != null && left != null && left!.compareTo(came!) < 0) const Hint('Left on the day after.'),
      ],
      SaveButton<Object?>('Save', onSave: (a) async {
        final week = '${widget.shop.base}/shifts', q = 'from=${mondayOf(widget.day)}';
        if (shift != was) await a.call<Object?>('PUT', '$week/week?$q', {'cells': [{'employeeId': widget.p['id'], 'dayDate': widget.day, 'shiftId': shift}]});
        if (came != _for24(x?['inAt'] as String?) || left != _for24(x?['outAt'] as String?)) await a.call<Object?>('PUT', '$week/times?$q', {'employeeId': widget.p['id'], 'dayDate': widget.day, 'in': came, 'out': left});
        return null;
      }),
    ]);
  }
}

class _Shifts extends ConsumerStatefulWidget {
  const _Shifts(this.shop, this.add);
  final Shop shop;
  final bool add;
  @override
  ConsumerState<_Shifts> createState() => _ShiftsState();
}

class _ShiftsState extends ConsumerState<_Shifts> {
  late bool form = widget.add;
  Json? edit;
  @override
  Widget build(BuildContext context) {
    final base = '${widget.shop.base}/shifts';
    if (form) return _ShiftForm(base, edit, close: widget.add, done: () { if (mounted) setState(() { form = false; edit = null; }); });
    return Load('$base?from=${today()}', scroll: false, builder: (context, raw) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      for (final s in listOf((raw! as Json)['shifts'], (j) => j)) ListTile(
        contentPadding: EdgeInsets.zero, shape: const Border(top: BorderSide(color: line)), title: Typed(s['name'] as String), subtitle: Text('${_hour(s['startsAt'] as String)} to ${_hour(s['endsAt'] as String)}'), onTap: () => setState(() { form = true; edit = s; }),
        trailing: IconButton(tooltip: 'Remove ${s['name']}', icon: const Icon(Icons.delete_outline), onPressed: () => ask(context, ref, title: 'Remove ${s['name']}?', text: 'Days that already have it keep it.', action: 'Remove', run: (a) => a.call<Object?>('DELETE', '$base/${s['id']}'))),
      ),
      const SizedBox(height: 14),
      FilledButton(onPressed: () => setState(() { form = true; edit = null; }), child: const Text('Add a shift')),
    ]));
  }
}

class _ShiftForm extends StatefulWidget {
  const _ShiftForm(this.base, this.s, {required this.close, required this.done});
  final String base;
  final Json? s;
  final bool close;
  final VoidCallback done;
  @override
  State<_ShiftForm> createState() => _ShiftFormState();
}

class _ShiftFormState extends State<_ShiftForm> {
  late final name = TextEditingController(text: widget.s?['name'] as String?);
  late String starts = widget.s?['startsAt'] as String? ?? '09:00', ends = widget.s?['endsAt'] as String? ?? '18:00';
  @override
  void dispose() { name.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    TextBox('Name', name, required: true, auto: true, max: 40, hint: 'Morning'),
    Two(_TimeBox('Starts at', starts, (v) => setState(() => starts = v!), clear: false), _TimeBox('Ends at', ends, (v) => setState(() => ends = v!), clear: false)),
    if (ends.compareTo(starts) < 0) const Hint('Ends on the day after.'),
    SaveButton<Object?>('Save shift', close: widget.close, then: (_) => widget.done(), onSave: (a) => a.call(widget.s == null ? 'POST' : 'PUT', '${widget.base}${widget.s == null ? '' : '/${widget.s!['id']}'}', {'name': name.text.trim(), 'startsAt': starts, 'endsAt': ends})),
  ]));
}
