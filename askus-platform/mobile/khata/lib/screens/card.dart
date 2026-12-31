import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:share_plus/share_plus.dart';

import '../api.dart';
import '../models.dart';
import '../printer.dart';
import '../ui.dart';
import 'look.dart' show billColors, colorOf;
import 'settings.dart' show ShopScreen;
import 'shell.dart';

const _designs = {'PLAIN': 'Plain', 'BAND': 'Side band', 'FULL': 'Full colour', 'TOP': 'Top band', 'CORNER': 'Corner', 'FRAME': 'Frame', 'STRIPE': 'Bottom line', 'PAPER': 'Warm paper'};

/// The shop's business card. The picture is the real card, drawn by the server, so what is seen is what is printed.
class CardScreen extends StatelessWidget {
  const CardScreen(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('Business card')), body: Load('${shop.base}/card', scroll: false, builder: (context, raw) => _Maker(shop, raw! as Json)));
}

class _Maker extends ConsumerStatefulWidget {
  const _Maker(this.shop, this.start);
  final Shop shop;
  final Json start;
  @override
  ConsumerState<_Maker> createState() => _MakerState();
}

class _MakerState extends ConsumerState<_Maker> {
  late final k = {...widget.start['card'] as Json};
  late final c = {for (final f in const ['person', 'role', 'tagline']) f: TextEditingController(text: k[f] as String?)};
  Uint8List? png;
  Timer? soon;
  int asked = 0;
  bool busy = false;
  String get base => widget.shop.base;
  @override
  void initState() { super.initState(); draw(); }
  @override
  void dispose() { soon?.cancel(); for (final x in c.values) { x.dispose(); } super.dispose(); }

  void change(String f, Object? v) { setState(() => k[f] = v); soon?.cancel(); soon = Timer(const Duration(milliseconds: 500), draw); }
  Future<void> draw() async {
    final n = ++asked;
    try {
      // A card is 90 mm wide, so this makes about 1080 dots.
      final p = await ref.read(printerProvider).draw(await ref.read(apiProvider).bytes('$base/card/pdf', k), 305);
      final made = await pngOf(p);
      if (mounted && n == asked) setState(() => png = made);
    } on ApiError catch (e) { if (mounted && n == asked) say(context, e.message, problem: true); }
  }

  String get file => '${widget.shop.name.replaceAll(RegExp(r'[\\/:*?"<>|]'), ' ').trim()} card.png';
  Future<void> run(Future<void> Function(Api) work) async {
    if (busy) return;
    setState(() => busy = true);
    await act(context, ref, work);
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final color = (k['color'] as String).toUpperCase(), colors = {...billColors, if (!billColors.containsKey(color)) color: 'Your colour'}, may = widget.shop.can('shop');
    final missing = (widget.start['missing'] as List).cast<String>();
    return ListView(padding: const EdgeInsets.all(16), children: [
      Container(padding: const EdgeInsets.all(14), decoration: BoxDecoration(color: paper, borderRadius: BorderRadius.circular(16)), child: AspectRatio(aspectRatio: 90 / 54, child: png == null ? const Center(child: CircularProgressIndicator()) : ClipRRect(borderRadius: BorderRadius.circular(8), child: Image.memory(png!, fit: BoxFit.contain, gaplessPlayback: true, semanticLabel: '${tr('Business card')}, ${widget.shop.name}')))),
      const SizedBox(height: 12),
      FilledButton(onPressed: png == null || busy ? null : () => run((_) => SharePlus.instance.share(ShareParams(files: [XFile.fromData(png!, mimeType: 'image/png', name: file)], fileNameOverrides: [file]))), child: const Text('Share picture')), const SizedBox(height: 10),
      Row(spacing: 10, children: [
        Expanded(child: OutlinedButton(onPressed: busy ? null : () => run((a) => a.openFile('$base/card/pdf', k)), child: const Text('Card as PDF', textAlign: TextAlign.center))),
        Expanded(child: OutlinedButton(onPressed: busy ? null : () => run((a) => a.openFile('$base/card/pdf', {...k, 'sheet': true})), child: const Text('Sheet of 10 to print', textAlign: TextAlign.center))),
      ]),
      const SizedBox(height: 16),
      if (missing.isNotEmpty) ...[
        Notice(missing.length == 2 ? 'Your mobile number and address are not on the card yet.' : missing.first == 'address' ? 'Your address is not on the card yet.' : 'Your mobile number is not on the card yet.', warn: true),
        if (may) Align(alignment: Alignment.centerLeft, child: TextButton(onPressed: () => push(context, ShopScreen(widget.shop)), child: const Text('Add them in Shop details'))),
      ],
      const Heading2('Design'),
      Wrap(spacing: 8, runSpacing: 2, children: [for (final d in _designs.entries) ChoiceChip(label: Text(d.value), selected: k['design'] == d.key, showCheckmark: false, selectedColor: petrolSoft, side: BorderSide(color: k['design'] == d.key ? petrol : line), onSelected: (_) => change('design', d.key))]),
      const Heading2('Colour'),
      Wrap(spacing: 7, runSpacing: 10, children: [for (final e in colors.entries) Semantics(label: tr(e.value), selected: color == e.key, button: true, child: InkWell(customBorder: const CircleBorder(), onTap: () => change('color', e.key), child: Container(width: 44, height: 44, padding: const EdgeInsets.all(3), decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: color == e.key ? body : Colors.transparent, width: 2)), child: DecoratedBox(decoration: BoxDecoration(shape: BoxShape.circle, color: colorOf(e.key))))))]),
      const SizedBox(height: 20),
      TextBox('Name of the person', c['person']!, hint: 'Owner’s name', max: 60, caps: TextCapitalization.words, onChanged: (v) => change('person', v.isEmpty ? null : v)),
      TextBox('What they do', c['role']!, hint: 'Owner', max: 60, onChanged: (v) => change('role', v.isEmpty ? null : v)),
      TextBox('A line about the shop', c['tagline']!, hint: 'Fresh milk every morning', max: 80, onChanged: (v) => change('tagline', v.isEmpty ? null : v)),
      Drop<String>('QR code', k['qr'] as String, {'NONE': 'None', 'CONTACT': 'Save my contact', if (widget.start['hasUpi'] == true) 'UPI': 'Pay by UPI'}, (v) => change('qr', v)),
      if (may) SaveButton<Object?>('Save card', close: false, onSave: (a) => a.call('PUT', '$base/card', k), then: (_) { if (context.mounted) say(context, 'Card saved'); }),
    ]);
  }
}

class Heading2 extends StatelessWidget {
  const Heading2(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.only(top: 14, bottom: 8), child: Text(text, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)));
}
