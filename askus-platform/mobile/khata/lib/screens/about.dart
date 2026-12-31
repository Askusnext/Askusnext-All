import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:uuid/uuid.dart';

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'bills.dart';
import 'reminders.dart';

/// Everything known about one customer or supplier beyond their entries.
class AboutScreen extends ConsumerWidget {
  const AboutScreen(this.shop, this.id, {super.key});
  final Shop shop;
  final String id;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: const Text('Notes and bills')),
    body: Load('${shop.base}/parties/$id/profile', builder: (context, raw) {
      final d = raw! as Json;
      final p = Party(d['party'] as Json);
      final notes = listOf(d['notes'], (j) => j), bills = listOf(d['bills'], Bill.new), items = listOf(d['items'], (j) => j), sent = listOf(d['reminders'], (j) => j);
      final points = d['points'] as int, each = d['pointValuePaise'] as int?;
      return ListView(padding: const EdgeInsets.only(bottom: 30), children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 0), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Typed(p.name, style: const TextStyle(fontSize: 23, height: 1.25, fontWeight: FontWeight.w600)),
          Facts({p.customer ? 'Bought in all' : 'Purchased in all': rupees(d['totalPaise'] as int), 'Bills': '${d['billCount']}', 'Last bill': niceDay(d['lastDate'] as String?), if (p.customer && (points > 0 || each != null)) 'Points': '$points'}),
          if (p.customer && points > 0 && each != null && !p.archived) Padding(padding: const EdgeInsets.only(top: 14), child: OutlinedButton(onPressed: () => sheet<void>(context, 'Use points', _PointsForm(shop, id, points, each)), child: Text('Use points worth ${rupees(points * each)}'))),
        ])),
        Row(children: [const Expanded(child: Heading('Notes and follow-ups')), Padding(padding: const EdgeInsets.only(top: 14, right: 8), child: TextButton(onPressed: () => sheet<void>(context, 'Add note', _NoteForm(shop, id)), child: const Text('Add note')))]),
        if (notes.isEmpty) const Padding(padding: EdgeInsets.symmetric(horizontal: 16), child: Text('Write what they asked for, or a day to call them back. Only your team sees it.', style: TextStyle(color: muted, fontSize: 16))),
        for (final n in notes) ListTile(
          shape: const Border(top: BorderSide(color: line)),
          title: Text(n['text'] as String, style: TextStyle(fontWeight: FontWeight.w400, color: n['doneAt'] == null ? null : muted, decoration: n['doneAt'] == null ? null : TextDecoration.lineThrough)),
          subtitle: Text([if (n['followUpOn'] != null && n['doneAt'] == null) 'Follow up ${niceDay(n['followUpOn'] as String)}', ?n['byName'] as String?, niceDay(n['createdAt'] as String)].join(', ')),
          trailing: PopupMenuButton<String>(tooltip: tr('Change note'), onSelected: (v) => v == 'delete'
            ? ask(context, ref, title: 'Delete this note?', text: n['text'] as String, action: 'Delete', done: 'Note deleted', run: (a) => a.call<Object?>('DELETE', '${shop.base}/notes/${n['id']}'))
            : act(context, ref, (a) => a.call<Object?>('PATCH', '${shop.base}/notes/${n['id']}', {'done': v == 'done'})), itemBuilder: (_) => [
            if (n['followUpOn'] != null) n['doneAt'] == null ? const PopupMenuItem(value: 'done', child: Text('Mark as done')) : const PopupMenuItem(value: 'open', child: Text('Not done yet')),
            const PopupMenuItem(value: 'delete', child: Text('Delete')),
          ]),
        ),
        const Heading('Latest bills'),
        if (bills.isEmpty) const Padding(padding: EdgeInsets.symmetric(horizontal: 16), child: Text('No bills yet', style: TextStyle(color: muted, fontSize: 16))),
        for (final b in bills) BillTile(shop, b, named: false),
        if (items.isNotEmpty) Heading(p.customer ? 'Buys most often' : 'You buy most often'),
        for (final i in items) ListTile(shape: const Border(top: BorderSide(color: line)), title: Typed(i['name'] as String), subtitle: Text('Last on ${niceDay(i['lastDate'] as String)}'), trailing: Text('${qty(i['qtyMilli'] as int)} ${i['unit']}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
        if (sent.isNotEmpty) const Heading('Reminders'),
        for (final r in sent) ListTile(shape: const Border(top: BorderSide(color: line)), title: Text(sentLabel[r['status']] ?? ''), subtitle: Text([niceDay(r['createdAt'] as String), channelLabel[r['channel']]!, if (r['automatic'] == true) 'automatic', ?r['error'] as String?].join(', ')), trailing: Money(r['balancePaise'] as int, size: 16)),
      ]);
    }),
  );
}

class _NoteForm extends StatefulWidget {
  const _NoteForm(this.shop, this.id);
  final Shop shop;
  final String id;
  @override
  State<_NoteForm> createState() => _NoteFormState();
}

class _NoteFormState extends State<_NoteForm> {
  final text = TextEditingController();
  String? day;
  @override
  void dispose() { text.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    TextBox('Note', text, required: true, auto: true, max: 500),
    DateBox('Follow up on', day, (v) => setState(() => day = v), clearable: true, first: today()),
    const Hint('With a day, it shows on Home and under Reminders from that day.'),
    SaveButton<Object?>('Save note', onSave: (a) => a.call('POST', '${widget.shop.base}/parties/${widget.id}/notes', {'text': text.text, 'followUpOn': ?day})),
  ]));
}

class _PointsForm extends StatefulWidget {
  const _PointsForm(this.shop, this.id, this.have, this.each);
  final Shop shop;
  final String id;
  final int have, each;
  @override
  State<_PointsForm> createState() => _PointsFormState();
}

class _PointsFormState extends State<_PointsForm> {
  final clientId = const Uuid().v4();
  late final text = TextEditingController(text: '${widget.have}');
  @override
  void dispose() { text.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final n = int.tryParse(text.text) ?? 0;
    final ok = n > 0 && n <= widget.have;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      TextBox('Points to use', text, type: TextInputType.number, max: 8, auto: true, onChanged: (_) => setState(() {})),
      Hint(ok ? '${rupees(n * widget.each)} is taken off what they owe. No cash moves.' : 'Enter 1 to ${widget.have}.'),
      SaveButton<Object?>('Use points', enabled: ok, onSave: (a) => a.call('POST', '${widget.shop.base}/parties/${widget.id}/points', {'points': n, 'clientId': clientId})),
    ]);
  }
}
