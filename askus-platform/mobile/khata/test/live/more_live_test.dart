// Payments to come, payment links, shifts, bill design, other software, Home, reports by month, backup, ratings and suppliers.
// Against a local demo shop that has a customer, a supplier, staff, and (for `links`) a Razorpay stand-in connected.
//   flutter test test/live/more_live_test.dart --dart-define=API_URL=http://127.0.0.1:4000/api/khata --dart-define=LOGIN=<owner's number> --name <part>
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:khata/ui.dart';
import 'package:material_ui/material_ui.dart';

import 'phone.dart';

const login = String.fromEnvironment('LOGIN'), backup = String.fromEnvironment('BACKUP');
final tag = '${DateTime.now().millisecondsSinceEpoch % 100000}';

void main() {
  if (login.isEmpty) return;
  Finder inSheet(Finder f) => find.descendant(of: find.byType(BottomSheet), matching: f);
  Future<void> down(Phone p, [double by = 600]) async { await p.t.drag(find.byType(Scrollable).last, Offset(0, -by)); await p.settle(600); }

  Phone.run('upcoming', 'k', (p) async {
    final t = p.t;
    await p.login(login);
    await p.tab('More');
    await p.more('Payments to come');
    await p.press('Add a monthly cost');
    await p.press('Water');
    await p.type('What for', 'Water $tag');
    await p.type('Amount', '650');
    await p.shot('monthly-cost');
    await p.press('Add monthly cost');
    await p.closed();
    await p.reach(find.text('Water $tag'));
    await p.shot('upcoming');
    // Paid moves it on to the next month.
    await p.tap(find.descendant(of: find.ancestor(of: find.text('Water $tag'), matching: find.byType(Container)).first, matching: find.text('Paid')));
    await p.until(find.text('Paid to Water $tag'));
    await p.shot('paid');
    await p.press('Record payment');
    await p.closed();
    await p.reach(find.text('Water $tag'));
    await p.tap(find.text('Water $tag'));
    await p.shot('change-cost');
    await p.press('Stop it');
    await p.until(find.text('Stop Water $tag?'));
    await p.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('Stop it')));
    await p.settle(1500);
    expect(find.text('Water $tag'), findsNothing);

    await t.drag(find.byType(ListView).last, const Offset(0, 3000));
    await p.press('Plan a supplier payment');
    await p.tap(inSheet(find.text('Supplier')));
    await p.settle(1200);
    await p.shot('pick-supplier');
    await p.tap(find.byType(ListTile).first);
    await p.type('Amount in all', '1000');
    await p.type('Payments', '3');
    await p.type('Details', 'Plan $tag');
    await p.shot('plan');
    await p.press('Plan 3 payments');
    await p.closed();
    await p.reach(find.textContaining('Plan $tag'));
    await p.shot('planned');
    for (var i = 0; i < 3; i++) {
      await p.reach(find.textContaining('Plan $tag'));
      final n = find.textContaining('Plan $tag').evaluate().length;
      await p.tap(find.textContaining('Plan $tag').first);
      await p.press('Take it off the plan');
      await p.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('Take it off')));
      await p.settle(1500);
      if (i == 2) expect(n, 1);
    }
    expect(find.textContaining('Plan $tag'), findsNothing);
  });

  Phone.run('links', 'l', (p) async {
    final t = p.t;
    await p.settle(6000);
    await p.login(login);
    await p.tab('More');
    await p.more('Payment links');
    await p.tap(find.widgetWithText(ChoiceChip, 'Needs checking'));
    await p.settle(900);
    await p.shot('links-check');
    await p.tap(find.widgetWithText(ChoiceChip, 'All'));
    await p.press('Set up');
    await p.until(find.text('Let Razorpay tell us about payments'));
    await p.shot('gateway');
    await p.press('Change keys');
    await p.shot('gateway-form');
    await p.back();
    await p.press('New payment link');
    await p.tap(inSheet(find.text('Customer')));
    await p.settle(1200);
    await p.tap(find.byType(ListTile).first);
    await p.type('Amount', '12.50');
    await p.shot('new-link');
    await p.press('Make payment link');
    await p.until(find.text('Send on WhatsApp'));
    await p.shot('send-link');
    await t.tap(find.byTooltip('Close'));
    await p.closed();
    await p.until(find.text('Send again'));
    await p.shot('links');
    await p.tap(find.text('Cancel link').first);
    await p.settle(1500);
    await p.shot('link-cancelled');
    expect(find.text('Cancelled'), findsWidgets);
    await p.back();

    // The same from a customer's khata and from a bill with money left on it.
    await p.tab('Khata');
    await p.settle(900);
    await p.press('Annapoorna Mess');
    await p.press('Payment link');
    await p.until(find.text('Payment link for Annapoorna Mess'));
    await p.shot('link-from-khata');
    await t.tap(find.byTooltip('Close'));
    await p.closed();
    await p.back();
    await p.tab('Bills');
    await p.settle(900);
    await p.tap(find.widgetWithText(ChoiceChip, 'Sales'));
    await p.settle(700);
    await p.tap(find.widgetWithText(ChoiceChip, 'Not paid'));
    await p.settle(900);
    await p.tap(find.byType(ListTile).first);
    await p.reach(find.text('Payment link'));
    await p.press('Payment link');
    await p.until(find.text('Make payment link'));
    await p.shot('link-from-bill');
  });

  Phone.run('office', 'm', (p) async {
    final t = p.t;
    await p.settle(12000);
    await p.login(login);
    await p.tab('More');
    await p.more('Staff');
    await p.press('Shifts and times');
    await p.settle(1200);
    await p.shot('shifts');
    await p.reach(find.text('Shifts'));
    await p.press('Shifts');
    await p.settle(900);
    await p.press('Add a shift');
    await p.type('Name', 'Night $tag');
    await p.shot('shift-form');
    await p.press('Save shift');
    await p.until(find.text('Night $tag'));
    await p.shot('shift-list');
    await p.tap(find.byTooltip('Remove Night $tag'));
    await p.press('Remove');
    await p.settle(1500);
    expect(find.text('Night $tag'), findsNothing);
    await t.tap(find.byTooltip('Close'));
    await p.closed();
    await p.tap(find.byType(ListTile).first);
    await p.settle(600);
    await p.shot('shift-day');
    await t.tap(find.byTooltip('Close'));
    await p.closed();
    await p.back();

    await p.more('Bill design');
    await p.press('Boxed');
    await p.tap(find.bySemanticsLabel('Wine'));
    await p.settle(300);
    await p.shot('bill-design-boxed');
    await down(p);
    await p.shot('bill-design-lower');
    await p.back();

    await p.more('Other software');
    await p.press('Make a key');
    await p.type('Which software is it for?', 'Test $tag');
    await p.press('Read and add');
    await p.shot('key-form');
    await p.press('Make key');
    await p.until(find.text('I have copied it'));
    await p.press('I have copied it');
    await p.closed();
    await p.until(find.text('Test $tag'));
    await p.shot('keys');
    await p.tap(find.descendant(of: find.widgetWithText(ListTile, 'Test $tag'), matching: find.text('Remove')));
    await p.press('Remove key');
    await p.settle(1500);
    expect(find.text('Test $tag'), findsNothing);
  });

  Phone.run('home', 'n', instead: [fileProvider.overrideWithValue((_) async => (name: 'not-ours.khata', bytes: utf8.encode('this is not a backup')))], (p) async {
    final t = p.t;
    await p.settle(18000);
    await p.login(login, home: 'Khata entries by day');
    await p.press('This business year');
    await p.settle(1200);
    await p.shot('home-year');
    await p.press('Choose dates');
    await p.settle(900);
    await p.shot('home-dates');
    await p.reach(find.text('Choose what shows on Home'));
    await p.press('Choose what shows on Home');
    await p.shot('home-choose');
    await p.tap(find.byTooltip('Move Latest entries up'));
    await p.press('Save');
    await p.closed();
    await p.reach(find.text('Choose what shows on Home'));
    await p.press('Choose what shows on Home');
    await p.tap(find.byTooltip('Move Latest entries down'));
    await p.press('Save');
    await p.closed();

    // A notification opens the screen it is about.
    await p.tap(find.byTooltip(RegExp('^Notifications')));
    await p.reach(find.textContaining('gave you'));
    await p.tap(find.textContaining('gave you').first);
    await p.until(find.text('Ratings'));
    await p.shot('from-notification');
    await p.back();
    await p.back();

    await p.tab('More');
    await p.more('Ratings');
    if (find.text('Hide these words').evaluate().isNotEmpty) {
      await p.tap(find.text('Hide these words').first);
      await p.until(find.text('Words hidden'));
      await p.tap(find.text('Show these words').first);
      await p.settle(1200);
    }
    await p.back();
    await p.more('Reports');
    await p.press('Downloads');
    await p.settle(900);
    await p.shot('downloads-backup');
    await p.press('Load a backup');
    await p.press('Choose the .khata file');
    await p.settle(500);
    await p.tap(find.descendant(of: find.byType(SaveButton<Map<String, dynamic>>), matching: find.text('Load backup')));
    await p.settle(2000);
    await p.shot('not-a-backup');
    await t.tap(find.byTooltip('Close'));
    await p.closed();
    await p.back();
    await p.reach(find.text('Monthly report'));
    await p.press('Monthly report');
    await p.settle(1500);
    await p.shot('month-report');
    await p.back();
    await p.back();
    await p.more('Shop details');
    await p.t.ensureVisible(find.text('Make a report for each month'));
    await p.settle(500);
    await p.shot('rules');
    await p.back();
    await p.tab('Items');
    await p.settle(900);
    await p.reach(find.widgetWithText(ListTile, 'Ponni rice'));
    await p.press('Ponni rice');
    await p.until(find.text('Which supplier is cheaper'));
    await p.t.ensureVisible(find.text('Which supplier is cheaper'));
    await p.settle(400);
    await p.shot('item-suppliers');
  });

  // Needs a backup made by this login: --dart-define=BACKUP=<file.khata>. It leaves a copy of the shop behind, to be deleted.
  if (backup.isEmpty) return;
  Phone.run('restore', 'r', instead: [fileProvider.overrideWithValue((_) async => (name: 'shop.khata', bytes: File(backup).readAsBytesSync()))], (p) async {
    await p.login(login);
    await p.tab('More');
    await p.more('Reports');
    await p.press('Downloads');
    await p.press('Load a backup');
    await p.press('Choose the .khata file');
    await p.settle(500);
    await p.tap(find.descendant(of: find.byType(SaveButton<Map<String, dynamic>>), matching: find.text('Load backup')));
    await p.until(find.text('Open this shop'));
    await p.shot('backup-loaded');
    await p.press('Open this shop');
    await p.settle(2500);
    await p.shot('copy-more');
    await p.tab('Home');
    await p.until(find.text('Cash in hand'));
    await p.shot('copy-home');
    await p.tab('Khata');
    await p.until(find.text('Annapoorna Mess'));
    await p.shot('copy-khata');
  });
}
