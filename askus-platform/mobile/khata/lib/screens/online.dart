import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'bills.dart';
import 'shell.dart';

const _word = {'NEW': 'New', 'ACCEPTED': 'Accepted', 'READY': 'Ready', 'DONE': 'Done', 'REJECTED': 'Rejected'};

/// Orders from the shop's own web page, and the settings of that page.
class OnlineScreen extends ConsumerStatefulWidget {
  const OnlineScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<OnlineScreen> createState() => _OnlineScreenState();
}

class _OnlineScreenState extends ConsumerState<OnlineScreen> {
  String tab = 'orders';
  @override
  Widget build(BuildContext context) {
    final base = widget.shop.base;
    final store = ref.watch(getProvider('$base/store')).value as Json?, web = (ref.watch(getProvider('/auth/options')).value as Json?)?['webUrl'] as String?;
    final open = store?['enabled'] == true;
    final url = web == null || store?['slug'] == null ? null : '$web/store?s=${store!['slug']}';
    return Scaffold(
      appBar: AppBar(title: const Text('Online shop'), actions: [if (open && url != null) ...[
        IconButton(tooltip: tr('See your shop'), icon: const Icon(Icons.open_in_new), onPressed: () => launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication)),
        IconButton(tooltip: tr('Share link'), icon: const Icon(Icons.ios_share), onPressed: () => SharePlus.instance.share(ShareParams(text: url))),
      ]]),
      body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 8), child: Pick(gap: 0, tab, const {'orders': 'Orders', 'shop': 'Shop settings'}, (v) => setState(() => tab = v))),
        Expanded(child: tab == 'shop'
          ? Load('$base/store', scroll: false, builder: (context, raw) => widget.shop.can('shop') ? _StoreForm(widget.shop, raw! as Json, web) : const Empty('Ask the owner or a manager', text: 'Your role in this shop cannot change these settings.'))
          : Load('$base/orders', builder: (context, raw) => ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 24), children: [
              if ((raw! as List).isEmpty) Empty('No orders yet', text: open ? 'Send your link to customers on WhatsApp, or put its QR at the counter.' : 'Your online shop is closed. Choose which items to show, pick an address, and share the link.', action: open || !widget.shop.can('shop') ? null : FilledButton(onPressed: () => setState(() => tab = 'shop'), child: const Text('Open your shop'))),
              for (final o in listOf(raw, (j) => j)) _Order(widget.shop, o),
            ]))),
      ]),
    );
  }
}

class _Order extends ConsumerWidget {
  const _Order(this.shop, this.o);
  final Shop shop;
  final Json o;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final status = o['status'] as String, home = o['address'] != null, billId = o['billId'] as String?;
    final live = status != 'DONE' && status != 'REJECTED';
    Future<bool> move(String to) => act(context, ref, (a) => a.call<Object?>('PATCH', '${shop.base}/orders/${o['id']}', {'status': to}), done: 'Order updated');
    final next = switch (status) { 'NEW' => ('Accept', 'ACCEPTED'), 'ACCEPTED' => (home ? 'Sent for delivery' : 'Ready to collect', 'READY'), 'READY' => (home ? 'Delivered' : 'Collected', 'DONE'), _ => null };
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 16), decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: line, width: 6))),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [Typed(o['name'] as String, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600)), Tag(_word[status]!, ground: live ? marigoldSoft : paper)]),
            Text('${o['number']}, ${when(o['createdAt'] as String)}', style: const TextStyle(color: muted)),
          ])),
          Money(o['totalPaise'] as int, size: 24, weight: FontWeight.w800),
        ]),
        const SizedBox(height: 8),
        for (final l in listOf(o['lines'], (j) => j)) SumRow('${l['name']}, ${qty(l['qtyMilli'] as int)} ${l['unit']}', l['totalPaise'] as int),
        if (o['couponCode'] != null) SumRow('Coupon ${o['couponCode']}', (o['totalPaise'] as int) - (o['deliveryPaise'] as int) - listOf(o['lines'], (j) => j).fold(0, (s, l) => s + (l['totalPaise'] as int))),
        if ((o['deliveryPaise'] as int) > 0) SumRow('Delivery', o['deliveryPaise'] as int),
        const SizedBox(height: 6),
        Text(home ? 'Deliver to ${o['address']}' : 'They will collect it from the shop', style: const TextStyle(fontSize: 16)),
        if (o['note'] != null) Text('“${o['note']}”', style: const TextStyle(fontSize: 16)),
        const SizedBox(height: 12),
        Wrap(spacing: 8, runSpacing: 8, children: [
          if (next != null) FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(60, 46)), onPressed: () => move(next.$2), child: Text(next.$1)),
          if (billId != null) OutlinedButton(onPressed: () => push(context, BillScreen(shop, billId)), child: Text('Bill ${o['billNumber']}')) else if (status != 'REJECTED') OutlinedButton(onPressed: () => sheet<void>(context, 'Bill for ${o['name']}', _BillOrder(shop, o)), child: const Text('Make bill')),
          OutlinedButton(onPressed: () => launchUrl(Uri(scheme: 'tel', path: o['mobile'] as String)), child: const Text('Call')),
          if (live && billId == null) OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask(context, ref, title: 'Reject this order?', text: 'The buyer sees it as rejected on their order page.', action: 'Reject', run: (a) => a.call<Object?>('PATCH', '${shop.base}/orders/${o['id']}', {'status': 'REJECTED'}), done: 'Order rejected'), child: const Text('Reject')),
        ]),
      ]),
    );
  }
}

class _BillOrder extends StatefulWidget {
  const _BillOrder(this.shop, this.o);
  final Shop shop;
  final Json o;
  @override
  State<_BillOrder> createState() => _BillOrderState();
}

class _BillOrderState extends State<_BillOrder> {
  String pay = 'none';
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Hint('Makes a sale bill of ${rupees(widget.o['totalPaise'] as int)}, takes the goods out of stock and adds it to ${widget.o['name']}’s khata.'),
    Pick(pay, const {'none': 'Not paid', 'CASH': 'Cash', 'ONLINE': 'Online'}, (v) => setState(() => pay = v)),
    if (pay == 'ONLINE') const Hint('Check that the money is in your bank first. This app is not told when a UPI payment arrives.'),
    SaveButton<Object?>('Make bill', onSave: (a) => a.call('POST', '${widget.shop.base}/orders/${widget.o['id']}/bill', {'paid': pay != 'none', if (pay != 'none') 'mode': pay})),
  ]);
}

class _StoreForm extends StatefulWidget {
  const _StoreForm(this.shop, this.s, this.web);
  final Shop shop;
  final Json s;
  final String? web;
  @override
  State<_StoreForm> createState() => _StoreFormState();
}

class _StoreFormState extends State<_StoreForm> {
  late final s = widget.s;
  late final slug = TextEditingController(text: s['slug'] as String? ?? _suggest(widget.shop.name)), headline = TextEditingController(text: s['headline'] as String?), fee = TextEditingController(text: editPaise(s['deliveryPaise'] as int)), least = TextEditingController(text: editPaise(s['minOrderPaise'] as int));
  late bool enabled = s['enabled'] as bool, delivers = s['delivers'] as bool, ratings = s['showRatings'] == true;
  static String _suggest(String name) { final t = name.toLowerCase().replaceAll(RegExp('[^a-z0-9]+'), '-').replaceAll(RegExp(r'^-|-$'), ''); return t.length > 40 ? t.substring(0, 40) : t; }
  @override
  void dispose() {
    for (final c in [slug, headline, fee, least]) { c.dispose(); }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final n = s['itemCount'] as int;
    return Form(child: ListView(padding: const EdgeInsets.all(16), children: [
      Tick('Shop is open', enabled, (v) => setState(() => enabled = v), hint: 'Turn this off on holidays. Orders you already have stay.'),
      Notice('${n == 0 ? 'No items are on show yet.' : n == 1 ? '1 item is on show.' : '$n items are on show.'} Tick “Show in my online shop” on an item to add it.'),
      TextBox('Address of your shop', slug, required: true, max: 40, caps: TextCapitalization.none, help: 'Buyers open ${(widget.web ?? 'your website').replaceFirst(RegExp('^https?://'), '')}/store?s=${slug.text}', onChanged: (_) => setState(() {})),
      TextBox('Line under your shop’s name', headline, max: 160, hint: 'Fresh groceries, open 7 am to 10 pm'),
      Tick('We deliver', delivers, (v) => setState(() => delivers = v), hint: 'Off means buyers collect from the shop'),
      if (delivers) AmountBox('Delivery charge', fee, onChanged: (_) => setState(() {})),
      if (delivers && (toPaise(fee.text) ?? 0) > 0) const Hint('The delivery charge is added to the bill without GST. If you are GST registered, ask your accountant whether it needs GST.'),
      AmountBox('Smallest order', least),
      Tick('Show ratings to buyers', ratings, (v) => setState(() => ratings = v), hint: 'Your average, and what people wrote with their first name. Words you hid stay hidden.'),
      SaveButton<Object?>('Save shop settings', close: false, then: (_) { if (context.mounted) say(context, 'Shop settings saved'); }, onSave: (a) => a.call('PUT', '${widget.shop.base}/store', {'slug': slug.text.trim().toLowerCase(), 'enabled': enabled, 'headline': headline.text, 'delivers': delivers, 'showRatings': ratings, 'deliveryPaise': toPaise(fee.text) ?? 0, 'minOrderPaise': toPaise(least.text) ?? 0})),
    ]));
  }
}
