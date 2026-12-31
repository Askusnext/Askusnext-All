import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../models.dart';
import '../ui.dart';
import 'shell.dart';

const _state = {'OPEN': 'Askus will answer', 'ANSWERED': 'Answered', 'CLOSED': 'Closed'};
const _topic = {'HELP': 'How to do something', 'PROBLEM': 'Something is wrong', 'MONEY': 'My plan or payment', 'IDEA': 'An idea'};
Tag _tag(Json t) => Tag(_state[t['status']]!, ground: t['status'] == 'ANSWERED' ? marigoldSoft : paper);

/// Answers to common questions, and a way to write to Askus.
class HelpScreen extends ConsumerStatefulWidget {
  const HelpScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<HelpScreen> createState() => _HelpScreenState();
}

class _HelpScreenState extends ConsumerState<HelpScreen> {
  String text = '';
  Future<void> write() async {
    final t = await sheet<Json>(context, 'Ask Askus', _Ask(widget.shop));
    if (t != null && mounted) await push<void>(context, TicketScreen(widget.shop, t['id'] as String));
  }

  @override
  Widget build(BuildContext context) {
    final tickets = listOf(ref.watch(getProvider('${widget.shop.base}/tickets')).value, (j) => j);
    final desk = (ref.watch(getProvider('/auth/me')).value as Json?)?['support'] == true;
    final words = text.toLowerCase().split(RegExp(r'\s+')).where((w) => w.isNotEmpty);
    return Scaffold(
      appBar: AppBar(title: const Text('Help'), actions: [if (desk) TextButton(onPressed: () => push(context, const DeskScreen()), child: const Text('Support desk'))]),
      bottomNavigationBar: SafeArea(child: Padding(padding: const EdgeInsets.all(12), child: FilledButton(onPressed: write, child: const Text('Ask Askus')))),
      body: Load('/public/help', builder: (context, raw) {
        final hits = [for (final h in listOf(raw, (j) => j)) if (words.every('${h['topic']} ${h['q']} ${h['a']}'.toLowerCase().contains)) h];
        return ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
          if (tickets.isNotEmpty) const Heading('Your questions'),
          for (final t in tickets) ListTile(shape: const Border(top: BorderSide(color: line)), title: Text(t['subject'] as String, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text(['Number ${t['ticketNo']}', when(t['updatedAt'] as String), ?t['byName'] as String?].join(', ')), trailing: _tag(t), onTap: () => push(context, TicketScreen(widget.shop, t['id'] as String))),
          const Heading('Common questions'),
          SearchBox('Search, like coupon or barcode', (v) => setState(() => text = v)),
          if (hits.isEmpty) const Empty('No answer here for that', text: 'Write to us and a person will answer you.'),
          for (final h in hits) ExpansionTile(
            key: PageStorageKey(h['q']), shape: const Border(top: BorderSide(color: line)), collapsedShape: const Border(top: BorderSide(color: line)), expandedCrossAxisAlignment: CrossAxisAlignment.start, childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            title: Text(h['q'] as String, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)), children: [Text(h['a'] as String, style: const TextStyle(fontSize: 16))],
          ),
          const SizedBox(height: 20),
        ]);
      }),
    );
  }
}

class _Ask extends StatefulWidget {
  const _Ask(this.shop);
  final Shop shop;
  @override
  State<_Ask> createState() => _AskState();
}

class _AskState extends State<_Ask> {
  final subject = TextEditingController(), text = TextEditingController();
  String topic = 'HELP';
  Uint8List? photo;
  @override
  void dispose() { subject.dispose(); text.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Drop('It is about', topic, _topic, (v) => setState(() => topic = v!)),
    TextBox('In a few words', subject, required: true, max: 120, hint: 'My bill shows the wrong GST'),
    WriteBox('Tell us more', text, help: 'Never write a login code, PIN or password here. We never ask for them.'),
    PhotoBox('Picture of the screen', photo, (v) => setState(() => photo = v)),
    const Hint('Askus sees this message, your shop’s name and your number. We do not see your khata or bills.'),
    SaveButton<Json>('Send', busyLabel: 'Sending…', onSave: (a) async => a.call('POST', '${widget.shop.base}/tickets', {'topic': topic, 'subject': subject.text, 'text': text.text, if (photo != null) 'fileId': await a.photo(widget.shop.base, photo!)})),
  ]));
}

/// Several lines of writing.
class WriteBox extends StatelessWidget {
  const WriteBox(this.label, this.c, {super.key, this.help});
  final String label;
  final TextEditingController c;
  final String? help;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.only(bottom: 16), child: TextFormField(
    controller: c, minLines: 3, maxLines: 8, textCapitalization: TextCapitalization.sentences, style: const TextStyle(fontSize: 17), inputFormatters: [LengthLimitingTextInputFormatter(4000)],
    validator: (v) => v!.trim().isEmpty ? 'Write something first' : null, decoration: InputDecoration(labelText: label, alignLabelWithHint: true, helperText: help, helperMaxLines: 3),
  ));
}

class _Talk extends StatelessWidget {
  const _Talk(this.messages, this.file, {this.desk = false});
  final List<Json> messages;
  final Widget Function(String id) file;
  final bool desk;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    for (final m in messages) Align(
      alignment: desk == (m['fromSupport'] == true) ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(bottom: 10), padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10), constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.82),
        decoration: BoxDecoration(color: desk == (m['fromSupport'] == true) ? petrolSoft : paper, borderRadius: BorderRadius.circular(12)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(m['text'] as String, style: const TextStyle(fontSize: 16)),
          if (m['fileId'] != null) Padding(padding: const EdgeInsets.only(top: 8), child: file(m['fileId'] as String)),
          const SizedBox(height: 4), Text('${m['fromSupport'] == true ? 'Askus' : m['byName'] ?? 'Shop'}, ${when(m['createdAt'] as String)}', style: const TextStyle(color: muted)),
        ]),
      ),
    ),
  ]);
}

class TicketScreen extends ConsumerWidget {
  const TicketScreen(this.shop, this.id, {super.key});
  final Shop shop;
  final String id;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: const Text('Your question')),
    body: Load('${shop.base}/tickets/$id', builder: (context, raw) {
      final t = raw! as Json, closed = t['status'] == 'CLOSED';
      return ListView(padding: const EdgeInsets.all(16), children: [
        Text(t['subject'] as String, style: const TextStyle(fontSize: 21, height: 1.3, fontWeight: FontWeight.w600)),
        Padding(padding: const EdgeInsets.only(top: 4, bottom: 16), child: Row(spacing: 8, children: [Text('Number ${t['ticketNo']}', style: const TextStyle(color: muted, fontSize: 16)), _tag(t)])),
        _Talk(listOf(t['messages'], (j) => j), (f) => Photo(shop, f, height: 180)),
        const Divider(), const SizedBox(height: 14),
        // A new form after each message, so the box is empty again.
        _Reply(key: ValueKey((t['messages'] as List).length), closed ? 'Write to open it again' : 'Write back', (a, text, photo) async => a.call<Object?>('POST', '${shop.base}/tickets/$id/messages', {'text': text, if (photo != null) 'fileId': await a.photo(shop.base, photo)})),
        if (!closed) Padding(padding: const EdgeInsets.only(top: 10), child: OutlinedButton(onPressed: () => act(context, ref, (a) => a.call<Object?>('POST', '${shop.base}/tickets/$id/close'), done: 'Closed. Write here to open it again.'), child: const Text('This is solved'))),
      ]);
    }),
  );
}

class _Reply extends StatefulWidget {
  const _Reply(this.label, this.send, {super.key, this.photos = true, this.help});
  final String label;
  final String? help;
  final bool photos;
  final Future<Object?> Function(Api, String, Uint8List?) send;
  @override
  State<_Reply> createState() => _ReplyState();
}

class _ReplyState extends State<_Reply> {
  final text = TextEditingController();
  Uint8List? photo;
  @override
  void dispose() { text.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    WriteBox(widget.label, text, help: widget.help),
    if (widget.photos) PhotoBox('Add a picture', photo, (v) => setState(() => photo = v)),
    SaveButton<Object?>('Send', busyLabel: 'Sending…', close: false, onSave: (a) => widget.send(a, text.text, photo)),
  ]));
}

/// For the people of Askus who answer. The server refuses everyone else, so this screen shows them nothing.
class DeskScreen extends StatefulWidget {
  const DeskScreen({super.key});
  @override
  State<DeskScreen> createState() => _DeskScreenState();
}

class _DeskScreenState extends State<DeskScreen> {
  String show = 'OPEN';
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Questions from shops')),
    body: Column(children: [
      Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 8), child: Pick(gap: 0, show, const {'OPEN': 'To answer', 'ANSWERED': 'Answered', 'CLOSED': 'Closed'}, (v) => setState(() => show = v))),
      Expanded(child: Load('/support/tickets?status=$show', builder: (context, raw) => ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
        if ((raw! as List).isEmpty) Empty(show == 'OPEN' ? 'Every question is answered' : 'Nothing here'),
        for (final t in listOf(raw, (j) => j)) ListTile(shape: const Border(top: BorderSide(color: line)), title: Text(t['subject'] as String, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: Text('Number ${t['ticketNo']}, ${t['shopName']}, ${when(t['updatedAt'] as String)}\n${_topic[t['topic']]}'), onTap: () => push(context, DeskTicketScreen(t['id'] as String))),
      ]))),
    ]),
  );
}

class DeskTicketScreen extends ConsumerWidget {
  const DeskTicketScreen(this.id, {super.key});
  final String id;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: const Text('Question')),
    body: Load('/support/tickets/$id', builder: (context, raw) {
      final t = raw! as Json, mobile = t['byMobile'] as String?;
      return ListView(padding: const EdgeInsets.all(16), children: [
        Text(t['subject'] as String, style: const TextStyle(fontSize: 21, height: 1.3, fontWeight: FontWeight.w600)),
        Text('Number ${t['ticketNo']}, ${_topic[t['topic']]!.toLowerCase()}. ${t['byName'] ?? 'Someone'} of ${t['shopName']}', style: const TextStyle(color: muted, fontSize: 16)),
        if (mobile != null) Align(alignment: Alignment.centerLeft, child: TextButton.icon(style: TextButton.styleFrom(padding: EdgeInsets.zero), onPressed: () => launchUrl(Uri(scheme: 'tel', path: mobile)), icon: const Icon(Icons.call_outlined, size: 20), label: Text(mobile))),
        const SizedBox(height: 14),
        _Talk(desk: true, listOf(t['messages'], (j) => j), (f) => Photo.at('/support/tickets/$id/files/$f', height: 220)),
        const Divider(), const SizedBox(height: 14),
        _Reply(key: ValueKey((t['messages'] as List).length), 'Your answer', help: 'Never ask a shop for its login code, PIN or password', photos: false, (a, text, _) => a.call<Object?>('POST', '/support/tickets/$id/messages', {'text': text})),
        if (t['status'] != 'CLOSED') Padding(padding: const EdgeInsets.only(top: 10), child: OutlinedButton(onPressed: () => act(context, ref, (a) => a.call<Object?>('POST', '/support/tickets/$id/close'), done: 'Closed'), child: const Text('Close'))),
      ]);
    }),
  );
}
