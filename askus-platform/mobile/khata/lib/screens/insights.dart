import 'package:intl/intl.dart' show DateFormat;
import 'package:material_ui/material_ui.dart';

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'items.dart';
import 'khata.dart';
import 'money.dart';
import 'shell.dart';

class InsightsScreen extends StatefulWidget {
  const InsightsScreen(this.shop, {super.key, this.from, this.to});
  final Shop shop;
  final String? from, to;
  @override
  State<InsightsScreen> createState() => _InsightsScreenState();
}

class _InsightsScreenState extends State<InsightsScreen> {
  late String span = widget.from == null || widget.to == null ? '30' : 'own', from = widget.from ?? shiftDay(today(), -29), to = widget.to ?? today();
  void pick(String s) => setState(() { span = s; if (s != 'own') { from = shiftDay(today(), 1 - int.parse(s)); to = today(); } });
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Insights')),
    body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SizedBox(height: 8),
      Chips(span, const {'30': 'Last 30 days', '90': 'Last 90 days', '365': 'Last year', 'own': 'Choose dates'}, pick),
      if (span == 'own') RangeBar(from, to, (a, b) => setState(() { from = a; to = b; })),
      Expanded(child: Load('${widget.shop.base}/insights?${query({'from': from, 'to': to})}', keep: true, builder: (context, raw) => page(context, raw! as Json))),
    ]),
  );

  Widget page(BuildContext context, Json d) {
    final sales = d['salesPaise'] as int, before = d['salesBeforePaise'] as int, bills = d['billCount'] as int;
    final change = before == 0 ? null : ((sales - before) * 100 / before.abs()).round();
    final ages = listOf(d['ageing'], (j) => j), owed = ages.fold(0, (s, a) => s + (a['amountPaise'] as int));
    final slow = listOf(d['slow'], (j) => j), days = listOf(d['days'], (j) => j);
    Widget text(String t) => Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Text(t, style: const TextStyle(color: muted, fontSize: 16)));
    return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 30), children: [
      Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 0), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Sales', style: TextStyle(color: muted, fontSize: 16)), Money(sales, size: 40, weight: FontWeight.w800),
        Text(change == null ? 'No sales in the same number of days before, to compare with.' : change == 0 ? 'Same as the same number of days before.' : '${change.abs()}% ${change > 0 ? 'more' : 'less'} than the same number of days before (${rupees(before)}).', style: const TextStyle(fontSize: 16)),
        const SizedBox(height: 16),
        if (days.isNotEmpty) _Sales(days, d['step'] as String, key: ValueKey('$from$to')),
      ])),
      const SizedBox(height: 8),
      Figures([('Average bill', bills == 0 ? 0 : (sales / bills / 100).round() * 100), ('Collected in cash', d['cashPaise'] as int), ('Collected online', d['onlinePaise'] as int), ('Owed to you', owed)]),
      text(bills == 1 ? '1 sale bill in these days.' : '$bills sale bills in these days.'),
      const Heading('How old the dues are'),
      text(owed > 0 ? 'Payments are counted against the oldest amounts first.' : 'Nobody owes you anything today.'),
      if (owed > 0) _Bars([for (final a in ages) (a['label'] as String, a['partyCount'] == 0 ? '' : '${a['partyCount']} ${a['partyCount'] == 1 ? 'customer' : 'customers'}', a['amountPaise'] as int, null)], color: gaveColor),
      const Heading('Best customers'),
      if ((d['customers'] as List).isEmpty) text('Bills made for a customer show here. Walk-in sales do not.'),
      _Bars([for (final c in listOf(d['customers'], (j) => j)) (c['name'] as String, '${c['billCount']} ${c['billCount'] == 1 ? 'bill' : 'bills'}', c['salesPaise'] as int, () => push<void>(context, PartyScreen(widget.shop, c['id'] as String)))]),
      const Heading('Best sellers'),
      if ((d['best'] as List).isEmpty) text('What you sell shows here.'),
      _Bars([for (final i in listOf(d['best'], (j) => j)) (i['name'] as String, '${qty(i['qtyMilli'] as int)} ${i['unit']}, margin ${rupees(i['marginPaise'] as int)}', i['salesPaise'] as int, i['id'] == null ? null : () => push<void>(context, ItemScreen(widget.shop, i['id'] as String)))]),
      const Heading('Not selling'),
      text(slow.isEmpty ? 'Everything in stock was sold in the last 30 days.' : 'In stock, but not sold for 30 days or more. The amount is what you paid for it.'),
      const SizedBox(height: 6),
      for (final i in slow) ListTile(shape: const Border(top: BorderSide(color: line)), title: Text(i['name'] as String), subtitle: Text('${qty(i['stockMilli'] as int)} ${i['unit']}, ${i['lastDate'] == null ? 'never sold' : 'last sold ${niceDay(i['lastDate'] as String)}'}'), trailing: Money(i['valuePaise'] as int), onTap: () => push(context, ItemScreen(widget.shop, i['id'] as String))),
    ]);
  }
}

/// Names with a bar under each, in the order given.
class _Bars extends StatelessWidget {
  const _Bars(this.rows, {this.color = const Color(0xBF1B2433)});
  final List<(String, String, int, VoidCallback?)> rows;
  final Color color;
  @override
  Widget build(BuildContext context) {
    final most = rows.fold(1, (m, r) => r.$3 > m ? r.$3 : m);
    return Column(children: [for (final r in rows) InkWell(onTap: r.$4, child: Padding(padding: const EdgeInsets.fromLTRB(16, 9, 16, 9), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(r.$1, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)), if (r.$2.isNotEmpty) Text(r.$2, style: const TextStyle(color: muted, fontSize: 14))])),
        const SizedBox(width: 12), Money(r.$3, size: 16),
      ]),
      const SizedBox(height: 6),
      if (r.$3 > 0) FractionallySizedBox(widthFactor: (r.$3 / most).clamp(0.01, 1), child: Container(height: 8, decoration: BoxDecoration(color: color, borderRadius: const BorderRadius.horizontal(right: Radius.circular(4))))),
    ])))]);
  }
}

/// Sales over time; returns can take a day below the line. Tap or drag to read one bar.
class _Sales extends StatefulWidget {
  const _Sales(this.days, this.step, {super.key});
  final List<Json> days;
  final String step;
  @override
  State<_Sales> createState() => _SalesState();
}

class _SalesState extends State<_Sales> {
  int? at;
  @override
  Widget build(BuildContext context) {
    final days = widget.days;
    int v(int i) => days[i]['salesPaise'] as int;
    var up = 0, down = 0;
    for (var i = 0; i < days.length; i++) { if (v(i) > up) up = v(i); if (-v(i) > down) down = -v(i); }
    const height = 140.0;
    final all = up + down == 0 ? 1 : up + down, top = up + down == 0 ? height : height * up / all;
    String name(int i) { final d = DateTime.parse(days[i]['startDate'] as String); return widget.step == 'month' ? DateFormat('MMMM y').format(d) : widget.step == 'week' ? 'Week from ${DateFormat('d MMM').format(d)}' : DateFormat('EEEE, d MMM').format(d); }
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Text(at == null ? 'Sales by ${widget.step}' : name(at!), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)), if (at != null) Money(v(at!), size: 16)]),
      const SizedBox(height: 10),
      LayoutBuilder(builder: (context, box) {
        void pick(Offset o) => setState(() => at = (o.dx / box.maxWidth * days.length).floor().clamp(0, days.length - 1));
        return Semantics(label: 'Sales by ${widget.step}', child: GestureDetector(
          behavior: HitTestBehavior.opaque, onTapDown: (d) => pick(d.localPosition), onHorizontalDragUpdate: (d) => pick(d.localPosition),
          child: SizedBox(height: height, child: Stack(children: [
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [for (var i = 0; i < days.length; i++) Expanded(child: Padding(
              padding: EdgeInsets.only(top: v(i) >= 0 ? top - height * v(i) / all : top, left: 1, right: 1),
              child: Container(height: height * v(i).abs() / all, decoration: BoxDecoration(color: at == i ? petrol : const Color(0xBF1B2433), borderRadius: v(i) >= 0 ? const BorderRadius.vertical(top: Radius.circular(3)) : const BorderRadius.vertical(bottom: Radius.circular(3)))),
            ))]),
            Positioned(top: top - 1, left: 0, right: 0, height: 1, child: const ColoredBox(color: muted)),
          ])),
        ));
      }),
      const SizedBox(height: 6),
      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Text(niceDay(days.first['startDate'] as String), style: const TextStyle(color: muted)), Text(niceDay(days.last['startDate'] as String), style: const TextStyle(color: muted))]),
    ]);
  }
}
