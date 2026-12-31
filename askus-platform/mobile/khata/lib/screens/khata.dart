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
import '../words.dart' show dates;
import 'about.dart';
import 'bills.dart';
import 'deleted.dart';
import 'many.dart';
import 'links.dart';
import 'shell.dart';
import 'tell.dart';

String query(Map<String, String?> q) => Uri(queryParameters: {for (final e in q.entries) if (e.value != null && e.value!.isNotEmpty) e.key: e.value}).query;

class KhataTab extends StatefulWidget {
  const KhataTab(this.shop, {super.key});
  final Shop shop;
  @override
  State<KhataTab> createState() => _KhataTabState();
}

class _KhataTabState extends State<KhataTab> {
  String type = 'CUSTOMER', filter = 'all', sort = 'recent', text = '';
  int limit = 100;
  void change(VoidCallback f) => setState(() { f(); limit = 100; });
  @override
  Widget build(BuildContext context) {
    final noun = type == 'CUSTOMER' ? 'customer' : 'supplier';
    Future<void> add() async {
      final p = await sheet<Party>(context, 'Add $noun', PartyForm(widget.shop, type: type));
      if (p != null && context.mounted) await push<void>(context, PartyScreen(widget.shop, p.id));
    }
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(backgroundColor: petrol, foregroundColor: Colors.white, onPressed: add, icon: const Icon(Icons.person_add_alt), label: Text('Add $noun', style: const TextStyle(fontFamily: 'AnekLatin', fontSize: 16, fontWeight: FontWeight.w600))),
      body: Column(children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 0), child: Pick(gap: 0, type, const {'CUSTOMER': 'Customers', 'SUPPLIER': 'Suppliers'}, (v) => change(() => type = v))),
        Row(children: [
          Expanded(child: SearchBox('Search name or number', (v) => change(() => text = v))),
          PopupMenuButton<Widget>(tooltip: tr('More'), icon: const Icon(Icons.more_vert), onSelected: (w) => push<void>(context, w), itemBuilder: (_) => [
            if (type == 'CUSTOMER') PopupMenuItem(value: RemindManyScreen(widget.shop), child: const Text('Remind many')),
            if (widget.shop.can('entries')) PopupMenuItem(value: ImportScreen(widget.shop, type), child: const Text('Import from a file')),
            if (widget.shop.can('entries')) PopupMenuItem(value: DeletedScreen(widget.shop), child: const Text('Deleted entries')),
          ]),
          PopupMenuButton<String>(tooltip: tr('Sort'), icon: const Icon(Icons.sort), initialValue: sort, onSelected: (v) => change(() => sort = v), itemBuilder: (_) => const [PopupMenuItem(value: 'recent', child: Text('Newest')), PopupMenuItem(value: 'highest', child: Text('Highest')), PopupMenuItem(value: 'name', child: Text('Name')), PopupMenuItem(value: 'oldest', child: Text('Oldest'))]),
          const SizedBox(width: 6),
        ]),
        Chips(filter, const {'all': 'All', 'get': "You'll get", 'give': "You'll give", 'due': 'Due now', 'quiet': 'Quiet for 30 days', 'settled': 'Settled', 'archived': 'Archived'}, (v) => change(() => filter = v)),
        Expanded(child: Load('${widget.shop.base}/parties?${query({'type': type, 'filter': filter, 'sort': sort, 'q': text, 'limit': '$limit'})}', keep: true, builder: (context, raw) {
          final d = raw! as Json;
          final rows = listOf(d['rows'], Party.new);
          final count = d['count'] as int;
          return CustomScrollView(physics: const AlwaysScrollableScrollPhysics(), slivers: [
            SliverList.list(children: [
              Pair(("You'll get", d['getPaise'] as int, gaveColor), ("You'll give", d['givePaise'] as int, gotColor)),
              if (rows.isEmpty) text.isNotEmpty || filter != 'all' ? const Empty('No match', text: 'Try another name, number or filter.') : Empty('No ${noun}s yet', text: 'Add your first $noun to start their khata.'),
            ]),
            SliverList.builder(itemCount: rows.length, itemBuilder: (context, i) {
              final p = rows[i];
              final due = p.dueDate != null && p.balance > 0;
              return ListTile(
                shape: const Border(top: BorderSide(color: line)),
                leading: CircleAvatar(backgroundColor: paperDeep, foregroundColor: body, child: Typed(p.name.characters.first.toUpperCase(), style: const TextStyle(fontWeight: FontWeight.w600))),
                title: Typed(p.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                subtitle: Row(children: [if (due && p.dueDate!.compareTo(today()) <= 0) Container(width: 8, height: 8, margin: const EdgeInsets.only(right: 6), decoration: const BoxDecoration(color: marigold, shape: BoxShape.circle)), Flexible(child: Text([due ? 'Due ${niceDay(p.dueDate)}' : p.mobile ?? 'No mobile number', ...p.tags].join(', '), maxLines: 1, overflow: TextOverflow.ellipsis))]),
                trailing: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 130), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [Flexible(child: Money(p.balance.abs(), color: balanceColor(p.balance))), Fit(Text(balanceWord(p.balance), style: const TextStyle(color: muted, fontSize: 13)))])),
                onTap: () => push(context, PartyScreen(widget.shop, p.id)),
              );
            }),
            SliverToBoxAdapter(child: Padding(padding: const EdgeInsets.fromLTRB(16, 14, 16, 90), child: rows.length < count ? OutlinedButton(onPressed: () => setState(() => limit += 200), child: Text('Show more of $count')) : null)),
          ]);
        })),
      ]),
    );
  }
}

class PartyScreen extends ConsumerStatefulWidget {
  const PartyScreen(this.shop, this.id, {super.key});
  final Shop shop;
  final String id;
  @override
  ConsumerState<PartyScreen> createState() => _PartyScreenState();
}

class _PartyScreenState extends ConsumerState<PartyScreen> {
  int pages = 1;
  String get base => widget.shop.base;
  @override
  Widget build(BuildContext context) => Load('$base/parties/${widget.id}', scroll: false, page: 'Khata', builder: (context, raw) {
    final p = Party(raw! as Json);
    void write(bool gave) => sheet<void>(context, gave ? 'You gave ${p.name}' : 'You got from ${p.name}', EntryForm(widget.shop, p.id, gave: gave));
    return Scaffold(
      appBar: AppBar(title: Typed(p.name), actions: [
        if (p.mobile != null) IconButton(tooltip: tr('Call'), icon: const Icon(Icons.call_outlined), onPressed: () => launchUrl(Uri(scheme: 'tel', path: p.mobile))),
        IconButton(tooltip: tr('Edit'), icon: const Icon(Icons.edit_outlined), onPressed: () => sheet<Party>(context, 'Edit ${p.name}', PartyForm(widget.shop, type: p.customer ? 'CUSTOMER' : 'SUPPLIER', party: p))),
      ]),
      bottomNavigationBar: SafeArea(child: Padding(padding: const EdgeInsets.all(12), child: p.archived
        ? OutlinedButton(onPressed: widget.shop.can('entries') ? () => act(context, ref, (a) => a.call<Object?>('POST', '$base/parties/${p.id}/restore'), done: 'Restored') : null, child: const Text('Archived. Restore this khata'))
        : Row(children: [
            Expanded(child: FilledButton(style: FilledButton.styleFrom(backgroundColor: gaveColor), onPressed: () => write(true), child: const Text('You gave ₹'))),
            const SizedBox(width: 12),
            Expanded(child: FilledButton(style: FilledButton.styleFrom(backgroundColor: gotColor), onPressed: () => write(false), child: const Text('You got ₹'))),
          ]))),
      body: RefreshIndicator(onRefresh: () async => ref.invalidate(getProvider), child: ListView(children: [
        Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 0), child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Text(balanceWord(p.balance), style: const TextStyle(fontSize: 18, color: muted)), const SizedBox(width: 16),
          Flexible(child: Money(p.balance.abs(), size: 40, weight: FontWeight.w800, color: balanceColor(p.balance)))])),
        if (p.dueDate != null && p.balance > 0) Padding(padding: const EdgeInsets.fromLTRB(16, 2, 16, 0), child: Text('${p.promisedOn != null ? 'They will pay on' : 'Oldest bill due on'} ${niceDay(p.dueDate)}', style: TextStyle(fontSize: 16, fontWeight: p.dueDate!.compareTo(today()) <= 0 ? FontWeight.w600 : null))),
        if (p.creditLimit != null && p.balance > p.creditLimit!) Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 0), child: Notice('Over the credit limit of ${rupees(p.creditLimit!)}', warn: true)),
        SingleChildScrollView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.fromLTRB(16, 12, 16, 14), child: Row(spacing: 8, children: [
          if (p.balance > 0 && !p.archived) FilledButton.icon(style: FilledButton.styleFrom(minimumSize: const Size(48, 46)), onPressed: () => sheet<void>(context, 'Remind ${p.name}', Remind(widget.shop, p)), icon: const Icon(Icons.notifications_none, size: 20), label: const Text('Remind')),
          if (!p.archived) OutlinedButton(onPressed: () => push(context, BillForm(widget.shop, type: p.customer ? 'SALE' : 'PURCHASE', party: p)), child: const Text('New bill')),
          OutlinedButton(onPressed: () => push(context, AboutScreen(widget.shop, p.id)), child: const Text('Notes and bills')),
          OutlinedButton(onPressed: () => act(context, ref, (a) => a.openFile('$base/statement/${p.id}')), child: const Text('Statement')),
          OutlinedButton(onPressed: () => sheet<void>(context, 'Statement link', LinkForm(widget.shop, p)), child: const Text('Link')),
          if (p.customer && !p.archived && linksReady(ref, widget.shop)) OutlinedButton(onPressed: () => sheet<void>(context, 'Payment link for ${p.name}', PayLinkForm(widget.shop, partyId: p.id, max: p.balance)), child: const Text('Payment link')),
        ])),
        const _Row(head: true, left: Text('Entry', style: TextStyle(color: muted)), gave: Text('You gave', style: TextStyle(color: muted)), got: Text('You got', style: TextStyle(color: muted))),
        for (var i = 0; i < pages; i++) Load('$base/parties/${p.id}/entries?offset=${i * 50}', scroll: false, builder: (context, raw) {
          final rows = listOf(raw, Entry.new);
          if (rows.isEmpty && i == 0) return const Empty('No entries yet', text: 'Use the buttons below to write the first one.');
          return Column(children: [
            for (final (n, e) in rows.indexed) ...[
              if (n == 0 ? i == 0 : rows[n - 1].date.substring(0, 7) != e.date.substring(0, 7)) _Row(month: true, left: Text(dates('MMMM y').format(DateTime.parse(e.date)), style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14))),
              InkWell(onTap: () => sheet<void>(context, e.gave ? 'You gave' : 'You got', EntryView(widget.shop, p.id, e)), child: _Row(
              left: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Typed(e.note ?? tr(e.gave ? 'You gave' : 'You got'), style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 16)),
                Text(niceDay(e.date), style: const TextStyle(color: muted, fontSize: 14)),
                Text('Balance ${rupees(e.balance.abs())}${e.balance < 0 ? ' to give' : ''}${e.fileId != null ? ', photo' : ''}', style: const TextStyle(color: muted, fontSize: 13)),
              ]),
              gave: e.gave ? Money(e.amount, color: gaveColor) : null, got: e.gave ? null : Money(e.amount, color: gotColor))),
            ],
            if (rows.length == 50 && i == pages - 1) Padding(padding: const EdgeInsets.all(16), child: OutlinedButton(onPressed: () => setState(() => pages++), child: const Text('Show older entries'))),
          ]);
        }),
        const SizedBox(height: 20),
      ])),
    );
  });
}

/// One line of the ledger page: details, then the two money columns on either side of the line.
class _Row extends StatelessWidget {
  const _Row({required this.left, this.gave, this.got, this.head = false, this.month = false});
  final Widget left;
  final Widget? gave, got;
  final bool head, month;
  @override
  Widget build(BuildContext context) {
    final pad = month ? 5.0 : 10.0;
    Widget cell(Widget? w, {bool spine = false}) => Container(width: 98, padding: EdgeInsets.fromLTRB(4, pad, 10, pad), alignment: Alignment.topRight, decoration: BoxDecoration(border: Border(left: spine ? const BorderSide(color: body, width: 2) : BorderSide.none)), child: w);
    return Container(
      decoration: BoxDecoration(color: month ? paper : null, border: head || month ? null : const Border(bottom: BorderSide(color: line))),
      child: IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Expanded(child: Padding(padding: EdgeInsets.fromLTRB(16, pad, 8, pad), child: left)), cell(gave), cell(got, spine: true)])),
    );
  }
}

class Remind extends ConsumerWidget {
  const Remind(this.shop, this.party, {super.key});
  final Shop shop;
  final Party party;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    Future<void> send(String channel) async {
      final nav = Navigator.of(context);
      final ok = await act(context, ref, (a) async {
        final r = (await a.call<List<dynamic>>('POST', '${shop.base}/reminders', {'partyIds': [party.id], 'channel': channel})).first as Json;
        final url = r['url'] as String?;
        if (url == null) {
          await SharePlus.instance.share(ShareParams(text: r['message'] as String));
        } else if (!await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication)) {
          throw ApiError('The app could not be opened', 0);
        }
      });
      if (ok && nav.mounted) nav.pop();
    }
    final has = party.mobile != null;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Hint('They get the balance of ${rupees(party.balance)} and a link to check the entries. The message opens ready to send from your phone.'),
      FilledButton(onPressed: has ? () => send('WHATSAPP') : null, child: const Text('WhatsApp')), const SizedBox(height: 10),
      OutlinedButton(onPressed: has ? () => send('SMS') : null, child: const Text('SMS')), const SizedBox(height: 10),
      OutlinedButton(onPressed: () => send('SHARE'), child: const Text('Share another way')),
      if (!has) const Padding(padding: EdgeInsets.only(top: 12), child: Text('Add a mobile number to use WhatsApp or SMS.', style: TextStyle(color: muted))),
    ]);
  }
}

class EntryView extends ConsumerWidget {
  const EntryView(this.shop, this.partyId, this.e, {super.key});
  final Shop shop;
  final String partyId;
  final Entry e;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Align(alignment: Alignment.centerLeft, child: Money(e.amount, size: 36, weight: FontWeight.w800, color: e.gave ? gaveColor : gotColor)),
    Facts({'Date': niceDay(e.date), 'Details': e.note, 'Paid by': e.mode == null ? null : e.mode == 'CASH' ? 'Cash' : 'Online', 'Added by': e.j['byName'] as String?, 'Changed': e.j['replacesId'] == null ? null : 'This entry was edited'}),
    const SizedBox(height: 16),
    if (e.fileId != null) Padding(padding: const EdgeInsets.only(bottom: 16), child: Photo(shop, e.fileId!)),
    Padding(padding: const EdgeInsets.only(bottom: 10), child: OutlinedButton(onPressed: () { final c = Navigator.of(context).context; Navigator.pop(context); tell(c, shop, 'entries', e.id, always: true); }, child: const Text('Send message'))),
    if (e.billId != null)
      OutlinedButton(onPressed: () { Navigator.pop(context); push(context, BillScreen(shop, e.billId!)); }, child: const Text('Open bill'))
    else if (!shop.can('entries'))
      const Text('Your role in this shop cannot change entries.', style: TextStyle(color: muted))
    else
      Row(children: [
        Expanded(child: OutlinedButton(onPressed: () { final c = Navigator.of(context).context; Navigator.pop(context); sheet<void>(c, 'Edit entry', EntryForm(shop, partyId, gave: e.gave, entry: e)); }, child: const Text('Edit'))),
        const SizedBox(width: 12),
        Expanded(child: OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask(context, ref, title: 'Delete this entry?', text: 'The balance changes for this contact${e.mode != null ? ' and in the cashbook' : ''}.', action: 'Delete entry', done: 'Entry deleted', leave: true, run: (a) => a.call<Object?>('DELETE', '${shop.base}/entries/${e.id}')), child: const Text('Delete'))),
      ]),
  ]);
}

class EntryForm extends StatefulWidget {
  const EntryForm(this.shop, this.partyId, {super.key, required this.gave, this.entry});
  final Shop shop;
  final String partyId;
  final bool gave;
  final Entry? entry;
  @override
  State<EntryForm> createState() => _EntryFormState();
}

class _EntryFormState extends State<EntryForm> {
  // One id per opened form: a retry on a bad connection still saves one entry.
  final clientId = const Uuid().v4();
  late final amount = TextEditingController(text: editPaise(widget.entry?.amount)), note = TextEditingController(text: widget.entry?.note);
  late String date = widget.entry?.date ?? today(), mode = widget.entry?.mode ?? 'NONE';
  Uint8List? photo;
  // The sheet is closed by the time the message can be offered, so the page under it is remembered.
  late final page = Navigator.of(context).context;
  @override
  void didChangeDependencies() { super.didChangeDependencies(); page; }
  @override
  void dispose() {
    amount.dispose();
    note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    AmountBox('Amount', amount, big: true, required: true, onChanged: (_) => setState(() {})),
    if (amount.text.contains(RegExp('[+-]')) && toPaise(amount.text) != null) Padding(padding: const EdgeInsets.only(bottom: 14), child: Text('Adds up to ${rupees(toPaise(amount.text)!)}', style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 16))),
    TextBox('Details', note, hint: 'Item name, bill number or note', max: 500),
    DateBox('Date', date, (v) => setState(() => date = v!)),
    const Text('Did money change hands?', style: TextStyle(fontSize: 16)), const SizedBox(height: 6),
    Pick(mode, {'NONE': widget.gave ? 'No, goods' : 'Skip cashbook', 'CASH': 'Cash', 'ONLINE': 'Online'}, (v) => setState(() => mode = v)),
    PhotoBox(widget.entry?.fileId == null ? 'Photo of the bill' : 'Replace the photo', photo, (v) => setState(() => photo = v)),
    SaveButton<Object?>('Save entry', color: widget.gave ? gaveColor : gotColor, then: (r) { if (widget.entry == null) tell(page, widget.shop, 'entries', (r! as Json)['id'] as String); }, onSave: (api) async {
      final fileId = photo == null ? widget.entry?.fileId : await api.photo(widget.shop.base, photo!);
      final b = {'kind': widget.gave ? 'GAVE' : 'GOT', 'amountPaise': toPaise(amount.text), 'entryDate': date, 'note': note.text, 'mode': ?(mode == 'NONE' ? null : mode), 'fileId': ?fileId};
      return widget.entry != null ? api.call<Object?>('PATCH', '${widget.shop.base}/entries/${widget.entry!.id}', b) : api.call<Object?>('POST', '${widget.shop.base}/parties/${widget.partyId}/entries', {...b, 'clientId': clientId});
    }),
  ]));
}

class PartyForm extends ConsumerStatefulWidget {
  const PartyForm(this.shop, {super.key, required this.type, this.party, this.known});
  final Map<String, String?>? known;
  final Shop shop;
  final String type;
  final Party? party;
  @override
  ConsumerState<PartyForm> createState() => _PartyFormState();
}

class _PartyFormState extends ConsumerState<PartyForm> {
  late final p = widget.party;
  late final c = {for (final k in ['name', 'mobile', 'gstin', 'address', 'notes']) k: TextEditingController(text: p == null ? (widget.known?[k]) : p!.j[k] as String?)};
  late final limit = TextEditingController(text: editPaise(p?.creditLimit)), opening = TextEditingController(), tags = TextEditingController(text: p?.tags.join(', '));
  late String side = widget.type == 'CUSTOMER' ? 'get' : 'give';
  late String? promised = p?.promisedOn, state = p?.stateCode, list = p?.priceListId;
  late bool more = p != null || widget.known?['gstin'] != null, remind = p?.j['autoRemind'] as bool? ?? true;
  bool get customer => widget.type == 'CUSTOMER';
  @override
  void dispose() {
    for (final x in [...c.values, limit, opening, tags]) { x.dispose(); }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final base = widget.shop.base;
    final lists = listOf(ref.watch(getProvider('$base/price-lists')).value, (j) => j);
    final used = (ref.watch(getProvider('$base/tags')).value as List? ?? const []).cast<String>();
    return Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      TextBox('Name', c['name']!, required: true, max: 120, auto: p == null, caps: TextCapitalization.words),
      TextBox('Mobile number', c['mobile']!, type: TextInputType.phone, help: 'Needed for WhatsApp and SMS reminders'),
      if (p == null) ...[AmountBox('Old balance', opening), Pick(side, const {'get': "You'll get", 'give': "You'll give"}, (v) => setState(() => side = v))],
      if (p != null) ...[
        DateBox('They will pay on', promised, (v) => setState(() => promised = v), clearable: true),
        Hint(p!.dueDate != null && p!.promisedOn == null ? 'Their oldest unpaid bill is due on ${niceDay(p!.dueDate)}. Choose a date only if they agreed on another.' : 'Leave empty to use the due dates on their bills.'),
      ],
      if (!more) TextButton(onPressed: () => setState(() => more = true), child: const Text('Add GST, address, tags or credit limit')),
      if (more) ...[
        TextBox('GSTIN', c['gstin']!, max: 15, caps: TextCapitalization.characters),
        Drop<String?>('State', state, {null: 'Same as my shop', ...states}, (v) => state = v),
        TextBox('Address', c['address']!, max: 400), AmountBox('Credit limit', limit),
        if (customer && lists.isNotEmpty) Drop<String?>('Price list', lists.any((l) => l['id'] == list) ? list : null, {null: 'Usual prices', for (final l in lists) l['id'] as String: l['name'] as String}, (v) => setState(() => list = v)),
        TextBox('Tags', tags, max: 300, help: used.isEmpty ? 'Separate with commas, like Hotel, Weekly' : 'Used so far: ${used.take(8).join(', ')}'),
        TextBox('Private note', c['notes']!, max: 500),
        if (customer) Tick('Include in automatic reminders', remind, (v) => setState(() => remind = v)),
      ],
      const SizedBox(height: 4),
      SaveButton<Party>(p == null ? 'Add ${customer ? 'customer' : 'supplier'}' : 'Save changes', onSave: (api) async {
        final b = <String, Object?>{
          for (final e in c.entries) if (p != null || e.value.text.trim().isNotEmpty) e.key: e.value.text.trim().isEmpty ? null : e.value.text,
          if (p != null || state != null) 'stateCode': state,
          if (p != null) 'dueDate': promised,
          if (limit.text.trim().isNotEmpty) 'creditLimitPaise': toPaise(limit.text) else if (p != null) 'creditLimitPaise': null,
          if (customer) ...{'priceListId': list, 'autoRemind': remind},
          'tags': [...{for (final t in tags.text.split(',')) if (t.trim().isNotEmpty) t.trim()}],
        };
        final o = toPaise(opening.text) ?? 0;
        return Party(await (p != null ? api.call<Json>('PATCH', '$base/parties/${p!.id}', b) : api.call<Json>('POST', '$base/parties', {...b, 'type': widget.type, if (o > 0) 'openingPaise': side == 'get' ? o : -o})));
      }),
      if (p != null && widget.shop.can('entries') && !p!.archived) Padding(padding: const EdgeInsets.only(top: 14), child: OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask(context, ref, title: 'Archive ${p!.name}?', text: 'The entries stay saved and you can restore it from the Archived filter.', action: 'Archive', done: 'Archived', leave: true, run: (a) => a.call<Object?>('DELETE', '$base/parties/${p!.id}')), child: const Text('Archive'))),
    ]));
  }
}

/// The page a customer opens from a reminder: its link, last day and PIN.
class LinkForm extends ConsumerStatefulWidget {
  const LinkForm(this.shop, this.party, {super.key});
  final Shop shop;
  final Party party;
  @override
  ConsumerState<LinkForm> createState() => _LinkFormState();
}

class _LinkFormState extends ConsumerState<LinkForm> {
  late final p = widget.party;
  late String? last = p.j['shareExpiresOn'] as String?;
  late final bool had = p.j['shareHasPin'] == true;
  late bool locked = had;
  final pin = TextEditingController();
  @override
  void dispose() { pin.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final web = (ref.watch(getProvider('/auth/options')).value as Json?)?['webUrl'] as String?;
    final path = '${widget.shop.base}/parties/${p.id}';
    return Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Hint('${p.name} sees their entries and balance on this page, without a login.'),
      Row(children: [
        Expanded(child: FilledButton(onPressed: web == null ? null : () => SharePlus.instance.share(ShareParams(text: '$web/s?t=${p.j['shareToken']}')), child: const Text('Share link'))), const SizedBox(width: 10),
        Expanded(child: OutlinedButton(onPressed: web == null ? null : () => launchUrl(Uri.parse('$web/s?t=${p.j['shareToken']}'), mode: LaunchMode.externalApplication), child: const Text('See it'))),
      ]),
      if (widget.shop.can('entries')) ...[
        const SizedBox(height: 24),
        DateBox('Stops working after', last, (v) => setState(() => last = v), clearable: true),
        Tick('Ask for a PIN', locked, (v) => setState(() => locked = v), hint: 'Tell them the PIN yourself. It is not written in reminders.'),
        if (locked) Padding(padding: const EdgeInsets.only(bottom: 16), child: TextFormField(
          controller: pin, keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)], style: const TextStyle(fontSize: 20, letterSpacing: 4),
          validator: (v) => v!.isEmpty && had || v.length >= 4 ? null : 'Use 4 to 6 digits', decoration: InputDecoration(labelText: had ? 'New PIN' : 'PIN', helperText: had ? 'Leave empty to keep the PIN you set' : '4 to 6 digits'),
        )),
        SaveButton<Object?>('Save', onSave: (a) => a.call('PATCH', '$path/link', {'expiresOn': last, if (!locked) 'pin': null else if (pin.text.isNotEmpty) 'pin': pin.text})),
        TextButton(onPressed: () => ask(context, ref, title: 'Make a new link?', text: 'The links you sent before stop working. The next reminder has the new one.', action: 'Make new link', done: 'Old links stopped working', leave: true, run: (a) => a.call<Object?>('POST', '$path/reset-link')), child: const Text('Make a new link')),
      ],
    ]));
  }
}
