typedef Json = Map<String, dynamic>;
List<T> listOf<T>(Object? raw, T Function(Json) make) => [for (final e in (raw as List? ?? const [])) make(e as Json)];

// Thin typed views over the server's JSON: no copying and no generated code.
extension type Shop(Json j) {
  String get id => j['id'] as String;
  String get name => j['name'] as String;
  String get role => j['role'] as String;
  bool get owner => role == 'OWNER';
  /// What this person may do: entries, bills, items, orders, money, reports, staff, shop, approve.
  /// The server decides; the app only hides what would be refused.
  bool can(String what) => owner || (j['permissions'] as List? ?? const []).contains(what);
  String get roleName => j['roleName'] as String? ?? roleLabel[role]!;
  String? get upiId => j['upiId'] as String?;
  String? get stateCode => j['stateCode'] as String?;
  String? get logoId => j['logoFileId'] as String?;
  bool get allowNegativeStock => j['allowNegativeStock'] == true;
  String get base => '/businesses/$id';
}

const roleLabel = {'OWNER': 'Owner', 'MANAGER': 'Manager', 'STAFF': 'Staff'};
const businessTypes = {
  'RETAILER': ('Retailer', 'Sells to people for their own use'), 'WHOLESALER': ('Wholesaler', 'Sells in bulk to other shops'), 'MANUFACTURER': ('Manufacturer', 'Makes goods and sells them'),
  'DISTRIBUTOR': ('Distributor', 'Supplies a brand’s goods to shops'), 'SERVICES': ('Services', 'Repairs, salon, tuition and other work'), 'OTHER': ('Other', 'Anything else'),
};

extension type Party(Json j) {
  String get id => j['id'] as String;
  String get name => j['name'] as String;
  bool get customer => j['type'] == 'CUSTOMER';
  String? get mobile => j['mobile'] as String?;
  String? get stateCode => j['stateCode'] as String?;
  /// The day a payment is due: what they promised, or else the due date of their oldest unpaid bill.
  String? get dueDate => j['dueDate'] as String?;
  String? get promisedOn => j['promisedOn'] as String?;
  int? get creditLimit => j['creditLimitPaise'] as int?;
  int get balance => j['balancePaise'] as int;
  String? get priceListId => j['priceListId'] as String?;
  List<String> get tags => [...(j['tags'] as List? ?? const []).cast<String>()];
  bool get archived => j['archivedAt'] != null;
}

extension type Entry(Json j) {
  String get id => j['id'] as String;
  bool get gave => j['kind'] == 'GAVE';
  int get amount => j['amountPaise'] as int;
  int get balance => j['balancePaise'] as int;
  String get date => j['entryDate'] as String;
  String? get note => j['note'] as String?;
  String? get mode => j['mode'] as String?;
  String? get billId => j['billId'] as String?;
  String? get fileId => j['fileId'] as String?;
}

extension type Item(Json j) {
  String get id => j['id'] as String;
  String get name => j['name'] as String;
  String get unit => j['unit'] as String;
  String? get hsn => j['hsn'] as String?;
  String? get barcode => j['barcode'] as String?;
  String? get photoId => j['photoFileId'] as String?;
  bool get product => j['kind'] == 'PRODUCT';
  bool get online => j['online'] == true;
  bool get trackBatches => j['trackBatches'] == true;
  int get sale => j['salePricePaise'] as int;
  int get buy => j['purchasePricePaise'] as int;
  int get stock => j['stockMilli'] as int;
  int get lowAt => j['lowStockMilli'] as int;
  int get orderQty => j['reorderMilli'] as int? ?? 0;
  int get gstBps => j['gstBps'] as int;
  bool get taxInclusive => j['taxInclusive'] as bool;
  bool get low => product && stock <= lowAt && (lowAt > 0 || stock < 0);
  /// An item that comes in sizes or colours belongs to a set, and [options] says which one it is.
  String? get groupId => j['groupId'] as String?;
  String? get groupName => j['groupName'] as String?;
  List<String> get options => [...(j['options'] as List? ?? const []).cast<String>()];
}

extension type ItemGroup(Json j) {
  String get id => j['id'] as String;
  String get name => j['name'] as String;
  List<String> get optionNames => (j['optionNames'] as List).cast<String>();
  List<Item> get items => listOf(j['items'], Item.new);
}

/// What a coupon takes off: a percentage up to a limit, or an amount.
extension type Coupon(Json j) {
  String get code => j['code'] as String;
  int? get percentBps => j['percentBps'] as int?;
  int? get amount => j['amountPaise'] as int?;
  int? get most => j['maxPaise'] as int?;
  int get least => j['minBillPaise'] as int? ?? 0;
}

const billLabel = {'SALE': 'Sale', 'PURCHASE': 'Purchase', 'SALE_RETURN': 'Sale return', 'PURCHASE_RETURN': 'Purchase return', 'ESTIMATE': 'Estimate'};

extension type Bill(Json j) {
  String get id => j['id'] as String;
  String get type => j['type'] as String;
  String get label => billLabel[type]!;
  String get number => j['number'] as String;
  String get partyName => j['partyName'] as String;
  String? get partyId => j['partyId'] as String?;
  String get date => j['billDate'] as String;
  int get total => j['totalPaise'] as int;
  int get paid => j['paidPaise'] as int;
  int get left => total - paid;
  bool get cancelled => j['cancelledAt'] != null;
}

extension type Employee(Json j) {
  String get id => j['id'] as String;
  String get name => j['name'] as String;
  bool get monthly => j['salaryType'] == 'MONTHLY';
  int get salary => j['salaryPaise'] as int;
  int get due => j['duePaise'] as int;
  String? get status => j['status'] as String?;
  String get joinedOn => j['joinedOn'] as String;
}
