import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:share_plus/share_plus.dart';

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';
import '../words.dart' show dates;
import 'money.dart' show RangeBar;
import 'settings.dart' show ShopScreen;
import 'shell.dart';

Future<void> _share(Api a, String path) async => SharePlus.instance.share(ShareParams(files: [XFile(await a.file(path))]));

/// The sales of one month, laid out in the tables of GSTR-1 for the person who files it.
class GstReturnScreen extends ConsumerStatefulWidget {
  const GstReturnScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<GstReturnScreen> createState() => _GstReturnScreenState();
}

class _GstReturnScreenState extends ConsumerState<GstReturnScreen> {
  static List<String> months() { final t = DateTime.parse(today()); return [for (var i = 0; i < 18; i++) isoDay(DateTime.utc(t.year, t.month - i)).substring(0, 7)]; }
  late final all = months();
  late String month = all[1];
  bool busy = false;
  Future<void> run(Future<void> Function(Api) f) async { setState(() => busy = true); await act(context, ref, f); if (mounted) setState(() => busy = false); }

  @override
  Widget build(BuildContext context) {
    final shop = widget.shop, file = '${shop.base}/gst-return/file?month=$month';
    return Scaffold(
      appBar: AppBar(title: const Text('GST return file')),
      body: shop.j['gstin'] == null ? Center(child: Empty('Add your GSTIN first', text: 'This file is for shops that are registered for GST.', action: shop.can('shop') ? OutlinedButton(onPressed: () => push(context, ShopScreen(shop)), child: const Text('Open Shop details')) : null)) : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 0), child: Drop<String>('Month', month, {for (final m in all) m: dates('MMMM yyyy').format(DateTime.parse('$m-01'))}, (v) => setState(() => month = v!))),
        Expanded(child: Load('${shop.base}/gst-return?month=$month', builder: (context, raw) {
          final d = raw! as Json;
          if (d['billCount'] == 0) return ListView(physics: const AlwaysScrollableScrollPhysics(), children: const [Empty('No bills in this month', text: 'Choose another month.')]);
          return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
            Row(spacing: 10, children: [
              Expanded(child: FilledButton(onPressed: busy ? null : () => run((a) => _share(a, file)), child: Text(busy ? 'Preparing…' : 'Share Excel'))),
              Expanded(child: OutlinedButton(onPressed: busy ? null : () => run((a) => a.openFile(file)), child: const Text('Open Excel'))),
            ]),
            for (final (name, k) in const [('Sales, less returns', 'sales'), ('Purchases, less returns', 'purchases')]) ...[
              Padding(padding: const EdgeInsets.only(top: 18, bottom: 4), child: Text(name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600))),
              for (final (t, f) in const [('Taxable amount', 'taxablePaise'), ('IGST', 'igstPaise'), ('CGST', 'cgstPaise'), ('SGST', 'sgstPaise')]) SumRow(t, (d[k] as Json)[f] as int),
            ],
            const SizedBox(height: 18),
            Container(padding: const EdgeInsets.all(14), decoration: BoxDecoration(color: marigoldSoft, borderRadius: BorderRadius.circular(12)), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Check before you file', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
              for (final c in listOf(d['checks'], (j) => j)) ...[const SizedBox(height: 10), Text(c['title'] as String, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)), Text(c['text'] as String, style: const TextStyle(fontSize: 15.5))],
            ])),
            const SizedBox(height: 18), const Text('What is in the file', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)), const SizedBox(height: 6),
            for (final t in listOf(d['tables'], (j) => j)) ListTile(contentPadding: EdgeInsets.zero, shape: const Border(top: BorderSide(color: line)), title: Text(t['about'] as String), subtitle: Typed(t['name'] as String), trailing: Text('${t['rowCount']} ${t['rowCount'] == 1 ? 'row' : 'rows'}', style: const TextStyle(color: muted, fontSize: 15))),
            const SizedBox(height: 14), const Hint('The file is made from the bills in this app. It is not filed from here, and it is not tax advice. Let your accountant check it before the return goes in.', gap: 0),
          ]);
        })),
      ]),
    );
  }
}

/// Two files for Tally: first the accounts, then what happened.
class TallyScreen extends ConsumerStatefulWidget {
  const TallyScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<TallyScreen> createState() => _TallyScreenState();
}

class _TallyScreenState extends ConsumerState<TallyScreen> {
  late String from = homeSpan('year', '', '').$1, to = today();
  bool busy = false;
  @override
  Widget build(BuildContext context) {
    final base = '${widget.shop.base}/tally', span = 'from=$from&to=$to';
    return Scaffold(
      appBar: AppBar(title: const Text('Files for Tally')),
      body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        RangeBar(from, to, (a, b) => setState(() { from = a; to = b; })),
        Expanded(child: Load('$base?$span', builder: (context, raw) {
          final d = raw! as Json, n = (d['billCount'] as int) + (d['cashCount'] as int) + (d['dryCount'] as int);
          Widget file(String path, String label) => OutlinedButton(onPressed: busy ? null : () async { setState(() => busy = true); await act(context, ref, (a) => _share(a, '$base/$path?$span')); if (mounted) setState(() => busy = false); }, child: Text(label));
          Widget steps(List<String> all) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [for (final (i, t) in all.indexed) Padding(padding: const EdgeInsets.only(top: 8), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [SizedBox(width: 24, child: Typed('${i + 1}.', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: petrol))), Expanded(child: Text(t, style: const TextStyle(fontSize: 16)))]))]);
          return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.all(16), children: [
            Text('${d['partyCount']} customers and suppliers, $n entries. Balances from before ${niceDay(d['from'] as String)} go in as opening balances.', style: const TextStyle(fontSize: 16)),
            const SizedBox(height: 14), file('accounts', '1. Accounts'), const SizedBox(height: 10), file('entries', '2. Entries'), const SizedBox(height: 18),
            const Hint('Send both files to the computer that has Tally, for example by WhatsApp or email.'),
            Container(padding: const EdgeInsets.all(16), decoration: BoxDecoration(color: paper, borderRadius: BorderRadius.circular(12)), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('In Tally', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
              steps(const ['Take a backup of your company in Tally, or try it in a new company first.', 'Open Import, then Masters, and choose the first file. It adds customers, suppliers, sales, purchase and GST accounts.', 'Open Import, then Transactions, and choose the second file.', 'Compare the closing balances with the report “Customer and supplier balances” here.']),
              const SizedBox(height: 12), Text('Bring in each period only once, or its entries can come twice. Next time start from ${niceDay(shiftDay(d['to'] as String, 1))}. Stock items are not in the file, only amounts.', style: const TextStyle(color: muted, fontSize: 15.5)),
            ])),
          ]);
        })),
      ]),
    );
  }
}
