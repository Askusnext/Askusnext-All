import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:uuid/uuid.dart';

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'khata.dart' show query;
import 'pick.dart';
import 'shell.dart';

const _word = {'OPEN': 'Not paid yet', 'PAID': 'Paid', 'CHECK': 'Needs checking', 'SETTLED': 'Dealt with', 'CANCELLED': 'Cancelled'};

/// Payment links can be made once the owner has connected the shop's Razorpay account.
bool linksReady(WidgetRef ref, Shop shop) => (ref.watch(getProvider('${shop.base}/gateway')).value as Json?)?['ready'] == true;

Future<void> copy(BuildContext context, String text, String done) async {
  await Clipboard.setData(ClipboardData(text: text));
  if (context.mounted) say(context, done, problem: true);
}

/// Every link the shop has sent, and which of them are paid.
class PayLinksScreen extends ConsumerStatefulWidget {
  const PayLinksScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<PayLinksScreen> createState() => _PayLinksScreenState();
}

class _PayLinksScreenState extends ConsumerState<PayLinksScreen> {
  String tab = 'all';
  int offset = 0;
  @override
  Widget build(BuildContext context) {
    final shop = widget.shop;
    void setUp() => push<void>(context, GatewayScreen(shop));
    return Scaffold(
      appBar: AppBar(title: const Text('Payment links'), actions: [if (shop.owner) TextButton(onPressed: setUp, child: const Text('Set up'))]),
      body: Load('${shop.base}/gateway', scroll: false, builder: (context, raw) {
        final g = raw! as Json, ready = g['ready'] == true;
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (g['test'] == true) const Padding(padding: EdgeInsets.fromLTRB(16, 14, 16, 0), child: Notice('These are test keys. No real money moves, but a test payment is still written in the khata.', warn: true)),
          if (ready) Padding(padding: const EdgeInsets.fromLTRB(16, 14, 16, 10), child: FilledButton(onPressed: () => sheet<void>(context, 'New payment link', _Make(shop)), child: const Text('New payment link'))),
          Chips(tab, const {'all': 'All', 'OPEN': 'Not paid', 'CHECK': 'Needs checking', 'PAID': 'Paid', 'CANCELLED': 'Cancelled'}, (v) => setState(() { tab = v; offset = 0; })),
          Expanded(child: Load('${shop.base}/payment-links?${query({'status': tab == 'all' ? null : tab, 'offset': '$offset'})}', keep: true, builder: (context, raw) {
            final rows = listOf(raw, (j) => j);
            return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(top: 8, bottom: 30), children: [
              if (rows.isEmpty && !ready) Empty('Payment links are not set up', text: shop.owner ? 'Connect your own Razorpay account. Customers then pay by link, and each payment is written down by itself.' : 'The owner can connect the shop’s Razorpay account.', action: shop.owner ? FilledButton(onPressed: setUp, child: const Text('Set up payment links')) : null)
              else if (rows.isEmpty) Empty(tab == 'all' ? 'No payment links yet' : 'None here', text: tab == 'all' ? 'Make one here, on a bill, or in a customer’s khata.' : null),
              for (final l in rows) LinkRow(shop, l),
              Pages(offset, rows.length, (v) => setState(() => offset = v)),
            ]);
          })),
        ]);
      }),
    );
  }
}

class _Make extends StatefulWidget {
  const _Make(this.shop);
  final Shop shop;
  @override
  State<_Make> createState() => _MakeState();
}

class _MakeState extends State<_Make> {
  Party? party;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    OpenBox('Customer', party?.name, () async { final p = await pickParty(context, widget.shop, 'CUSTOMER'); if (p != null && mounted) setState(() => party = p); }),
    if (party != null) PayLinkForm(widget.shop, key: ValueKey(party!.id), partyId: party!.id, max: party!.balance),
  ]);
}

/// Makes a link for a bill or for what a customer owes, then helps to send it.
class PayLinkForm extends StatefulWidget {
  const PayLinkForm(this.shop, {super.key, this.billId, this.partyId, this.max = 0});
  final Shop shop;
  final String? billId, partyId;
  final int max;
  @override
  State<PayLinkForm> createState() => _PayLinkFormState();
}

class _PayLinkFormState extends State<PayLinkForm> {
  final clientId = const Uuid().v4();
  late final amount = TextEditingController(text: widget.max > 0 ? editPaise(widget.max) : '');
  Json? made;
  @override
  void dispose() { amount.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final l = made, about = widget.billId != null ? {'billId': widget.billId} : {'partyId': widget.partyId};
    if (l != null) return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Hint('${l['partyName']} can pay ${rupees(l['amountPaise'] as int)} by UPI, card or net banking. When Razorpay confirms it, it goes into the khata${widget.billId != null ? ', the bill' : ''} and the cashbook by itself.'), SendLink(widget.shop, l)]);
    final p = toPaise(amount.text) ?? 0, over = widget.billId != null && p > widget.max;
    return Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      AmountBox('Amount', amount, big: true, required: true, onChanged: (_) => setState(() {})),
      if (over) Padding(padding: const EdgeInsets.only(bottom: 12), child: Text('Enter up to ${rupees(widget.max)}', style: const TextStyle(color: gaveColor, fontSize: 16))),
      SaveButton<Json>('Make payment link', close: false, enabled: p >= 100 && !over, busyLabel: 'Making the link…', then: (r) { if (mounted) setState(() => made = r); }, onSave: (a) => a.call('POST', '${widget.shop.base}/payment-links', {'clientId': clientId, ...about, 'amountPaise': p})),
      const SizedBox(height: 12),
      const Hint('Razorpay takes its fee from this payment. The UPI QR on your bills has no fee, but you have to write the payment yourself.', gap: 0),
    ]));
  }
}

class SendLink extends StatelessWidget {
  const SendLink(this.shop, this.l, {super.key});
  final Shop shop;
  final Json l;
  @override
  Widget build(BuildContext context) {
    final url = l['url'] as String, text = '${shop.name}: please pay ${rupees(l['amountPaise'] as int)}${l['billNumber'] == null ? '' : ' for bill ${l['billNumber']}'} here: $url';
    final to = (l['partyMobile'] as String? ?? '').replaceAll(RegExp(r'\D'), '');
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      FilledButton(onPressed: () async { if (!await launchUrl(Uri.https('wa.me', '/$to', {'text': text}), mode: LaunchMode.externalApplication) && context.mounted) say(context, 'WhatsApp could not be opened', problem: true); }, child: const Text('Send on WhatsApp')), const SizedBox(height: 10),
      Row(children: [
        Expanded(child: OutlinedButton(onPressed: () => copy(context, url, 'Link copied'), child: const Text('Copy link'))), const SizedBox(width: 10),
        Expanded(child: OutlinedButton(onPressed: () => SharePlus.instance.share(ShareParams(text: text)), child: const Text('Share'))),
      ]),
    ]);
  }
}

class LinkRow extends ConsumerWidget {
  const LinkRow(this.shop, this.l, {super.key});
  final Shop shop;
  final Json l;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final status = l['status'] as String, path = '${shop.base}/payment-links/${l['id']}', got = l['receivedPaise'] as int? ?? 0, came = status == 'PAID' || status == 'CHECK' || status == 'SETTLED';
    Future<void> ask2(String what) async {
      Json? r;
      if (await act(context, ref, (a) async => r = await a.call<Json>('POST', '$path/$what')) && context.mounted) say(context, _word[r!['status']]!);
    }
    void settle(String as) => act(context, ref, (a) => a.call<Object?>('POST', '$path/settle', {'as': as}), done: 'Saved');
    return Container(
      decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: line))), padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Typed(l['partyName'] as String, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
            Text([when(l['createdAt'] as String), if (l['billNumber'] != null) 'bill ${l['billNumber']}', if (l['paidAt'] != null) 'paid ${when(l['paidAt'] as String)}'].join(', '), style: const TextStyle(color: muted)),
          ])),
          const SizedBox(width: 12),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [Money(came ? got : l['amountPaise'] as int), const SizedBox(height: 3), Tag(_word[status]!, ground: status == 'CHECK' ? marigoldSoft : paper)]),
        ]),
        if (status == 'OPEN') Transform.translate(offset: const Offset(-12, 0), child: Wrap(children: [
          TextButton(onPressed: () => sheet<void>(context, 'Send again', SendLink(shop, l)), child: const Text('Send again')),
          TextButton(onPressed: () => ask2('check'), child: const Text('Check if paid')),
          TextButton(style: TextButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask2('cancel'), child: const Text('Cancel link')),
        ])),
        if (status == 'CHECK') Padding(padding: const EdgeInsets.only(top: 10, bottom: 6), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Notice('${l['partyName']} paid ${rupees(got)}. ${l['problem']} It is not in the khata yet.', warn: true),
          if (!shop.can('money')) const Hint('Someone who can see the cashbook has to decide this.', gap: 0)
          else ...[FilledButton(onPressed: () => settle('KHATA'), child: Text('Add ${rupees(got)} to their khata')), const SizedBox(height: 8), OutlinedButton(onPressed: () => settle('IGNORE'), child: const Text('I gave it back'))],
        ])),
      ]),
    );
  }
}

/// Connects the shop's own Razorpay account. Only for the owner.
class GatewayScreen extends ConsumerStatefulWidget {
  const GatewayScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<GatewayScreen> createState() => _GatewayScreenState();
}

class _GatewayScreenState extends ConsumerState<GatewayScreen> {
  final id = TextEditingController(), secret = TextEditingController();
  bool edit = false;
  @override
  void dispose() { id.dispose(); secret.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final path = '${widget.shop.base}/gateway';
    return Scaffold(
      appBar: AppBar(title: const Text('Set up payment links')),
      body: Load(path, scroll: false, builder: (context, raw) {
        final g = raw! as Json, saved = g['keyId'] as String?;
        return ListView(padding: const EdgeInsets.all(16), children: saved == null || edit ? form(path, saved) : [
          Wrap(spacing: 10, crossAxisAlignment: WrapCrossAlignment.center, children: [Text(g['ready'] == true ? 'Payment links are on' : 'Payment links are stopped', style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w600)), if (g['test'] == true) const Tag('Test keys')]),
          Hint('Key $saved. Payments go to your own Razorpay account, never through Askus.'),
          Row(children: [
            Expanded(child: OutlinedButton(onPressed: () => setState(() { edit = true; id.text = saved; }), child: Text(g['ready'] == true ? 'Change keys' : 'Turn on again'))),
            if (g['ready'] == true) ...[const SizedBox(width: 10), Expanded(child: OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask(context, ref, title: 'Stop payment links?', text: 'No new links can be made. Links you already sent keep working, and payments on them are still written down.', action: 'Stop', done: 'Payment links stopped', run: (a) => a.call<Object?>('DELETE', path)), child: const Text('Stop')))],
          ]),
          const Padding(padding: EdgeInsets.only(top: 28, bottom: 4), child: Text('Let Razorpay tell us about payments', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600))),
          Hint(g['heardAt'] != null ? 'Working. Razorpay last sent a message on ${when(g['heardAt'] as String)}.' : 'Nothing has come from Razorpay yet. Until this is done, press “Check if paid” on a link yourself.'),
          const Text('In your Razorpay dashboard, open Account and settings, then Webhooks, and add a new one. Paste the address and the secret there. Tick the events payment_link.paid, payment_link.cancelled and payment_link.expired, then save.', style: TextStyle(fontSize: 16.5)),
          const SizedBox(height: 14),
          OutlinedButton(onPressed: () => copy(context, '$apiUrl${g['hookPath']}', 'Webhook address copied'), child: const Text('Copy webhook address')), const SizedBox(height: 10),
          OutlinedButton(onPressed: () => copy(context, g['hookSecret'] as String, 'Webhook secret copied'), child: const Text('Copy webhook secret')),
        ]);
      }),
    );
  }

  List<Widget> form(String path, String? saved) {
    final same = saved != null && id.text.trim() == saved;
    return [
      const Text('Send a customer a link. They pay by UPI, card or net banking, and the payment is written in the khata, on the bill and in the cashbook by itself.', style: TextStyle(fontSize: 16.5)), const SizedBox(height: 10),
      const Hint('This uses your own Razorpay account. Razorpay takes its fee from each payment and settles the rest in your bank. Your UPI QR code stays free and works without this.', gap: 20),
      Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.only(bottom: 16), child: TextFormField(controller: id, autocorrect: false, enableSuggestions: false, onChanged: (_) => setState(() {}), style: const TextStyle(fontSize: 17), decoration: InputDecoration(labelText: tr('Key ID'), hintText: tr('rzp_live_'), helperText: tr('In Razorpay: Account and settings, then API keys')), validator: (v) => RegExp(r'^rzp_(test|live)_[A-Za-z0-9]{6,40}$').hasMatch(v!.trim()) ? null : 'It starts with rzp_live_ or rzp_test_')),
        Padding(padding: const EdgeInsets.only(bottom: 16), child: TextFormField(controller: secret, obscureText: true, autocorrect: false, enableSuggestions: false, style: const TextStyle(fontSize: 17), decoration: InputDecoration(labelText: tr('Key secret'), helperMaxLines: 3, helperText: same ? 'Leave empty to keep the one you saved' : 'Kept locked on our server. Nobody can see it again, not even you.'), validator: (v) => v!.isEmpty && !same ? 'Paste the key secret' : null)),
        SaveButton<Object?>('Connect Razorpay', close: false, busyLabel: 'Asking Razorpay…', then: (_) { if (mounted) { setState(() { edit = false; secret.clear(); }); say(context, 'Razorpay is connected'); } }, onSave: (a) => a.call('PUT', path, {'keyId': id.text.trim(), if (secret.text.isNotEmpty) 'keySecret': secret.text})),
        if (saved != null) TextButton(onPressed: () => setState(() { edit = false; secret.clear(); }), child: const Text('Back')),
      ])),
    ];
  }
}
