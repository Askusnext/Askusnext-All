import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data' show BytesBuilder;
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:printing/printing.dart';

import 'api.dart';
import 'models.dart';
import 'ui.dart';

/// A page as a picture: four bytes for each dot, red, green, blue and how solid it is.
typedef Dots = ({Uint8List pixels, int width, int height});

/// What the phone does for printing. The tests put their own in its place.
class Printer {
  const Printer();
  static const _phone = MethodChannel('khata/printer');
  static const _why = {
    'none': 'This phone has no Bluetooth.', 'off': 'Bluetooth is off. Turn it on and try again.', 'refused': 'Allow nearby devices for Askus Khata in your phone’s settings, then try again.',
    'lost': 'The printer did not answer. Check that it is on and near you, then try again.',
  };
  Future<T?> _ask<T>(String what, [Object? with_]) async {
    try { return await _phone.invokeMethod<T>(what, with_); } on PlatformException catch (e) { throw ApiError(_why[e.code] ?? _why['lost']!, 0); }
  }

  /// iPhones let apps reach only certain Bluetooth devices, and receipt printers are not among them.
  bool get bluetooth => defaultTargetPlatform == TargetPlatform.android;

  /// The devices paired with this phone, by address.
  Future<Map<String, String>> paired() async {
    if (await _ask<bool>('allow') != true) throw ApiError(_why['refused']!, 0);
    return {for (final d in await _ask<List<Object?>>('printers') ?? const []) (d! as Map)['address'] as String: (d as Map)['name'] as String};
  }

  Future<void> send(String address, Uint8List data) => _ask<void>('send', {'address': address, 'data': data});

  /// The first page of a PDF. [dpi] 203.2 is 8 dots in a millimetre, as receipt printers have.
  Future<Dots> draw(Uint8List pdf, double dpi) async {
    final p = await Printing.raster(pdf, pages: const [0], dpi: dpi).first;
    return (pixels: p.pixels, width: p.width, height: p.height);
  }

  /// The phone's own print window, for printers on Wi-Fi or a cable.
  Future<void> window(Uint8List pdf, String name) => Printing.layoutPdf(onLayout: (_) => pdf, name: name);
}

final printerProvider = Provider<Printer>((_) => const Printer());

/// Nearly every receipt printer takes the same simple commands (ESC/POS), and a picture is the one thing they all print
/// alike: every script, the logo and the QR code. One bit for each dot, black where the page is dark, in bands because small
/// printers have little memory. The page is as wide as the roll, and only the [dots] in its middle can be printed.
Uint8List rasterOf(Dots p, int dots) {
  final across = min(p.width, dots), left = (p.width - across) ~/ 2, wide = (across + 7) ~/ 8;
  bool dark(int x, int y) {
    final i = (y * p.width + left + x) * 4;
    return p.pixels[i + 3] > 127 && p.pixels[i] * 299 + p.pixels[i + 1] * 587 + p.pixels[i + 2] * 114 < 160000;
  }
  var end = p.height;
  while (end > 1 && ![for (var x = 0; x < across; x++) dark(x, end - 1)].contains(true)) { end--; } // no blank paper at the end
  final out = BytesBuilder(copy: false)..add(const [0x1b, 0x40]);
  for (var top = 0; top < end; top += 128) {
    final rows = min(128, end - top), band = Uint8List(wide * rows);
    for (var y = 0; y < rows; y++) { for (var x = 0; x < across; x++) { if (dark(x, top + y)) band[y * wide + (x >> 3)] |= 0x80 >> (x & 7); } }
    out..add([0x1d, 0x76, 0x30, 0, wide & 255, wide >> 8, rows & 255, rows >> 8])..add(band);
  }
  out.add(const [0x1b, 0x64, 4]); // moves the paper past the edge, to tear it off
  return out.toBytes();
}

/// The same page as a picture that can be shown and shared.
Future<Uint8List> pngOf(Dots p) async {
  final got = Completer<ui.Image>();
  ui.decodeImageFromPixels(p.pixels, p.width, p.height, ui.PixelFormat.rgba8888, got.complete);
  final picture = await got.future;
  try { return (await picture.toByteData(format: ui.ImageByteFormat.png))!.buffer.asUint8List(); } finally { picture.dispose(); }
}

/// Prints a bill: on a Bluetooth printer paired with the phone, or through the phone's print window.
class PrintBill extends ConsumerStatefulWidget {
  const PrintBill(this.shop, this.billId, {super.key});
  final Shop shop;
  final String billId;
  @override
  ConsumerState<PrintBill> createState() => _PrintBillState();
}

class _PrintBillState extends ConsumerState<PrintBill> {
  static const _dots = {'58': 384, '80': 576};
  String paper = '58';
  String? address, name;
  bool busy = false;
  @override
  void initState() {
    super.initState();
    phoneStore.read(key: 'printer').then((v) {
      if (v == null || !mounted) return;
      final j = jsonDecode(v) as Json;
      setState(() { paper = j['paper'] as String; address = j['address'] as String?; name = j['name'] as String?; });
    }, onError: (_) {});
  }

  String get pdf => '${widget.shop.base}/bills/${widget.billId}/pdf';
  Future<void> run(Future<bool> Function(Printer, Api) work, {String? done}) async {
    if (busy) return;
    setState(() => busy = true);
    final page = Navigator.of(context), bar = ScaffoldMessenger.of(context);
    var ok = false;
    await act(context, ref, (a) async => ok = await work(ref.read(printerProvider), a));
    if (mounted) setState(() => busy = false);
    if (!ok || !mounted) return;
    page.pop();
    if (done != null) bar.showSnackBar(SnackBar(content: Text(done)));
  }

  Future<void> bluetooth({bool other = false}) => run((p, a) async {
    final all = await p.paired();
    if (other || !all.containsKey(address)) {
      if (all.isEmpty) throw ApiError('No printer is paired with this phone. Turn the printer on, pair it in the phone’s Bluetooth settings, then come back.', 0);
      if (!mounted) return false;
      final to = await sheet<String>(context, 'Choose the printer', Column(children: [
        for (final d in all.entries) ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(Icons.print_outlined, color: petrol), title: Typed(d.value), shape: const Border(top: BorderSide(color: line)), onTap: () => Navigator.pop(context, d.key)),
      ]));
      if (to == null) return false;
      address = to; name = all[to];
    }
    await p.send(address!, rasterOf(await p.draw(await a.bytes('$pdf?roll=$paper'), 203.2), _dots[paper]!));
    await phoneStore.write(key: 'printer', value: jsonEncode({'paper': paper, 'address': address, 'name': name}));
    return true;
  }, done: 'Sent to the printer');

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    const Padding(padding: EdgeInsets.only(bottom: 6), child: Text('Width of the paper roll', style: TextStyle(fontSize: 16))),
    Pick(paper, const {'58': '58 mm (2 inch)', '80': '80 mm (3 inch)'}, (v) => setState(() => paper = v)),
    if (ref.watch(printerProvider).bluetooth) ...[
      FilledButton(onPressed: busy ? null : bluetooth, child: Text(busy ? 'Printing…' : 'Print on a Bluetooth printer')),
      if (name != null && !busy) Row(mainAxisAlignment: MainAxisAlignment.center, children: [Flexible(child: Typed(name!, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: muted, fontSize: 16))), TextButton(onPressed: () => bluetooth(other: true), child: const Text('Use another printer'))]),
      const SizedBox(height: 12),
    ],
    OutlinedButton(onPressed: busy ? null : () => run((p, a) async { await p.window(await a.bytes('$pdf?roll=$paper'), 'Bill'); return true; }), child: const Text('Open the slip to print')), const SizedBox(height: 10),
    OutlinedButton(onPressed: busy ? null : () => run((p, a) async { await p.window(await a.bytes(pdf), 'Bill'); return true; }), child: const Text('Open the full bill to print')),
  ]);
}
