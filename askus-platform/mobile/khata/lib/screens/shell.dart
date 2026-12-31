import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../push.dart';
import '../ui.dart';
import '../words.dart' show dates;
import 'approvals.dart';
import 'bills.dart';
import 'card.dart';
import 'counter.dart';
import 'counting.dart';
import 'coupons.dart';
import 'deleted.dart';
import 'finder.dart';
import 'help.dart';
import 'insights.dart';
import 'items.dart';
import 'khata.dart';
import 'links.dart';
import 'look.dart';
import 'money.dart';
import 'monthly.dart';
import 'online.dart';
import 'orders.dart';
import 'ratings.dart';
import 'reminders.dart';
import 'reports.dart';
import 'restore.dart';
import 'settings.dart';
import 'software.dart';
import 'staff.dart';
import 'team.dart';
import 'upcoming.dart';

const _prefs = phoneStore;
Future<void> chooseShop(WidgetRef ref, Shop s) {
  ref.read(shopProvider.notifier).set(s);
  return _prefs.write(key: 'shop', value: s.id);
}

/// Loads the shops and opens the last one used, or asks for the first shop's name.
class ShopGate extends ConsumerStatefulWidget {
  const ShopGate({super.key});
  @override
  ConsumerState<ShopGate> createState() => _ShopGateState();
}

class _ShopGateState extends ConsumerState<ShopGate> {
  String? last;
  bool ready = false;
  @override
  void initState() {
    super.initState();
    _prefs.read(key: 'shop').then((v) => last = v, onError: (_) => null).whenComplete(() { if (mounted) setState(() => ready = true); });
  }

  @override
  Widget build(BuildContext context) {
    if (!ready) return const Scaffold();
    return Load('/businesses', scroll: false, builder: (context, raw) {
      final shops = listOf(raw, Shop.new);
      if (shops.isEmpty) return const NewShopScreen(first: true);
      final id = ref.watch(shopProvider)?.id ?? last;
      final shop = shops.firstWhere((s) => s.id == id, orElse: () => shops.first);
      // Keeps the chosen shop's name and role up to date with the server. A shop made a moment ago is not in the list until it has been read again.
      WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted && !ref.read(getProvider('/businesses')).isLoading && !identical(ref.read(shopProvider) as Json?, shop as Json)) ref.read(shopProvider.notifier).set(shop); });
      return Shell(key: ValueKey('${shop.id}${shop.role}${shop.j['permissions']}'), shop: shop, shops: shops);
    });
  }
}

class NewShopScreen extends ConsumerWidget {
  const NewShopScreen({super.key, this.first = false});
  final bool first;
  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: Text(first ? 'Set up your shop' : 'Add a shop'), actions: [if (first) TextButton(onPressed: () => ref.read(apiProvider).signOut(), child: const Text('Log out'))]),
    body: SingleChildScrollView(padding: const EdgeInsets.all(20), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      ShopForm(close: !first), const SizedBox(height: 12),
      TextButton(onPressed: () => sheet<void>(context, 'Load a backup', const LoadBackup()), child: const Text('I have a backup file')),
    ])),
  );
}

class Shell extends ConsumerStatefulWidget {
  const Shell({super.key, required this.shop, required this.shops});
  final Shop shop;
  final List<Shop> shops;
  @override
  ConsumerState<Shell> createState() => _ShellState();
}

class _ShellState extends ConsumerState<Shell> with WidgetsBindingObserver {
  int tab = 0;
  Timer? timer;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // Shows entries made on the website or another phone without a manual refresh.
    tapped.addListener(opened);
    WidgetsBinding.instance.addPostFrameCallback((_) => opened());
    timer = Timer.periodic(const Duration(seconds: 60), (_) { if (WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed) ref.invalidate(getProvider); });
  }

  /// Opens what a notification was about, after changing to its shop when another one is open.
  void opened() {
    final t = tapped.value;
    if (t == null || !mounted) return;
    final other = t.shop.isEmpty || t.shop == widget.shop.id ? null : widget.shops.where((s) => s.id == t.shop).firstOrNull;
    if (other != null) { chooseShop(ref, other); return; }
    tapped.value = null;
    if (t.link.isNotEmpty) follow(context, widget.shop, t.link);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) { if (state == AppLifecycleState.resumed) ref.invalidate(getProvider); }
  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    tapped.removeListener(opened);
    timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.shop;
    final pages = <(String, IconData, Widget)>[
      if (s.can('reports')) ('Home', Icons.home_outlined, HomeTab(s, openKhata: () => setState(() => tab = 1))),
      ('Khata', Icons.vertical_split_outlined, KhataTab(s)),
      ('Bills', Icons.receipt_long_outlined, BillsTab(s)),
      ('Items', Icons.inventory_2_outlined, ItemsTab(s)),
      ('More', Icons.menu, MoreTab(s)),
    ];
    return Scaffold(
      appBar: AppBar(
        title: InkWell(onTap: switchShop, child: Row(mainAxisSize: MainAxisSize.min, children: [Flexible(child: Typed(s.name, overflow: TextOverflow.ellipsis)), Icon(Icons.expand_more, semanticLabel: tr('Change shop'))])),
        actions: [IconButton(tooltip: tr('Search everything'), icon: const Icon(Icons.search), onPressed: () => push(context, FinderScreen(s))), Bell(s), const SizedBox(width: 4)],
      ),
      body: pages[tab].$3,
      bottomNavigationBar: DecoratedBox(decoration: const BoxDecoration(border: Border(top: BorderSide(color: line))), child: NavigationBar(selectedIndex: tab, onDestinationSelected: (i) => setState(() => tab = i), destinations: [for (final p in pages) NavigationDestination(icon: Icon(p.$2), label: tr(p.$1))])),
    );
  }

  void switchShop() => sheet<void>(context, 'Your shops', Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    for (final x in widget.shops) ListTile(contentPadding: EdgeInsets.zero, title: Typed(x.name), subtitle: Text(x.roleName), trailing: x.id == widget.shop.id ? const Icon(Icons.check, color: petrol) : null, onTap: () { Navigator.pop(context); chooseShop(ref, x); }),
    const SizedBox(height: 12),
    OutlinedButton(onPressed: () { Navigator.pop(context); push(context, const NewShopScreen()); }, child: const Text('Add another shop')),
  ]));
}

/// Opens the screen a notification points to. The server writes website addresses, so both apps share them.
void follow(BuildContext context, Shop shop, String link) {
  final u = Uri.parse(link), q = u.queryParameters, id = q['id'];
  final page = switch (u.path) {
    '/app/online' => OnlineScreen(shop), '/app/reminders' => RemindersScreen(shop, tab: q['tab'] ?? 'send'), '/app/insights' => InsightsScreen(shop, from: q['from'], to: q['to']),
    '/app/upcoming' => UpcomingScreen(shop), '/app/ratings' => RatingsScreen(shop), '/app/payment-links' => PayLinksScreen(shop), '/app/khata' => id == null ? null : PartyScreen(shop, id),
    '/app/reports' => q['r'] == 'files' ? DownloadsScreen(shop) : q['r'] == 'month' ? ReportScreen(shop, 'month', 'Monthly report', from: q['from'], to: q['to']) : ReportsScreen(shop), '/app/settings' => q['tab'] == 'plan' ? PlanScreen(shop) : ShopScreen(shop),
    '/app/counter' => CounterScreen(shop), '/app/card' => CardScreen(shop), '/app/deleted' => DeletedScreen(shop, tab: q['tab']), '/app/items/count' => id == null ? CountsScreen(shop) : CountScreen(shop, id), '/app/bills' => q['tab'] == 'REPEAT' ? Scaffold(appBar: AppBar(title: const Text('Monthly bills')), body: MonthlyBills(shop)) : null,
    '/app/approvals' => ApprovalsScreen(shop), '/app/bills/view' => id == null ? null : BillScreen(shop, id), '/app/orders' => id == null ? OrdersScreen(shop) : OrderScreen(shop, id),
    '/app/help' => id == null ? HelpScreen(shop) : TicketScreen(shop, id), '/support' => id == null ? const DeskScreen() : DeskTicketScreen(id), _ => null,
  };
  if (page != null) push<void>(context, page);
}

Future<T?> push<T>(BuildContext context, Widget page) => Navigator.push<T>(context, MaterialPageRoute(builder: (_) => page));

/// The first and last day of what is chosen. The business year starts in April.
(String, String) homeSpan(String span, String from, String to) {
  final t = today(), y = int.parse(t.substring(0, 4)), first = '${t.substring(0, 7)}-01';
  final end = shiftDay(first, -1);
  return switch (span) { 'month' => (first, t), 'last' => ('${end.substring(0, 7)}-01', end), 'year' => ('${t.substring(5, 7).compareTo('04') < 0 ? y - 1 : y}-04-01', t), 'own' => (from, to), _ => (shiftDay(t, -13), t) };
}

const _cards = {
  'figures': ('Sales and cash', 'Today, this month, cash in hand and online balance'), 'chart': ('Sales, money and khata chart', 'For the dates you choose'), 'due': ('Payment due', 'Customers who crossed their due date'),
  'low': ('Low stock', 'Items to order again'), 'top': ('Who owes the most', 'The 5 largest balances'), 'recent': ('Latest entries', 'The last 8 in the khata'),
};

class HomeTab extends StatefulWidget {
  const HomeTab(this.shop, {super.key, required this.openKhata});
  final Shop shop;
  final VoidCallback openKhata;
  @override
  State<HomeTab> createState() => _HomeTabState();
}

class _HomeTabState extends State<HomeTab> {
  String span = '14', from = shiftDay(today(), -13), to = today();
  @override
  Widget build(BuildContext context) {
    final shop = widget.shop;
    final (start, end) = homeSpan(span, from, to);
    return Load('${shop.base}/dashboard?from=$start&to=$end', keep: true, builder: (context, raw) {
    final d = raw! as Json;
    final a = d['attention'] as Json, p = d['period'] as Json, cards = (d['cards'] as List).cast<String>();
    final todo = <(int, String, String, Widget)>[
      (a['approvalCount'] as int? ?? 0, 'request to approve', 'requests to approve', ApprovalsScreen(shop)), (a['orderCount'] as int, 'new online order', 'new online orders', OnlineScreen(shop)), (a['reminderCount'] as int, 'reminder ready to send', 'reminders ready to send', RemindersScreen(shop)),
      (a['followUpCount'] as int, 'follow-up for today', 'follow-ups for today', RemindersScreen(shop, tab: 'follow')), (a['expiringCount'] as int, 'batch expires within 30 days', 'batches expire within 30 days', ReportScreen(shop, 'expiry', 'Items near expiry')),
      (a['toPayCount'] as int? ?? 0, 'payment to make', 'payments to make', UpcomingScreen(shop)), (a['paymentCheckCount'] as int? ?? 0, 'payment to check', 'payments to check', PayLinksScreen(shop)),
    ];
    final due = listOf(d['due'], Party.new), low = listOf(d['lowStock'], Item.new), recent = listOf(d['recent'], (j) => j), top = listOf(d['top'], Party.new);
    Widget none(String t) => Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Text(t, style: const TextStyle(color: muted, fontSize: 16)));
    List<Widget> card(String k) => switch (k) {
      'figures' => [Figures([('Sales today', d['salesTodayPaise'] as int), ('Sales this month', d['salesMonthPaise'] as int), ('Cash in hand', d['cashInHandPaise'] as int), ('Online balance', d['onlineBalancePaise'] as int)])],
      'chart' => [
        const SizedBox(height: 18),
        Chips(span, const {'14': 'Last 14 days', 'month': 'This month', 'last': 'Last month', 'year': 'This business year', 'own': 'Choose dates'}, (v) => setState(() { from = start; to = end; span = v; })),
        if (span == 'own') RangeBar(from, to, (x, y) => setState(() { from = x; to = y; })),
        Padding(padding: const EdgeInsets.fromLTRB(16, 14, 16, 16), child: Wrap(spacing: 26, runSpacing: 10, children: [for (final (t, v) in [('Sales', p['salesPaise']), ('Money in', p['inPaise']), ('Money out', p['outPaise']), ('Expenses', p['expensePaise'])]) Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(t, style: const TextStyle(color: muted, fontSize: 15)), Money(v as int, size: 21, weight: FontWeight.w800)])])),
        _Chart(listOf(d['days'], (j) => j), p['step'] as String, key: ValueKey('${p['from']}${p['to']}')),
      ],
      'due' => [
        const Heading('Payment due'),
        if (due.isEmpty) none('Nobody has crossed their due date.'),
        for (final p in due) ListTile(title: Typed(p.name), subtitle: Text('Due ${niceDay(p.dueDate)}'), trailing: Money(p.balance, color: gaveColor), onTap: () => push(context, PartyScreen(shop, p.id))),
      ],
      'low' => [
        const Heading('Low stock'),
        if (low.isEmpty) none('Every item is above its low stock level.'),
        for (final i in low) ListTile(title: Typed(i.name), trailing: Text('${qty(i.stock)} ${i.unit}', style: const TextStyle(fontSize: 16)), onTap: () => push(context, ItemScreen(shop, i.id))),
      ],
      'top' => [if (top.isNotEmpty) const Heading('Who owes the most'), for (final p in top) ListTile(title: Typed(p.name), trailing: Money(p.balance, color: gaveColor), onTap: () => push(context, PartyScreen(shop, p.id)))],
      'recent' => [
        const Heading('Latest entries'),
        if (recent.isEmpty) none('Entries you add will show here.'),
        for (final e in recent) ListTile(title: Typed(e['partyName'] as String), subtitle: Text(niceDay(e['entryDate'] as String)), trailing: Money(e['amountPaise'] as int, color: e['kind'] == 'GAVE' ? gaveColor : gotColor), onTap: () => push(context, PartyScreen(shop, e['partyId'] as String))),
      ],
      _ => const [],
    };
    return ListView(padding: const EdgeInsets.only(bottom: 24), children: [
      if (todo.any((t) => t.$1 > 0)) Padding(padding: const EdgeInsets.fromLTRB(16, 14, 16, 0), child: Wrap(spacing: 8, runSpacing: 4, children: [for (final t in todo) if (t.$1 > 0) ActionChip(backgroundColor: marigoldSoft, side: BorderSide.none, label: Text('${t.$1} ${t.$1 == 1 ? t.$2 : t.$3}', style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600)), onPressed: () => push<void>(context, t.$4))])),
      InkWell(onTap: widget.openKhata, child: _Position(d['getPaise'] as int, d['givePaise'] as int)),
      for (final k in cards) ...card(k),
      Padding(padding: const EdgeInsets.fromLTRB(16, 20, 16, 0), child: OutlinedButton(onPressed: () => sheet<void>(context, 'What shows on Home', _Choose(shop, cards)), child: const Text('Choose what shows on Home'))),
    ]);
    });
  }
}

/// Which parts of Home show, and in what order. Kept for each person, on the website too.
class _Choose extends StatefulWidget {
  const _Choose(this.shop, this.cards);
  final Shop shop;
  final List<String> cards;
  @override
  State<_Choose> createState() => _ChooseState();
}

class _ChooseState extends State<_Choose> {
  late final order = [...widget.cards.where(_cards.containsKey), ..._cards.keys.where((k) => !widget.cards.contains(k))], on = {...widget.cards};
  void move(int i, int by) => setState(() { final k = order.removeAt(i); order.insert(i + by, k); });
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    for (final (i, k) in order.indexed) Container(decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: line))), child: Row(children: [
      Expanded(child: Material(type: MaterialType.transparency, child: CheckboxListTile(contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, value: on.contains(k), onChanged: (v) => setState(() => v! ? on.add(k) : on.remove(k)), title: Text(_cards[k]!.$1), subtitle: Text(_cards[k]!.$2)))),
      IconButton(tooltip: tr('Move ${_cards[k]!.$1} up'), onPressed: i == 0 ? null : () => move(i, -1), icon: const Icon(Icons.expand_less)),
      IconButton(tooltip: tr('Move ${_cards[k]!.$1} down'), onPressed: i == order.length - 1 ? null : () => move(i, 1), icon: const Icon(Icons.expand_more)),
    ])),
    const SizedBox(height: 14),
    const Hint('What you will get and give, and things waiting for you, always show at the top. Only your own Home changes.'),
    SaveButton<Object?>('Save', enabled: on.isNotEmpty, onSave: (a) => a.call('PUT', '${widget.shop.base}/home', {'cards': [for (final k in order) if (on.contains(k)) k]})),
  ]);
}

/// What is owed to the shop on one side of the line, what the shop owes on the other.
class _Position extends StatelessWidget {
  const _Position(this.get, this.give);
  final int get, give;
  @override
  Widget build(BuildContext context) {
    final most = [get, give, 1].reduce((a, b) => a > b ? a : b);
    Widget side(String label, int paise, Color c, bool left) => Expanded(child: Column(crossAxisAlignment: left ? CrossAxisAlignment.end : CrossAxisAlignment.start, children: [
      Padding(padding: const EdgeInsets.symmetric(horizontal: 14), child: Column(crossAxisAlignment: left ? CrossAxisAlignment.end : CrossAxisAlignment.start, children: [Text(label, style: const TextStyle(color: muted, fontSize: 16)), Money(paise, size: 30, weight: FontWeight.w800, color: c)])),
      const SizedBox(height: 10),
      FractionallySizedBox(widthFactor: paise / most, child: Container(height: 9, decoration: BoxDecoration(color: c, borderRadius: BorderRadius.horizontal(left: Radius.circular(left ? 4 : 0), right: Radius.circular(left ? 0 : 4))))),
      const SizedBox(height: 10),
    ]));
    return Padding(padding: const EdgeInsets.fromLTRB(16, 18, 16, 10), child: IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [side("You'll get", get, gaveColor, true), const VerticalDivider(width: 2, thickness: 2, color: body), side("You'll give", give, gotColor, false)])));
  }
}

/// What you got stands above the line and what you gave hangs below it, on one scale. Tap or drag to read a part.
class _Chart extends StatefulWidget {
  const _Chart(this.days, this.step, {super.key});
  final List<Json> days;
  final String step;
  @override
  State<_Chart> createState() => _ChartState();
}

class _ChartState extends State<_Chart> {
  int? at;
  @override
  Widget build(BuildContext context) {
    final days = widget.days;
    String name(int i) { final d = days[i]['dayDate'] as String; return widget.step == 'month' ? dates('MMMM yyyy').format(DateTime.parse(d)) : widget.step == 'week' ? 'Week from ${niceDay(d)}' : d == today() ? 'Today' : niceDay(d); }
    int v(Json d, String k) => d[k] as int;
    int top(String k) => days.fold(0, (m, d) => v(d, k) > m ? v(d, k) : m);
    int sum(String k) => at == null ? days.fold(0, (s, d) => s + v(d, k)) : v(days[at!], k);
    final up = top('gotPaise'), down = top('gavePaise');
    const height = 150.0;
    // Neither side shrinks below a fifth, so the line never sits on the edge.
    final upper = height * (up + down == 0 ? 0.5 : (up / (up + down)).clamp(0.2, 0.8));
    final scale = [if (up > 0) upper / up, if (down > 0) (height - upper) / down].fold<double>(double.infinity, (a, b) => a < b ? a : b);
    double tall(int x) => x == 0 ? 0 : (x * scale).clamp(2, height);
    Widget key(String t, int x, Color c) => Row(mainAxisSize: MainAxisSize.min, children: [Container(width: 10, height: 10, decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(3))), const SizedBox(width: 6), Text('$t ', style: const TextStyle(fontSize: 15)), Money(x, size: 15)]);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Khata entries by ${widget.step}', style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600)), const SizedBox(height: 2),
        Wrap(spacing: 16, children: [key('You got', sum('gotPaise'), gotColor), key('You gave', sum('gavePaise'), gaveColor)]),
        const SizedBox(height: 12),
        LayoutBuilder(builder: (context, box) {
          void pick(Offset o) => setState(() => at = (o.dx / box.maxWidth * days.length).floor().clamp(0, days.length - 1));
          return Semantics(label: 'You got ${rupees(sum('gotPaise'))}, you gave ${rupees(sum('gavePaise'))}', child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: (d) => pick(d.localPosition), onHorizontalDragUpdate: (d) => pick(d.localPosition),
            child: SizedBox(height: height + 6, child: Stack(children: [
              Row(children: [for (final (i, d) in days.indexed) Expanded(child: Container(
                decoration: BoxDecoration(color: at == i ? paper : null, borderRadius: BorderRadius.circular(6)), padding: const EdgeInsets.symmetric(horizontal: 4),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  SizedBox(height: upper, child: Align(alignment: Alignment.bottomCenter, child: Container(height: tall(v(d, 'gotPaise')), decoration: const BoxDecoration(color: gotColor, borderRadius: BorderRadius.vertical(top: Radius.circular(4)))))),
                  const SizedBox(height: 6),
                  Expanded(child: Align(alignment: Alignment.topCenter, child: Container(height: tall(v(d, 'gavePaise')), decoration: const BoxDecoration(color: gaveColor, borderRadius: BorderRadius.vertical(bottom: Radius.circular(4)))))),
                ]),
              ))]),
              Positioned(top: upper + 2, left: 0, right: 0, height: 2, child: const ColoredBox(color: body)),
            ])),
          ));
        }),
        const SizedBox(height: 6),
        if (at != null) Text(name(at!), textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w600))
        else if (days.length < 2) Text(name(0), textAlign: TextAlign.center, style: const TextStyle(color: muted))
        else Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Text(name(0), style: const TextStyle(color: muted)), Text(name(days.length - 1), style: const TextStyle(color: muted))]),
      ]),
    );
  }
}

class MoreTab extends ConsumerWidget {
  const MoreTab(this.shop, {super.key});
  final Shop shop;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    Widget go(String t, IconData i, Widget page) => ListTile(leading: Container(width: 42, height: 42, decoration: BoxDecoration(color: petrolSoft, borderRadius: BorderRadius.circular(12)), child: Icon(i, color: petrol, size: 22)), title: Text(t), trailing: const Icon(Icons.chevron_right, color: muted), shape: const Border(bottom: BorderSide(color: line)), onTap: () => push(context, page));
    return ListView(padding: const EdgeInsets.only(bottom: 24), children: [
      go('Counter', Icons.point_of_sale_outlined, CounterScreen(shop)),
      go('Reminders', Icons.notifications_active_outlined, RemindersScreen(shop)),
      go('Approvals', Icons.fact_check_outlined, ApprovalsScreen(shop)),
      if (shop.can('staff')) go('Staff', Icons.badge_outlined, StaffScreen(shop)),
      go('Business card', Icons.contact_mail_outlined, CardScreen(shop)),
      if (shop.can('items')) go('Count stock', Icons.checklist, CountsScreen(shop)),
      if (shop.can('entries') || shop.can('money')) go('Deleted entries', Icons.delete_outline, DeletedScreen(shop)),
      const Heading('Money'),
      if (shop.can('money')) ...[
        go('Cashbook', Icons.account_balance_wallet_outlined, CashScreen(shop)),
        go('Daily closing', Icons.point_of_sale_outlined, ClosingScreen(shop)),
        go('Expenses', Icons.payments_outlined, CashScreen(shop, expenses: true)),
        go('Payments to come', Icons.event_outlined, UpcomingScreen(shop)),
      ],
      go('Payment links', Icons.link, PayLinksScreen(shop)),
      go('My UPI QR', Icons.qr_code_2, QrScreen(shop)),
      if (shop.can('reports')) ...[
        go('Reports', Icons.bar_chart, ReportsScreen(shop)),
        go('Insights', Icons.insights, InsightsScreen(shop)),
      ],
      if (shop.can('orders') || shop.can('shop')) const Heading('Orders'),
      if (shop.can('orders')) ...[
        go('Purchase orders', Icons.local_shipping_outlined, OrdersScreen(shop)),
        go('Online shop', Icons.shopping_bag_outlined, OnlineScreen(shop)),
      ],
      if (shop.can('shop')) ...[
        go('Ratings', Icons.star_outline_rounded, RatingsScreen(shop)),
        go('Coupons', Icons.local_offer_outlined, CouponsScreen(shop)),
        const Heading('Your shop'),
        go('Shop details', Icons.storefront_outlined, ShopScreen(shop)),
        go('Bill design', Icons.palette_outlined, BillLookScreen(shop)),
        go('Team', Icons.group_outlined, TeamScreen(shop)),
        if (shop.owner) go('Other software', Icons.cable_outlined, SoftwareScreen(shop)),
        go('Plan', Icons.workspace_premium_outlined, PlanScreen(shop)),
        go('Activity', Icons.history, ActivityScreen(shop)),
      ],
      const Heading('You'),
      go('Help', Icons.help_outline, HelpScreen(shop)),
      go('My account', Icons.person_outline, const AccountScreen()),
    ]);
  }
}
