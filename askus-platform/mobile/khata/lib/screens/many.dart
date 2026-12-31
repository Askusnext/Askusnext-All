import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../contacts.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'khata.dart';
import 'shell.dart';

/// Adds many customers or suppliers from a list or from the phone's exported contacts.
class ImportScreen extends ConsumerStatefulWidget {
  const ImportScreen(this.shop, this.type, {super.key});
  final Shop shop;
  final String type;
  @override
  ConsumerState<ImportScreen> createState() => _ImportScreenState();
}

class _ImportScreenState extends ConsumerState<ImportScreen> {
  List<Contact> all = [];
  final on = <int>{};
  String? problem;
  String text = '';
  List<Json>? skipped;
  int added = 0;
  String get noun => widget.type == 'CUSTOMER' ? 'customer' : 'supplier';

  Future<void> choose() async {
    final f = await ref.read(fileProvider)(const ['csv', 'vcf']);
    if (f == null) return;
    final raw = utf8.decode(f.bytes, allowMalformed: true), cards = raw.contains(RegExp('BEGIN:VCARD', caseSensitive: false));
    final got = cards ? readVcf(raw) : f.name.toLowerCase().endsWith('.xlsx') ? <Contact>[] : readCsv(raw);
    setState(() {
      all = got.length > 5000 ? [] : got;
      // Phone contacts hold family and friends too, so there the person ticks who belongs in the shop.
      on..clear()..addAll([if (!cards) for (final (i, c) in all.indexed) if (c.problem == null) i]);
      text = '';
      problem = got.length > 5000 ? 'This file has more than 5,000 rows. Split it into smaller files.' : got.isEmpty ? cards ? 'No contact in this file has an Indian mobile number.' : 'Nothing could be read. In Excel, choose Save as and then CSV.' : null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = skipped;
    if (s != null) {
      return Scaffold(appBar: AppBar(title: const Text('Import finished')), body: ListView(children: [
        Padding(padding: const EdgeInsets.all(16), child: Text('$added ${added == 1 ? '$noun was' : '${noun}s were'} added.${s.isEmpty ? '' : ' These were not:'}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600))),
        for (final r in s) ListTile(shape: const Border(top: BorderSide(color: line)), title: Typed(r['name'] as String), subtitle: Text(r['reason'] as String)),
        Padding(padding: const EdgeInsets.all(16), child: FilledButton(onPressed: () => Navigator.pop(context), child: const Text('Done'))),
      ]));
    }
    final show = [for (final (i, c) in all.indexed) if (text.isEmpty || '${c.name} ${c.mobile}'.toLowerCase().contains(text.toLowerCase())) (i, c)];
    final can = [for (final (i, c) in show) if (c.problem == null) i], every = can.isNotEmpty && can.every(on.contains);
    return Scaffold(
      appBar: AppBar(title: Text('Import ${noun}s')),
      bottomNavigationBar: all.isEmpty ? null : SafeArea(child: Padding(padding: const EdgeInsets.all(12), child: SaveButton<Json>(on.isEmpty ? 'Tick who to add' : 'Import ${on.length} ${on.length == 1 ? noun : '${noun}s'}', busyLabel: 'Importing…', enabled: on.isNotEmpty, close: false, onSave: (a) async {
        // The server takes a thousand at a time. A number that is already there is skipped, so doing this again adds nobody twice.
        final ids = [...on]..sort(), out = <Json>[];
        var n = 0;
        for (var i = 0; i < ids.length; i += 1000) {
          final r = await a.call<Json>('POST', '${widget.shop.base}/parties/import', {'rows': [for (final x in ids.skip(i).take(1000)) {'name': all[x].name, 'type': widget.type, 'mobile': ?all[x].mobile, if (all[x].opening != 0) 'openingPaise': all[x].opening}]});
          n += r['added'] as int; out.addAll(listOf(r['skipped'], (j) => j));
        }
        return {'added': n, 'skipped': out};
      }, then: (r) { if (mounted) setState(() { added = r['added'] as int; skipped = listOf(r['skipped'], (j) => j); }); }))),
      body: all.isEmpty ? ListView(padding: const EdgeInsets.all(20), children: [
        if (problem != null) Notice(problem!, warn: true),
        const Text('From your phone’s contacts', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
        const Hint('In the Contacts app, choose Export. It makes a file that ends in .vcf. Choose that file here, then tick the people to add.'),
        const Text('From a list', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
        const Hint('A CSV file with three columns: name, mobile number, balance. A plain balance means they owe you. Put a minus sign if you owe them.', gap: 10),
        const Notice('Meena, 9876543210, 1250\nRavi Traders, 9811122233, -800'),
        const SizedBox(height: 4),
        FilledButton(onPressed: choose, child: const Text('Choose a file')),
      ]) : Column(children: [
        SearchBox('Search in this file', (v) => setState(() => text = v)),
        CheckboxListTile(controlAffinity: ListTileControlAffinity.leading, value: every, title: Text(text.isEmpty ? 'All ${can.length}' : 'These ${can.length}'), secondary: TextButton(onPressed: choose, child: const Text('Other file')), onChanged: can.isEmpty ? null : (v) => setState(() => v! ? on.addAll(can) : on.removeAll(can))),
        Expanded(child: ListView.builder(itemCount: show.length, itemBuilder: (context, n) {
          final (i, c) = show[n];
          return CheckboxListTile(
            shape: const Border(top: BorderSide(color: line)), controlAffinity: ListTileControlAffinity.leading, value: on.contains(i), onChanged: c.problem != null ? null : (v) => setState(() => v! ? on.add(i) : on.remove(i)),
            title: Text(c.name.isEmpty ? 'Row ${i + 1}' : c.name, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text(c.problem ?? c.mobile ?? 'No mobile number', style: TextStyle(color: c.problem == null ? muted : gaveColor)), secondary: c.opening == 0 ? null : Money(c.opening.abs(), size: 16, color: balanceColor(c.opening)),
          );
        })),
      ]),
    );
  }
}

/// Everyone who owes money, one after the other. WhatsApp needs a tap for each, because every message goes from the shopkeeper's own phone.
class RemindManyScreen extends ConsumerStatefulWidget {
  const RemindManyScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<RemindManyScreen> createState() => _RemindManyScreenState();
}

class _RemindManyScreenState extends ConsumerState<RemindManyScreen> {
  final done = <String>{};
  bool busy = false;
  String get path => '${widget.shop.base}/parties?type=CUSTOMER&filter=get&sort=highest&limit=300';
  Future<void> send(Party p) async {
    if (busy) return;
    setState(() => busy = true);
    final ok = await act(context, ref, (a) async {
      final r = (await a.call<List<dynamic>>('POST', '${widget.shop.base}/reminders', {'partyIds': [p.id], 'channel': 'WHATSAPP'})).first as Json;
      if (r['url'] != null && !await launchUrl(Uri.parse(r['url'] as String), mode: LaunchMode.externalApplication)) throw ApiError('WhatsApp could not be opened', 0);
    });
    if (mounted) setState(() { busy = false; if (ok) done.add(p.id); });
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Remind many')),
    body: Load(path, builder: (context, raw) {
      final rows = [for (final p in listOf((raw! as Json)['rows'], Party.new)) if (p.mobile != null) p], next = rows.where((p) => !done.contains(p.id)).firstOrNull;
      if (rows.isEmpty) return ListView(physics: const AlwaysScrollableScrollPhysics(), children: const [Empty('Nobody to remind', text: 'Customers who owe you and have a mobile number show here.')]);
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Expanded(child: ListView.builder(physics: const AlwaysScrollableScrollPhysics(), itemCount: rows.length + 1, itemBuilder: (context, i) {
          if (i == 0) return const Padding(padding: EdgeInsets.fromLTRB(16, 14, 16, 0), child: Hint('WhatsApp opens with the message ready. Nothing is sent until you press send there. Then come back here for the next one.', gap: 12));
          final p = rows[i - 1], last = p.j['lastRemindedAt'] as String?, sent = done.contains(p.id);
          return ListTile(
            shape: const Border(top: BorderSide(color: line)), onTap: () => push(context, PartyScreen(widget.shop, p.id)),
            title: Typed(p.name, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text(sent ? 'Opened just now' : last == null ? 'Never reminded' : 'Last reminder ${niceDay(last)}'),
            trailing: Row(mainAxisSize: MainAxisSize.min, children: [ConstrainedBox(constraints: const BoxConstraints(maxWidth: 100), child: Money(p.balance, color: gaveColor)), const SizedBox(width: 10), OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: const Size(60, 42)), onPressed: busy ? null : () => send(p), child: Text(sent ? 'Again' : 'Remind'))]),
          );
        })),
        SafeArea(top: false, child: Padding(padding: const EdgeInsets.all(12), child: next == null ? const Text('Everyone here has been reminded.', textAlign: TextAlign.center, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600)) : FilledButton(onPressed: busy ? null : () => send(next), child: Text('${done.isEmpty ? 'Start with' : 'Next,'} ${next.name}', maxLines: 1, overflow: TextOverflow.ellipsis)))),
      ]);
    }),
  );
}
