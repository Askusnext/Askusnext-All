import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';

/// Codes that take something off a sale bill, at the counter or in the online shop.
class CouponsScreen extends StatelessWidget {
  const CouponsScreen(this.shop, {super.key});
  final Shop shop;
  static String gives(Coupon k) => k.percentBps != null ? '${percent(k.percentBps!)} off${k.most == null ? '' : ', up to ${rupees(k.most!)}'}' : '${rupees(k.amount!)} off';
  static (String, bool) _state(Json j) {
    final ends = j['endsOn'] as String?, starts = j['startsOn'] as String?, now = today();
    if (j['active'] != true) return ('Stopped', false);
    if (ends != null && ends.compareTo(now) < 0) return ('Ended', false);
    if (starts != null && starts.compareTo(now) > 0) return ('From ${niceDay(starts)}', false);
    if (j['maxUses'] != null && (j['usedCount'] as int) >= (j['maxUses'] as int)) return ('Used up', false);
    return ('Working', true);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Coupons')),
    floatingActionButton: FloatingActionButton.extended(backgroundColor: petrol, foregroundColor: Colors.white, onPressed: () => sheet<void>(context, 'New coupon', CouponForm(shop)), icon: const Icon(Icons.add), label: const Text('Add coupon', style: TextStyle(fontFamily: 'AnekLatin', fontSize: 16, fontWeight: FontWeight.w600))),
    body: Load('${shop.base}/coupons', builder: (context, raw) => ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.only(bottom: 90), children: [
      if ((raw! as List).isEmpty) const Empty('No coupons yet', text: 'Give a code that takes something off a sale bill, at the counter or in your online shop.'),
      for (final j in listOf(raw, (j) => j)) () {
        final (word, on) = _state(j);
        final k = Coupon(j), used = j['usedCount'] as int, most = j['maxUses'] as int?, given = j['givenPaise'] as int;
        return ListTile(
          shape: const Border(bottom: BorderSide(color: line)), onTap: () => sheet<void>(context, k.code, CouponForm(shop, coupon: j)), title: Text(k.code),
          subtitle: Text([gives(k), if (k.least > 0) 'on ${rupees(k.least)} or more', if (j['endsOn'] != null) 'until ${niceDay(j['endsOn'] as String)}', if (j['online'] == true) 'online too', 'used ${most == null ? used : '$used of $most'} ${used == 1 && most == null ? 'time' : 'times'}', if (given > 0) '${rupees(given)} given'].join(', ')),
          trailing: Tag(word, ground: on ? gotSoft : paper, color: on ? gotColor : body),
        );
      }(),
    ])),
  );
}

class CouponForm extends ConsumerStatefulWidget {
  const CouponForm(this.shop, {super.key, this.coupon});
  final Shop shop;
  final Json? coupon;
  @override
  ConsumerState<CouponForm> createState() => _CouponFormState();
}

class _CouponFormState extends ConsumerState<CouponForm> {
  late final j = widget.coupon;
  late bool byPercent = j?['amountPaise'] == null, online = j?['online'] == true, active = j?['active'] != false;
  // Percent and rupees both have two decimals, and are both kept as hundredths.
  late final code = TextEditingController(text: j?['code'] as String?), off = TextEditingController(text: editPaise((j?['percentBps'] ?? j?['amountPaise']) as int?)), most = TextEditingController(text: editPaise(j?['maxPaise'] as int?)), least = TextEditingController(text: editPaise(j?['minBillPaise'] as int?)), uses = TextEditingController(text: '${j?['maxUses'] ?? ''}'), each = TextEditingController(text: '${j?['perCustomerUses'] ?? ''}');
  late String? starts = j?['startsOn'] as String?, ends = j?['endsOn'] as String?;
  @override
  void dispose() {
    for (final c in [code, off, most, least, uses, each]) { c.dispose(); }
    super.dispose();
  }

  Widget count(String label, TextEditingController c) => Padding(padding: const EdgeInsets.only(bottom: 16), child: TextFormField(
    controller: c, keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)], style: const TextStyle(fontSize: 17),
    validator: (v) => v!.isEmpty || int.parse(v) > 0 ? null : 'Enter 1 or more', decoration: InputDecoration(labelText: label, hintText: tr('No limit')),
  ));

  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Padding(padding: const EdgeInsets.only(bottom: 16), child: TextFormField(
      controller: code, autofocus: j == null, textCapitalization: TextCapitalization.characters, style: const TextStyle(fontSize: 17), inputFormatters: [LengthLimitingTextInputFormatter(20), FilteringTextInputFormatter.allow(RegExp('[A-Za-z0-9]'))],
      validator: (v) => v!.length >= 3 ? null : 'Use 3 to 20 letters or digits', decoration: InputDecoration(labelText: tr('Code'), hintText: tr('DIWALI10'), helperText: tr('Letters and digits, easy to say and type')),
    )),
    const Text('It takes off', style: TextStyle(fontSize: 16)), const SizedBox(height: 6),
    Pick(byPercent, const {true: 'A percentage', false: 'An amount'}, (v) => setState(() => byPercent = v)),
    if (byPercent) Two(
      Padding(padding: const EdgeInsets.only(bottom: 16), child: TextFormField(controller: off, keyboardType: const TextInputType.numberWithOptions(decimal: true), style: const TextStyle(fontSize: 17), validator: (v) { final p = toPaise(v!) ?? 0; return p > 0 && p <= 10000 ? null : 'From 0.01 to 100'; }, decoration: InputDecoration(labelText: tr('Takes off'), suffixText: '%'))),
      AmountBox('Not more than', most, hint: 'No limit'),
    ) else AmountBox('Takes off', off, required: true),
    AmountBox('On bills of at least', least, hint: 'Any'),
    Two(DateBox('First day', starts, (v) => setState(() => starts = v), clearable: true), DateBox('Last day', ends, (v) => setState(() => ends = v), clearable: true, first: starts)),
    Two(count('Times in all', uses), count('For each customer', each)),
    Tick('Buyers can use it in my online shop', online, (v) => setState(() => online = v)),
    if (j != null) Tick('Working', active, (v) => setState(() => active = v), hint: 'Turn off to stop it. Bills that used it stay as they are.'),
    SaveButton<Object?>('Save coupon', onSave: (Api a) => a.call(j == null ? 'POST' : 'PUT', '${widget.shop.base}/coupons${j == null ? '' : '/${j!['id']}'}', {
      'code': code.text.toUpperCase(), 'percentBps': byPercent ? toPaise(off.text) : null, 'amountPaise': byPercent ? null : toPaise(off.text), 'maxPaise': byPercent && most.text.trim().isNotEmpty ? toPaise(most.text) : null, 'minBillPaise': toPaise(least.text) ?? 0,
      'startsOn': starts, 'endsOn': ends, 'maxUses': int.tryParse(uses.text), 'perCustomerUses': int.tryParse(each.text), 'online': online, 'active': active,
    })),
  ]));
}
