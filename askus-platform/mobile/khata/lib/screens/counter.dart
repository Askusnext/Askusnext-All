import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' show DateFormat;
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:uuid/uuid.dart';

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../printer.dart';
import '../ui.dart';
import 'approvals.dart';
import 'bills.dart';
import 'items.dart';
import 'khata.dart' show query;
import 'pick.dart';
import 'scan.dart';
import 'settings.dart' show UpiQr;
import 'shell.dart';
import 'tell.dart';

/// One line of the bill at the counter. `price` is what someone typed; without it the customer's own price or the item's price is used.
extension type _Line(Json j) {
  int get key => j['key'] as int;
  String? get itemId => j['itemId'] as String?;
  String get name => j['name'] as String;
  String get unit => j['unit'] as String;
  int get gstBps => j['gstBps'] as int;
  bool get taxInclusive => j['taxInclusive'] as bool;
  int get base => j['base'] as int;
  int? get stock => j['stock'] as int?;
  String get qty => j['qty'] as String;
  set qty(String v) => j['qty'] = v;
  String? get price => j['price'] as String?;
  set price(String? v) => j['price'] = v;
}

typedef _Sums = ({bool ok, List<({int qty, int price, int off, int total, bool short})> lines, int before, int less, int total});

/// The bill being made and the ones on hold. Kept on this phone, so an app that is opened again still has the half-made bill.
class _Till extends ChangeNotifier {
  _Till(this.shop);
  final Shop shop;
  Json cart = _fresh();
  List<Json> held = [];
  Timer? _soon;
  static Json _fresh() => {'id': const Uuid().v4(), 'lines': <Json>[], 'party': null, 'less': ''};
  String get _key => 'counter.${shop.id}';
  List<_Line> get lines => [for (final l in cart['lines'] as List) _Line(l as Json)];
  Party? get party => cart['party'] == null ? null : Party(cart['party'] as Json);
  set party(Party? p) { cart['party'] = p?.j; changed(); }

  Future<void> restore() async {
    try {
      final v = await phoneStore.read(key: _key);
      if (v == null || lines.isNotEmpty) return;
      final j = jsonDecode(v) as Json;
      cart = j['cart'] as Json; held = listOf(j['held'], (x) => x);
      notifyListeners();
    } catch (_) {} // what was kept cannot be read, so it starts empty
  }

  void changed() { notifyListeners(); _soon?.cancel(); _soon = Timer(const Duration(milliseconds: 400), _keep); }
  void _keep() => phoneStore.write(key: _key, value: jsonEncode({'cart': cart, 'held': held})).ignore();
  @override
  void dispose() { if (_soon?.isActive ?? false) { _soon!.cancel(); _keep(); } super.dispose(); }

  int get _next => lines.fold(0, (n, l) => l.key > n ? l.key : n) + 1;
  void add(Item i) {
    final old = lines.where((l) => l.itemId == i.id).firstOrNull;
    if (old != null) { step(old, 1); return; }
    (cart['lines'] as List).add(<String, dynamic>{'key': _next, 'itemId': i.id, 'name': i.name, 'unit': i.unit, 'hsn': i.hsn, 'gstBps': i.gstBps, 'taxInclusive': i.taxInclusive, 'base': i.sale, 'stock': i.product ? i.stock : null, 'qty': '1', 'price': null});
    changed();
  }

  void loose(String name, int paise) {
    (cart['lines'] as List).add(<String, dynamic>{'key': _next, 'itemId': null, 'name': name, 'unit': 'pcs', 'hsn': null, 'gstBps': 0, 'taxInclusive': false, 'base': paise, 'stock': null, 'qty': '1', 'price': null});
    changed();
  }

  void step(_Line l, int by) {
    final n = (toMilli(l.qty) ?? 0) + by * 1000;
    if (n <= 0) { remove(l); return; }
    l.qty = editMilli(n);
    changed();
  }

  void remove(_Line l) { (cart['lines'] as List).removeWhere((x) => (x as Json)['key'] == l.key); changed(); }
  void clear() { cart = _fresh(); changed(); }
  void hold() { held = [...held, {...cart, 'at': DateTime.now().toIso8601String()}]; clear(); }
  void resume(Json h) { held = [...held.where((x) => x['id'] != h['id']), if (lines.isNotEmpty) {...cart, 'at': DateTime.now().toIso8601String()}]; cart = {...h}..remove('at'); changed(); }

  _Sums sums(Map<String, int>? own) {
    final p = party, across = p?.stateCode != null && shop.stateCode != null && p!.stateCode != shop.stateCode;
    var ok = lines.isNotEmpty;
    ({int taxable, int tax, int total}) tax(_Line l, int n, int price, int off) => taxLine(qtyMilli: n, price: price, discount: off, inclusive: l.taxInclusive, gstBps: l.gstBps, interstate: across);
    final good = [for (final l in lines) () {
      final n = toMilli(l.qty) ?? 0, typed = l.price == null ? null : toPaise(l.price!.isEmpty ? '0' : l.price!), price = l.price == null ? ((own ?? const {})[l.itemId] ?? l.base) : typed ?? 0;
      final short = l.stock != null && n > l.stock!;
      if (n == 0 || (l.price != null && typed == null) || (short && !shop.allowNegativeStock)) ok = false;
      return (l: l, qty: n, price: price, net: (n * price / 1000).round(), total: tax(l, n, price, 0).total, short: short);
    }()];
    final before = good.fold(0, (s, g) => s + g.total), text = cart['less'] as String, less = text.isEmpty ? 0 : toPaise(text);
    if (less == null || less > before) ok = false;
    final off = less == null || less == 0 || less > before ? [for (final _ in good) 0] : couponShares([for (final g in good) (net: g.net, total: g.total, inclusive: g.l.taxInclusive, gstBps: g.l.gstBps)], less);
    final exact = [for (final (i, g) in good.indexed) tax(g.l, g.qty, g.price, off[i]).total].fold(0, (s, t) => s + t);
    return (ok: ok, lines: [for (final (i, g) in good.indexed) (qty: g.qty, price: g.price, off: off[i], total: g.total, short: g.short)], before: before, less: less ?? 0, total: (exact / 100).round() * 100);
  }

  Json body(_Sums s, {required bool paid, String? mode}) => {
    'clientId': cart['id'], 'type': 'SALE', 'billDate': today(), if (party != null) 'partyId': party!.id, 'paidPaise': paid ? s.total : 0, 'mode': ?(paid ? mode : null),
    'lines': [for (final (i, l) in lines.indexed) {'itemId': l.itemId, 'name': l.name, 'hsn': l.j['hsn'], 'unit': l.unit, 'gstBps': l.gstBps, 'taxInclusive': l.taxInclusive, 'qtyMilli': s.lines[i].qty, 'pricePaise': s.lines[i].price, 'discountPaise': s.lines[i].off}],
  };
}

/// The customer's own prices, when they have a price list.
Map<String, int>? _own(WidgetRef ref, Shop shop, Party? p) {
  if (p?.priceListId == null) return null;
  final j = ref.watch(getProvider('${shop.base}/price-lists/${p!.priceListId}')).value as Json?;
  return j == null ? null : {for (final i in listOf(j['items'], (x) => x)) i['itemId'] as String: i['pricePaise'] as int};
}

/// Made for a queue: scan or tap, take the money, next customer.
class CounterScreen extends ConsumerStatefulWidget {
  const CounterScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<CounterScreen> createState() => _CounterScreenState();
}

class _CounterScreenState extends ConsumerState<CounterScreen> {
  late final till = _Till(widget.shop)..addListener(_again)..restore();
  final search = TextEditingController(), box = FocusNode();
  Timer? pause;
  String text = '';
  void _again() { if (mounted) setState(() {}); }
  @override
  void dispose() { pause?.cancel(); till..removeListener(_again)..dispose(); search.dispose(); box.dispose(); super.dispose(); }

  String path(String q) => '${widget.shop.base}/items?${query({'sort': 'sold', 'limit': '60', 'q': q})}';
  void clean() { pause?.cancel(); search.clear(); if (text.isNotEmpty) setState(() => text = ''); }

  /// A scanner that is paired with the phone types the code and presses Enter. Typing a name and pressing Enter takes the first match.
  Future<void> enter() async {
    final q = search.text.trim();
    if (q.isEmpty) return;
    Item? hit;
    if (!await act(context, ref, (a) async => hit = await byBarcode(a, widget.shop, q) ?? listOf(await a.call<Object?>('GET', path(q)), Item.new).firstOrNull) || !mounted) return;
    if (hit == null) { say(context, 'Nothing found for $q'); return; }
    till.add(hit!); clean(); box.requestFocus();
  }

  Future<void> scan() => push<void>(context, ScanScreen(onCode: (code) async {
    Item? i;
    try { i = await byBarcode(ref.read(apiProvider), widget.shop, code); } on ApiError catch (e) { return (e.message, false); }
    if (i == null) return ('No item has the barcode $code', false);
    till.add(i);
    return (i.name, true);
  }));

  Future<void> who() async {
    final p = await pickParty(context, widget.shop, 'CUSTOMER');
    if (p != null) till.party = p;
  }

  Future<void> cart() async {
    final next = await sheet<String>(context, 'This bill', _CartView(till));
    if (next == null || !mounted) return;
    switch (next) {
      case 'hold': till.hold();
      case 'who' || 'amount':
        if (next == 'who') { await who(); } else { await loose(); }
        if (mounted && till.lines.isNotEmpty) await cart();
      default: await pay(next);
    }
  }

  Future<void> loose() async {
    final r = await sheet<(String, int)>(context, 'Add an amount', const _Loose());
    if (r != null) till.loose(r.$1, r.$2);
  }

  Future<void> pay(String how) async {
    if (how == 'later' && till.party == null) { await who(); if (!mounted || till.party == null) return; }
    (String, Json)? refused;
    final r = await sheet<(Bill, int)>(context, switch (how) { 'cash' => 'Take cash', 'online' => 'Pay by UPI', _ => 'Write in their khata' }, _Pay(till, how, (why, body) => refused = (why, body)));
    if (!mounted) return;
    if (refused != null) { if (await askApproval(context, widget.shop, kind: 'BILL', reason: refused!.$1, body: {'bill': refused!.$2}, stay: true)) till.clear(); return; }
    if (r == null) return;
    till.clear(); clean();
    await sheet<void>(context, 'Bill saved', _Done(widget.shop, r.$1, r.$2));
  }

  @override
  Widget build(BuildContext context) {
    final lines = till.lines, own = _own(ref, widget.shop, till.party), sums = till.sums(own);
    return Scaffold(
      appBar: AppBar(title: const Text('Counter'), actions: [IconButton(tooltip: tr('Scan items'), icon: const Icon(Icons.qr_code_scanner), onPressed: scan), const SizedBox(width: 4)]),
      bottomNavigationBar: lines.isEmpty ? null : SafeArea(child: Padding(padding: const EdgeInsets.all(12), child: FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(64, 58)), onPressed: cart, child: Row(children: [
        Text('${lines.length} ${lines.length == 1 ? 'item' : 'items'}'), const SizedBox(width: 12), Expanded(child: Align(alignment: Alignment.centerRight, heightFactor: 1, child: Money(sums.total, size: 24, color: Colors.white, weight: FontWeight.w800))), const Icon(Icons.chevron_right),
      ])))),
      body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 8), child: TextField(
          key: const Key('counter'), controller: search, focusNode: box, textInputAction: TextInputAction.done, onSubmitted: (_) => enter(),
          onChanged: (v) { pause?.cancel(); pause = Timer(const Duration(milliseconds: 250), () { if (mounted) setState(() => text = v.trim()); }); },
          decoration: InputDecoration(hintText: tr('Scan, or type a name'), prefixIcon: const Icon(Icons.search), isDense: true),
        )),
        if (till.held.isNotEmpty) SingleChildScrollView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.fromLTRB(16, 0, 16, 8), child: Row(spacing: 8, children: [
          const Text('On hold', style: TextStyle(color: muted, fontSize: 16)),
          for (final h in till.held) ActionChip(backgroundColor: marigoldSoft, side: BorderSide.none, label: Typed((h['party'] as Json?)?['name'] as String? ?? DateFormat('h:mm a').format(DateTime.parse(h['at'] as String)), style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600)), onPressed: () => till.resume(h)),
        ])),
        Expanded(child: Load(path(text), keep: true, builder: (context, raw) {
          final items = listOf(raw, Item.new);
          if (items.isEmpty) {
            return ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
              text.isNotEmpty ? const Empty('No items match', text: 'Try another name or code, or add an amount without an item.')
                : Empty('No items yet', text: 'Add what you sell once. What sells most shows here first.', action: widget.shop.can('items') ? FilledButton(onPressed: () => sheet<void>(context, 'Add item', ItemForm(widget.shop)), child: const Text('Add item')) : null),
              Center(child: TextButton(onPressed: loose, child: const Text('Add an amount without an item'))),
            ]);
          }
          return CustomScrollView(physics: const AlwaysScrollableScrollPhysics(), slivers: [
            SliverPadding(padding: const EdgeInsets.fromLTRB(16, 4, 16, 8), sliver: SliverGrid.builder(
              gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 220, mainAxisExtent: 96, mainAxisSpacing: 8, crossAxisSpacing: 8), itemCount: items.length,
              itemBuilder: (context, n) {
                final i = items[n], on = lines.where((l) => l.itemId == i.id).firstOrNull;
                return Material(color: on == null ? Colors.white : petrolSoft, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: on == null ? line : petrol)), clipBehavior: Clip.antiAlias, child: InkWell(
                  onTap: () { till.add(i); if (text.isNotEmpty) clean(); },
                  child: Padding(padding: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                    Typed(i.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16.5, height: 1.2, fontWeight: FontWeight.w600)),
                    Row(children: [Flexible(child: Money(own?[i.id] ?? i.sale, size: 16)), const Spacer(), if (on != null) Typed('× ${on.qty}', style: const TextStyle(fontWeight: FontWeight.w600, color: petrol)) else if (i.product && i.stock <= 0) const Text('Out', style: TextStyle(color: muted))]),
                  ])),
                ));
              },
            )),
            SliverToBoxAdapter(child: Center(child: Padding(padding: const EdgeInsets.only(bottom: 16), child: TextButton(onPressed: loose, child: const Text('Add an amount without an item'))))),
          ]);
        })),
      ]),
    );
  }
}

/// The bill so far. Closes with what to do next.
class _CartView extends ConsumerWidget {
  const _CartView(this.till);
  final _Till till;
  @override
  Widget build(BuildContext context, WidgetRef ref) => ListenableBuilder(listenable: till, builder: (context, _) {
    final own = _own(ref, till.shop, till.party), s = till.sums(own), p = till.party;
    void go(String next) => Navigator.pop(context, next);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        Expanded(child: Align(alignment: Alignment.centerLeft, child: TextButton.icon(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: () => go('who'), icon: const Icon(Icons.person_outline), label: p == null ? const Text('Add customer') : Typed(p.name, maxLines: 1, overflow: TextOverflow.ellipsis)))),
        if (p != null) IconButton(tooltip: tr('No customer'), onPressed: () => till.party = null, icon: const Icon(Icons.close, size: 20)),
        TextButton(onPressed: till.lines.isEmpty ? null : () => go('hold'), child: const Text('Hold')),
      ]),
      if (till.lines.isEmpty) const Hint('Scan or tap an item to start.'),
      for (final (i, l) in till.lines.indexed) _LineRow(till, l, s.lines[i], key: ValueKey('${till.cart['id']}${l.key}')),
      const Divider(),
      Align(alignment: Alignment.centerLeft, child: TextButton(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: () => go('amount'), child: const Text('Add an amount without an item'))),
      if (till.lines.isNotEmpty) ...[
        Row(children: [const Expanded(child: Text('Less', style: TextStyle(color: muted, fontSize: 16))), SizedBox(width: 130, child: _Small('less', till.cart['less'] as String, money: true, wrong: s.less > s.before || (till.cart['less'] != '' && toPaise(till.cart['less'] as String) == null), onChanged: (v) { till.cart['less'] = v; till.changed(); }))]),
        const SizedBox(height: 10), const Divider(color: body, thickness: 2), const SizedBox(height: 6),
        Row(children: [const Text('Total', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600)), const SizedBox(width: 12), Expanded(child: Align(alignment: Alignment.centerRight, child: Money(s.total, size: 34, weight: FontWeight.w800)))]),
        const SizedBox(height: 14),
        Row(children: [Expanded(child: FilledButton(onPressed: s.ok ? () => go('cash') : null, child: const Text('Cash'))), const SizedBox(width: 10), Expanded(child: FilledButton(onPressed: s.ok ? () => go('online') : null, child: const Typed('UPI')))]),
        const SizedBox(height: 10),
        OutlinedButton(onPressed: s.ok ? () => go('later') : null, child: const Text('Write in their khata')),
      ],
    ]);
  });
}

class _LineRow extends StatelessWidget {
  const _LineRow(this.till, this.l, this.s, {super.key});
  final _Till till;
  final _Line l;
  final ({int qty, int price, int off, int total, bool short}) s;
  @override
  Widget build(BuildContext context) => Container(
    decoration: const BoxDecoration(border: Border(top: BorderSide(color: line))), padding: const EdgeInsets.symmetric(vertical: 10),
    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: Typed(l.name, style: const TextStyle(fontSize: 17, height: 1.25, fontWeight: FontWeight.w600))), const SizedBox(width: 12), Money(s.total)]),
      const SizedBox(height: 6),
      Row(children: [
        IconButton.outlined(tooltip: tr('One less'), style: IconButton.styleFrom(side: const BorderSide(color: line)), onPressed: () => till.step(l, -1), icon: const Icon(Icons.remove, color: petrol)),
        SizedBox(width: 62, child: _Small('qty', l.qty, wrong: s.qty == 0, onChanged: (v) { l.qty = v; till.changed(); })),
        IconButton.outlined(tooltip: tr('One more'), style: IconButton.styleFrom(side: const BorderSide(color: line)), onPressed: () => till.step(l, 1), icon: const Icon(Icons.add, color: petrol)),
        Flexible(child: Padding(padding: const EdgeInsets.symmetric(horizontal: 6), child: Typed('${l.unit} ×', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: muted)))),
        SizedBox(width: 92, child: _Small('price', l.price ?? editPaise(s.price), money: true, wrong: l.price != null && toPaise(l.price!.isEmpty ? '0' : l.price!) == null, onChanged: (v) { l.price = v; till.changed(); })),
        const Spacer(),
        IconButton(tooltip: tr('Remove'), onPressed: () => till.remove(l), icon: const Icon(Icons.close, color: muted)),
      ]),
      if (s.short) Padding(padding: const EdgeInsets.only(top: 6), child: Tag('Only ${qty(l.stock! < 0 ? 0 : l.stock!)} ${l.unit} in stock${till.shop.allowNegativeStock ? '' : ', so this cannot be saved'}')),
    ]),
  );
}

/// A narrow box for a number that a button beside it can change too.
class _Small extends StatefulWidget {
  const _Small(this.what, this.value, {required this.onChanged, this.money = false, this.wrong = false});
  final String what, value;
  final ValueChanged<String> onChanged;
  final bool money, wrong;
  @override
  State<_Small> createState() => _SmallState();
}

class _SmallState extends State<_Small> {
  late final c = TextEditingController(text: widget.value);
  @override
  void didUpdateWidget(_Small old) {
    super.didUpdateWidget(old);
    if (widget.value != c.text && widget.value != old.value) c.text = widget.value;
  }

  @override
  void dispose() { c.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Semantics(label: tr(widget.what == 'qty' ? 'Quantity' : widget.what == 'price' ? 'Price' : 'Take off the bill'), child: TextField(
    key: Key(widget.what), controller: c, onChanged: widget.onChanged, textAlign: widget.money ? TextAlign.right : TextAlign.center, keyboardType: const TextInputType.numberWithOptions(decimal: true),
    style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: widget.wrong ? gaveColor : body),
    decoration: InputDecoration(isDense: true, prefixText: widget.money ? '₹ ' : null, contentPadding: const EdgeInsets.symmetric(horizontal: 8, vertical: 11), enabledBorder: widget.wrong ? OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: gaveColor)) : null),
  ));
}

/// An amount for something that is not in the item list.
class _Loose extends StatefulWidget {
  const _Loose();
  @override
  State<_Loose> createState() => _LooseState();
}

class _LooseState extends State<_Loose> {
  final amount = TextEditingController(), name = TextEditingController();
  @override
  void dispose() { amount.dispose(); name.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final p = toPaise(amount.text) ?? 0;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      AmountBox('Amount', amount, big: true, onChanged: (_) => setState(() {})),
      TextBox('What is it?', name, hint: 'Goods', help: 'Printed on the bill', max: 160),
      FilledButton(onPressed: p == 0 ? null : () => Navigator.pop(context, (name.text.trim().isEmpty ? 'Goods' : name.text.trim(), p)), child: const Text('Add to bill')),
    ]);
  }
}

/// The notes someone is likely to hand over for this total.
List<int> notesFor(int total) => {for (final n in const [1000, 5000, 10000, 20000, 50000]) (total / n).ceil() * n}.where((n) => n > total).take(4).toList();

/// Takes the money and saves the bill. Closes with the bill and what to give back.
class _Pay extends ConsumerStatefulWidget {
  const _Pay(this.till, this.how, this.refused);
  final _Till till;
  final String how;
  final void Function(String why, Json body) refused;
  @override
  ConsumerState<_Pay> createState() => _PayState();
}

class _PayState extends ConsumerState<_Pay> {
  final given = TextEditingController();
  @override
  void dispose() { given.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final till = widget.till, shop = till.shop, p = till.party, s = till.sums(_own(ref, shop, p)), cash = widget.how == 'cash', later = widget.how == 'later';
    final got = given.text.trim().isEmpty ? s.total : toPaise(given.text), ok = !cash || (got != null && got >= s.total);
    Widget row(String name, int paise, {Color? color}) => Row(children: [Text(name, style: const TextStyle(fontSize: 17)), const SizedBox(width: 12), Expanded(child: Align(alignment: Alignment.centerRight, child: Money(paise, size: 32, weight: FontWeight.w800, color: color)))]);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (cash) ...[
        row('To pay', s.total), const SizedBox(height: 14),
        AmountBox('Cash given', given, big: true, gap: 6, onChanged: (_) => setState(() {})),
        Hint(ok ? 'Leave empty when it is exact' : 'Enter at least ${rupees(s.total)}', gap: 10),
        Wrap(spacing: 8, runSpacing: 4, children: [for (final n in notesFor(s.total)) OutlinedButton(onPressed: () => setState(() => given.text = editPaise(n)), child: Typed(rupees(n)))]),
        const SizedBox(height: 14),
        if (ok && got! > s.total) Container(margin: const EdgeInsets.only(bottom: 14), padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8), decoration: BoxDecoration(color: gotSoft, borderRadius: BorderRadius.circular(10)), child: row('Give back', got - s.total, color: gotColor)),
      ] else if (later) ...[
        Typed(p!.name, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w600)), Hint('${rupees(s.total)} is added to what they owe.'),
        if (p.creditLimit != null && p.balance + s.total > p.creditLimit!) Notice('This goes over their credit limit of ${rupees(p.creditLimit!)}.', warn: true),
      ] else if (shop.upiId != null) ...[
        Center(child: UpiQr(shop, s.total)), const SizedBox(height: 12), const Hint('This app is not told when the money arrives. Check your bank or UPI app first.'),
      ] else ...[row('To pay', s.total), const SizedBox(height: 10), const Hint('Collect it the way you usually do. To show a QR code here, add your UPI ID in Shop details.')],
      SaveButton<(Bill, int)>(cash ? 'Cash received' : later ? 'Save bill' : 'I received ${rupees(s.total)}', enabled: ok && s.ok,
        onSave: (a) async { final b = Bill(await a.call<Json>('POST', '${shop.base}/bills', till.body(s, paid: !later, mode: cash ? 'CASH' : 'ONLINE'))); return (b, cash && got! > b.total ? got - b.total : 0); },
        refused: (e) { if (e.code != 'APPROVAL') return false; widget.refused(e.message, till.body(s, paid: !later, mode: cash ? 'CASH' : 'ONLINE')); Navigator.pop(context); return true; }),
    ]);
  }
}

class _Done extends StatelessWidget {
  const _Done(this.shop, this.b, this.back);
  final Shop shop;
  final Bill b;
  final int back;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    SumRow('Bill ${b.number}', b.total),
    if (back > 0) Container(margin: const EdgeInsets.only(top: 10), padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10), decoration: BoxDecoration(color: gotSoft, borderRadius: BorderRadius.circular(10)), child: Row(children: [const Text('Give back', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600)), const SizedBox(width: 12), Expanded(child: Align(alignment: Alignment.centerRight, child: Money(back, size: 34, weight: FontWeight.w800, color: gotColor)))])),
    const SizedBox(height: 16),
    FilledButton(onPressed: () => Navigator.pop(context), child: const Text('Next customer')), const SizedBox(height: 10),
    Row(spacing: 8, children: [
      Expanded(child: OutlinedButton(onPressed: () => sheet<void>(context, 'Print bill', PrintBill(shop, b.id)), child: const Text('Print'))),
      Expanded(child: OutlinedButton(onPressed: () { final c = Navigator.of(context).context; Navigator.pop(context); tell(c, shop, 'bills', b.id, always: true); }, child: const Text('Send'))),
      Expanded(child: OutlinedButton(onPressed: () { final nav = Navigator.of(context)..pop(); nav.push(MaterialPageRoute<void>(builder: (_) => BillScreen(shop, b.id))); }, child: const Text('Open bill', maxLines: 1, overflow: TextOverflow.ellipsis))),
    ]),
  ]);
}
