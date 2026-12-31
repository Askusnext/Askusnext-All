import 'dart:convert';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:webview_flutter/webview_flutter.dart';

import '../api.dart';
import '../models.dart';
import '../ui.dart';

typedef Paper = ({Uint8List bytes, String type});
/// The words with their places, and a smaller copy of the picture to keep with the bill. A PDF is kept as it is.
typedef Words = ({List<dynamic> cells, Uint8List? small});

/// Reads the words on a photo or PDF. It stays on the page the whole time, so the reader loads while the person is choosing. The tests put their own in its place.
final readerProvider = Provider<Widget Function({required Paper? paper, required ValueChanged<Words> done, required ValueChanged<String> failed})>((_) => ({required paper, required done, required failed}) => _WebReader(paper, done, failed));

/// Khata's website is a part of a larger one, so `site` can end in a folder such as /khata, which has to stay.
Uri readerPage(String site) => Uri.parse('$site/reader');
bool isReader(Uri page, Uri u) => u.origin == page.origin && (u.path == page.path || u.path == '${page.path}/');

/// The website has a reader that works on the person's own phone and costs nothing. The app opens that same page inside itself.
class _WebReader extends ConsumerStatefulWidget {
  const _WebReader(this.paper, this.done, this.failed);
  final Paper? paper;
  final ValueChanged<Words> done;
  final ValueChanged<String> failed;
  @override
  ConsumerState<_WebReader> createState() => _WebReaderState();
}

class _WebReaderState extends ConsumerState<_WebReader> {
  WebViewController? web;
  String? problem;
  bool ready = false;
  Paper? sent;
  @override
  void initState() { super.initState(); open(); }
  @override
  void didUpdateWidget(_WebReader old) { super.didUpdateWidget(old); send(); }

  Future<void> open() async {
    try {
      final page = readerPage((await ref.read(apiProvider).call<Json>('GET', '/auth/options'))['webUrl'] as String);
      final c = WebViewController();
      await c.setJavaScriptMode(JavaScriptMode.unrestricted);
      await c.addJavaScriptChannel('Khata', onMessageReceived: (m) => heard(jsonDecode(m.message) as Json));
      await c.setNavigationDelegate(NavigationDelegate(
        // Only our own page may ever open here, because it is handed the shop's papers.
        onNavigationRequest: (r) => isReader(page, Uri.parse(r.url)) ? NavigationDecision.navigate : NavigationDecision.prevent,
        onWebResourceError: (e) { if (e.isForMainFrame ?? true) stop('The reader could not be loaded. Check your internet and try again.'); },
        onHttpError: (e) { if (e.request != null && isReader(page, e.request!.uri)) stop('The reader could not be loaded. Try again later.'); },
      ));
      await c.loadRequest(page);
      if (mounted) setState(() => web = c);
    } on ApiError catch (e) { stop(e.message); }
    // On a phone the person can still type the bill, so whatever went wrong with the web view is said in one way.
    catch (_) { stop('The reader does not work on this phone. Update the app “Android System WebView” or Chrome, then try again.'); }
  }

  void stop(String why) { problem = why; if (mounted && widget.paper != null) widget.failed(why); }
  void heard(Json m) {
    if (!mounted) return;
    if (m['ready'] == true) { ready = true; send(); }
    if (m['error'] != null) widget.failed(m['error'] as String);
    if (m['cells'] != null) widget.done((cells: m['cells'] as List, small: m['small'] == null ? null : base64Decode(m['small'] as String)));
  }

  /// Hands the picture over in parts, because one very long line can be refused.
  Future<void> send() async {
    final p = widget.paper;
    if (p == null) { sent = null; return; }
    if (problem != null) { final why = problem!; WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) widget.failed(why); }); return; }
    if (!ready || identical(p, sent)) return;
    sent = p;
    const step = 300000; // a multiple of 3, so that each part is whole base64
    for (var i = 0; i < p.bytes.length; i += step) { await web!.runJavaScript("khata.add('${base64Encode(Uint8List.sublistView(p.bytes, i, min(i + step, p.bytes.length)))}')"); }
    await web!.runJavaScript("khata.read('${p.type}')");
  }

  // The page has to be on screen: phones slow down or stop a page that nobody can see.
  @override
  Widget build(BuildContext context) => SizedBox(height: widget.paper == null ? 1 : 64, child: web == null ? null : ExcludeSemantics(child: IgnorePointer(child: WebViewWidget(controller: web!))));
}

/// Takes a photo of a supplier's bill or opens its PDF, and answers what was read. Nothing is saved here.
class ReadScreen extends ConsumerStatefulWidget {
  const ReadScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<ReadScreen> createState() => _ReadScreenState();
}

class _ReadScreenState extends ConsumerState<ReadScreen> {
  Paper? paper;
  String? problem;
  void begin(Uint8List bytes, String type) => setState(() { problem = null; paper = (bytes: bytes, type: type); });
  void fail(String why) { if (mounted) setState(() { paper = null; problem = why; }); }

  Future<void> photo(ImageSource from) async {
    try {
      final b = await ref.read(photoProvider)(from, 2200, 88);
      if (b != null) begin(b, 'image/jpeg');
    } catch (_) { fail('The photo could not be opened. Check the app permission for photos.'); }
  }

  Future<void> pdf() async {
    final f = await ref.read(fileProvider)(const ['pdf']);
    if (f == null) return;
    if (f.bytes.length > 3 * 1024 * 1024) return fail('This PDF is larger than 3 MB. Take a photo of the bill instead.');
    begin(f.bytes, 'application/pdf');
  }

  Future<void> sort(Words w) async {
    final p = paper;
    if (p == null) return;
    try {
      final read = await ref.read(apiProvider).call<Json>('POST', '${widget.shop.base}/bills/read', {'cells': w.cells});
      if (mounted) Navigator.pop(context, (read: read, bytes: w.small ?? p.bytes, type: p.type));
    } on ApiError catch (e) { fail(e.message); }
  }

  @override
  Widget build(BuildContext context) {
    final p = paper;
    return Scaffold(
      appBar: AppBar(title: const Text('Read a supplier’s bill')),
      body: ListView(padding: const EdgeInsets.all(20), children: [
        if (p == null) ...[
          if (problem != null) Semantics(liveRegion: true, child: Notice(problem!, warn: true)),
          const Text('Lay the bill flat in good light and fill the whole picture with it. Printed bills are read best.', style: TextStyle(fontSize: 17)),
          const SizedBox(height: 18),
          FilledButton.icon(onPressed: () => photo(ImageSource.camera), icon: const Icon(Icons.photo_camera_outlined), label: const Text('Take a photo')), const SizedBox(height: 10),
          OutlinedButton.icon(onPressed: () => photo(ImageSource.gallery), icon: const Icon(Icons.photo_library_outlined), label: const Text('Choose a photo')), const SizedBox(height: 10),
          OutlinedButton.icon(onPressed: pdf, icon: const Icon(Icons.picture_as_pdf_outlined), label: const Text('Choose a PDF')), const SizedBox(height: 18),
          const Hint('The picture is read on this phone. You check everything before it is saved.', gap: 0),
        ] else ...[
          if (p.type.startsWith('image/')) ClipRRect(borderRadius: BorderRadius.circular(10), child: Image.memory(p.bytes, height: 260, fit: BoxFit.contain)),
          const SizedBox(height: 20), const LinearProgressIndicator(), const SizedBox(height: 16),
          const Text('Reading the bill…', textAlign: TextAlign.center, style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600)),
          const Hint('The first time takes longer, because the reader is downloaded once, about 20 MB. After that it takes a few seconds, or up to half a minute on an older phone.'),
          TextButton(onPressed: () => setState(() => paper = null), child: const Text('Stop')),
        ],
        // The same widget in both states, so the reader that is loading is not thrown away.
        KeyedSubtree(key: const ValueKey('reader'), child: ref.watch(readerProvider)(paper: p, done: sort, failed: fail)),
      ]),
    );
  }
}
typedef ReadPaper = ({Json read, Uint8List bytes, String type});
