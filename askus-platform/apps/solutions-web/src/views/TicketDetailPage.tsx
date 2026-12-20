import React, { useState } from 'react';
import {
  Card, Tabs, Button, Select, Descriptions, Tag, Upload,
  Input, InputNumber, DatePicker, Form, message, Spin,
} from 'antd';
import { UploadOutlined, DeleteOutlined, EditOutlined, EyeOutlined, SaveOutlined, CloseOutlined } from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { useTicket, useMutation } from '../hooks';
import { api } from '../api/mockApi';
import { STATUS_OPTIONS, WorkflowSteps, StatusBadge, PriorityTag, InsuranceStatusTag, PaymentStatusTag, DocStatus, AvatarInitials } from '../components/shared';
import type { Ticket, TicketStatus } from '../types';
import { askComment } from '../components/askComment';
import { typeLabel } from '../components/workItemTypes';
import { FILE_KIND_LABEL, MIN_EXPIRED_PHOTOS, openWorkItemFile, uploadWorkItemFile, type WorkItemFileKind } from '../api/workItemFiles';
import DeleteWorkItemButton from '../components/DeleteWorkItemButton';
import PaymentLinkPanel from '../components/PaymentLinkPanel';
import QuotationComparisonEditor from '../components/QuotationComparisonEditor';
import QuotationCustomerView from '../components/QuotationCustomerView';
import { EMPLOYMENT_LABEL, SALARY_MODE_LABEL } from '../components/LoanDetailsFields';
import { isPolicyExpired } from '../components/InsuranceCoverFields';
import { isAdminRole } from '../access';
import { useAppSelector } from '../store';
import type { Dayjs } from 'dayjs';
import NewPolicyDetails from '../components/NewPolicyDetails';
import DocBox from '../components/DocBox';
import { missingNewPolicy } from '../lib/newPolicy';
import { askClose, askExpiry, cashbackText, suggestExpiry } from '../components/askClose';

const STATUS_OPTS = STATUS_OPTIONS;

/* ── tiny reusable view row ──────────────────────────────────────────── */
function VRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ display:'flex', padding:'7px 0', borderBottom:'1px solid #f0f0f0', gap:8 }}>
      <span style={{ fontSize:14, color:'#111827', minWidth:140, flexShrink:0 }}>{label}</span>
      <span style={{ fontSize:15, fontWeight:700, color:'#000', flex:1 }}>{value ?? '—'}</span>
    </div>
  );
}

/* ── section header used in edit mode ───────────────────────────────── */
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize:14, fontWeight:700, color:'#1565C0', letterSpacing:0.3,
      borderBottom:'1px solid #e8f0fe', paddingBottom:8, marginBottom:14, marginTop:4 }}>
      {children}
    </div>
  );
}

export default function TicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { ticket, loading, refetch } = useTicket(id!);
  const navigate = useNavigate();
  const canAssign = isAdminRole(useAppSelector((s) => s.auth.user?.role));

  /* status-only quick update */
  const [newStatus, setNewStatus] = useState('');

  /* record payment */
  const [payMode, setPayMode] = useState<NonNullable<Ticket['payment']['paymentMode']>>('UPI');
  const [payRef, setPayRef] = useState('');

  /* comment */
  const [comment, setComment] = useState('');
  const { mutate: addCommentFn, loading: commenting } = useMutation(api.addComment);

  /* ── guards ─────────────────────────────────────────────────────── */
  if (loading) return <Spin size="large" style={{ display:'block', margin:'80px auto' }} />;
  if (!ticket) return <div style={{ padding:40, color:'#111827' }}>Work item not found</div>;

  const expiryDays = Math.ceil((new Date(ticket.policy.expiryDate).getTime() - Date.now()) / 86400000);
  const isInsurance = ticket.ticketType === 'Insurance';
  // The saved details of a non-insurance item, whichever kind it is.
  const typeData = (ticket.newInsuranceTicketData ?? ticket.loanTicketData ?? ticket.creditCardTicketData ?? ticket.dailyActivityTicketData ?? ticket.generalTicketData ?? ticket.supportTicketData ?? ticket.o2TaxiTicketData) as Record<string, unknown> | null | undefined;
  const fieldName = (k: string) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
  const hasIns = ticket.documents.some(d => d.type === 'Insurance');
  const fileKinds: WorkItemFileKind[] = ticket.ticketType === 'Insurance' ? ['Insurance', 'RC', 'Aadhaar', 'PAN', 'VehiclePhoto']
    : ticket.ticketType === 'Loans' ? ['SalarySlip', 'BankStatement', 'Aadhaar', 'PAN', 'ITR', 'IncomeProof', 'Other']
    : ticket.ticketType === 'NewInsurance' ? ['RC', 'Aadhaar', 'PAN', 'VehiclePhoto']
    : ticket.ticketType === 'CCBillPayment' || ticket.ticketType === 'CCSwipe' ? ['Aadhaar', 'CardImage', 'Other'] : ['Other'];
  const photoCount = ticket.documents.filter(d => d.type === 'VehiclePhoto').length;
  const quote = ticket.newInsuranceTicketData;
  const policyExpired = isPolicyExpired(isInsurance ? ticket.policy.expiryDate : quote?.previousExpiry);
  const details = ticket.insuranceDetails;

  const handleStatusSave = async () => {
    if (!newStatus || newStatus === ticket.status) return;
    const closing = newStatus === 'Closed' && !['General', 'DailyActivity'].includes(ticket.ticketType);
    if (closing && (ticket.ticketType === 'Insurance' || Number(ticket.payment?.amount) > 0) && ticket.payment?.paymentStatus !== 'Paid') { message.error('Record the payment as Paid before closing this work item.'); return; }
    if (closing && ticket.ticketType === 'Insurance') {
      const missing = missingNewPolicy(ticket.newPolicy);
      if (missing.length) { message.error(`Fill in the New Policy Details before closing: ${missing.join(', ')}.`); return; }
    }
    const closed = closing ? await askClose(`Close ${ticket.ticketNumber}`, ticket.ticketType === 'Insurance' ? ticket.newPolicy?.expiryDate ?? ticket.policy?.expiryDate ?? '' : undefined, ticket.referredByName, ticket.ticketType !== 'Insurance') : null;
    const resolving = newStatus === 'Resolved' && ticket.ticketType === 'Insurance';
    const resolved = resolving ? await askExpiry(`Resolve ${ticket.ticketNumber}`, suggestExpiry(ticket.policy?.expiryDate ?? '', ticket.insuranceDetails?.planDurationYears ?? 1)) : null;
    const note = closing ? closed?.note : resolving ? resolved?.note : await askComment('Change status', 2000);
    if (!note) return;
    try {
      await api.updateTicketStatus(ticket.id, newStatus, note, closed?.cashback, closed?.renewalDate ?? resolved?.renewalDate);
      message.success('Status updated');
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not change the status');
    }
    refetch();
  };

  const handleExpiry = async () => {
    const entered = await askExpiry('Update policy expiry', suggestExpiry(ticket.policy.expiryDate, ticket.insuranceDetails?.planDurationYears ?? 1), false);
    if (!entered) return;
    try {
      await api.updateTicketStatus(ticket.id, ticket.status, undefined, undefined, entered.renewalDate);
      message.success('Policy expiry updated');
      refetch();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not update the expiry date');
    }
  };

  const handleComment = async () => {
    if (!comment.trim()) return;
    await addCommentFn(ticket.id, comment);
    setComment('');
    refetch();
  };

  const handleUpload = async (file: File, type: WorkItemFileKind) => {
    try {
      await uploadWorkItemFile(ticket.id, file, type);
      message.success(`${FILE_KIND_LABEL[type]} uploaded`);
      refetch();
    } catch (err) {
      message.error((err as Error).message || 'Upload failed');
    }
    return false;
  };

  const viewDocument = (doc: Ticket['documents'][number]) => {
    // Files attached before private storage still have a direct link.
    if (doc.fileUrl) { window.open(doc.fileUrl, '_blank', 'noopener'); return; }
    openWorkItemFile(ticket.id, doc.id).catch((err) => message.error((err as Error).message || 'Could not open the file'));
  };

  const handleMarkPaid = async () => {
    // Same rule as the server: an insurance premium paid other than by cash or cheque needs the transaction ID and a screenshot.
    if (isInsurance && !['Cash', 'Cheque'].includes(payMode)) {
      if (!payRef.trim() && !ticket.payment.transactionId) { message.error('Enter the transaction ID.'); return; }
      if (!ticket.documents.some((d) => d.type === 'PaymentProof')) { message.error("Attach the screenshot of the customer's payment."); return; }
    }
    try {
      await api.updatePayment(ticket.id, { paymentStatus: 'Paid', paymentMode: payMode, transactionId: payRef.trim() || ticket.payment.transactionId });
      message.success('Payment marked as paid');
      refetch();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not record the payment');
    }
  };

  const handlePayOnline = async () => {
    try {
      const order = await api.createPaymentOrder(ticket.id);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const CashfreeCtor = (window as any).Cashfree;
      if (!CashfreeCtor) {
        message.error('Payment SDK not loaded. Please refresh and try again.');
        return;
      }
      const cashfree = CashfreeCtor({ mode: order.env === 'production' ? 'production' : 'sandbox' });
      await cashfree.checkout({
        paymentSessionId: order.paymentSessionId,
        redirectTarget: '_modal',
      });
      // After the modal closes, verify the payment status with the backend.
      const result = await api.verifyPaymentOrder(ticket.id, order.orderId);
      if (result.paymentStatus === 'Paid') {
        message.success('Payment successful');
      } else {
        message.warning('Payment not completed');
      }
      refetch();
    } catch (err) {
      message.error((err as Error).message || 'Payment failed');
    }
  };

  /* ── shared form field style ────────────────────────────────────── */
  const fw = { width: '100%' };
  const fl: React.CSSProperties = { fontSize: 13, color: '#111827' };
  const grid2: React.CSSProperties = { display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(240px, 1fr))', gap:'0 16px' };

  /* ── VIEW-mode tab content ──────────────────────────────────────── */
  const viewTabs = [
    {
      key: 'vehicle', label: 'Vehicle',
      children: (
        <div>
          <SectionTitle>🚗 Vehicle Details</SectionTitle>
          <VRow label="Vehicle Type" value={details?.vehicleType ?? undefined} />
          <VRow label="Usage" value={details?.vehicleUsage ?? undefined} />
          <VRow label="Registration Date" value={details?.registrationDate ? dayjs(details.registrationDate).format('DD/MM/YYYY') : undefined} />
          <VRow label="Manufactured" value={details?.manufactureMonth ? dayjs(`${details.manufactureMonth}-01`).format('MM/YYYY') : undefined} />
          <VRow label="Owner Type" value={details?.ownerType ?? undefined} />
          <VRow label="Registration No." value={<strong>{ticket.vehicleRegNo}</strong>} />
          <VRow label="Work Item Type" value={ticket.ticketType} />
          <VRow label="Vehicle" value={ticket.vehicleName} />
          <VRow label="Variant" value={details?.variant ?? undefined} />
          <VRow label="Fuel Type" value={details?.fuelType ?? undefined} />
          <VRow label="Colour" value={details?.vehicleColour ?? undefined} />
          <VRow label="Chassis No." value={details?.chassisNumber ?? undefined} />
          <VRow label="Engine No." value={details?.engineNumber ?? undefined} />
          <div style={{ marginTop:14 }}>
            <SectionTitle>👤 Owner Details</SectionTitle>
          </div>
          <VRow label="Owner Name" value={ticket.customerName} />
          <VRow label="Mobile" value={ticket.customerMobile} />
          <VRow label="Address" value={details?.ownerAddress ?? undefined} />
          <VRow label="City" value={details?.ownerCity ?? undefined} />
          <VRow label="Pincode" value={details?.ownerPincode ?? undefined} />
        </div>
      ),
    },
    {
      key: 'insurance', label: 'Previous Insurance',
      children: (
        <div>
          <SectionTitle>🛡️ Previous Insurance Details</SectionTitle>
          <VRow label="Insurer" value={<strong>{ticket.policy.insurer}</strong>} />
          <VRow label="Policy Type" value={ticket.policy.policyType} />
          <VRow label="Policy No." value={ticket.policy.policyNumber} />
          <VRow label="IDV" value={ticket.policy.idv ? `₹${ticket.policy.idv.toLocaleString('en-IN')}` : undefined} />
          <VRow label="NCB %" value={`${ticket.policy.ncbPercent}%`} />
          <VRow label="Previous Insurance Amount" value={ticket.policy.lastInsuranceAmount ? `₹${ticket.policy.lastInsuranceAmount.toLocaleString('en-IN')}` : undefined} />
          <VRow label="Dummy Values" value={ticket.policy.dummyValues === undefined ? undefined : ticket.policy.dummyValues ? 'Yes' : 'No'} />
          <VRow label="Start Date" value={new Date(ticket.policy.startDate).toLocaleDateString('en-IN')} />
          <VRow label="Expiry Date" value={
            <span style={{ color: expiryDays <= 0 ? '#cf1322' : expiryDays <= 30 ? '#d46b08' : undefined, fontWeight: expiryDays <= 30 ? 600 : 400 }}>
              {new Date(ticket.policy.expiryDate).toLocaleDateString('en-IN')}
              {expiryDays <= 0 ? ' (Expired)' : expiryDays <= 30 ? ` · ${expiryDays}d left` : ''}
            </span>
          } />
          <VRow label="TP Expiry Date" value={details?.tpExpiryDate ? dayjs(details.tpExpiryDate).format('DD/MM/YYYY') : undefined} />
          <VRow label="Claim Made" value={details?.claimMade == null ? undefined : details.claimMade ? 'Yes' : 'No'} />
          <VRow label="Ownership Transfer" value={details?.ownershipTransfer == null ? undefined : details.ownershipTransfer ? 'Yes' : 'No'} />
          <VRow label="Renewal Date" value={ticket.policy.expiryDate ? new Date(ticket.policy.expiryDate).toLocaleDateString('en-IN') : undefined} />
          <VRow label="Insurance Status" value={<InsuranceStatusTag status={ticket.policy.insuranceStatus} />} />
        </div>
      ),
    },
    {
      key: 'payment', label: 'Payment',
      children: (
        <div>
          <SectionTitle>💳 Payment Details</SectionTitle>
          <VRow label="Amount" value={`₹${ticket.payment.amount.toLocaleString('en-IN')}`} />
          {!isInsurance && <VRow label="Status" value={<PaymentStatusTag status={ticket.payment.paymentStatus} />} />}
          <VRow label="Chosen insurer" value={ticket.payment.insurer} />
          <VRow label="Mode" value={ticket.payment.paymentMode} />
          <VRow label="Transaction ID" value={ticket.payment.transactionId} />
          <VRow label="Paid On" value={ticket.payment.paidAt ? new Date(ticket.payment.paidAt).toLocaleDateString('en-IN') : undefined} />
          {isInsurance && ticket.payment.paymentStatus === 'Paid' && ticket.documents.some((d) => d.type === 'PaymentProof') && (
            <VRow label="Payment screenshot" value={<DocBox ticket={ticket} kind="PaymentProof" onChanged={refetch} short hint="" />} />
          )}

          {ticket.payment.paymentStatus !== 'Paid' && <PaymentLinkPanel ticket={ticket} onSaved={refetch} />}

          {ticket.payment.paymentStatus !== 'Paid' && (
            <div style={{ marginTop:16, background:'#fafafa', border:'1px solid #f0f0f0', borderRadius:8, padding:14 }}>
              <div style={{ fontWeight:500, fontSize:15, marginBottom:12 }}>Record payment</div>
              <div style={{ ...grid2, marginBottom:10 }}>
                <div>
                  <div style={{ fontSize:14, color:'#111827', marginBottom:4 }}>Payment mode</div>
                  <Select style={fw} value={payMode} onChange={setPayMode}>
                    {['UPI','NEFT','Cash','Cheque','Card'].map(m => <Select.Option key={m} value={m}>{m}</Select.Option>)}
                  </Select>
                </div>
                <div>
                  <div style={{ fontSize:14, color:'#111827', marginBottom:4 }}>Transaction ID</div>
                  <Input placeholder="UTR / ref number" value={payRef} onChange={e => setPayRef(e.target.value)} />
                </div>
              </div>
              {isInsurance && (
                <div style={{ marginBottom:10 }}>
                  <div style={{ fontSize:14, color:'#111827', marginBottom:4 }}>
                    Payment screenshot{!['Cash', 'Cheque'].includes(payMode) && <span style={{ color:'#dc2626' }}> *</span>}
                  </div>
                  <DocBox ticket={ticket} kind="PaymentProof" onChanged={refetch} short hint="Screenshot of the customer's payment (JPG, PNG or PDF, up to 10 MB)" />
                </div>
              )}
              <Button type="primary" size="small" onClick={handleMarkPaid}>
                Mark as paid
              </Button>
              {ticket.payment.amount > 0 && (
                <Button type="primary" size="small" style={{ marginLeft:8 }} onClick={handlePayOnline}>
                  Pay online ₹{ticket.payment.amount.toLocaleString('en-IN')}
                </Button>
              )}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'documents', label: 'Documents',
      children: (
        <div>
          <SectionTitle>📎 Documents</SectionTitle>
          {ticket.documents.length === 0 && (
            <div style={{ background:'#fff7e6', border:'1px solid #ffd591', borderRadius:8, padding:'10px 14px', fontSize:14, color:'#92400e', marginBottom:14 }}>
              No documents attached yet.
            </div>
          )}
          {policyExpired && (
            <div style={{ fontSize:14, fontWeight:600, marginBottom:12, color: photoCount >= MIN_EXPIRED_PHOTOS ? '#166534' : '#b91c1c' }}>
              Insurance expired: {photoCount} of at least {MIN_EXPIRED_PHOTOS} vehicle photos
            </div>
          )}
          {ticket.documents.map(doc => (
            <div key={doc.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 12px', background:'#f8f8f8', borderRadius:8, marginBottom:8 }}>
              <Tag color="blue">{FILE_KIND_LABEL[doc.type] ?? doc.type}</Tag>
              <span style={{ flex:1, fontSize:14 }}>{doc.fileName}</span>
              <span style={{ fontSize:13, color:'#111827' }}>{(doc.fileSizeBytes/1024/1024).toFixed(1)} MB</span>
              <Button size="small" onClick={() => viewDocument(doc)}>View</Button>
              <Button size="small" danger icon={<DeleteOutlined />}
                onClick={async () => { await api.deleteDocument(ticket.id, doc.id); refetch(); }} />
            </div>
          ))}
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginTop:14 }}>
            {fileKinds.map(type => (
              <Upload key={type} multiple={type === 'VehiclePhoto' || type === 'CardImage'} beforeUpload={file => { handleUpload(file, type); return false; }}
                showUploadList={false} accept={type === 'VehiclePhoto' || type === 'CardImage' ? '.jpg,.jpeg,.png,.webp' : '.pdf,.jpg,.jpeg,.png,.doc,.docx'}>
                <div style={{ border:'1.5px dashed #c5d8f5', borderRadius:10, padding:'18px 16px', textAlign:'center', cursor:'pointer', background:'#f4f8ff' }}>
                  <UploadOutlined style={{ fontSize:20, color:'#1565C0', marginBottom:6 }} />
                  <div style={{ fontSize:14, color:'#1565C0' }}>Upload {FILE_KIND_LABEL[type]}</div>
                  <div style={{ fontSize:13, color:'#111827' }}>{type === 'VehiclePhoto' || type === 'CardImage' ? 'JPG · PNG · WEBP' : 'PDF · JPG · PNG · DOC · DOCX'} · max 10 MB</div>
                </div>
              </Upload>
            ))}
          </div>
        </div>
      ),
    },
    {
      key: 'activity', label: 'Activity log',
      children: (
        <div>
          {[...ticket.activityLog].reverse().map(log => (
            <div key={log.id} style={{ display:'flex', gap:10, paddingBottom:12, borderBottom:'1px solid #f5f5f5', marginBottom:12 }}>
              <AvatarInitials name={log.performedByName} size={28} />
              <div>
                <div style={{ fontSize:14 }}><strong>{log.performedByName}</strong> {log.action}</div>
                {log.note && <div style={{ fontSize:14, color:'#111827', background:'#f8f8f8', padding:'6px 10px', borderRadius:6, marginTop:4 }}>{log.note}</div>}
                <div style={{ fontSize:13, color:'#111827', marginTop:3 }}>{new Date(log.createdAt).toLocaleString('en-IN')}</div>
              </div>
            </div>
          ))}
          <div style={{ marginTop:14, borderTop:'1px solid #f0f0f0', paddingTop:14 }}>
            <Input.TextArea rows={3} placeholder="Add a comment or note…" value={comment}
              onChange={e => setComment(e.target.value)} style={{ marginBottom:8 }} />
            <Button type="primary" size="small" loading={commenting} onClick={handleComment}>Post comment</Button>
          </div>
        </div>
      ),
    },
  ];

  const detailsTab = {
    key: 'details', label: 'Details',
    children: (
      <div>
        <SectionTitle>{typeLabel(ticket.ticketType)} Details</SectionTitle>
        {ticket.customerName && <VRow label="Customer" value={ticket.customerName} />}
        {ticket.customerMobile && <VRow label="Mobile" value={ticket.customerMobile} />}
        {Object.entries(typeData ?? {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => <VRow key={k} label={fieldName(k)} value={Array.isArray(v) ? v.join(', ') || '—' : String(v)} />)}
        <VRow label="Notes" value={ticket.internalNotes || undefined} />
      </div>
    ),
  };
  const coverTab = {
    key: 'cover', label: 'New Policy Details',
    children: (
      <div>
        <SectionTitle>🆕 New Cover Required (Details collected from customer)</SectionTitle>
        {isInsurance && ['Resolved', 'Closed'].includes(ticket.status) && (
          <Button size="small" style={{ marginBottom: 12 }} onClick={() => void handleExpiry()}>Update policy expiry</Button>
        )}
        {!details && <div style={{ fontSize:15, color:'#111827', marginBottom:12 }}>Not filled in yet. Use Edit to add them.</div>}
        <VRow label="Cover Type" value={details?.newCoverType} />
        <VRow label="New IDV" value={details?.newIdv ? `₹${details.newIdv.toLocaleString('en-IN')}` : undefined} />
        <VRow label="Net Premium" value={`₹${ticket.policy.netPremium.toLocaleString('en-IN')}`} />
        <VRow label="GST (18%)" value={`₹${ticket.policy.gst.toLocaleString('en-IN')}`} />
        <VRow label="Total Premium" value={<strong>₹{ticket.policy.totalPremium.toLocaleString('en-IN')}</strong>} />
        <VRow label="Preferred Insurers" value={details?.preferredInsurers.join(', ') || undefined} />
        <VRow label="Add-ons" value={details?.addOns.join(', ') || undefined} />
        <VRow label="Voluntary Deductible" value={details?.voluntaryDeductible != null ? (details.voluntaryDeductible ? `₹${details.voluntaryDeductible}` : 'None') : undefined} />
        <VRow label="Discount" value={details?.discountPercent != null ? `${details.discountPercent}%` : undefined} />
        <VRow label="Accident Covers" value={details?.accidentCovers?.join(', ') || undefined} />
        <VRow label="Accessories Cover" value={details?.accessoryCovers?.join(', ') || undefined} />
        {(details?.vehicleType === 'Bike' || details?.vehicleType === 'Car') && <VRow label="Plan Duration" value={details.planDurationYears ? `${details.planDurationYears} Year` : undefined} />}
        <div style={{ marginTop:14 }}><SectionTitle>👪 Nominee</SectionTitle></div>
        <VRow label="Name" value={details?.nominee?.fullName} />
        <VRow label="Relationship" value={details?.nominee?.relationship} />
        <VRow label="Age" value={details?.nominee?.age} />
      </div>
    ),
  };
  const newPolicyTab = {
    key: 'new-policy', label: 'New Policy Details',
    children: <NewPolicyDetails ticket={ticket} onSaved={refetch} />,
  };
  const premiumIntimationTab = {
    // Askus's own side-by-side of the insurers' quotes (commission, margin, offer): staff only.
    key: 'premium-intimation', label: 'Internal Quotes',
    children: <QuotationComparisonEditor ticket={ticket} onSaved={refetch} />,
  };
  const premiumIntimationCustomerTab = {
    key: 'premium-intimation-customer', label: 'Quote to Customer',
    children: (
      <QuotationCustomerView ticket={ticket} />
    ),
  };
  const loan = ticket.loanDetails;
  const rupees = (v?: number | null) => (v == null ? undefined : `₹${v.toLocaleString('en-IN')}`);
  const loanTabs = loan ? [
    { key: 'applicant', label: 'Applicant', children: (
      <div>
        <SectionTitle>👤 Personal Details</SectionTitle>
        <VRow label="Full Name" value={ticket.customerName} /><VRow label="Mobile" value={ticket.customerMobile} />
        <VRow label="Date of Birth" value={dayjs(loan.dateOfBirth).format('DD/MM/YYYY')} /><VRow label="Gender" value={loan.gender ?? undefined} />
        <VRow label="PAN" value={loan.panNumber} /><VRow label="Email" value={loan.email ?? undefined} />
        <VRow label="Address" value={`${loan.address}, ${loan.city}, ${loan.state} - ${loan.pincode}`} />
      </div>
    ) },
    { key: 'work', label: 'Employment', children: (
      <div>
        <SectionTitle>💼 Employment and Income</SectionTitle>
        <VRow label="Employment Type" value={EMPLOYMENT_LABEL[loan.employmentType]} /><VRow label="Monthly Income" value={rupees(loan.monthlyIncome)} />
        <VRow label="Employer / Business" value={loan.employerName ?? undefined} /><VRow label="Designation" value={loan.designation ?? undefined} />
        <VRow label="Experience" value={loan.workExperienceYears == null ? undefined : `${loan.workExperienceYears} years`} />
        <VRow label="Salary Paid By" value={loan.salaryPaymentMode ? SALARY_MODE_LABEL[loan.salaryPaymentMode] : undefined} /><VRow label="Salary Bank" value={loan.salaryBank ?? undefined} />
      </div>
    ) },
    { key: 'loan', label: 'Loan', children: (
      <div>
        <SectionTitle>🏦 Loan Required</SectionTitle>
        <VRow label="Loan Type" value={loan.loanType} /><VRow label="Amount" value={rupees(loan.amount)} /><VRow label="Tenure" value={`${loan.tenureMonths} months`} />
        <VRow label="Existing EMI" value={rupees(loan.existingEmi)} /><VRow label="Preferred Lender" value={loan.lender ?? undefined} /><VRow label="Purpose" value={loan.purpose ?? undefined} />
        <VRow label="Notes" value={ticket.internalNotes || undefined} />
      </div>
    ) },
  ] : null;

  // General and Daily Activity work is never paid for, so there is nothing for a Payment tab to track.
  const noPayment = ticket.ticketType === 'General' || ticket.ticketType === 'DailyActivity';
  const tabs = loanTabs ? [...loanTabs, ...viewTabs.filter((t) => t.key !== 'vehicle' && t.key !== 'insurance')] : isInsurance ? [viewTabs[0], { ...viewTabs[1], children: (<div>{viewTabs[1].children}<div style={{ marginTop: 24 }}>{coverTab.children}</div></div>) }, premiumIntimationTab, premiumIntimationCustomerTab, ...viewTabs.slice(2, -1), newPolicyTab, ...viewTabs.slice(-1)] : [detailsTab, ...viewTabs.filter((t) => t.key !== 'vehicle' && t.key !== 'insurance' && !(noPayment && t.key === 'payment'))];

  /* ═══════════════════════════════════════════════════════════════════ */
  return (
    <div>
      {/* ── Header ──────────────────────────────────────────────────── */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:12, marginBottom:16 }}>
        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
          <Button onClick={() => navigate('/tickets')}>← Back</Button>
          <div>
            <h2 style={{ margin:0, fontSize:18 }}>{ticket.ticketNumber} · {ticket.title}</h2>
            <p style={{ margin:0, color:'#111827', fontSize:14 }}>
              Created {new Date(ticket.createdAt).toLocaleDateString('en-IN')}
            </p>
          </div>
        </div>

        <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
          <>
              <Button icon={<EyeOutlined />} disabled>View</Button>
              {ticket.ticketType !== 'NewInsurance' && (
              <Button icon={<EditOutlined />} onClick={() => navigate(`/tickets/${ticket.id}/edit`)}>
                Edit
              </Button>
              )}
              <Select defaultValue={ticket.status} style={{ width:140 }} onChange={v => setNewStatus(v)}>
                {STATUS_OPTS.filter(o => o.value !== 'Closed' || canAssign || ticket.status === 'Closed').map(o => <Select.Option key={o.value} value={o.value}>{o.label}</Select.Option>)}
              </Select>
              <Button type="primary" onClick={handleStatusSave}>Save status</Button>
              <DeleteWorkItemButton id={ticket.id} number={ticket.ticketNumber} onDeleted={() => navigate('/tickets')}>Delete</DeleteWorkItemButton>
          </>
        </div>
      </div>

      {/* ── Workflow ─────────────────────────────────────────────────── */}
      <Card style={{ marginBottom:14, borderRadius:10 }} styles={{ body:{ padding:'14px 20px' } }}>
        <WorkflowSteps current={ticket.status as TicketStatus} />
      </Card>

      {/* ── Main 2-column layout ────────────────────────────────────── */}
      <div className="td-layout">

        {/* LEFT — view tabs OR edit form */}
        <Card style={{ borderRadius:10 }}>
          <Tabs items={tabs} />
        </Card>

        {/* RIGHT — sidebar (always visible) */}
        <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
          <Card size="small" title="Work item info" style={{ borderRadius:10 }}>
            {[
              ['Status',      <StatusBadge status={ticket.status as TicketStatus} />],
              ...(ticket.cashback ? [['Cashback', cashbackText(ticket.cashback)] as [string, string]] : []),
              ['Priority',    <PriorityTag priority={ticket.priority} />],
              ['Assigned to', ticket.assignedToName ?? '—'],
              ...(ticket.ticketType === 'Insurance' ? [['Referred by', ticket.referredByName ?? 'Direct customer']] : []),
              ['Due date',    ticket.dueDate ? new Date(ticket.dueDate).toLocaleDateString('en-IN') : '—'],
              ['Updated',     new Date(ticket.updatedAt).toLocaleDateString('en-IN')],
            ].map(([k, v]) => (
              <div key={k as string} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'5px 0', borderBottom:'1px solid #f5f5f5', fontSize:14 }}>
                <span style={{ color:'#111827' }}>{k}</span><span>{v}</span>
              </div>
            ))}
          </Card>

          {isInsurance && <>
          <Card size="small" title="Documents" style={{ borderRadius:10 }}>
            <DocStatus has={hasIns} label="Previous insurance copy" />
          </Card>

          <Card size="small" title="Previous insurance status" style={{ borderRadius:10 }}>
            <div style={{ fontSize:14 }}>
              <div style={{ display:'flex', justifyContent:'space-between', padding:'5px 0', borderBottom:'1px solid #f5f5f5' }}>
                <span style={{ color:'#111827' }}>Status</span>
                <InsuranceStatusTag status={ticket.policy.insuranceStatus} />
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', padding:'5px 0', borderBottom:'1px solid #f5f5f5' }}>
                <span style={{ color:'#111827' }}>Expiry</span>
                <span style={{ color: expiryDays <= 0 ? '#cf1322' : expiryDays <= 30 ? '#d46b08' : undefined, fontWeight:600 }}>
                  {new Date(ticket.policy.expiryDate).toLocaleDateString('en-IN')}
                </span>
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', padding:'5px 0' }}>
                <span style={{ color:'#111827' }}>Previous amount</span>
                <span style={{ fontWeight:600 }}>{ticket.policy.lastInsuranceAmount ? `₹${ticket.policy.lastInsuranceAmount.toLocaleString('en-IN')}` : '—'}</span>
              </div>
            </div>
          </Card>

          </>}

          <Card size="small" title="Quick actions" style={{ borderRadius:10 }}>
            <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
              <Button block size="small" onClick={() => message.success('Reminder sent to customer!')}>Send reminder</Button>
              {isInsurance && <>
              <Button block size="small" onClick={() => message.info('Renewal quote feature coming soon')}>Renewal quote</Button>
              <Button block size="small" onClick={() => message.info('Email sent!')}>Email policy copy</Button>
              </>}
              <Button block size="small" danger onClick={() => message.warning('Work item escalated')}>Escalate work item</Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
