import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:qr_flutter/qr_flutter.dart';

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../lock.dart';
import '../push.dart';
import '../ui.dart';
import '../words.dart' show LangPick, langs;
import 'shell.dart';

/// Adds a shop when [shop] is null, and otherwise edits it.
class ShopForm extends ConsumerStatefulWidget {
  const ShopForm({super.key, this.shop, this.close = true});
  final Shop? shop;
  final bool close;
  @override
  ConsumerState<ShopForm> createState() => _ShopFormState();
}

class _ShopFormState extends ConsumerState<ShopForm> {
  late final s = widget.shop;
  late final c = {for (final k in ['name', 'upiId', 'gstin', if (s != null) ...['phone', 'email', 'invoicePrefix', 'address', 'category', 'invoiceTerms']]) k: TextEditingController(text: s?.j[k] as String?)};
  late String? state = s?.stateCode, type = s?.j['businessType'] as String?;
  late bool gst = s?.j['gstin'] != null;
  bool missing = false;
  @override
  void dispose() {
    for (final x in c.values) { x.dispose(); }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    TextBox('Shop name', c['name']!, required: true, max: 120, auto: s == null, caps: TextCapitalization.words),
    const Text('What kind of business is it?', style: TextStyle(fontSize: 16)), const SizedBox(height: 8),
    for (final row in [for (var i = 0; i < 6; i += 2) [...businessTypes.entries.skip(i).take(2)]]) Padding(padding: const EdgeInsets.only(bottom: 8), child: IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      for (final (n, e) in row.indexed) ...[if (n > 0) const SizedBox(width: 8), Expanded(child: Semantics(selected: type == e.key, button: true, child: InkWell(
        borderRadius: BorderRadius.circular(10), onTap: () => setState(() { type = e.key; missing = false; }),
        child: Ink(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10), decoration: BoxDecoration(color: type == e.key ? petrolSoft : Colors.white, border: Border.all(color: type == e.key ? petrol : line), borderRadius: BorderRadius.circular(10)), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(e.value.$1, style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w600)), Text(e.value.$2, style: const TextStyle(fontSize: 14, height: 1.25, color: muted))])),
      )))],
    ]))),
    if (missing) const Text('Choose one of these', style: TextStyle(color: gaveColor, fontSize: 15)),
    const SizedBox(height: 12),
    const Text('Is the business GST registered?', style: TextStyle(fontSize: 16)), const SizedBox(height: 6),
    Pick(gst, const {true: 'Yes', false: 'No'}, (v) => setState(() => gst = v)),
    if (gst) Padding(padding: const EdgeInsets.only(bottom: 16), child: TextFormField(controller: c['gstin'], textCapitalization: TextCapitalization.characters, style: const TextStyle(fontSize: 17), inputFormatters: [LengthLimitingTextInputFormatter(15)], validator: (v) => v!.trim().length == 15 ? null : 'A GSTIN has 15 letters and digits', decoration: InputDecoration(labelText: tr('GSTIN'), helperText: tr('Printed on your bills')))),
    Drop<String?>('State', state, {null: 'Choose state', ...states}, (v) => setState(() => state = v)),
    TextBox('UPI ID', c['upiId']!, hint: 'shop@okbank', help: 'Customers pay you on this', caps: TextCapitalization.none),
    if (s != null) ...[
      TextBox('Phone', c['phone']!, type: TextInputType.phone), TextBox('Email', c['email']!, type: TextInputType.emailAddress, caps: TextCapitalization.none),
      TextBox('Bill number prefix', c['invoicePrefix']!, max: 4, required: true, help: 'INV gives INV/26-27/0001', caps: TextCapitalization.characters),
      TextBox('Address', c['address']!, max: 400), TextBox('What you sell', c['category']!, max: 60, hint: 'Grocery, clothes, repair'), TextBox('Terms printed on bills', c['invoiceTerms']!, max: 500),
    ],
    SaveButton<Json>(s == null ? 'Open my khata' : 'Save changes', close: widget.close, onSave: (a) async {
      if (s == null && type == null) { setState(() => missing = true); throw ApiError('Choose what kind of business it is', 0); }
      String text(String k) => k == 'gstin' && !gst ? '' : k == 'gstin' || k == 'invoicePrefix' ? c[k]!.text.trim().toUpperCase() : c[k]!.text.trim();
      final b = <String, Object?>{for (final k in c.keys) if (s != null || text(k).isNotEmpty) k: text(k).isEmpty ? null : text(k), if (s != null || state != null) 'stateCode': state, 'businessType': ?type};
      if (s != null) return a.call('PATCH', s!.base, b);
      final made = await a.call<Json>('POST', '/businesses', b);
      if (mounted) await chooseShop(ref, Shop(made));
      return made;
    }),
  ]));
}

class ShopScreen extends ConsumerWidget {
  const ShopScreen(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: const Text('Shop details')),
    body: SingleChildScrollView(padding: const EdgeInsets.all(20), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _Logo(shop, key: ValueKey(shop.logoId)),
      ShopForm(shop: shop),
      _Rules(shop),
      if (shop.owner) Padding(padding: const EdgeInsets.only(top: 28), child: TextButton(style: TextButton.styleFrom(foregroundColor: gaveColor), onPressed: () => sheet<void>(context, 'Delete ${shop.name}?', _DeleteShop(shop)), child: const Text('Delete this shop'))),
    ])),
  );
}

/// Printed on bills and shown in the online shop.
class _Logo extends StatefulWidget {
  const _Logo(this.shop, {super.key});
  final Shop shop;
  @override
  State<_Logo> createState() => _LogoState();
}

class _LogoState extends State<_Logo> {
  Uint8List? photo;
  @override
  Widget build(BuildContext context) {
    final s = widget.shop;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (s.logoId != null && photo == null) Align(alignment: Alignment.centerLeft, child: Photo(s, s.logoId!, height: 84)),
      PhotoBox(s.logoId == null ? 'Logo for your bills and online shop' : 'Replace the logo', photo, (v) => setState(() => photo = v), size: 500),
      if (photo != null) Padding(padding: const EdgeInsets.only(bottom: 16), child: SaveButton<Object?>('Save logo', close: false, onSave: (a) async => a.call('PATCH', s.base, {'logoFileId': await a.photo(s.base, photo!)})))
      else if (s.logoId != null) Consumer(builder: (context, ref, _) => Align(alignment: Alignment.centerLeft, child: TextButton(style: TextButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask(context, ref, title: 'Remove the logo?', text: 'Bills and your online shop then show only the name.', action: 'Remove', done: 'Logo removed', run: (a) => a.call<Object?>('PATCH', s.base, {'logoFileId': null})), child: const Text('Remove logo')))),
      const SizedBox(height: 8),
    ]);
  }
}

/// Choices about how the shop works, saved together.
class _Rules extends StatefulWidget {
  const _Rules(this.shop);
  final Shop shop;
  @override
  State<_Rules> createState() => _RulesState();
}

class _RulesState extends State<_Rules> {
  late final j = widget.shop.j;
  late bool negative = widget.shop.allowNegativeStock, summary = j['dailySummary'] == true, weekly = j['weeklySummary'] == true, monthly = j['monthlyReport'] == true, points = j['loyaltyEarnPaise'] != null, tells = j['tellCustomers'] == true;
  late String speech = j['messageLang'] as String? ?? 'en';
  late final earn = TextEditingController(text: editPaise(j['loyaltyEarnPaise'] as int? ?? 10000)), worth = TextEditingController(text: editPaise(j['loyaltyValuePaise'] as int? ?? 100));
  @override
  void dispose() { earn.dispose(); worth.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final e = toPaise(earn.text), w = toPaise(worth.text), bad = points && (e == null || e < 100 || w == null || w < 1);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const Padding(padding: EdgeInsets.only(top: 34, bottom: 8), child: Text('How your shop works', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600))),
      Tick('Allow selling more than the stock shown', negative, (v) => setState(() => negative = v), hint: 'Off means a bill cannot be saved when the item has run out'),
      Tick('Tell me each evening how the day went', summary, (v) => setState(() => summary = v), hint: 'Sales, money collected and cash in hand, under the bell'),
      Tick('Tell me each Monday how the week went', weekly, (v) => setState(() => weekly = v), hint: 'Last week’s sales, profit and dues, beside the week before'),
      Tick('Make a report for each month', monthly, (v) => setState(() => monthly = v), hint: 'Ready on the 1st, with profit, GST and dues, to keep as PDF or Excel'),
      Tick('Offer to tell the customer after each entry', tells, (v) => setState(() => tells = v), hint: 'The message opens in your own WhatsApp or SMS. You press send, so it costs nothing extra.'),
      Drop<String>('Language of messages to customers', speech, langs, (v) => setState(() => speech = v!)),
      Tick('Give points to regular customers', points, (v) => setState(() => points = v), hint: 'They earn points on sale bills, and you take points off what they owe'),
      if (points) ...[
        Two(AmountBox('One point for every', earn, onChanged: (_) => setState(() {})), AmountBox('Each point is worth', worth, onChanged: (_) => setState(() {}))),
        Hint(bad ? 'One point needs at least ₹1 of buying.' : 'This gives back about ${percent((w! * 10000 / e!).round())} of what they spend.'),
      ],
      SaveButton<Object?>('Save', enabled: !bad, close: false, then: (_) { if (context.mounted) say(context, 'Changes saved'); }, onSave: (a) => a.call('PATCH', widget.shop.base, {'allowNegativeStock': negative, 'dailySummary': summary, 'weeklySummary': weekly, 'monthlyReport': monthly, 'tellCustomers': tells, 'messageLang': speech, 'loyaltyEarnPaise': points ? e : null, 'loyaltyValuePaise': points ? w : null})),
    ]);
  }
}

class _DeleteShop extends ConsumerStatefulWidget {
  const _DeleteShop(this.shop);
  final Shop shop;
  @override
  ConsumerState<_DeleteShop> createState() => _DeleteShopState();
}

class _DeleteShopState extends ConsumerState<_DeleteShop> {
  final typed = TextEditingController();
  @override
  void dispose() { typed.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    const Text('Everyone in the team loses access to its khata, bills and reports. Type the shop name to confirm.', style: TextStyle(fontSize: 16)),
    const SizedBox(height: 16),
    TextBox('Shop name', typed, onChanged: (_) => setState(() {})),
    SaveButton<Object?>('Delete shop', color: gaveColor, enabled: typed.text.trim() == widget.shop.name, close: false, onSave: (a) => a.call('DELETE', widget.shop.base), then: (_) { ref.read(shopProvider.notifier).set(null); if (context.mounted) Navigator.of(context).popUntil((r) => r.isFirst); }),
  ]);
}

class ActivityScreen extends StatefulWidget {
  const ActivityScreen(this.shop, {super.key});
  final Shop shop;
  @override
  State<ActivityScreen> createState() => _ActivityScreenState();
}

class _ActivityScreenState extends State<ActivityScreen> {
  int offset = 0;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Activity')),
    body: Load('${widget.shop.base}/activity?offset=$offset', builder: (context, raw) {
      final rows = listOf(raw, (j) => j);
      return ListView(children: [
        for (final a in rows) ListTile(shape: const Border(bottom: BorderSide(color: line)), title: Text(a['summary'] as String), subtitle: Text('${a['byName']}, ${when(a['createdAt'] as String)}')),
        Pages(offset, rows.length, (v) => setState(() => offset = v)),
      ]);
    }),
  );
}

/// A code that any UPI app can scan to pay the shop. With [paise] the amount is filled in.
class UpiQr extends StatelessWidget {
  const UpiQr(this.shop, this.paise, {super.key, this.size = 220});
  final Shop shop;
  final int paise;
  final double size;
  @override
  Widget build(BuildContext context) => QrImageView(size: size, semanticsLabel: tr('UPI payment QR code'), data: 'upi://pay?pa=${Uri.encodeComponent(shop.upiId!)}&pn=${Uri.encodeComponent(shop.name)}&cu=INR${paise > 0 ? '&am=${paise ~/ 100}.${(paise % 100).toString().padLeft(2, '0')}' : ''}');
}

class QrScreen extends StatefulWidget {
  const QrScreen(this.shop, {super.key});
  final Shop shop;
  @override
  State<QrScreen> createState() => _QrScreenState();
}

class _QrScreenState extends State<QrScreen> {
  final amount = TextEditingController();
  @override
  void dispose() { amount.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final s = widget.shop, p = toPaise(amount.text) ?? 0;
    return Scaffold(
      appBar: AppBar(title: const Text('My UPI QR')),
      body: s.upiId == null ? const Center(child: Empty('No UPI ID yet', text: 'A manager or the owner can add it in Shop details. Customers can then scan and pay you.')) : ListView(padding: const EdgeInsets.all(24), children: [
        Typed(s.name, textAlign: TextAlign.center, style: const TextStyle(fontSize: 23, fontWeight: FontWeight.w600)),
        Typed(s.upiId!, textAlign: TextAlign.center, style: const TextStyle(color: muted, fontSize: 16)),
        const SizedBox(height: 16),
        Center(child: UpiQr(s, p, size: 250)),
        const SizedBox(height: 20),
        AmountBox('Amount, if you want it filled in', amount, onChanged: (_) => setState(() {})),
        const Text('Money goes straight to your bank. Add the payment to the khata yourself once you see it arrive.', style: TextStyle(color: muted, fontSize: 16)),
      ]),
    );
  }
}

class AccountScreen extends ConsumerStatefulWidget {
  const AccountScreen({super.key});
  @override
  ConsumerState<AccountScreen> createState() => _AccountScreenState();
}

class _AccountScreenState extends ConsumerState<AccountScreen> {
  TextEditingController? name;
  @override
  void dispose() { name?.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('My account')),
    body: Load('/auth/me', builder: (context, raw) {
      final me = raw! as Json;
      final c = name ??= TextEditingController(text: me['fullName'] as String?);
      return ListView(padding: const EdgeInsets.all(20), children: [
        Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [TextBox('Your name', c, required: true, max: 120, caps: TextCapitalization.words), SaveButton<Object?>('Save name', close: false, then: (_) { if (context.mounted) say(context, 'Name saved'); }, onSave: (a) => a.call('PATCH', '/auth/me', {'fullName': c.text}))])),
        Padding(padding: const EdgeInsets.symmetric(vertical: 18), child: Text('Mobile number ${me['mobile']}', style: const TextStyle(color: muted, fontSize: 16))),
        OutlinedButton(onPressed: () => ref.read(apiProvider).signOut(), child: const Text('Log out')),
        Padding(padding: const EdgeInsets.only(top: 18), child: Row(children: [const Expanded(child: Text('Language', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600))), const LangPick(phoneStore)])),
        const LockSwitch(),
        const PushSwitch(),
        const SizedBox(height: 30),
        const Text('Where you are logged in', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600)),
        const Hint('Log out a phone you lost or gave away. It stops working there right away.', gap: 8),
        Load('/auth/sessions', scroll: false, builder: (context, raw) {
          final all = listOf(raw, (j) => j);
          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            for (final d in all) ListTile(
              contentPadding: EdgeInsets.zero, shape: const Border(top: BorderSide(color: line)), title: Text(d['device'] as String), subtitle: Text(d['current'] == true ? 'This device' : 'Last used ${when(d['lastUsedAt'] as String)}'),
              trailing: d['current'] == true ? null : OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: gaveColor), onPressed: () => act(context, ref, (a) => a.call<Object?>('DELETE', '/auth/sessions/${d['id']}'), done: 'Logged out there'), child: const Text('Log out')),
            ),
            if (all.length > 1) Padding(padding: const EdgeInsets.only(top: 12), child: OutlinedButton(onPressed: () => ask(context, ref, title: 'Log out everywhere else?', text: 'Only this phone stays logged in.', action: 'Log out', done: 'Logged out there', run: (a) => a.call<Object?>('POST', '/auth/sessions/end-others')), child: const Text('Log out everywhere else'))),
          ]);
        }),
      ]);
    }),
  );
}
