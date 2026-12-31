import 'dart:convert';

import 'format.dart';

/// One person from a file. [problem] says why they cannot be added.
typedef Contact = ({String name, String? mobile, int opening, String? problem});

bool _mobile(String s) => RegExp(r'^(91|0)?[6-9]\d{9}$').hasMatch(s.replaceAll(RegExp(r'\D'), ''));

/// A list made in Excel or another khata app: name, mobile number, balance. A minus sign means the shop owes them.
List<Contact> readCsv(String text) {
  final rows = _cells(text);
  if (rows.isNotEmpty && rows.first.first.toLowerCase().contains('name')) rows.removeAt(0);
  return [for (final r in rows) () {
    final name = r[0], mobile = r.length > 1 && r[1].isNotEmpty ? r[1] : null, bal = r.length > 2 ? r[2] : '';
    final p = bal.isEmpty ? 0 : toPaise(bal.replaceFirst('-', ''));
    return (name: name, mobile: mobile, opening: bal.startsWith('-') ? -(p ?? 0) : p ?? 0, problem: name.isEmpty ? 'No name' : mobile != null && !_mobile(mobile) ? 'Wrong mobile number' : p == null ? 'Wrong balance' : null);
  }()];
}

List<List<String>> _cells(String text) {
  final rows = <List<String>>[[]], cell = StringBuffer();
  var quoted = false;
  void push() { rows.last.add(cell.toString().trim()); cell.clear(); }
  for (var i = 0; i < text.length; i++) {
    final ch = text[i];
    if (quoted) {
      if (ch == '"' && i + 1 < text.length && text[i + 1] == '"') { cell.write('"'); i++; } else if (ch == '"') { quoted = false; } else { cell.write(ch); }
    } else if (ch == '"') { quoted = true; } else if (ch == ',') { push(); } else if (ch == '\n') { push(); rows.add([]); } else if (ch != '\r' && ch != '\uFEFF') { cell.write(ch); }
  }
  push();
  return [for (final r in rows) if (r.any((c) => c.isNotEmpty)) r];
}

/// The file a phone makes when its contacts are exported. Only people with an Indian mobile number can be sent reminders, so the others are left out.
List<Contact> readVcf(String text) {
  final out = <Contact>[], seen = <String>{};
  // A long line goes on in the next one, which then starts with a space. In the older form it ends with "=".
  final lines = const LineSplitter().convert(text.replaceAll(RegExp(r'\r?\n[ \t]'), '').replaceAll(RegExp(r'=\r?\n(?==)'), ''));
  String? name, mobile;
  for (final l in lines) {
    final at = l.indexOf(':');
    if (at < 0) continue;
    final key = l.substring(0, at).toUpperCase(), field = key.split(';').first.split('.').last;
    var v = l.substring(at + 1).trim();
    if (key.contains('QUOTED-PRINTABLE')) { try { v = utf8.decode(_plain(v)); } on FormatException { continue; } }
    v = v.replaceAllMapped(RegExp(r'\\(.)'), (m) => m[1] == 'n' || m[1] == 'N' ? ' ' : m[1]!);
    switch (field) {
      case 'BEGIN': name = mobile = null;
      case 'FN': if (v.isNotEmpty) name = v;
      case 'N': name ??= v.split(';').take(2).toList().reversed.where((x) => x.trim().isNotEmpty).join(' ');
      case 'TEL': if (_mobile(v)) mobile ??= v.replaceAll(RegExp(r'[^\d+]'), '');
      case 'END': if (name != null && name.isNotEmpty && mobile != null && seen.add(mobile.substring(mobile.length - 10))) out.add((name: name.length > 120 ? name.substring(0, 120) : name, mobile: mobile, opening: 0, problem: null));
    }
  }
  return out;
}

List<int> _plain(String s) {
  final out = <int>[];
  for (var i = 0; i < s.length; i++) {
    if (s[i] == '=' && i + 2 < s.length && int.tryParse(s.substring(i + 1, i + 3), radix: 16) != null) { out.add(int.parse(s.substring(i + 1, i + 3), radix: 16)); i += 2; } else { out.addAll(utf8.encode(s[i])); }
  }
  return out;
}
