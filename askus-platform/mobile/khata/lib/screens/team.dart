import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';

/// One list offers the two built-in roles and the owner's own. An own role has the owner's list of what it may do.
Json _pickOf(String v) => v == 'MANAGER' || v == 'STAFF' ? {'role': v, 'roleId': null} : {'role': 'STAFF', 'roleId': v};
Map<String, String> _names(List<Json> own) => {'STAFF': 'Staff', 'MANAGER': 'Manager', for (final r in own) r['id'] as String: r['name'] as String};

class TeamScreen extends ConsumerWidget {
  const TeamScreen(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final base = shop.base, roles = ref.watch(getProvider('$base/roles')).value as Json?;
    final own = listOf(roles?['roles'], (j) => j), rights = listOf(roles?['permissions'], (j) => j);
    final names = _names(own);
    String what(Json r) { final can = (r['permissions'] as List).cast<String>(); return can.isEmpty ? 'Can only look' : [for (final p in rights) if (can.contains(p['key'])) p['label']].join(', '); }
    return Scaffold(
      appBar: AppBar(title: const Text('Team')),
      body: Load('$base/team', builder: (context, raw) => ListView(padding: const EdgeInsets.only(bottom: 30), children: [
        for (final m in listOf(raw, (j) => j)) ListTile(
          shape: const Border(bottom: BorderSide(color: line)), title: Typed(m['name'] as String), subtitle: Text('${m['mobile']}${m['joined'] == true ? '' : ', has not logged in yet'}'),
          trailing: m['role'] == 'OWNER' || !shop.owner ? Text(m['roleName'] as String? ?? roleLabel[m['role']]!, style: const TextStyle(fontSize: 16)) : PopupMenuButton<String>(
            tooltip: 'Change ${m['name']}', initialValue: m['roleId'] as String? ?? m['role'] as String,
            itemBuilder: (_) => [for (final r in names.entries) PopupMenuItem(value: r.key, child: Text(r.value)), const PopupMenuDivider(), const PopupMenuItem(value: 'remove', child: Text('Remove from team', style: TextStyle(color: gaveColor)))],
            onSelected: (v) => v == 'remove'
              ? ask(context, ref, title: 'Remove ${m['name']}?', text: 'They can no longer open this shop. Their past entries stay.', action: 'Remove', done: 'Removed from the team', run: (a) => a.call<Object?>('DELETE', '$base/team/${m['id']}'))
              : act(context, ref, (a) => a.call<Object?>('PATCH', '$base/team/${m['id']}', _pickOf(v)), done: 'Role changed'),
            child: Row(mainAxisSize: MainAxisSize.min, children: [Text(m['roleName'] as String? ?? roleLabel[m['role']]!, style: const TextStyle(fontSize: 16)), const Icon(Icons.arrow_drop_down)]),
          ),
        ),
        Padding(padding: const EdgeInsets.all(16), child: shop.owner ? FilledButton(onPressed: roles == null ? null : () => sheet<void>(context, 'Add team member', _MemberForm(shop, names)), child: const Text('Add team member')) : const Hint('Only the owner can change the team.', gap: 0)),
        const Heading('What each role can do'),
        const Padding(padding: EdgeInsets.symmetric(horizontal: 16), child: Hint('Everyone can see customers and items. The roles decide the rest.', gap: 6)),
        const ListTile(shape: Border(top: BorderSide(color: line)), title: Text('Manager'), subtitle: Text('Everything except changing the team, the plan and deleting the shop.')),
        const ListTile(shape: Border(top: BorderSide(color: line)), title: Text('Staff'), subtitle: Text('Can add customers, khata entries and bills. Cannot delete them, or see the cashbook, reports and salaries.')),
        for (final r in own) ListTile(
          shape: const Border(top: BorderSide(color: line)), title: Typed(r['name'] as String), subtitle: Text(what(r)),
          onTap: !shop.owner ? null : () => sheet<void>(context, 'Change role', _RoleForm(shop, rights, role: r)),
          trailing: !shop.owner ? null : IconButton(tooltip: 'Delete ${r['name']}', icon: const Icon(Icons.delete_outline), onPressed: () => ask(context, ref, title: 'Delete ${r['name']}?', text: 'A role that someone still has cannot be deleted.', action: 'Delete', done: 'Role deleted', run: (a) => a.call<Object?>('DELETE', '$base/roles/${r['id']}'))),
        ),
        if (shop.owner) Padding(padding: const EdgeInsets.all(16), child: OutlinedButton(onPressed: roles == null ? null : () => sheet<void>(context, 'New role', _RoleForm(shop, rights)), child: const Text('Make your own role'))),
      ])),
    );
  }
}

class _MemberForm extends StatefulWidget {
  const _MemberForm(this.shop, this.roles);
  final Shop shop;
  final Map<String, String> roles;
  @override
  State<_MemberForm> createState() => _MemberFormState();
}

class _MemberFormState extends State<_MemberForm> {
  final name = TextEditingController(), mobile = TextEditingController();
  String role = 'STAFF';
  @override
  void dispose() { name.dispose(); mobile.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    TextBox('Name', name, required: true, auto: true, max: 120, caps: TextCapitalization.words),
    TextBox('Mobile number', mobile, required: true, type: TextInputType.phone, help: 'They log in with this number and see this shop'),
    Drop('Role', role, widget.roles, (v) => setState(() => role = v!)),
    SaveButton<Object?>('Add team member', onSave: (a) => a.call('POST', '${widget.shop.base}/team', {'name': name.text, 'mobile': mobile.text, ..._pickOf(role)})),
  ]));
}

class _RoleForm extends StatefulWidget {
  const _RoleForm(this.shop, this.rights, {this.role});
  final Shop shop;
  final List<Json> rights;
  final Json? role;
  @override
  State<_RoleForm> createState() => _RoleFormState();
}

class _RoleFormState extends State<_RoleForm> {
  late final r = widget.role;
  late final name = TextEditingController(text: r?['name'] as String?);
  late final on = {...(r?['permissions'] as List? ?? const ['entries', 'bills']).cast<String>()};
  @override
  void dispose() { name.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) {
    final n = r?['memberCount'] as int? ?? 0;
    return Form(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      TextBox('Name', name, required: true, auto: r == null, max: 40, hint: 'Cashier'),
      const Text('This role can', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
      for (final p in widget.rights) Tick(p['label'] as String, on.contains(p['key']), (v) => setState(() => v ? on.add(p['key'] as String) : on.remove(p['key']))),
      if (n > 0) Hint('$n ${n == 1 ? 'person has' : 'people have'} this role. The change works for them right away.'),
      SaveButton<Object?>('Save role', onSave: (a) => a.call(r == null ? 'POST' : 'PUT', '${widget.shop.base}/roles${r == null ? '' : '/${r!['id']}'}', {'name': name.text, 'permissions': [...on]})),
    ]));
  }
}

class PlanScreen extends ConsumerWidget {
  const PlanScreen(this.shop, {super.key});
  final Shop shop;
  static String has(Json p) => [p['teamLimit'] == null ? 'Any number of team members' : '${p['teamLimit']} team members', p['reminderLimit'] == null ? 'any number of automatic messages' : '${p['reminderLimit']} automatic messages a month', p['onlineShop'] == true ? 'online shop' : 'no online shop'].join(', ');
  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: const Text('Plan')),
    body: Load('${shop.base}/plan', builder: (context, raw) {
      final d = raw! as Json, now = d['current'] as Json, used = d['used'] as Json;
      final plans = listOf(d['plans'], (j) => j), paid = listOf(d['payments'], (j) => j);
      // A list of plans nobody can buy would only confuse people.
      final onSale = plans.any((p) => (p['pricePaise'] as int? ?? 0) > 0);
      return ListView(padding: const EdgeInsets.all(16), children: [
        const Text('Your plan', style: TextStyle(color: muted, fontSize: 16)), Typed(now['name'] as String, style: const TextStyle(fontSize: 26, height: 1.25, fontWeight: FontWeight.w600)),
        Text('${now['paidUntil'] != null ? 'Paid until ${niceDay(now['paidUntil'] as String)}.' : 'Free, for as long as you like.'} ${used['team']} ${used['team'] == 1 ? 'person' : 'people'} in the team, ${used['reminders']} automatic ${used['reminders'] == 1 ? 'message' : 'messages'} this month.', style: const TextStyle(fontSize: 16)),
        const SizedBox(height: 10),
        Hint('${onSale ? 'When a paid plan ends, you go back to ${plans.first['name']}. You' : 'There are no paid plans yet, so nothing is locked. You'} can always see and download all your records.'),
        if (onSale) for (final p in plans) ListTile(
          contentPadding: EdgeInsets.zero, shape: const Border(top: BorderSide(color: line)), title: Typed(p['name'] as String), subtitle: Text(has(p)),
          trailing: (p['pricePaise'] as int? ?? 0) == 0 ? Text(p == plans.first ? 'Free' : 'Ask us', style: const TextStyle(fontSize: 16)) : OutlinedButton(
            // The app only opens Razorpay's page. The plan changes when Razorpay tells the server, not when the page closes.
            onPressed: !shop.owner || d['canPay'] != true || (p['code'] != now['code'] && now['paidUntil'] != null) ? null : () => act(context, ref, (a) async { final r = await a.call<Json>('POST', '${shop.base}/plan/checkout', {'plan': p['code']}); if (!await launchUrl(Uri.parse(r['url'] as String), mode: LaunchMode.externalApplication)) throw ApiError('The payment page could not be opened', 0); }),
            child: Text('${rupees(p['pricePaise'] as int)} a month')),
        ),
        if (onSale && d['canPay'] != true) const Padding(padding: EdgeInsets.only(top: 12), child: Hint('Paying for a plan is not set up on this server yet.')),
        if (paid.isNotEmpty) const Padding(padding: EdgeInsets.only(top: 22), child: Text('Payments', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w600))),
        for (final p in paid) ListTile(contentPadding: EdgeInsets.zero, shape: const Border(top: BorderSide(color: line)), title: Typed(p['name'] as String), subtitle: Text('${niceDay(p['fromDate'] as String)} to ${niceDay(p['toDate'] as String)}'), trailing: Money(p['amountPaise'] as int)),
      ]);
    }),
  );
}
