import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../models.dart';
import '../ui.dart';
import 'khata.dart';
import 'shell.dart';

class Stars extends StatelessWidget {
  const Stars(this.n, {super.key, this.size = 18});
  final num n;
  final double size;
  @override
  Widget build(BuildContext context) => Semantics(label: '$n of 5 stars', child: Row(mainAxisSize: MainAxisSize.min, children: [for (var i = 1; i <= 5; i++) Icon(i <= n.round() ? Icons.star_rounded : Icons.star_outline_rounded, size: size, color: body)]));
}

/// What customers and online buyers said about the shop.
class RatingsScreen extends StatefulWidget {
  const RatingsScreen(this.shop, {super.key});
  final Shop shop;
  @override
  State<RatingsScreen> createState() => _RatingsScreenState();
}

class _RatingsScreenState extends State<RatingsScreen> {
  int offset = 0;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Ratings')),
    body: Load('${widget.shop.base}/ratings?offset=$offset', builder: (context, raw) {
      final d = raw! as Json, count = d['count'] as int, average = d['average'] as num? ?? 0, rows = listOf(d['rows'], (j) => j);
      return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 30), children: [
        if (count == 0) const Empty('No ratings yet', text: 'Buyers can rate an online order once it is finished, and customers can rate you on the statement link you send them.')
        else Padding(padding: const EdgeInsets.fromLTRB(16, 18, 16, 18), child: Row(children: [
          Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('$average', style: const TextStyle(fontSize: 52, height: 1.1, fontWeight: FontWeight.w800)), Stars(average), Text('$count ${count == 1 ? 'rating' : 'ratings'}', style: const TextStyle(color: muted))]),
          const SizedBox(width: 24),
          Expanded(child: Column(children: [for (final s in listOf(d['stars'], (j) => j)) Padding(padding: const EdgeInsets.symmetric(vertical: 2), child: Row(children: [
            SizedBox(width: 54, child: Text('${s['stars']} ${s['stars'] == 1 ? 'star' : 'stars'}', style: const TextStyle(color: muted, fontSize: 14))),
            Expanded(child: Align(alignment: Alignment.centerLeft, child: FractionallySizedBox(widthFactor: (s['count'] as int) / count, child: Container(height: 9, decoration: BoxDecoration(color: body.withValues(alpha: 0.75), borderRadius: const BorderRadius.horizontal(right: Radius.circular(4))))))),
            SizedBox(width: 28, child: Text('${s['count']}', textAlign: TextAlign.right, style: const TextStyle(fontWeight: FontWeight.w600))),
          ]))])),
        ])),
        for (final r in rows) _One(widget.shop, r),
        Pages(offset, rows.length, (v) => setState(() => offset = v)),
      ]);
    }),
  );
}

class _One extends ConsumerWidget {
  const _One(this.shop, this.r);
  final Shop shop;
  final Json r;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = r['text'] as String?, reply = r['reply'] as String?, hidden = r['hidden'] == true, party = r['partyId'] as String?;
    return Container(
      decoration: const BoxDecoration(border: Border(top: BorderSide(color: line))), padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Wrap(spacing: 10, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
          InkWell(onTap: party == null ? null : () => push(context, PartyScreen(shop, party)), child: Typed(r['name'] as String, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600))), Stars(r['stars'] as int), if (hidden) const Tag('Words hidden', ground: paper),
        ]),
        Text([when(r['updatedAt'] as String), if (r['orderNumber'] != null) 'order ${r['orderNumber']}'].join(', '), style: const TextStyle(color: muted)),
        if (text != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(text, style: const TextStyle(fontSize: 16.5))),
        if (reply != null) Container(
          margin: const EdgeInsets.only(top: 10), padding: const EdgeInsets.only(left: 12), decoration: const BoxDecoration(border: Border(left: BorderSide(color: body, width: 2))),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [const Text('Your answer', style: TextStyle(color: muted)), Text(reply, style: const TextStyle(fontSize: 16.5))]),
        ),
        Transform.translate(offset: const Offset(-12, 0), child: Wrap(children: [
          TextButton(onPressed: () => sheet<void>(context, 'Answer ${r['name']}', _Answer(shop, r)), child: Text(reply == null ? 'Answer' : 'Change answer')),
          if (text != null) TextButton(onPressed: () => act(context, ref, (a) => a.call<Object?>('PATCH', '${shop.base}/ratings/${r['id']}', {'hidden': !hidden}), done: hidden ? 'Buyers see these words again' : 'Buyers no longer see these words'), child: Text(hidden ? 'Show these words' : 'Hide these words')),
        ])),
      ]),
    );
  }
}

class _Answer extends StatefulWidget {
  const _Answer(this.shop, this.r);
  final Shop shop;
  final Json r;
  @override
  State<_Answer> createState() => _AnswerState();
}

class _AnswerState extends State<_Answer> {
  late final text = TextEditingController(text: widget.r['reply'] as String?);
  @override
  void dispose() { text.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    TextBox('Your answer', text, auto: true, max: 500, help: 'They see it on their page, and buyers see it in your online shop'),
    SaveButton<Object?>('Save answer', onSave: (a) => a.call('PATCH', '${widget.shop.base}/ratings/${widget.r['id']}', {'reply': text.text})),
  ]));
}
