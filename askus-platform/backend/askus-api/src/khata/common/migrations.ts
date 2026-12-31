import { AddKhata1800000000001 } from '../../migrations/1800000000001-AddKhata';
import { AddKhataShopOperations1800000000002 } from '../../migrations/1800000000002-AddKhataShopOperations';
import { AddKhataGrowth1800000000003 } from '../../migrations/1800000000003-AddKhataGrowth';
import { AddKhataBillDueDates1800000000004 } from '../../migrations/1800000000004-AddKhataBillDueDates';
import { AddKhataVariantsCouponsApprovals1800000000005 } from '../../migrations/1800000000005-AddKhataVariantsCouponsApprovals';
import { AddKhataVariantOrder1800000000006 } from '../../migrations/1800000000006-AddKhataVariantOrder';
import { TightenKhataAccess1800000000007 } from '../../migrations/1800000000007-TightenKhataAccess';
import { AddKhataEverydayExtras1800000000008 } from '../../migrations/1800000000008-AddKhataEverydayExtras';
import { AddKhataMoreForShops1800000000009 } from '../../migrations/1800000000009-AddKhataMoreForShops';

/** Only for a developer's computer, where the other tables are made from the entities and no migrations run. */
export const KHATA_MIGRATIONS = [
  AddKhata1800000000001,
  AddKhataShopOperations1800000000002,
  AddKhataGrowth1800000000003,
  AddKhataBillDueDates1800000000004,
  AddKhataVariantsCouponsApprovals1800000000005,
  AddKhataVariantOrder1800000000006,
  TightenKhataAccess1800000000007,
  AddKhataEverydayExtras1800000000008,
  AddKhataMoreForShops1800000000009,
];
