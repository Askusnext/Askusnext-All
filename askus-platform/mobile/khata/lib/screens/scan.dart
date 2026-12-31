import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:mobile_scanner/mobile_scanner.dart';

import '../ui.dart';

/// The camera view: calls back with each barcode it sees, many times a second. The tests put their own in its place.
final cameraProvider = Provider<Widget Function(void Function(String) seen)>((_) => (seen) => _Camera(seen));

class _Camera extends StatefulWidget {
  const _Camera(this.seen);
  final void Function(String) seen;
  @override
  State<_Camera> createState() => _CameraState();
}

class _CameraState extends State<_Camera> {
  // The kinds printed on goods, and the ones that our own labels use. Fewer kinds are read faster and with fewer mistakes.
  final camera = MobileScannerController(formats: const [BarcodeFormat.ean13, BarcodeFormat.ean8, BarcodeFormat.upcA, BarcodeFormat.upcE, BarcodeFormat.code128, BarcodeFormat.code39, BarcodeFormat.itf14, BarcodeFormat.qrCode]);
  @override
  void dispose() { camera.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Stack(fit: StackFit.expand, children: [
    MobileScanner(
      controller: camera, onDetect: (c) { for (final b in c.barcodes) { final v = b.rawValue; if (v != null && v.isNotEmpty) widget.seen(v); } },
      errorBuilder: (context, e) => ColoredBox(color: Colors.white, child: Center(child: Empty(
        e.errorCode == MobileScannerErrorCode.permissionDenied ? 'The camera is not allowed' : 'The camera did not start',
        text: e.errorCode == MobileScannerErrorCode.permissionDenied ? 'Allow the camera for Askus Khata in your phone’s settings, then open this again.' : 'Close other apps that use the camera and try again, or type the number.',
      ))),
    ),
    Positioned(right: 12, bottom: 12, child: ValueListenableBuilder(valueListenable: camera, builder: (_, s, _) => s.torchState == TorchState.unavailable ? const SizedBox() : IconButton.filled(tooltip: s.torchState == TorchState.on ? 'Turn the light off' : 'Turn the light on', onPressed: camera.toggleTorch, icon: Icon(s.torchState == TorchState.on ? Icons.flashlight_off_outlined : Icons.flashlight_on_outlined)))),
  ]);
}

/// Reads one barcode and closes, or with [onCode] keeps going, for a pile of goods. [onCode] answers what to show, and whether it worked.
class ScanScreen extends ConsumerStatefulWidget {
  const ScanScreen({super.key, this.onCode});
  final Future<(String, bool)> Function(String)? onCode;
  @override
  ConsumerState<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends ConsumerState<ScanScreen> {
  final got = <(String, bool)>[], typed = TextEditingController();
  final away = Stopwatch();
  String? last;
  bool closed = false;
  @override
  void dispose() { typed.dispose(); super.dispose(); }

  /// A packet held still is seen again and again but counts once. It counts again after it has been away for a second.
  void seen(String code) {
    final again = code == last && away.elapsedMilliseconds < 1000;
    last = code;
    away..reset()..start();
    if (!again) take(code);
  }

  Future<void> take(String code) async {
    if (closed) return;
    HapticFeedback.mediumImpact().ignore();
    if (widget.onCode == null) { closed = true; Navigator.pop(context, code); return; }
    final r = await widget.onCode!(code);
    if (mounted) setState(() => got.insert(0, r));
  }

  void enter() { final c = typed.text.trim(); if (c.isEmpty) return; typed.clear(); take(c); }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(widget.onCode == null ? 'Scan a barcode' : 'Scan items'), actions: [if (widget.onCode != null) TextButton(onPressed: () => Navigator.pop(context), child: const Text('Done'))]),
    body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Expanded(flex: 3, child: Stack(fit: StackFit.expand, children: [
        ColoredBox(color: body, child: ref.watch(cameraProvider)(seen)),
        IgnorePointer(child: Center(child: FractionallySizedBox(widthFactor: 0.8, child: Container(height: 140, decoration: BoxDecoration(border: Border.all(color: Colors.white, width: 2), borderRadius: BorderRadius.circular(14)))))),
      ])),
      if (widget.onCode != null) Expanded(flex: 2, child: got.isEmpty ? const Center(child: Empty('Point the camera at a barcode', text: 'Each item is added to the bill. Show the same one again to add one more.')) : ListView(children: [
        for (final (i, (t, ok)) in got.indexed) ListTile(shape: const Border(bottom: BorderSide(color: line)), leading: Icon(ok ? Icons.check : Icons.error_outline, color: ok ? gotColor : gaveColor), title: Text(t, style: TextStyle(fontWeight: i == 0 ? FontWeight.w600 : FontWeight.w400))),
      ])),
      SafeArea(top: false, child: Padding(padding: const EdgeInsets.all(12), child: Row(children: [
        Expanded(child: TextField(controller: typed, keyboardType: TextInputType.visiblePassword, textInputAction: TextInputAction.done, onSubmitted: (_) => enter(), decoration: InputDecoration(hintText: tr('Or type the number'), isDense: true))), const SizedBox(width: 10),
        OutlinedButton(onPressed: enter, child: const Text('Use')),
      ]))),
    ]),
  );
}

Future<String?> scanOne(BuildContext context) => Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const ScanScreen()));

/// A barcode that can be typed or read with the camera.
class BarcodeBox extends StatelessWidget {
  const BarcodeBox(this.c, {super.key, this.gap = 16});
  final TextEditingController c;
  final double gap;
  @override
  Widget build(BuildContext context) => Padding(padding: EdgeInsets.only(bottom: gap), child: TextFormField(
    controller: c, style: const TextStyle(fontSize: 17), inputFormatters: [LengthLimitingTextInputFormatter(48)], keyboardType: TextInputType.visiblePassword,
    decoration: InputDecoration(labelText: tr('Barcode'), suffixIcon: IconButton(tooltip: tr('Scan the barcode'), icon: const Icon(Icons.qr_code_scanner), onPressed: () async { final s = await scanOne(context); if (s != null) c.text = s; })),
  ));
}
