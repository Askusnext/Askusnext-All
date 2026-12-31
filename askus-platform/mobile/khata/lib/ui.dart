import 'dart:async';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import 'api.dart';
import 'format.dart';
import 'models.dart';
import 'words.dart';

export 'words.dart' show Text, Typed, tr;

/// The same colours as the website (web/app/globals.css). Petrol is for actions, marigold for what needs attention,
/// and red and green only ever mean money that went out or came in.
const body = Color(0xFF1B2433), muted = Color(0xFF5F6672), paper = Color(0xFFF4F2ED), paperDeep = Color(0xFFEAE6DC), line = Color(0xFFE3DFD5);
const petrol = Color(0xFF0D5560), petrolDeep = Color(0xFF083F48), petrolSoft = Color(0xFFE4EFF0), marigold = Color(0xFFE5A00D), marigoldSoft = Color(0xFFFCF2DA);
const gaveColor = Color(0xFFB3261E), gotColor = Color(0xFF0B7D5E), gotSoft = Color(0xFFE4F2ED);
const fontFallback = ['AnekDevanagari', 'AnekTamil', 'AnekGujarati', 'AnekBangla', 'AnekTelugu', 'AnekKannada', 'AnekMalayalam', 'AnekGurmukhi', 'AnekOdia'];

ThemeData appTheme() {
  final scheme = ColorScheme.fromSeed(seedColor: petrol).copyWith(primary: petrol, onPrimary: Colors.white, surface: Colors.white, onSurface: body, onSurfaceVariant: muted, error: gaveColor, outline: line, outlineVariant: line, surfaceContainerLow: Colors.white, surfaceContainer: Colors.white, surfaceContainerHigh: Colors.white, surfaceContainerHighest: paper, secondaryContainer: petrolSoft, onSecondaryContainer: petrol);
  final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(10));
  const label = TextStyle(fontFamily: 'AnekLatin', fontFamilyFallback: fontFallback, fontSize: 17, fontWeight: FontWeight.w600);
  OutlineInputBorder edge(Color c, [double w = 1]) => OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide(color: c, width: w));
  return ThemeData(
    colorScheme: scheme,
    fontFamily: 'AnekLatin',
    fontFamilyFallback: fontFallback,
    scaffoldBackgroundColor: Colors.white,
    dividerTheme: const DividerThemeData(color: line, space: 1, thickness: 1),
    appBarTheme: AppBarTheme(backgroundColor: paper, foregroundColor: body, titleTextStyle: label.copyWith(fontSize: 20, color: body), scrolledUnderElevation: 0),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Colors.white, indicatorColor: petrolSoft, elevation: 0, height: 68,
      iconTheme: WidgetStateProperty.resolveWith((s) => IconThemeData(color: s.contains(WidgetState.selected) ? petrol : muted)),
      labelTextStyle: WidgetStateProperty.resolveWith((s) => label.copyWith(fontSize: tr('Items').length > 8 ? 11 : 13, color: s.contains(WidgetState.selected) ? petrol : muted)), // the longest of the five
    ),
    floatingActionButtonTheme: FloatingActionButtonThemeData(backgroundColor: petrol, foregroundColor: Colors.white, elevation: 2, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size(64, 50), shape: shape, textStyle: label)),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 46), shape: shape, foregroundColor: body, side: const BorderSide(color: line), textStyle: label.copyWith(fontSize: 16))),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: petrol, textStyle: label.copyWith(fontSize: 16))),
    inputDecorationTheme: InputDecorationTheme(border: edge(line), enabledBorder: edge(line), focusedBorder: edge(petrol, 2), contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14)),
    segmentedButtonTheme: SegmentedButtonThemeData(style: SegmentedButton.styleFrom(backgroundColor: paper, foregroundColor: muted, selectedBackgroundColor: petrolSoft, selectedForegroundColor: petrol, shape: shape, side: const BorderSide(color: line), textStyle: label.copyWith(fontSize: 15), padding: const EdgeInsets.symmetric(horizontal: 6))),
    dialogTheme: DialogThemeData(backgroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18))),
    snackBarTheme: SnackBarThemeData(behavior: SnackBarBehavior.floating, backgroundColor: body, shape: shape),
    listTileTheme: ListTileThemeData(titleTextStyle: label.copyWith(color: body), subtitleTextStyle: const TextStyle(fontFamily: 'AnekLatin', fontFamilyFallback: fontFallback, fontSize: 14, color: muted)),
  );
}

/// Positive: they owe the shop. Negative: the shop owes them.
Color balanceColor(int p) => p > 0 ? gaveColor : p < 0 ? gotColor : muted;
String balanceWord(int p) => p > 0 ? "You'll get" : p < 0 ? "You'll give" : 'Settled';

class Money extends StatelessWidget {
  const Money(this.paise, {super.key, this.size = 18, this.color, this.weight = FontWeight.w600, this.strike = false});
  final int paise;
  final double size;
  final Color? color;
  final FontWeight weight;
  final bool strike;
  @override
  Widget build(BuildContext context) => FittedBox(fit: BoxFit.scaleDown, child: Text(rupees(paise), maxLines: 1, style: TextStyle(fontSize: size, height: 1.2, letterSpacing: size > 24 ? -0.6 : null, color: color ?? body, fontWeight: weight, decoration: strike ? TextDecoration.lineThrough : null, fontFeatures: const [FontFeature.tabularFigures()])));
}

class Empty extends StatelessWidget {
  const Empty(this.title, {super.key, this.text, this.action});
  final String title;
  final String? text;
  final Widget? action;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 48),
    child: Column(mainAxisSize: MainAxisSize.min, children: [
      Text(title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w600)),
      if (text != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(text!, textAlign: TextAlign.center, style: const TextStyle(color: muted, fontSize: 16))),
      if (action != null) Padding(padding: const EdgeInsets.only(top: 18), child: action),
    ]),
  );
}

/// Shows one address: loading, failure with a retry, or its data. Pull down to refresh when [scroll] is true.
/// With [keep], a new address (another search word) replaces the old rows only once it has arrived.
class Load extends ConsumerStatefulWidget {
  const Load(this.path, {super.key, required this.builder, this.scroll = true, this.keep = false, this.page});
  final String path;
  /// For a screen whose own title bar comes with its data: the title to show, with a way back, until then.
  final String? page;
  final Widget Function(BuildContext, Object?) builder;
  final bool scroll, keep;
  @override
  ConsumerState<Load> createState() => _LoadState();
}

class _LoadState extends ConsumerState<Load> {
  Object? last;
  String? had;
  @override
  Widget build(BuildContext context) {
    Speaking.of(context); // dates and joined words inside are made again when the language changes
    final path = widget.path;
    final v = ref.watch(getProvider(path));
    // Without internet the loaded page stays, so nothing being read or typed is lost. A refusal replaces it.
    final offline = v.error is ApiError && ((v.error! as ApiError).status == 0 || (v.error! as ApiError).status >= 500);
    ref.listen(getProvider(path), (_, now) { if (now.hasError && !now.isLoading && now.hasValue && ModalRoute.isCurrentOf(context) == true) say(context, '${now.error}'); });
    // Old data stays on screen while it is being refreshed.
    final fresh = v.hasValue && (!v.hasError || v.isLoading || offline);
    // Only rows of the same list may stand in for the ones on their way: another list has another shape.
    final list = path.split('?').first;
    if (fresh) { last = v.value; had = list; }
    if (fresh || (widget.keep && had == list && v.isLoading)) {
      final child = widget.builder(context, fresh ? v.value : last);
      // The lines of a list are painted on the nearest Material, so it has to end where the list does.
      return widget.scroll ? RefreshIndicator(onRefresh: () => ref.refresh(getProvider(path).future).then((_) {}, onError: (_) {}), child: Material(type: MaterialType.transparency, clipBehavior: Clip.hardEdge, child: child)) : child;
    }
    final wait = v.hasError ? Center(child: Empty('This could not be loaded', text: '${v.error}', action: OutlinedButton(onPressed: () => ref.invalidate(getProvider(path)), child: const Text('Try again')))) : const _Waiting();
    return widget.page == null ? wait : Scaffold(appBar: AppBar(title: Text(widget.page!)), body: wait);
  }
}

/// Bars where the rows will be, so nothing jumps when they arrive.
class _Waiting extends StatelessWidget {
  const _Waiting();
  @override
  Widget build(BuildContext context) {
    Widget bar(double w) => Container(width: w, height: 14, decoration: BoxDecoration(color: paperDeep, borderRadius: BorderRadius.circular(4)));
    return Semantics(label: tr('Loading'), child: Padding(padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8), child: Column(mainAxisSize: MainAxisSize.min, children: [
      for (final w in const [170.0, 120.0, 200.0, 140.0]) Container(padding: const EdgeInsets.symmetric(vertical: 20), decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: line))), child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [bar(w), bar(64)])),
    ])));
  }
}

/// A short message at the bottom. A [problem] met inside a sheet gets its own box, because the sheet would cover the message.
void say(BuildContext context, String msg, {bool problem = false}) {
  if (problem && ModalRoute.of(context) is PopupRoute) {
    showDialog<void>(context: context, builder: (c) => AlertDialog(content: Text(msg, style: const TextStyle(fontSize: 17)), actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('OK'))]));
    return;
  }
  ScaffoldMessenger.of(context)
  ..hideCurrentSnackBar()
  ..showSnackBar(SnackBar(content: Text(msg, style: const TextStyle(fontFamily: 'AnekLatin', fontFamilyFallback: fontFallback, fontSize: 16))));
}

Future<T?> sheet<T>(BuildContext context, String title, Widget child) => showModalBottomSheet<T>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  backgroundColor: Colors.white,
  shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
  builder: (c) => Padding(
    padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(c).bottom),
    child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 10, 8, 6),
        child: Row(children: [
          Expanded(child: Text(title, style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w600))),
          IconButton(tooltip: tr('Close'), onPressed: () => Navigator.pop(c), icon: const Icon(Icons.close)),
        ]),
      ),
      Flexible(child: SingleChildScrollView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 24), child: child)),
    ]),
  ),
);

Future<bool> confirm(BuildContext context, String title, String text, String action) async =>
    await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(title),
        content: Text(text, style: const TextStyle(fontSize: 16)),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Keep it')),
          FilledButton(style: FilledButton.styleFrom(backgroundColor: gaveColor), onPressed: () => Navigator.pop(c, true), child: Text(action)),
        ],
      ),
    ) ??
    false;

/// Runs a save outside a form: refreshes everything on success and says what went wrong on failure.
Future<bool> act(BuildContext context, WidgetRef ref, Future<void> Function(Api) run, {String? done}) async {
  final box = ProviderScope.containerOf(context, listen: false);
  try {
    await run(box.read(apiProvider));
    box.invalidate(getProvider);
    if (done != null && context.mounted) say(context, done);
    return true;
  } on ApiError catch (e) {
    if (context.mounted) say(context, e.message, problem: true);
    return false;
  }
}

/// Deletes or stops something after asking.
Future<void> ask(BuildContext context, WidgetRef ref, {required String title, required String text, required String action, required Future<void> Function(Api) run, String? done, bool leave = false}) async {
  final nav = Navigator.of(context);
  if (await confirm(context, title, text, action) && context.mounted && await act(context, ref, run, done: done) && leave && nav.mounted) nav.pop();
}

/// Saves once per tap, shows the server's message above the button if it fails, and closes the sheet when it works.
class SaveButton<T> extends ConsumerStatefulWidget {
  const SaveButton(this.label, {super.key, required this.onSave, this.enabled = true, this.color, this.close = true, this.then, this.refused, this.busyLabel = 'Saving…'});
  final String label;
  final Future<T> Function(Api) onSave;
  final bool enabled, close;
  final Color? color;
  final void Function(T)? then;
  /// Answers true when the page deals with the refusal itself.
  final bool Function(ApiError)? refused;
  final String busyLabel;
  @override
  ConsumerState<SaveButton<T>> createState() => _SaveButtonState<T>();
}

class _SaveButtonState<T> extends ConsumerState<SaveButton<T>> {
  bool busy = false;
  String? error;
  Future<void> run() async {
    if (busy) return;
    final form = Form.maybeOf(context);
    if (form != null && !form.validate()) return;
    setState(() { busy = true; error = null; });
    final box = ProviderScope.containerOf(context, listen: false);
    final nav = Navigator.of(context);
    try {
      final r = await widget.onSave(ref.read(apiProvider));
      box.invalidate(getProvider);
      if (widget.close && mounted) nav.pop(r);
      widget.then?.call(r);
    } on ApiError catch (e) {
      if (mounted && !(widget.refused?.call(e) ?? false)) setState(() => error = e.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    if (error != null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Semantics(liveRegion: true, child: Text(error!, style: const TextStyle(color: gaveColor, fontSize: 16)))),
    FilledButton(style: FilledButton.styleFrom(backgroundColor: widget.color), onPressed: widget.enabled && !busy ? run : null, child: Text(busy ? widget.busyLabel : widget.label)),
  ]);
}

class TextBox extends StatelessWidget {
  const TextBox(this.label, this.c, {super.key, this.hint, this.help, this.required = false, this.max, this.type, this.auto = false, this.caps = TextCapitalization.sentences, this.onChanged, this.end, this.enabled = true});
  /// A button inside the box, at its end.
  final Widget? end;
  final bool enabled;
  final String label;
  final TextEditingController c;
  final String? hint, help;
  final bool required, auto;
  final int? max;
  final TextInputType? type;
  final TextCapitalization caps;
  final ValueChanged<String>? onChanged;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 16),
    child: TextFormField(
      controller: c, enabled: enabled, autofocus: auto, keyboardType: type, textCapitalization: caps, onChanged: onChanged, style: const TextStyle(fontSize: 17),
      inputFormatters: [if (max != null) LengthLimitingTextInputFormatter(max)],
      validator: (v) => required && (v ?? '').trim().isEmpty ? tr('Fill in ${label.toLowerCase()}') : null,
      decoration: InputDecoration(labelText: tr(label), hintText: hint == null ? null : tr(hint!), helperText: help == null ? null : tr(help!), helperMaxLines: 3, suffixIcon: end),
    ),
  );
}

class AmountBox extends StatelessWidget {
  const AmountBox(this.label, this.c, {super.key, this.big = false, this.required = false, this.onChanged, this.hint, this.gap = 16});
  final String label;
  final TextEditingController c;
  final bool big, required;
  final ValueChanged<String>? onChanged;
  final String? hint;
  final double gap;
  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: gap),
    child: TextFormField(
      controller: c, autofocus: big, onChanged: onChanged,
      keyboardType: big ? TextInputType.phone : const TextInputType.numberWithOptions(decimal: true),
      style: TextStyle(fontSize: big ? 30 : 17, fontWeight: big ? FontWeight.w800 : null),
      validator: (v) => (v ?? '').trim().isEmpty ? (required ? tr('Enter an amount') : null) : toPaise(v!) == null || (required && toPaise(v) == 0) ? tr('Enter an amount like 250') : null,
      decoration: InputDecoration(labelText: tr(label), hintText: hint == null ? null : tr(hint!), prefixText: '₹ ', helperText: big ? tr('You can add up here, like 120+45') : null),
    ),
  );
}

class QtyBox extends StatelessWidget {
  const QtyBox(this.label, this.c, {super.key, this.required = false, this.auto = false, this.onChanged, this.gap = 16});
  final double gap;
  final String label;
  final TextEditingController c;
  final bool required, auto;
  final ValueChanged<String>? onChanged;
  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: gap),
    child: TextFormField(
      controller: c, autofocus: auto, onChanged: onChanged, style: const TextStyle(fontSize: 17), keyboardType: const TextInputType.numberWithOptions(decimal: true),
      validator: (v) => (v ?? '').trim().isEmpty ? (required ? tr('Enter a number') : null) : toMilli(v!) == null || (required && toMilli(v) == 0) ? tr('Enter a number') : null,
      decoration: InputDecoration(labelText: tr(label)),
    ),
  );
}

class DateBox extends StatelessWidget {
  const DateBox(this.label, this.value, this.onChanged, {super.key, this.clearable = false, this.first, this.last});
  final String label;
  final String? value, first, last;
  final ValueChanged<String?> onChanged;
  final bool clearable;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 16),
    child: InkWell(
      borderRadius: BorderRadius.circular(10),
      onTap: () async {
        final end = DateTime.parse(last ?? '2099-12-31');
        final start = DateTime.parse(first ?? '2000-01-01'), now = DateTime.parse(value ?? today());
        final d = await showDatePicker(context: context, initialDate: now.isAfter(end) ? end : now.isBefore(start) ? start : now, firstDate: start, lastDate: end);
        if (d != null) onChanged(isoDay(d));
      },
      child: InputDecorator(
        isEmpty: value == null,
        decoration: InputDecoration(labelText: tr(label), suffixIcon: clearable && value != null ? IconButton(tooltip: tr('Clear date'), icon: const Icon(Icons.close), onPressed: () => onChanged(null)) : const Icon(Icons.calendar_today_outlined, size: 20)),
        child: value == null ? null : Text(niceDay(value), style: const TextStyle(fontSize: 17)),
      ),
    ),
  );
}

class Pick<T extends Object> extends StatelessWidget {
  const Pick(this.value, this.options, this.onChanged, {super.key, this.gap = 16});
  final double gap;
  final T value;
  final Map<T, String> options;
  final ValueChanged<T> onChanged;
  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: gap),
    child: SizedBox(width: double.infinity, child: SegmentedButton<T>(
      showSelectedIcon: false, selected: {value}, onSelectionChanged: (s) => onChanged(s.first),
      segments: [for (final e in options.entries) ButtonSegment(value: e.key, label: Text(e.value, maxLines: 1, overflow: TextOverflow.ellipsis))],
    )),
  );
}

class Drop<T> extends StatelessWidget {
  const Drop(this.label, this.value, this.options, this.onChanged, {super.key});
  final String label;
  final T value;
  final Map<T, String> options;
  final ValueChanged<T?> onChanged;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 16),
    child: DropdownButtonFormField<T>(
      key: ValueKey(value), initialValue: value, isExpanded: true, onChanged: onChanged, decoration: InputDecoration(labelText: tr(label)),
      items: [for (final e in options.entries) DropdownMenuItem(value: e.key, child: Text(e.value, overflow: TextOverflow.ellipsis))],
    ),
  );
}

class Facts extends StatelessWidget {
  const Facts(this.rows, {super.key});
  final Map<String, String?> rows;
  @override
  Widget build(BuildContext context) => Column(children: [
    for (final e in rows.entries)
      if (e.value != null && e.value!.isNotEmpty)
        Container(
          decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: line))),
          padding: const EdgeInsets.symmetric(vertical: 9),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(e.key, style: const TextStyle(color: muted, fontSize: 16)), const SizedBox(width: 20), Expanded(child: Text(e.value!, textAlign: TextAlign.right, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)))]),
        ),
  ]);
}

/// Two totals on either side of the line down the middle of a khata page.
class Pair extends StatelessWidget {
  const Pair(this.a, this.b, {super.key});
  final (String, int, Color?) a, b;
  @override
  Widget build(BuildContext context) {
    Widget half((String, int, Color?) v) => Expanded(child: Padding(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4), child: Column(children: [Text(v.$1, style: const TextStyle(color: muted, fontSize: 15)), Money(v.$2, size: 26, weight: FontWeight.w800, color: v.$3)])));
    return Padding(padding: const EdgeInsets.fromLTRB(16, 14, 16, 8), child: IntrinsicHeight(child: Row(children: [half(a), const VerticalDivider(width: 2, thickness: 2, color: body), half(b)])));
  }
}

/// Totals on one strip, two to a row, divided by thin lines.
class Figures extends StatelessWidget {
  const Figures(this.rows, {super.key});
  final List<(String, int)> rows;
  @override
  Widget build(BuildContext context) {
    Widget cell((String, int) v) => Expanded(child: Padding(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(v.$1, style: const TextStyle(color: muted, fontSize: 14)), Money(v.$2, size: 22, weight: FontWeight.w800)])));
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 10, 16, 4),
      decoration: BoxDecoration(border: Border.all(color: line), borderRadius: BorderRadius.circular(12)),
      child: Column(children: [for (var i = 0; i < rows.length; i += 2) ...[if (i > 0) const Divider(), IntrinsicHeight(child: Row(children: [cell(rows[i]), if (i + 1 < rows.length) ...[const VerticalDivider(width: 1, color: line), cell(rows[i + 1])]]))]]),
    );
  }
}

/// A small label with a tinted ground, for states such as Paid or Low stock.
class Tag extends StatelessWidget {
  const Tag(this.text, {super.key, this.ground = marigoldSoft, this.color = body});
  final String text;
  final Color ground, color;
  @override
  Widget build(BuildContext context) => Container(padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2), decoration: BoxDecoration(color: ground, borderRadius: BorderRadius.circular(6)), child: Text(text, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: color)));
}

/// Keeps a short label under an amount on one line. A long word of another language gets smaller and never pushes the amount away.
class Fit extends StatelessWidget {
  const Fit(this.child, {super.key});
  final Widget child;
  @override
  Widget build(BuildContext context) => FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerRight, child: child);
}

class Heading extends StatelessWidget {
  const Heading(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(16, 22, 16, 6), child: Text(text, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w600)));
}

/// Waits for a short pause in typing, because every change asks the server.
class SearchBox extends StatefulWidget {
  const SearchBox(this.hint, this.onChanged, {super.key, this.auto = false});
  final String hint;
  final ValueChanged<String> onChanged;
  final bool auto;
  @override
  State<SearchBox> createState() => _SearchBoxState();
}

class _SearchBoxState extends State<SearchBox> {
  Timer? pause;
  @override
  void dispose() { pause?.cancel(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 8), child: TextField(
    autofocus: widget.auto, textInputAction: TextInputAction.search,
    onChanged: (v) { pause?.cancel(); pause = Timer(const Duration(milliseconds: 250), () => widget.onChanged(v.trim())); },
    decoration: InputDecoration(hintText: tr(widget.hint), prefixIcon: const Icon(Icons.search), isDense: true),
  ));
}

/// Moves through long lists fifty rows at a time.
class Pages extends StatelessWidget {
  const Pages(this.offset, this.shown, this.onChanged, {super.key});
  final int offset, shown;
  final ValueChanged<int> onChanged;
  @override
  Widget build(BuildContext context) => offset == 0 && shown < 50 ? const SizedBox() : Padding(padding: const EdgeInsets.all(16), child: Row(children: [
    if (offset > 0) OutlinedButton(onPressed: () => onChanged(offset - 50), child: const Text('Newer')), const Spacer(),
    if (shown == 50) OutlinedButton(onPressed: () => onChanged(offset + 50), child: const Text('Older')),
  ]));
}

class Tick extends StatelessWidget {
  const Tick(this.label, this.value, this.onChanged, {super.key, this.hint});
  final String label;
  final String? hint;
  final bool value;
  final ValueChanged<bool> onChanged;
  @override
  Widget build(BuildContext context) => Material(type: MaterialType.transparency, child: Padding(padding: const EdgeInsets.only(bottom: 10), child: CheckboxListTile(contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, value: value, onChanged: (v) => onChanged(v!), title: Text(label), subtitle: hint == null ? null : Text(hint!, style: const TextStyle(fontSize: 15, color: muted)))));
}

/// Two fields side by side.
class Two extends StatelessWidget {
  const Two(this.a, this.b, {super.key});
  final Widget a, b;
  @override
  Widget build(BuildContext context) => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: a), const SizedBox(width: 12), Expanded(child: b)]);
}

/// A plain sentence that explains the field or the choice above it.
class Hint extends StatelessWidget {
  const Hint(this.text, {super.key, this.gap = 16});
  final String text;
  final double gap;
  @override
  Widget build(BuildContext context) => Padding(padding: EdgeInsets.only(bottom: gap), child: Text(text, style: const TextStyle(color: muted, fontSize: 15.5)));
}

/// A tinted block for something the reader should know before going on.
class Notice extends StatelessWidget {
  const Notice(this.text, {super.key, this.warn = false});
  final String text;
  final bool warn;
  @override
  Widget build(BuildContext context) => Container(margin: const EdgeInsets.only(bottom: 14), padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10), decoration: BoxDecoration(color: warn ? marigoldSoft : paper, borderRadius: BorderRadius.circular(10)), child: Text(text, style: TextStyle(fontSize: 16, fontWeight: warn ? FontWeight.w600 : null)));
}

/// One row of sums under a bill.
class SumRow extends StatelessWidget {
  const SumRow(this.name, this.paise, {super.key, this.bold = false, this.color});
  final String name;
  final int paise;
  final bool bold;
  final Color? color;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.symmetric(vertical: 3), child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
    Text(name, style: TextStyle(fontSize: bold ? 19 : 16, fontWeight: bold ? FontWeight.w600 : null, color: color ?? (bold ? null : muted))), const SizedBox(width: 12),
    Flexible(child: Money(paise, size: bold ? 22 : 16, color: color, weight: bold ? FontWeight.w800 : FontWeight.w400)),
  ]));
}

String when(String t) => dates('d MMM, h:mm a').format(DateTime.parse(t).toLocal());

/// A photo kept by the shop. It needs the login, so it cannot be a plain image address.
class Photo extends ConsumerStatefulWidget {
  Photo(Shop shop, String id, {super.key, this.height = 240}) : path = '${shop.base}/files/$id';
  const Photo.at(this.path, {super.key, this.height = 240});
  final String path;
  final double height;
  @override
  ConsumerState<Photo> createState() => _PhotoState();
}

class _PhotoState extends ConsumerState<Photo> {
  late final data = ref.read(apiProvider).bytes(widget.path);
  @override
  Widget build(BuildContext context) => FutureBuilder<Uint8List>(future: data, builder: (_, s) => s.hasData
    ? ClipRRect(borderRadius: BorderRadius.circular(10), child: Image.memory(s.data!, height: widget.height, fit: BoxFit.contain, errorBuilder: (context, _, _) => OutlinedButton(onPressed: () => act(context, ref, (a) => a.openFile(widget.path)), child: const Text('Open the attached PDF'))))
    : SizedBox(height: widget.height, child: Center(child: Text(s.hasError ? '${s.error}' : 'Loading photo…', style: const TextStyle(color: muted)))));
}

/// Opens the camera or the phone's photos. The tests put their own in its place.
final photoProvider = Provider<Future<Uint8List?> Function(ImageSource from, double size, int quality)>((_) => (from, size, quality) async => await (await ImagePicker().pickImage(source: from, maxWidth: size, maxHeight: size, imageQuality: quality))?.readAsBytes());

/// Takes or chooses a photo. Shrunk before upload, because phone photos are 3 to 8 MB.
class PhotoBox extends ConsumerWidget {
  const PhotoBox(this.label, this.value, this.onChanged, {super.key, this.size = 1400});
  final String label;
  final Uint8List? value;
  final ValueChanged<Uint8List?> onChanged;
  final double size;
  Future<void> pick(BuildContext context, WidgetRef ref, ImageSource from) async {
    try {
      final b = await ref.read(photoProvider)(from, size, 75);
      if (b != null) onChanged(b);
    } catch (_) {
      if (context.mounted) say(context, 'The photo could not be opened. Check the app permission for photos.', problem: true);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) => Padding(padding: const EdgeInsets.only(bottom: 14), child: Row(children: [
    IconButton(tooltip: tr('Take a photo'), onPressed: () => pick(context, ref, ImageSource.camera), icon: const Icon(Icons.photo_camera_outlined)),
    IconButton(tooltip: tr('Choose a photo'), onPressed: () => pick(context, ref, ImageSource.gallery), icon: const Icon(Icons.photo_library_outlined)),
    const SizedBox(width: 8),
    if (value != null) ...[ClipRRect(borderRadius: BorderRadius.circular(6), child: Image.memory(value!, width: 44, height: 44, fit: BoxFit.cover)), TextButton(onPressed: () => onChanged(null), child: const Text('Remove'))] else Flexible(child: Text(label, style: const TextStyle(color: muted, fontSize: 16))),
  ]));
}

/// Opens the phone's own list of files. Null when the person goes back. The tests put their own in its place.
final fileProvider = Provider<Future<({String name, Uint8List bytes})?> Function(List<String> kinds)>((_) => (kinds) async {
  // Android knows files by their type and iPhones by their own names for it; a phone that has no type for .vcf still shows it as text.
  const mime = {'pdf': ['application/pdf'], 'xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], 'csv': ['text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', 'text/plain'], 'vcf': ['text/vcard', 'text/x-vcard'], 'khata': ['*/*']};
  const apple = {'pdf': 'com.adobe.pdf', 'xlsx': 'org.openxmlformats.spreadsheetml.sheet', 'csv': 'public.comma-separated-values-text', 'vcf': 'public.vcard', 'khata': 'public.data'};
  final f = await openFile(acceptedTypeGroups: [XTypeGroup(extensions: kinds, mimeTypes: [for (final k in kinds) ...mime[k]!], uniformTypeIdentifiers: [for (final k in kinds) apple[k]!])]);
  return f == null ? null : (name: f.name, bytes: await f.readAsBytes());
});

/// A full page to find one thing. The server searches, so it stays quick with thousands of rows.
class FindPage<T> extends StatefulWidget {
  const FindPage({super.key, required this.title, required this.hint, required this.path, required this.rows, required this.tile, this.add, this.empty = 'Nothing found'});
  final String title, hint, empty;
  final String Function(String) path;
  final List<T> Function(Object?) rows;
  final (String, String?, Widget?) Function(T) tile;
  final Widget? add;
  @override
  State<FindPage<T>> createState() => _FindPageState<T>();
}

class _FindPageState<T> extends State<FindPage<T>> {
  String text = '';
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(widget.title), actions: [?widget.add]),
    body: Column(children: [
      SearchBox(widget.hint, (v) => setState(() => text = v), auto: true),
      Expanded(child: Load(widget.path(text), scroll: false, keep: true, builder: (context, raw) {
        final rows = widget.rows(raw);
        return rows.isEmpty ? Empty(widget.empty) : ListView.builder(itemCount: rows.length, itemBuilder: (context, i) {
          final (name, note, end) = widget.tile(rows[i]);
          return ListTile(shape: const Border(top: BorderSide(color: line)), title: Typed(name), subtitle: note == null ? null : Text(note), trailing: end, onTap: () => Navigator.pop(context, rows[i]));
        });
      })),
    ]),
  );
}

/// A field that opens another page to choose from.
class OpenBox extends StatelessWidget {
  const OpenBox(this.label, this.value, this.onTap, {super.key, this.hint, this.onClear, this.gap = 16});
  final String label;
  final String? value, hint;
  final VoidCallback onTap;
  final VoidCallback? onClear;
  final double gap;
  @override
  Widget build(BuildContext context) => Padding(padding: EdgeInsets.only(bottom: gap), child: InkWell(
    borderRadius: BorderRadius.circular(10), onTap: onTap,
    child: InputDecorator(
      isEmpty: value == null && hint == null,
      decoration: InputDecoration(labelText: label, suffixIcon: onClear != null && value != null ? IconButton(tooltip: tr('Clear ${label.toLowerCase()}'), icon: const Icon(Icons.close), onPressed: onClear) : const Icon(Icons.search)),
      child: value == null && hint == null ? null : Text(value ?? hint!, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 17, color: value == null ? muted : body)),
    ),
  ));
}

class Chips<T> extends StatelessWidget {
  const Chips(this.value, this.options, this.onChanged, {super.key});
  final T value;
  final Map<T, String> options;
  final ValueChanged<T> onChanged;
  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    scrollDirection: Axis.horizontal,
    padding: const EdgeInsets.symmetric(horizontal: 16),
    child: Row(children: [for (final e in options.entries) Padding(padding: const EdgeInsets.only(right: 8), child: ChoiceChip(label: Text(e.value), selected: e.key == value, showCheckmark: false, backgroundColor: Colors.white, selectedColor: petrolSoft, labelStyle: TextStyle(fontFamily: 'AnekLatin', fontSize: 15, fontWeight: e.key == value ? FontWeight.w600 : null, color: e.key == value ? petrol : body), side: BorderSide(color: e.key == value ? petrolSoft : line), onSelected: (_) => onChanged(e.key)))]),
  );
}
