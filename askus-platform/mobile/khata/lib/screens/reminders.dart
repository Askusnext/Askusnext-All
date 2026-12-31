import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'khata.dart';
import 'many.dart';
import 'shell.dart';

const sentLabel = {'READY': 'Waiting for you to send', 'QUEUED': 'Sending', 'OPENED': 'Opened to send', 'SENT': 'Sent', 'DELIVERED': 'Delivered', 'READ': 'Read', 'FAILED': 'Not sent'};
const channelLabel = {'WHATSAPP': 'WhatsApp', 'SMS': 'SMS', 'SHARE': 'shared'};

/// Who to ask for payment today, and who to call back.
class RemindersScreen extends ConsumerStatefulWidget {
  const RemindersScreen(this.shop, {super.key, this.tab = 'send'});
  final Shop shop;
  final String tab;
  @override
  ConsumerState<RemindersScreen> createState() => _RemindersScreenState();
}

class _RemindersScreenState extends ConsumerState<RemindersScreen> {
  late String tab = widget.tab;
  String get base => widget.shop.base;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Reminders'), actions: [TextButton(onPressed: () => push(context, RemindManyScreen(widget.shop)), child: const Text('Remind many'))]),
    body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SizedBox(height: 8),
      Chips(tab, {'send': 'To send', 'follow': 'Follow-ups', 'sent': 'Sent', if (widget.shop.can('shop')) 'auto': 'Automatic'}, (v) => setState(() => tab = v)),
      const SizedBox(height: 6),
      Expanded(child: switch (tab) {
        'auto' => Load('$base/reminders/rule', scroll: false, builder: (context, raw) => _RuleForm(widget.shop, raw! as Json)),
        'follow' => Load('$base/follow-ups', builder: (context, raw) => list(listOf(raw, (j) => j), const Empty('No follow-ups for today', text: 'Open a customer, choose Notes and bills, and add a note with a day to follow up.'), follow)),
        _ => Load('$base/reminders', builder: (context, raw) {
          final all = listOf(raw, (j) => j), now = {'READY', 'FAILED'};
          return tab == 'send'
            ? list([for (final r in all) if (now.contains(r['status'])) r], const Empty('No reminders waiting', text: 'Customers with a due date come here by themselves when automatic reminders are on. You can also remind anyone from their khata.'), waiting, note: 'Send opens WhatsApp with the message ready. Nothing goes until you press send there.')
            : list([for (final r in all) if (!now.contains(r['status'])) r], const Empty('Nothing sent yet', text: 'Reminders you send are listed here with the amount you asked for.'), sent);
        }),
      }),
    ]),
  );

  Widget list(List<Json> rows, Widget none, Widget Function(Json) tile, {String? note}) => ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 24), children: [
    if (rows.isEmpty) none else if (note != null) Padding(padding: const EdgeInsets.fromLTRB(16, 6, 16, 0), child: Hint(note, gap: 10)),
    for (final r in rows) tile(r),
  ]);

  Widget waiting(Json r) => ListTile(
    shape: const Border(top: BorderSide(color: line)), onTap: () => push(context, PartyScreen(widget.shop, r['partyId'] as String)),
    title: Typed(r['name'] as String), subtitle: Text(r['status'] == 'FAILED' ? 'Could not be sent. ${r['error'] ?? ''}' : r['dueDate'] != null ? 'Due ${niceDay(r['dueDate'] as String)}' : '${r['mobile'] ?? ''}'),
    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
      ConstrainedBox(constraints: const BoxConstraints(maxWidth: 110), child: Money(r['balancePaise'] as int, color: gaveColor)), const SizedBox(width: 12),
      if (r['url'] != null) FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(60, 42)), onPressed: () => act(context, ref, (a) async {
        if (!await launchUrl(Uri.parse(r['url'] as String), mode: LaunchMode.externalApplication)) throw ApiError('WhatsApp could not be opened', 0);
        await a.call<Object?>('POST', '$base/reminders/${r['id']}/opened');
      }), child: const Text('Send')),
    ]),
  );

  Widget sent(Json r) => ListTile(
    shape: const Border(top: BorderSide(color: line)), onTap: () => push(context, PartyScreen(widget.shop, r['partyId'] as String)),
    title: Typed(r['name'] as String), subtitle: Text([when(r['createdAt'] as String), channelLabel[r['channel']]!, if (r['automatic'] == true) 'automatic'].join(', ')),
    trailing: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [Flexible(child: Money(r['askedPaise'] as int)), Fit(Tag(sentLabel[r['status']] ?? '', ground: paper))]),
  );

  Widget follow(Json n) => ListTile(
    shape: const Border(top: BorderSide(color: line)), onTap: () => push(context, PartyScreen(widget.shop, n['partyId'] as String)),
    title: Typed(n['partyName'] as String), subtitle: Text('${n['text']}\nFor ${niceDay(n['followUpOn'] as String)}'),
    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
      if (n['mobile'] != null) IconButton(tooltip: tr('Call'), icon: const Icon(Icons.call_outlined), onPressed: () => launchUrl(Uri(scheme: 'tel', path: n['mobile'] as String))),
      FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(60, 42)), onPressed: () => act(context, ref, (a) => a.call<Object?>('PATCH', '$base/notes/${n['id']}', {'done': true}), done: 'Marked as done'), child: const Text('Done')),
    ]),
  );
}

class _RuleForm extends StatefulWidget {
  const _RuleForm(this.shop, this.rule);
  final Shop shop;
  final Json rule;
  @override
  State<_RuleForm> createState() => _RuleFormState();
}

class _RuleFormState extends State<_RuleForm> {
  late final r = widget.rule;
  late bool enabled = r['enabled'] as bool, before = r['beforeDays'] != null, onDue = r['onDue'] as bool, again = r['repeatDays'] != null;
  late final beforeDays = TextEditingController(text: '${r['beforeDays'] ?? 2}'), againDays = TextEditingController(text: '${r['repeatDays'] ?? 7}');
  late int hour = r['sendHour'] as int;
  @override
  void dispose() { beforeDays.dispose(); againDays.dispose(); super.dispose(); }
  static String clock(int h) => '${h % 12 == 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}';
  Widget days(String label, TextEditingController c, int most) => Padding(padding: const EdgeInsets.only(left: 44, bottom: 12), child: TextFormField(
    controller: c, keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(2)], style: const TextStyle(fontSize: 17), decoration: InputDecoration(labelText: label),
    validator: (v) { final n = int.tryParse(v!); return n == null || n < 1 || n > most ? 'Enter 1 to $most' : null; },
  ));

  @override
  Widget build(BuildContext context) {
    final passed = DateTime.now().toUtc().add(const Duration(hours: 5, minutes: 30)).hour >= hour;
    final none = enabled && !before && !onDue && !again;
    return Form(child: ListView(padding: const EdgeInsets.all(16), children: [
      Tick('Prepare reminders by themselves', enabled, (v) => setState(() => enabled = v), hint: 'For customers who owe you, have a mobile number and have a due date'),
      if (enabled) ...[
        Tick('Before the due date', before, (v) => setState(() => before = v)), if (before) days('Days before', beforeDays, 30),
        Tick('On the due date', onDue, (v) => setState(() => onDue = v)),
        Tick('Again after it', again, (v) => setState(() => again = v)), if (again) days('Every so many days', againDays, 60),
        Drop('At', hour, {for (var h = 9; h <= 19; h++) h: clock(h)}, (v) => setState(() => hour = v!)),
        Hint(passed ? '${clock(hour)} has passed today, so changes work from tomorrow.' : 'Starts today.'),
      ],
      Notice(r['sendsItself'] == true ? 'They are sent from your WhatsApp business number, and you can see when each one is read.' : 'They wait for you under To send, and you send each one from your phone. Sending by itself needs a WhatsApp Business API account, which is not connected on this server.'),
      SaveButton<Object?>('Save', enabled: !none, close: false, then: (_) { if (context.mounted) say(context, 'Reminder settings saved'); }, onSave: (a) => a.call('PUT', '${widget.shop.base}/reminders/rule', {'enabled': enabled, 'beforeDays': before ? int.tryParse(beforeDays.text) : null, 'onDue': onDue, 'repeatDays': again ? int.tryParse(againDays.text) : null, 'sendHour': hour})),
    ]));
  }
}

/// New online orders, reminders to send and the evening summary.
class Bell extends ConsumerWidget {
  const Bell(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final n = (ref.watch(getProvider('${shop.base}/notifications')).value as Json?)?['unread'] as int? ?? 0;
    return IconButton(tooltip: n > 0 ? 'Notifications, $n new' : 'Notifications', onPressed: () => push(context, NotificationsScreen(shop)), icon: Badge(isLabelVisible: n > 0, backgroundColor: marigold, textColor: body, label: Text('$n'), child: const Icon(Icons.notifications_outlined)));
  }
}

class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  // What was new when the page opened keeps its mark until the page is closed.
  Set<Object?>? fresh;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Notifications')),
    body: Load('${widget.shop.base}/notifications', builder: (context, raw) {
      final rows = listOf((raw! as Json)['rows'], (j) => j);
      if (fresh == null) {
        fresh = {for (final r in rows) if (r['unread'] == true) r['id']};
        if (fresh!.isNotEmpty) Future.microtask(() async { try { await ref.read(apiProvider).call<Object?>('POST', '${widget.shop.base}/notifications/seen'); if (mounted) ref.invalidate(getProvider('${widget.shop.base}/notifications')); } on ApiError catch (_) {} }); // still marked new next time
      }
      return ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
        if (rows.isEmpty) const Empty('Nothing yet', text: 'New online orders, reminders to send and your evening summary show here.'),
        for (final r in rows) ListTile(
          shape: const Border(bottom: BorderSide(color: line)), onTap: r['link'] == null ? null : () => follow(context, widget.shop, r['link'] as String),
          leading: Icon(Icons.circle, size: 10, color: fresh!.contains(r['id']) ? marigold : Colors.transparent), minLeadingWidth: 10,
          title: Typed(r['title'] as String), subtitle: Text([?r['body'] as String?, when(r['createdAt'] as String)].join('\n')),
        ),
      ]);
    }),
  );
}
