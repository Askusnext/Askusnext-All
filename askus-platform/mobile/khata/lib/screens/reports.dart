import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:share_plus/share_plus.dart';

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'accountant.dart';
import 'khata.dart';
import 'money.dart';
import 'pick.dart';
import 'restore.dart';
import 'shell.dart';

class ReportsScreen extends StatelessWidget {
  const ReportsScreen(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Reports'), actions: [TextButton(onPressed: () => push(context, DownloadsScreen(shop)), child: const Text('Downloads'))]),
    body: Load('${shop.base}/reports', builder: (context, raw) {
      final all = listOf(raw, (j) => j);
      return ListView(children: [
        for (final g in {for (final r in all) r['group'] as String}) ...[
          Heading(g),
          for (final r in all) if (r['group'] == g) ListTile(shape: const Border(top: BorderSide(color: line)), title: Typed(r['name'] as String), trailing: const Icon(Icons.chevron_right), onTap: () => push(context, ReportScreen(shop, r['key'] as String, r['name'] as String))),
        ],
        const Heading('For your accountant'),
        ListTile(shape: const Border(top: BorderSide(color: line)), title: const Text('GST return file (GSTR-1)'), trailing: const Icon(Icons.chevron_right), onTap: () => push(context, GstReturnScreen(shop))),
        ListTile(shape: const Border(top: BorderSide(color: line)), title: const Text('Files for Tally'), trailing: const Icon(Icons.chevron_right), onTap: () => push(context, TallyScreen(shop))),
        const SizedBox(height: 24),
      ]);
    }),
  );
}

class ReportScreen extends ConsumerStatefulWidget {
  const ReportScreen(this.shop, this.id, this.name, {super.key, this.from, this.to});
  final Shop shop;
  final String id, name;
  final String? from, to;
  @override
  ConsumerState<ReportScreen> createState() => _ReportScreenState();
}

class _ReportScreenState extends ConsumerState<ReportScreen> {
  late String from = widget.from ?? '${today().substring(0, 7)}-01', to = widget.to ?? today();
  Party? party;

  String show(Object? v, String t) => v == null ? '' : switch (t) { 'money' => rupees(v as int), 'date' => niceDay(v as String), 'qty' => qty(v as int), 'percent' => percent(v as int), _ => '$v' };

  @override
  Widget build(BuildContext context) {
    final needs = widget.id == 'statement';
    final path = '${widget.shop.base}/reports/${widget.id}?${query({'from': from, 'to': to, 'partyId': party?.id})}';
    final ready = !needs || party != null;
    return Scaffold(
      appBar: AppBar(title: Text(widget.name), actions: [
        if (ready) PopupMenuButton<String>(tooltip: tr('Open or share'), icon: const Icon(Icons.ios_share), itemBuilder: (_) => const [
          PopupMenuItem(value: 'open pdf', child: Text('Open PDF')), PopupMenuItem(value: 'share pdf', child: Text('Share PDF')),
          PopupMenuItem(value: 'open xlsx', child: Text('Open Excel')), PopupMenuItem(value: 'share xlsx', child: Text('Share Excel')),
        ], onSelected: (v) => act(context, ref, (a) async {
          final [what, format] = v.split(' ');
          if (what == 'open') return a.openFile('$path&format=$format');
          await SharePlus.instance.share(ShareParams(files: [XFile(await a.file('$path&format=$format'))]));
        })),
      ]),
      body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (!const {'stock', 'balances', 'stock-place', 'expiry'}.contains(widget.id)) RangeBar(from, to, (a, b) => setState(() { from = a; to = b; })),
        if (needs) Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: OpenBox('Customer or supplier', party?.name, gap: 0, () async { final p = await pickParty(context, widget.shop, null); if (p != null) setState(() => party = p); })),
        Expanded(child: !ready ? const Empty('Choose a customer or supplier') : Load(path, builder: (context, raw) {
          final d = raw! as Json;
          final cols = listOf(d['columns'], (j) => j), rows = listOf(d['rows'], (j) => j);
          final totals = d['totals'] as Json?;
          bool number(Json c) => c['type'] != 'text' && c['type'] != 'date';
          return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(top: 12, bottom: 24), children: [
            Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Wrap(spacing: 28, runSpacing: 10, children: [
              for (final s in listOf(d['summary'], (j) => j)) Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(s['label'] as String, style: const TextStyle(color: muted, fontSize: 15)), Text(show(s['value'], s['type'] as String), style: const TextStyle(fontSize: 24, height: 1.2, fontWeight: FontWeight.w800))]),
            ])),
            const SizedBox(height: 14),
            if (rows.isEmpty) const Empty('No records in this period', text: 'Choose other dates to see more.')
            else SingleChildScrollView(scrollDirection: Axis.horizontal, child: DataTable(
              headingRowColor: const WidgetStatePropertyAll(paper), headingRowHeight: 40, dataRowMinHeight: 40, dataRowMaxHeight: 52, columnSpacing: 24, horizontalMargin: 16,
              columns: [for (final c in cols) DataColumn(label: Text(c['label'] as String, style: const TextStyle(color: muted)), numeric: number(c))],
              rows: [
                for (final r in rows) DataRow(cells: [for (final c in cols) DataCell(ConstrainedBox(constraints: const BoxConstraints(maxWidth: 220), child: Text(show(r[c['key']], c['type'] as String), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15))))]),
                if (totals != null) DataRow(cells: [for (final (i, c) in cols.indexed) DataCell(Text(i == 0 ? 'Total' : totals.containsKey(c['key']) ? show(totals[c['key']], c['type'] as String) : '', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)))]),
              ],
            )),
            if ((d['rowCount'] as int? ?? 0) > rows.length) Padding(padding: const EdgeInsets.all(16), child: Text('Showing the first ${rows.length} of ${d['rowCount']} rows. Open the PDF or Excel file to get them all.', style: const TextStyle(color: muted, fontSize: 16))),
          ]);
        })),
      ]),
    );
  }
}

/// Long reports are made in the background and wait here for seven days.
class DownloadsScreen extends ConsumerStatefulWidget {
  const DownloadsScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<DownloadsScreen> createState() => _DownloadsScreenState();
}

class _DownloadsScreenState extends ConsumerState<DownloadsScreen> {
  Timer? timer;
  String get path => '${widget.shop.base}/exports';
  @override
  void dispose() { timer?.cancel(); super.dispose(); }

  /// Looks again every few seconds, but only while a file is being made.
  void watch(bool waiting) {
    if (!waiting) { timer?.cancel(); timer = null; } else { timer ??= Timer.periodic(const Duration(seconds: 4), (_) { if (mounted) ref.invalidate(getProvider(path)); }); }
  }

  static String size(int n) => n > 1048576 ? '${(n / 1048576).toStringAsFixed(1)} MB' : '${(n / 1024).ceil()} KB';
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Downloads')),
    body: Load(path, builder: (context, raw) {
      final files = listOf(raw, (j) => j), waiting = files.any((f) => f['status'] == 'WAITING');
      watch(waiting);
      return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 30), children: [
        if (widget.shop.role != 'STAFF') Container(margin: const EdgeInsets.all(16), padding: const EdgeInsets.all(16), decoration: BoxDecoration(color: paper, borderRadius: BorderRadius.circular(12)), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('Everything in this shop', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
          const Hint('One Excel file with every customer, entry, bill, item, stock change, cash entry and salary. Your records are yours, on every plan.', gap: 12),
          FilledButton(onPressed: waiting ? null : () => act(context, ref, (a) => a.call<Object?>('POST', path, {'report': 'everything', 'format': 'xlsx'}), done: 'Your file is being made'), child: Text(waiting ? 'A file is being made' : 'Make the file')),
        ])),
        if (widget.shop.owner) Container(margin: const EdgeInsets.fromLTRB(16, 0, 16, 16), padding: const EdgeInsets.all(16), decoration: BoxDecoration(color: paper, borderRadius: BorderRadius.circular(12)), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('Backup of this shop', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
          const Hint('One locked file that only your login can load back, as a new shop. Keep it in your Drive or email. Photos and your team are not in it.', gap: 12),
          FilledButton(onPressed: waiting ? null : () => act(context, ref, (a) => a.call<Object?>('POST', path, {'report': 'backup'}), done: 'Your backup is being made'), child: const Text('Make a backup')), const SizedBox(height: 8),
          OutlinedButton(onPressed: () => sheet<void>(context, 'Load a backup', const LoadBackup()), child: const Text('Load a backup')),
        ])),
        if (files.isEmpty) const Empty('No files', text: 'Long reports are made here in the background. Files are kept for 7 days.'),
        for (final f in files) ListTile(
          shape: const Border(top: BorderSide(color: line)), title: Typed(f['title'] as String), subtitle: Text([when(f['createdAt'] as String), f['format'] == 'pdf' ? 'PDF' : f['format'] == 'bak' ? 'backup' : 'Excel', if (f['size'] != null) size(f['size'] as int)].join(', ')),
          trailing: f['status'] == 'READY' && f['format'] == 'bak' ? OutlinedButton(onPressed: () => act(context, ref, (a) async => SharePlus.instance.share(ShareParams(files: [XFile(await a.file('$path/${f['id']}/file'))]))), child: const Text('Save')) : f['status'] == 'READY' ? OutlinedButton(onPressed: () => act(context, ref, (a) => a.openFile('$path/${f['id']}/file')), child: const Text('Open')) : Tag(f['status'] == 'WAITING' ? 'Being made' : 'Could not be made', ground: f['status'] == 'WAITING' ? marigoldSoft : paper),
        ),
      ]);
    }),
  );
}
