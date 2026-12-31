import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Text;

import '../api.dart';
import '../format.dart';
import '../models.dart';
import '../ui.dart';
import 'accountant.dart';
import 'approvals.dart';
import 'bills.dart';
import 'bring.dart';
import 'card.dart';
import 'counter.dart';
import 'counting.dart';
import 'coupons.dart';
import 'deleted.dart';
import 'help.dart';
import 'insights.dart';
import 'items.dart';
import 'khata.dart';
import 'many.dart';
import 'money.dart';
import 'online.dart';
import 'orders.dart';
import 'reminders.dart';
import 'reports.dart';
import 'settings.dart';
import 'shell.dart';
import 'staff.dart';
import 'stock.dart';
import 'team.dart';

/// Finds a customer, supplier, bill, item or screen from anywhere.
class FinderScreen extends ConsumerStatefulWidget {
  const FinderScreen(this.shop, {super.key});
  final Shop shop;
  @override
  ConsumerState<FinderScreen> createState() => _FinderScreenState();
}

class _FinderScreenState extends ConsumerState<FinderScreen> {
  String text = '';
  List<(String, IconData, String?, Widget Function())> pages(Shop s) => [
    ('New sale bill', Icons.add, null, () => BillForm(s)), ('New purchase bill', Icons.add, null, () => BillForm(s, type: 'PURCHASE')), ('New estimate', Icons.add, null, () => BillForm(s, type: 'ESTIMATE')),
    ('Read a supplier’s bill from a photo', Icons.photo_camera_outlined, null, () => BillForm(s, type: 'PURCHASE', read: true)), ('Remind many customers', Icons.notifications_active_outlined, null, () => RemindManyScreen(s)), ('Import customers from a file', Icons.upload_file_outlined, 'entries', () => ImportScreen(s, 'CUSTOMER')),
    ('Reminders and follow-ups', Icons.notifications_active_outlined, null, () => RemindersScreen(s)), ('Cashbook', Icons.account_balance_wallet_outlined, 'money', () => CashScreen(s)), ('Daily closing', Icons.point_of_sale_outlined, 'money', () => ClosingScreen(s)), ('Expenses', Icons.payments_outlined, 'money', () => CashScreen(s, expenses: true)),
    ('Purchase orders', Icons.local_shipping_outlined, 'orders', () => OrdersScreen(s)), ('Online shop', Icons.shopping_bag_outlined, 'orders', () => OnlineScreen(s)), ('Staff', Icons.badge_outlined, 'staff', () => StaffScreen(s)), ('Reports', Icons.bar_chart, 'reports', () => ReportsScreen(s)), ('Insights', Icons.insights, 'reports', () => InsightsScreen(s)),
    ('Counter', Icons.point_of_sale_outlined, null, () => CounterScreen(s)), ('Count stock', Icons.checklist, 'items', () => CountsScreen(s)), ('Deleted entries', Icons.delete_outline, 'entries', () => DeletedScreen(s)), ('Business card', Icons.contact_mail_outlined, null, () => CardScreen(s)),
    ('Bring items from a file', Icons.upload_file_outlined, 'items', () => BringScreen(s, 'items')), ('Bring old bills from a file', Icons.upload_file_outlined, 'bills', () => BringScreen(s, 'bills')), ('GST return file', Icons.request_quote_outlined, 'reports', () => GstReturnScreen(s)), ('Files for Tally', Icons.request_quote_outlined, 'reports', () => TallyScreen(s)),
    ('Stock places', Icons.warehouse_outlined, 'items', () => PlacesScreen(s)), ('Price lists', Icons.sell_outlined, 'items', () => PricesScreen(s)), ('Approvals', Icons.fact_check_outlined, null, () => ApprovalsScreen(s)), ('Coupons', Icons.local_offer_outlined, 'shop', () => CouponsScreen(s)),
    ('My UPI QR', Icons.qr_code_2, null, () => QrScreen(s)), ('Shop details', Icons.storefront_outlined, 'shop', () => ShopScreen(s)), ('Team', Icons.group_outlined, 'shop', () => TeamScreen(s)), ('Plan', Icons.workspace_premium_outlined, 'shop', () => PlanScreen(s)), ('Activity', Icons.history, 'shop', () => ActivityScreen(s)),
    ('Help and support', Icons.help_outline, null, () => HelpScreen(s)), ('My account', Icons.person_outline, null, () => const AccountScreen()), ('Language', Icons.translate, null, () => const AccountScreen()),
  ];

  @override
  Widget build(BuildContext context) {
    final s = widget.shop, base = s.base, low = text.toLowerCase();
    AsyncValue<Object?>? get(String path) => text.isEmpty ? null : ref.watch(getProvider(path));
    final parties = get('$base/parties?${query({'q': text, 'limit': '5'})}'), bills = get('$base/bills?${query({'q': text})}'), items = get('$base/items?${query({'q': text, 'limit': '5'})}');
    final all = [parties, bills, items].nonNulls;
    Widget row(IconData i, String t, String? note, Widget? end, Widget Function() page) => ListTile(shape: const Border(top: BorderSide(color: line)), leading: Icon(i, color: petrol), title: Typed(t, maxLines: 1, overflow: TextOverflow.ellipsis), subtitle: note == null ? null : Text(note, maxLines: 1, overflow: TextOverflow.ellipsis), trailing: end, onTap: () => push<void>(context, page()));
    final p = listOf((parties?.value as Json?)?['rows'], Party.new).take(5), b = listOf((bills?.value as Json?)?['rows'], Bill.new).take(5), i = listOf(items?.value, Item.new);
    final go = [for (final x in pages(s)) if ((x.$3 == null || s.can(x.$3!)) && (x.$1.toLowerCase().contains(low) || tr(x.$1).toLowerCase().contains(low))) x];
    final failed = all.where((a) => a.hasError).firstOrNull;
    return Scaffold(
      appBar: AppBar(title: const Text('Search')),
      body: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SearchBox('Customers, bills, items', (v) => setState(() => text = v), auto: true),
        Expanded(child: ListView(padding: const EdgeInsets.only(bottom: 24), children: [
          if (p.isNotEmpty) const Heading('Khata'),
          for (final x in p) row(Icons.vertical_split_outlined, x.name, [x.customer ? 'Customer' : 'Supplier', ?x.mobile].join(', '), x.balance == 0 ? null : Money(x.balance.abs(), size: 16, color: balanceColor(x.balance)), () => PartyScreen(s, x.id)),
          if (b.isNotEmpty) const Heading('Bills'),
          for (final x in b) row(Icons.receipt_long_outlined, '${x.label} ${x.number}', '${x.partyName}, ${niceDay(x.date)}', Money(x.total, size: 16), () => BillScreen(s, x.id)),
          if (i.isNotEmpty) const Heading('Items'),
          for (final x in i) row(Icons.inventory_2_outlined, x.name, rupees(x.sale), Text(x.product ? '${qty(x.stock)} ${x.unit}' : 'Service', style: const TextStyle(fontSize: 16)), () => ItemScreen(s, x.id)),
          if (go.isNotEmpty) const Heading('Go to'),
          for (final x in go) row(x.$2, tr(x.$1), null, null, x.$4),
          if (failed != null) Empty('This could not be loaded', text: '${failed.error}')
          else if (p.isEmpty && b.isEmpty && i.isEmpty && go.isEmpty) all.any((a) => a.isLoading) ? const Padding(padding: EdgeInsets.all(40), child: Text('Searching…', textAlign: TextAlign.center, style: TextStyle(color: muted, fontSize: 16))) : Empty('Nothing found for “$text”', text: 'Try a name, mobile number or bill number.'),
        ])),
      ]),
    );
  }
}
