import { STAFF_KEYS, authFetch } from './session';

/** Same lists as the server (company-contacts.entities.ts). */
export const COMPANY_TYPES = ['Insurance company', 'Bank / NBFC', 'Partner portal (POSP)', 'Vehicle dealer', 'Garage / Surveyor', 'RTO / Government', 'Supplier / Vendor', 'Other'];
export const CONTACT_PURPOSES = ['Quotation', 'Policy issue', 'Renewal', 'Endorsement / Correction', 'Inspection', 'Claims', 'Payment / Commission', 'Loan processing', 'Portal / Technical support', 'Escalation', 'Other'];

export interface CompanyContactInput {
  name: string; role: string; company: string; companyType: string; purposes: string[]; phone: string; email: string;
  altPhone?: string | null; branch?: string | null; ourCode?: string | null; notes?: string | null; isActive?: boolean;
}
export interface CompanyContact extends CompanyContactInput { id: string; isActive: boolean; createdByName: string; updatedByName: string | null; updatedAt: string }

const PATH = '/company-contacts';
export const companyContactsApi = {
  list: () => authFetch<CompanyContact[]>(STAFF_KEYS, PATH),
  create: (body: CompanyContactInput) => authFetch<CompanyContact>(STAFF_KEYS, PATH, { method: 'POST', body }),
  update: (id: string, body: CompanyContactInput) => authFetch<CompanyContact>(STAFF_KEYS, `${PATH}/${id}`, { method: 'PUT', body }),
  remove: (id: string) => authFetch(STAFF_KEYS, `${PATH}/${id}`, { method: 'DELETE' }),
};
