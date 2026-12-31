import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../models.dart';
import '../ui.dart';
import 'khata.dart' show query;

const _designs = {'CLASSIC': ('Classic', 'Plain lines, easy to read and light on ink'), 'BAND': ('Colour band', 'Your shop’s name on a coloured band'), 'BOXED': ('Boxed', 'Ruled boxes, like a printed bill book'), 'ROLL': ('Receipt roll', 'For an 80 mm receipt printer')};
const billColors = {'#0D5560': 'Petrol', '#1B2433': 'Ink', '#1D4E9E': 'Blue', '#7A1F3D': 'Wine', '#2E6B34': 'Green', '#B4540A': 'Copper', '#5B3A8C': 'Violet'};
Color colorOf(String hex) => Color(0xFF000000 | int.parse(hex.substring(1), radix: 16));

/// How printed bills look. The drawings follow the choice, and a real sample can be opened.
class BillLookScreen extends ConsumerStatefulWidget {
  const BillLookScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<BillLookScreen> createState() => _BillLookScreenState();
}

class _BillLookScreenState extends ConsumerState<BillLookScreen> {
  late String design = widget.shop.j['billDesign'] as String? ?? 'CLASSIC', color = widget.shop.j['billColor'] as String? ?? '#0D5560';
  late bool signature = widget.shop.j['billSignature'] == true;
  @override
  Widget build(BuildContext context) {
    final base = widget.shop.base, all = {...billColors, if (!billColors.containsKey(color)) color: 'Your colour'};
    Widget option(MapEntry<String, (String, String)> e) {
      final on = design == e.key;
      return Expanded(child: Semantics(selected: on, button: true, child: InkWell(borderRadius: BorderRadius.circular(12), onTap: () => setState(() => design = e.key), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Ink(height: 168, padding: const EdgeInsets.all(12), decoration: BoxDecoration(color: paper, borderRadius: BorderRadius.circular(12), border: Border.all(color: on ? petrol : Colors.transparent, width: 2)), child: Center(child: AspectRatio(aspectRatio: e.key == 'ROLL' ? 60 / 140 : 100 / 140, child: CustomPaint(painter: _Sketch(e.key, colorOf(color), signature))))),
        const SizedBox(height: 6),
        Text(e.value.$1, style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w600)), Text(e.value.$2, style: const TextStyle(fontSize: 14, color: muted, height: 1.25)),
      ]))));
    }
    final list = [..._designs.entries];
    return Scaffold(
      appBar: AppBar(title: const Text('Bill design')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        for (var i = 0; i < 4; i += 2) Padding(padding: const EdgeInsets.only(bottom: 18), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [option(list[i]), const SizedBox(width: 14), option(list[i + 1])])),
        const Text('Colour', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600)), const SizedBox(height: 10),
        if (design == 'ROLL') const Hint('Receipt printers print in black only.')
        else ...[
          Wrap(spacing: 7, runSpacing: 10, children: [for (final e in all.entries) Semantics(label: e.value, selected: color == e.key, button: true, child: InkWell(customBorder: const CircleBorder(), onTap: () => setState(() => color = e.key), child: Container(width: 44, height: 44, padding: const EdgeInsets.all(3), decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: color == e.key ? body : Colors.transparent, width: 2)), child: DecoratedBox(decoration: BoxDecoration(shape: BoxShape.circle, color: colorOf(e.key))))))]),
          const SizedBox(height: 8), const Hint('Any other colour can be chosen on the website.'),
        ],
        Tick('Leave room for a signature', signature, (v) => setState(() => signature = v), hint: 'A line for you to sign on, at the end of each bill'),
        const SizedBox(height: 8),
        SaveButton<Object?>('Save design', close: false, then: (_) { if (context.mounted) say(context, 'Bill design saved'); }, onSave: (a) => a.call('PATCH', base, {'billDesign': design, 'billColor': color, 'billSignature': signature})), const SizedBox(height: 10),
        OutlinedButton(onPressed: () => act(context, ref, (a) => a.openFile('$base/bill-sample?${query({'design': design, 'color': color, 'signature': '$signature'})}')), child: const Text('Open a sample')), const SizedBox(height: 14),
        const Hint('Your logo, UPI QR code and terms come from Shop details. Bills you open again use the new design.'),
      ]),
    );
  }
}

/// A small drawing of the printed bill, on a page 100 or 60 wide and 140 tall.
class _Sketch extends CustomPainter {
  const _Sketch(this.design, this.color, this.signature);
  final String design;
  final Color color;
  final bool signature;
  static const soft = Color(0xFFC9C4B8);
  @override
  bool shouldRepaint(_Sketch o) => o.design != design || o.color != color || o.signature != signature;
  @override
  void paint(Canvas canvas, Size size) {
    final roll = design == 'ROLL', band = design == 'BAND', boxed = design == 'BOXED', w = roll ? 60.0 : 100.0;
    canvas.scale(size.width / w);
    void box(double x, double y, double w, double h, Color c) => canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(x, y, w, h), Radius.circular(h < 5 ? 1 : 0)), Paint()..color = c);
    void rule(double x, double y, double x2, double y2, Color c, double t) => canvas.drawLine(Offset(x, y), Offset(x2, y2), Paint()..color = c..strokeWidth = t);
    void qr(double x, double y) { canvas.drawRect(Rect.fromLTWH(x, y, 15, 15), Paint()..color = body..style = PaintingStyle.stroke..strokeWidth = 1.4); box(x + 4, y + 4, 7, 7, body); }
    if (roll) {
      final p = Path()..moveTo(0, 0)..lineTo(60, 0)..lineTo(60, 134);
      for (var i = 1; i <= 12; i++) { p.lineTo(60 - i * 5, i.isOdd ? 140 : 134); }
      canvas.drawPath(p..close(), Paint()..color = Colors.white);
      box(14, 9, 32, 4, body); box(18, 18, 24, 2, soft);
      for (final y in [27.0, 81.0, 97.0]) { rule(5, y, 55, y, body, 0.6); }
      for (var i = 0; i < 4; i++) { box(5, 33.0 + i * 12, 27, 1.8, body); box(43, 33.0 + i * 12, 12, 1.8, body); box(5, 37.5 + i * 12, 16, 1.8, soft); }
      box(5, 87, 15, 3.4, body); box(39, 87, 16, 3.4, body); qr(22.5, 104);
      return;
    }
    // White or ink on the band, whichever reads better. The server does the same on the real bill.
    final on = band ? ((color.r * 299 + color.g * 587 + color.b * 114) * 255 / 1000 > 150 ? body : Colors.white) : body, left = boxed ? 10.0 : 8.0;
    box(0, 0, 100, 140, Colors.white);
    if (band) box(0, 0, 100, 29, color);
    if (boxed) {
      canvas.drawRect(const Rect.fromLTWH(7, 7, 86, 126), Paint()..color = color..style = PaintingStyle.stroke..strokeWidth = 0.8);
      for (final y in [30.0, 50.0, 98.0]) { rule(7, y, 93, y, color, 0.8); }
      rule(55, 7, 55, 30, color, 0.8); rule(48, 50, 48, 98, color, 0.8); rule(66, 50, 66, 98, color, 0.8);
    }
    box(left, 12, 34, 4.6, band || boxed ? on : color); box(left, 21, 26, 1.8, band ? on : soft); box(boxed ? 60 : 68, 12, boxed ? 26 : 24, 2.4, on); box(boxed ? 60 : 74, 18, 18, 1.8, band ? on : soft);
    box(left, 36, 12, 2, soft); box(left, 41, 34, 2.2, body);
    if (boxed) { box(7.4, 50.4, 85.2, 7, paper); } else { box(8, 50, 84, 7, band ? color : paper); }
    for (var i = 0; i < 4; i++) { box(10, 62.0 + i * 9, 26, 1.8, body); box(52, 62.0 + i * 9, 9, 1.8, soft); box(76, 62.0 + i * 9, 14, 1.8, body); if (!boxed) rule(8, 67.0 + i * 9, 92, 67.0 + i * 9, line, 0.6); }
    if (band) { box(54, 103, 38, 9, color); } else { rule(54, 103, 92, 103, color, 1.4); }
    box(57, 106.3, 11, 2.2, on); box(75, 106.3, 14, 2.2, on);
    qr(10, 104);
    if (signature) rule(64, 128, 92, 128, muted, 0.8);
  }
}
