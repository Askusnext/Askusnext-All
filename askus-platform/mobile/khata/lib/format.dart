import 'package:intl/intl.dart';

import 'words.dart';

final _whole = NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 0);
final _exact = NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 2);
String rupees(int paise) => '${paise < 0 ? '-' : ''}${(paise % 100 == 0 ? _whole : _exact).format(paise.abs() / 100)}';

String isoDay(DateTime d) => DateFormat('yyyy-MM-dd').format(d);

/// Today in India, whatever the phone's time zone is.
String today() => isoDay(DateTime.now().toUtc().add(const Duration(hours: 5, minutes: 30)));
String shiftDay(String day, int n) => isoDay(DateTime.parse('${day}T00:00:00Z').add(Duration(days: n)));
String niceDay(String? day) => day == null ? '' : dates('d MMM yyyy').format(DateTime.parse(day.substring(0, 10)));

final _sum = RegExp(r'^(\d+(\.\d{0,2})?|\.\d{1,2})([+-](\d+(\.\d{0,2})?|\.\d{1,2}))*$');
int _one(String s) {
  final p = s.split('.');
  return (int.tryParse(p[0]) ?? 0) * 100 + (p.length > 1 ? int.parse(p[1].padRight(2, '0')) : 0);
}

/// "1,250.50" or "200+45.5-10" to whole paise, or null if it is not an amount. Never goes through a double.
int? toPaise(String input) {
  final s = input.replaceAll(RegExp(r'[,\s₹]'), '');
  if (s.length > 60 || !_sum.hasMatch(s) || RegExp(r'\d{12}').hasMatch(s)) return null;
  var total = 0;
  for (final m in RegExp(r'([+-]?)([\d.]+)').allMatches(s)) {
    total += (m[1] == '-' ? -1 : 1) * _one(m[2]!);
  }
  return total >= 0 ? total : null;
}

/// Quantities have up to three decimals and are kept as thousandths.
int? toMilli(String input) {
  final m = RegExp(r'^(\d{0,6})(?:\.(\d{0,3}))?$').firstMatch(input.trim());
  if (m == null || !input.contains(RegExp(r'\d'))) return null;
  return (int.tryParse(m[1]!) ?? 0) * 1000 + int.parse((m[2] ?? '').padRight(3, '0'));
}

String _plain(int v, int unit, int digits) {
  final s = '${v ~/ unit}.${(v % unit).toString().padLeft(digits, '0')}';
  return s.replaceFirst(RegExp(r'\.?0+$'), '');
}

String editPaise(int? p) => p == null || p == 0 ? '' : _plain(p, 100, 2);
String editMilli(int? q) => q == null || q == 0 ? '' : _plain(q, 1000, 3);
String percent(int bps) => '${bps % 100 == 0 ? bps ~/ 100 : bps / 100}%';
String qty(int milli) => milli == 0 ? '0' : '${milli < 0 ? '-' : ''}${_plain(milli.abs(), 1000, 3)}';

/// Same sums as backend/src/khata/tax.ts. Only for the live preview: the server works out the saved bill itself.
({int taxable, int tax, int total}) taxLine({required int qtyMilli, required int price, required int discount, required bool inclusive, required int gstBps, required bool interstate}) {
  final net = (qtyMilli * price / 1000).round() - discount;
  final base = inclusive ? 10000 + gstBps : 10000;
  final tax = interstate ? (net * gstBps / base).round() : 2 * (net * gstBps / (2 * base)).round();
  final taxable = inclusive ? net - tax : net;
  return (taxable: taxable, tax: tax, total: taxable + tax);
}

/// Same as backend/src/khata/tax.ts: what a coupon takes off, and how that is spread over the lines.
int couponOff({int? percentBps, int? amount, int? most, required int total}) {
  final off = percentBps != null && percentBps > 0 ? (total * percentBps / 10000).round() : amount ?? 0;
  return [off, most ?? off, total].reduce((a, b) => a < b ? a : b);
}

List<int> couponShares(List<({int net, int total, bool inclusive, int gstBps})> lines, int off) {
  var left = off, rest = lines.fold(0, (s, l) => s + l.total);
  return [for (final l in lines) () {
    final share = rest == 0 ? 0 : (left * l.total / rest).round();
    left -= share;
    rest -= l.total;
    final before = l.inclusive ? share : (share * 10000 / (10000 + l.gstBps)).round();
    return before < l.net ? before : l.net;
  }()];
}

const gstRates = [0, 25, 300, 500, 1200, 1800, 2800, 4000];
const states = {
  '35': 'Andaman and Nicobar Islands', '37': 'Andhra Pradesh', '12': 'Arunachal Pradesh', '18': 'Assam', '10': 'Bihar', '04': 'Chandigarh', '22': 'Chhattisgarh',
  '26': 'Dadra and Nagar Haveli and Daman and Diu', '07': 'Delhi', '30': 'Goa', '24': 'Gujarat', '06': 'Haryana', '02': 'Himachal Pradesh', '01': 'Jammu and Kashmir', '20': 'Jharkhand',
  '29': 'Karnataka', '32': 'Kerala', '38': 'Ladakh', '31': 'Lakshadweep', '23': 'Madhya Pradesh', '27': 'Maharashtra', '14': 'Manipur', '17': 'Meghalaya', '15': 'Mizoram', '13': 'Nagaland',
  '21': 'Odisha', '34': 'Puducherry', '03': 'Punjab', '08': 'Rajasthan', '11': 'Sikkim', '33': 'Tamil Nadu', '36': 'Telangana', '16': 'Tripura', '09': 'Uttar Pradesh', '05': 'Uttarakhand', '19': 'West Bengal',
};
