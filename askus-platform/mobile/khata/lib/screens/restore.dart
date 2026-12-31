import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'shell.dart';

/// Loads a backup file. It always becomes another shop, so nothing that is there now can be written over.
class LoadBackup extends ConsumerStatefulWidget {
  const LoadBackup({super.key});
  @override
  ConsumerState<LoadBackup> createState() => _LoadBackupState();
}

class _LoadBackupState extends ConsumerState<LoadBackup> {
  ({String name, Uint8List bytes})? file;
  Json? made;
  Future<void> pick() async {
    try {
      final f = await ref.read(fileProvider)(const ['khata']);
      if (f != null && mounted) setState(() => file = f);
    } catch (_) {
      if (mounted) say(context, 'The file could not be opened', problem: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final m = made;
    String n(String k, String one, String many) => '${m![k]} ${m[k] == 1 ? one : many}';
    if (m != null) {
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('${m['name']} is ready, as it was on ${niceDay(m['made'] as String)}: ${n('parties', 'customer or supplier', 'customers and suppliers')}, ${n('items', 'item', 'items')}, ${n('bills', 'bill', 'bills')} and ${n('entries', 'khata entry', 'khata entries')}.', style: const TextStyle(fontSize: 17)), const SizedBox(height: 10),
        const Hint('Photos, your team and your online shop’s address do not come back. Automatic reminders and monthly costs that add themselves are off until you turn them on.'),
        FilledButton(onPressed: () async {
          final nav = Navigator.of(context);
          await chooseShop(ref, Shop({'id': m['id'], 'name': m['name'], 'role': 'OWNER'}));
          nav.popUntil((r) => r.isFirst);
        }, child: const Text('Open this shop')),
      ]);
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const Hint('Loading a backup makes a new shop beside the ones you have. Nothing is written over. Only the login that made the file can load it.'),
      OutlinedButton(onPressed: pick, child: Text(file?.name ?? 'Choose the .khata file', overflow: TextOverflow.ellipsis)), const SizedBox(height: 12),
      SaveButton<Json>('Load backup', close: false, enabled: file != null, busyLabel: 'Loading. A large shop takes a minute.', then: (r) { if (mounted) setState(() => made = r); }, onSave: (a) => a.call('POST', '/businesses/restore', FormData.fromMap({'file': MultipartFile.fromBytes(file!.bytes, filename: file!.name)}))),
    ]);
  }
}
