import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart' show DateFormat;
import 'package:material_ui/material_ui.dart' as m;
import 'package:material_ui/material_ui.dart' hide Text;

/// The languages of the app, each named the way its readers write it. Same list as the website (lib/lang/langs.ts).
const langs = {'en': 'English', 'hi': 'हिन्दी', 'mr': 'मराठी', 'gu': 'ગુજરાતી', 'bn': 'বাংলা', 'ta': 'தமிழ்', 'te': 'తెలుగు', 'kn': 'ಕನ್ನಡ', 'ml': 'മലയാളം', 'pa': 'ਪੰਜਾਬੀ', 'or': 'ଓଡ଼ିଆ'};
const _key = 'lang';

/// The language that is showing. Everything on screen listens to it.
final lang = ValueNotifier<String>('en');

/// Dates are written with the digits 0 to 9 in every language, like the amounts beside them.
DateFormat dates(String pattern) => DateFormat(pattern, lang.value);

/// Opens the language chosen on this phone. Without one, or if it cannot be read, the app is in English.
Future<void> startWords(FlutterSecureStorage store) async {
  await initializeDateFormatting();
  for (final l in langs.keys) { DateFormat.useNativeDigitsByDefaultFor(l, false); }
  try {
    final l = await store.read(key: _key);
    if (l != null && l != 'en' && langs.containsKey(l)) await _open(l);
  } catch (_) {}
}

Future<void> speak(FlutterSecureStorage store, String to) async {
  await _open(to);
  await keepLang(store);
}

/// Logging out clears the phone's storage, but the person at the login page still reads the same language.
Future<void> keepLang(FlutterSecureStorage store) => lang.value == 'en' ? store.delete(key: _key) : store.write(key: _key, value: lang.value);

Future<void> _open(String l) async {
  learn(l == 'en' ? const {} : (jsonDecode(await rootBundle.loadString('assets/lang/$l.json')) as Map<String, dynamic>).cast<String, String>());
  lang.value = l;
}

Map<String, String> _words = const {};
List<(RegExp, String)> _patterns = const [];
final _found = <String, String>{};

/// The rules are the same as on the website (lib/lang/index.ts): the English text is the key, "Add {0} items" also finds
/// "Add 12 items", and "{0} items" is only for a number, so that it does not take "Scan items".
void learn(Map<String, String> words) {
  _words = words;
  _found.clear();
  final long = [for (final e in words.entries) if (e.key.contains('{0}')) e]..sort((a, b) => b.key.length.compareTo(a.key.length));
  _patterns = [for (final e in long) (RegExp('^${[for (final (i, part) in e.key.split(RegExp(r'\{\d\}')).indexed) '${i == 0 ? '' : RegExp('^ [a-z]').hasMatch(part) ? r'([\d₹−-].*)' : '(?![a-z])(.+)'}${RegExp.escape(part)}'].join()}\$', dotAll: true), e.value)];
}

String? _one(String core) {
  final known = _words[core.replaceAll(RegExp(r'\s+'), ' ')];
  if (known != null) return known;
  for (final (test, to) in _patterns) {
    final hit = test.firstMatch(core);
    if (hit != null) return to.replaceAllMapped(RegExp(r'\{(\d)\}'), (n) => hit[int.parse(n[1]!) + 1]!);
  }
  return null;
}

/// One text in the reader's language, or the same text when it is English or not known.
String tr(String text) {
  if (_words.isEmpty || !text.contains(RegExp('[A-Za-z]'))) return text;
  return _found[text] ??= () {
    if (_found.length > 3000) _found.clear();
    final core = text.trim();
    // A line under a name is often several short facts: "4 Jan 2026, cash, receipt".
    final parts = core.split(', ');
    final said = _one(core) ?? (parts.length > 1 && parts.every((p) => p.split(' ').length < 5) ? [for (final p in parts) _one(p) ?? p].join(', ') : core);
    return text.replaceFirst(core, said);
  }();
}

/// Makes every [Text] below it change with the language, also the ones that never rebuild by themselves.
class Speaking extends InheritedNotifier<ValueNotifier<String>> {
  Speaking({super.key, required super.child}) : super(notifier: lang);
  static void of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<Speaking>();
}

/// Words of the app, shown in the reader's language. For a name or note that someone typed there is [Typed].
class Text extends StatelessWidget {
  const Text(this.data, {super.key, this.style, this.textAlign, this.maxLines, this.overflow});
  final String data;
  final TextStyle? style;
  final TextAlign? textAlign;
  final int? maxLines;
  final TextOverflow? overflow;
  @override
  Widget build(BuildContext context) {
    Speaking.of(context);
    return m.Text(tr(data), style: style, textAlign: textAlign, maxLines: maxLines, overflow: overflow);
  }
}

/// What a person typed: names, notes and numbers. It is never translated, even when it is also a word of the app.
typedef Typed = m.Text;

/// Chooses the language of the app.
class LangPick extends StatelessWidget {
  const LangPick(this.store, {super.key, this.color});
  final FlutterSecureStorage store;
  final Color? color;
  @override
  Widget build(BuildContext context) => ValueListenableBuilder(valueListenable: lang, builder: (context, now, _) => PopupMenuButton<String>(
    tooltip: tr('Language'), initialValue: now, onSelected: (l) => speak(store, l),
    itemBuilder: (_) => [for (final e in langs.entries) PopupMenuItem(value: e.key, child: Typed(e.value, style: const TextStyle(fontSize: 17)))],
    child: Padding(padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 4), child: Row(mainAxisSize: MainAxisSize.min, children: [
      Icon(Icons.translate, size: 20, color: color), const SizedBox(width: 8), Typed(langs[now]!, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: color)), Icon(Icons.expand_more, color: color),
    ])),
  ));
}
