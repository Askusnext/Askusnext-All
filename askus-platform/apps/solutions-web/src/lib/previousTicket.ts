import dayjs from 'dayjs';
import { fromInsuranceDetails } from '../components/InsuranceCoverFields';
import type { Ticket } from '../types';

const POLICY_TYPE: Record<string, string> = { Comprehensive: 'Comprehensive', 'Third Party': 'ThirdParty', 'Own Damage': 'OwnDamage', Bundled: 'Bundled' };
const day = (v?: string | null) => (v ? dayjs(v) : undefined);

/**
 * Last year's insurance work item as the values of a new one. The policy issued then is the previous policy now. Left for staff
 * to fill in: the new premium, whether a claim was made or the vehicle changed hands since, and who does this year's work.
 */
export function fromPreviousTicket(t: Ticket): Record<string, unknown> {
  const [make, ...model] = (t.vehicleName ?? '').split(' ');
  const [old, issued] = [t.policy, t.newPolicy];
  const {
    claimMade: _claim, ownershipTransfer: _transfer, previousOwnerName: _n, previousOwnerAddress: _a, previousOwnerCity: _c, previousOwnerPincode: _p, previousOwnerPhone: _ph,
    ...details
  } = t.insuranceDetails ? fromInsuranceDetails(t.insuranceDetails) : {} as Record<string, unknown>;
  const expiry = issued?.expiryDate ?? old?.expiryDate;
  const left = expiry ? dayjs(expiry).diff(dayjs().startOf('day'), 'day') : null;
  // A long third party cover can outlast the policy issued last year.
  const tp = [t.insuranceDetails?.tpExpiryDate, issued?.expiryDate].filter((d): d is string => !!d).sort().pop();
  const all: Record<string, unknown> = {
    ...details,
    make, model: model.join(' '), ownerName: t.customerName, mobile: t.customerMobile,
    insurer: issued?.insurer ?? old?.insurer,
    policyType: POLICY_TYPE[issued?.coverType ?? ''] ?? old?.policyType,
    // An issued policy is described by its own figures only, never by the one before it.
    policyNumber: issued ? issued.policyNumber : old?.policyNumber,
    idv: issued ? issued.idv : old?.idv,
    ncb: issued?.ncbPercent ?? old?.ncbPercent,
    startDate: day(issued ? issued.startDate : old?.startDate), expiryDate: day(expiry), tpExpiryDate: day(tp),
    insuranceStatus: left === null ? undefined : left < 0 ? 'Expired' : left <= 30 ? 'ExpiringSoon' : 'Active',
    lastInsuranceAmount: issued ? issued.totalPremium : old?.lastInsuranceAmount,
    dummyValues: issued ? undefined : old?.dummyValues === true ? 'Yes' : old?.dummyValues === false ? 'No' : undefined,
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => !isBlank(v)));
}

export const isBlank = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
