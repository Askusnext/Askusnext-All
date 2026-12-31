import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../models.dart';
import '../ui.dart';

/// Offers to tell the customer what was just written, in a strip that waits at the top of the page. The message opens in the
/// shop's own WhatsApp: nothing is ever sent from here. [always] is for a button; without it the shop's own choice decides.
Future<void> tell(BuildContext context, Shop shop, String what, String id, {bool always = false}) async {
  if (!always && shop.j['tellCustomers'] != true) return;
  final bar = ScaffoldMessenger.of(context), api = ProviderScope.containerOf(context, listen: false).read(apiProvider);
  final Json m;
  try {
    m = await api.call<Json>('GET', '${shop.base}/$what/$id/message');
  } on ApiError catch (e) {
    // The entry is saved either way, so when only this fails there is nothing to report unless it was asked for.
    if (always && bar.mounted) bar.showSnackBar(SnackBar(content: Text(e.message)));
    return;
  }
  if (!bar.mounted) return;
  late final Timer end;
  void close() { end.cancel(); if (bar.mounted) bar.hideCurrentMaterialBanner(); }
  Future<void> open(String link) async {
    if (!await launchUrl(Uri.parse(link), mode: LaunchMode.externalApplication) && bar.mounted) bar.showSnackBar(const SnackBar(content: Text('WhatsApp could not be opened')));
    close();
  }
  bar..clearMaterialBanners()..showMaterialBanner(MaterialBanner(
    backgroundColor: petrolSoft, padding: const EdgeInsets.fromLTRB(16, 14, 16, 0), forceActionsBelow: true, overflowAlignment: OverflowBarAlignment.start,
    content: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(m['name'] == '' ? 'Tell the customer?' : 'Tell ${m['name']}?', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
      Typed(m['message'] as String, maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(color: muted, fontSize: 15)),
    ]),
    actions: [
      TextButton(onPressed: () => open(m['whatsapp'] as String), child: const Typed('WhatsApp')),
      if (m['sms'] != null) TextButton(onPressed: () => open(m['sms'] as String), child: const Typed('SMS')),
      TextButton(onPressed: () { Clipboard.setData(ClipboardData(text: m['message'] as String)); close(); bar.showSnackBar(const SnackBar(content: Text('Message copied'))); }, child: const Text('Copy')),
      IconButton(tooltip: tr('Close'), onPressed: close, icon: const Icon(Icons.close, color: muted)),
    ],
  ));
  end = Timer(const Duration(seconds: 20), close);
}
