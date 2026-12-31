import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../models.dart';
import '../ui.dart';
import 'links.dart' show copy;

/// Keys for other software, such as an accounting package or the shop's own website. Only for the owner.
class SoftwareScreen extends ConsumerWidget {
  const SoftwareScreen(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final path = '${shop.base}/api-keys', web = (ref.watch(getProvider('/auth/options')).value as Json?)?['webUrl'] as String?;
    void make() => sheet<void>(context, 'Make a key', _NewKey(path));
    return Scaffold(
      appBar: AppBar(title: const Text('Other software')),
      body: Load(path, builder: (context, raw) {
        final keys = listOf(raw, (j) => j);
        return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.fromLTRB(16, 16, 16, 30), children: [
          const Text('Let your accounting software or your own website read this shop’s customers, items and bills, or add new ones. Each one gets its own key, so you can stop one without touching the others.', style: TextStyle(fontSize: 16.5)),
          if (web != null) Align(alignment: Alignment.centerLeft, child: Transform.translate(offset: const Offset(-12, 0), child: TextButton(onPressed: () => launchUrl(Uri.parse('$web/developers'), mode: LaunchMode.externalApplication), child: const Text('Instructions for the person who connects it')))),
          const SizedBox(height: 8),
          if (keys.isEmpty) const Empty('No keys', text: 'Nothing outside this app can read your shop.'),
          for (final k in keys) ListTile(
            contentPadding: EdgeInsets.zero, shape: const Border(top: BorderSide(color: line)), title: Typed(k['name'] as String),
            subtitle: Text([k['canWrite'] == true ? 'Can read and add' : 'Can only read', 'ends in ${k['ending']}', k['lastUsedAt'] != null ? 'last used ${when(k['lastUsedAt'] as String)}' : 'not used yet'].join(', ')),
            trailing: OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: gaveColor), onPressed: () => ask(context, ref, title: 'Remove the key of ${k['name']}?', text: '${k['name']} stops working with this shop at once. What it already added stays.', action: 'Remove key', done: 'Key removed', run: (a) => a.call<Object?>('DELETE', '$path/${k['id']}')), child: const Text('Remove')),
          ),
          const SizedBox(height: 14),
          FilledButton(onPressed: make, child: const Text('Make a key')),
        ]);
      }),
    );
  }
}

class _NewKey extends StatefulWidget {
  const _NewKey(this.path);
  final String path;
  @override
  State<_NewKey> createState() => _NewKeyState();
}

class _NewKeyState extends State<_NewKey> {
  final name = TextEditingController();
  bool write = false;
  String? made;
  @override
  void dispose() { name.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => made != null
    ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const Text('This key is shown only this once. Anyone who has it can use it, so send it only to the person who connects your software.', style: TextStyle(fontSize: 16.5)), const SizedBox(height: 12),
        Container(padding: const EdgeInsets.all(14), decoration: BoxDecoration(color: paper, borderRadius: BorderRadius.circular(10)), child: SelectableText(made!, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))), const SizedBox(height: 14),
        FilledButton(onPressed: () => copy(context, made!, 'Key copied'), child: const Text('Copy key')), const SizedBox(height: 10),
        OutlinedButton(onPressed: () => Navigator.pop(context), child: const Text('I have copied it')),
      ])
    : Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        TextBox('Which software is it for?', name, required: true, auto: true, max: 40, hint: 'Tally, my website', help: 'Shown in Activity beside everything it adds'),
        Pick(write, const {false: 'Only read', true: 'Read and add'}, (v) => setState(() => write = v)),
        Hint(write ? 'It can add customers, khata entries, bills and payments. It can never change, cancel or delete anything.' : 'It can see customers, khata entries, items and bills. It cannot add anything.'),
        SaveButton<Json>('Make key', close: false, then: (r) { if (mounted) setState(() => made = r['key'] as String); }, onSave: (a) => a.call('POST', widget.path, {'name': name.text.trim(), 'canWrite': write})),
      ]));
}
