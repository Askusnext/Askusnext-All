import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'khata.dart';
import 'shell.dart';

/// What was deleted, by whom, and a way back.
class DeletedScreen extends ConsumerStatefulWidget {
  const DeletedScreen(this.shop, {super.key, this.tab});
  final Shop shop;
  final String? tab;
  @override
  ConsumerState<DeletedScreen> createState() => _DeletedScreenState();
}

class _DeletedScreenState extends ConsumerState<DeletedScreen> {
  late final tabs = {if (widget.shop.can('entries')) 'entries': 'Khata', if (widget.shop.can('money')) 'cash': 'Cashbook'};
  late String tab = tabs.containsKey(widget.tab) ? widget.tab! : tabs.keys.firstOrNull ?? '';
  String text = '';
  int offset = 0;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Deleted entries')),
    body: tabs.isEmpty ? const Empty('You cannot see deleted entries', text: 'Ask the owner or a manager.') : Column(children: [
      if (tabs.length > 1) Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 0), child: Pick(gap: 0, tab, tabs, (v) => setState(() { tab = v; offset = 0; }))),
      SearchBox(tab == 'entries' ? 'Name or details' : 'Category or details', (v) => setState(() { text = v; offset = 0; })),
      Expanded(child: Load('${widget.shop.base}/deleted/$tab?${query({'q': text, 'offset': '$offset'})}', keep: true, builder: (context, raw) {
        final rows = listOf(raw, (j) => j);
        return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 24), children: [
          if (rows.isEmpty) text.isNotEmpty ? const Empty('Nothing deleted matches', text: 'Try another name or word.') : const Empty('Nothing was deleted', text: 'When someone deletes an entry, it shows here with their name, and you can bring it back.')
          else const Padding(padding: EdgeInsets.fromLTRB(16, 4, 16, 0), child: Hint('Nothing here counts in balances or cash until you bring it back.', gap: 10)),
          for (final e in rows) () {
            final out = e['kind'] == 'GAVE' || e['direction'] == 'OUT', party = e['partyId'] as String?, gone = e['archived'] == true, kind = party != null ? (out ? 'You gave' : 'You got') : out ? 'Money out' : 'Money in';
            return Container(decoration: const BoxDecoration(border: Border(top: BorderSide(color: line))), padding: const EdgeInsets.fromLTRB(16, 10, 16, 10), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(child: InkWell(onTap: party == null ? null : () => push(context, PartyScreen(widget.shop, party)), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Typed(e['partyName'] as String? ?? e['category'] as String? ?? e['note'] as String? ?? tr(kind), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                Typed([niceDay(e['entryDate'] as String), if (e['partyName'] != null || e['category'] != null) ?e['note'] as String?].join(', '), style: const TextStyle(color: muted, fontSize: 15)),
                Text('Deleted ${when(e['voidedAt'] as String)}', style: const TextStyle(color: muted, fontSize: 15)),
                if (e['byName'] != null) Typed(e['byName'] as String, style: const TextStyle(color: muted, fontSize: 15)),
              ]))),
              const SizedBox(width: 12),
              ConstrainedBox(constraints: const BoxConstraints(maxWidth: 140), child: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Money(e['amountPaise'] as int, color: out ? gaveColor : gotColor), Text(kind, style: const TextStyle(color: muted)), const SizedBox(height: 6),
                OutlinedButton(onPressed: () => gone ? say(context, 'Restore the contact first') : act(context, ref, (a) => a.call<Object?>('POST', '${widget.shop.base}/deleted/$tab/${e['id']}/restore'), done: 'Brought back'), child: const Text('Bring back')),
              ])),
            ]));
          }(),
          Pages(offset, rows.length, (v) => setState(() => offset = v)),
        ]);
      })),
    ]),
  );
}
