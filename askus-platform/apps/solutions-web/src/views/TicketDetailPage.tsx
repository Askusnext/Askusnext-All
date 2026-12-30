import React, { useRef, useState } from 'react';
import { policyExpiry } from '../lib/policyExpiry';
import {
  Alert, Card, ConfigProvider, Tabs, Button, Select, Descriptions, Tag, Upload,
  Input, InputNumber, DatePicker, Form, message, Spin, Space, Checkbox,
} from 'antd';
import { UploadOutlined, DeleteOutlined, EditOutlined, EyeOutlined, SaveOutlined, CloseOutlined } from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { useTicket, useMutation } from '../hooks';
import { api } from '../api/mockApi';
import { STATUS_OPTIONS, statusLabel, WorkflowSteps, StatusBadge, PriorityTag, InsuranceStatusTag, ExpiryTag, PaymentStatusTag, DocStatus, AvatarInitials } from '../components/shared';
import type { Ticket, TicketStatus } from '../types';
import { askComment } from '../components/askComment';
import { typeLabel } from '../components/workItemTypes';
import { EXCEL_ACCEPT, isExcelName } from '../lib/fileTypes';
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
import { SectionTitle, VRow, sectionize } from '../components/DetailSections';
import QuickActions from '../components/QuickActions';
import { askLost } from '../components/askLost';
import { ownerProblem, requiresPaymentCollection, ticketClosureProblem, ticketLostProblem, ticketResolveProblem } from '../lib/ticketClosure';
import PolicyLinks from '../components/PolicyLinks';
import PaymentCollected from '../components/PaymentCollected';
import { askClose, askExpiry, cashbackText, suggestExpiry } from '../components/askClose';

const STATUS_OPTS = STATUS_OPTIONS;

export default function TicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { ticket, loading, refetch } = useTicket(id!);
  const navigate = useNavigate();
  const canAssign = isAdminRole(useAppSelector((s) => s.auth.user?.role));
  // Askus Partners follow what they raised: they comment and add files, and staff do the rest (the API enforces it).
  const isPartner = useAppSelector((s) => s.auth.user?.role) === 'Agent';

  /* status-only quick update */
  const uploads = useRef<Promise<unknown>>(Promise.resolve());
  const [newStatus, setNewStatus] = useState('');

  /* record payment */
  const [payMode, setPayMode] = useState<NonNullable<Ticket['payment']['paymentMode']>>('UPI');
  const [payRef, setPayRef] = useState('');

  /* comment */
  const [comment, setComment] = useState('');
  const [amountsOnly, setAmountsOnly] = useState(false);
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
  const fileKinds: WorkItemFileKind[] = ticket.ticketType === 'Insurance' ? ['Insurance', 'RC', 'Aadhaar', 'PAN', 'VehiclePhoto', 'Other']
    : ticket.ticketType === 'Loans' ? ['SalarySlip', 'BankStatement', 'Aadhaar', 'PAN', 'ITR', 'IncomeProof', 'Other']
    : ticket.ticketType === 'NewInsurance' ? ['RC', 'Aadhaar', 'PAN', 'VehiclePhoto', 'Other']
    : ticket.ticketType === 'CCBillPayment' || ticket.ticketType === 'CCSwipe' ? ['Aadhaar', 'CardImage', 'Other'] : ['Other'];
  // Quotations used to be saved as an internal PDF too; it is no longer made, and older ones are not listed.
  const documents = ticket.documents.filter((d) => d.type !== 'QuotationComparison');
  const photoCount = ticket.documents.filter(d => d.type === 'VehiclePhoto' && !isExcelName(d.fileName)).length;
  const quote = ticket.newInsuranceTicketData;
  const policyExpired = isPolicyExpired(isInsurance ? ticket.policy.expiryDate : quote?.previousExpiry);
  const details = ticket.insuranceDetails;
  // An Admin looking at another team's item: everything is shown, nothing can be changed (the server refuses it too).
  const readOnly = ticket.canEdit === false;
  // Closed work is locked for everyone until an Admin reopens it; a daily activity has its own rules.
  const lost = ticket.status === 'Lost';
  const closed = lost || (ticket.status === 'Closed' && ticket.ticketType !== 'DailyActivity');
  const mayReopen = canAssign || lost;
  // Finishing the work puts the new policy's dates in `policy`; the old policy's expiry is kept beside it.
  const oldExpiry = ticket.policy.previousExpiryDate || ticket.policy.expiryDate;
  const oldExpiryDays = Math.ceil((new Date(oldExpiry).getTime() - Date.now()) / 86400000);

  const handleStatusSave = async () => {
    if (!newStatus || newStatus === ticket.status) return;
    if (newStatus === 'Closed' || newStatus === 'Resolved' || newStatus === 'Lost') {
      const problem = newStatus === 'Lost' ? ticketLostProblem(ticket)
        : (newStatus === 'Closed' ? ticketClosureProblem(ticket, canAssign) : ticketResolveProblem(ticket)) ?? ownerProblem(ticket, canAssign);
      if (problem) { message.error(problem); return; }
    }
    const closing = newStatus === 'Closed' && !['General', 'DailyActivity'].includes(ticket.ticketType);
    const closed = closing ? await askClose(`Close ${ticket.ticketNumber}`, ticket.ticketType === 'Insurance' ? ticket.newPolicy?.expiryDate ?? ticket.policy?.expiryDate ?? '' : undefined, ticket.referredByName, ticket.ticketType !== 'Insurance') : null;
    const resolving = newStatus === 'Resolved' && ticket.ticketType === 'Insurance';
    const resolved = resolving ? await askExpiry(`Resolve ${ticket.ticketNumber}`, ticket.newPolicy?.expiryDate || suggestExpiry(ticket.policy?.expiryDate ?? '', ticket.insuranceDetails?.planDurationYears ?? 1)) : null;
    const completingDaily = ticket.ticketType === 'DailyActivity' && (newStatus === 'Resolved' || newStatus === 'Closed');
    // A completed daily activity closes straight away: no comment box.
    const justComplete = completingDaily && newStatus === 'Closed';
    const note = newStatus === 'Lost' ? await askLost(ticket.ticketNumber) : closing ? closed?.note : resolving ? resolved?.note : justComplete ? ''
      : await askComment(completingDaily ? 'Mark as resolved' : ticket.ticketType === 'DailyActivity' && newStatus === 'Reopened' ? 'Not completed: why?' : 'Change status', 2000, completingDaily);
    if (note == null || (!note && !completingDaily)) return;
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

  // One file at a time: each save rewrites the work item's file list, so several at once could drop one another.
  const queueUpload = (file: File, type: WorkItemFileKind) => {
    uploads.current = uploads.current.then(() => handleUpload(file, type));
  };

  const viewDocument = (doc: Ticket['documents'][number]) => {
    // Files attached before private storage still have a direct link.
    if (doc.fileUrl) { window.open(doc.fileUrl, '_blank', 'noopener'); return; }
    openWorkItemFile(ticket.id, doc.id).catch((err) => message.error((err as Error).message || 'Could not open the file'));
  };

  const handleMarkPaid = async () => {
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
          <SectionTitle>👤 Owner Details</SectionTitle>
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
          {requiresPaymentCollection(ticket.ticketType) && <PaymentCollected ticket={ticket} onSaved={refetch} />}
          <VRow label="Amount" value={`₹${ticket.payment.amount.toLocaleString('en-IN')}`} />
          <VRow label="Status" value={<PaymentStatusTag status={ticket.payment.paymentStatus} />} />
          <VRow label="Chosen insurer" value={ticket.payment.insurer} />
          <VRow label="Mode" value={ticket.payment.paymentMode} />
          <VRow label="Transaction ID" value={ticket.payment.transactionId} />
          <VRow label="Paid On" value={ticket.payment.paidAt ? new Date(ticket.payment.paidAt).toLocaleDateString('en-IN') : undefined} />

          {ticket.payment.paymentStatus !== 'Paid' && <SectionTitle>🔗 Payment link</SectionTitle>}
          {ticket.payment.paymentStatus !== 'Paid' && <PaymentLinkPanel ticket={ticket} onSaved={refetch} bare />}

          {ticket.payment.paymentStatus !== 'Paid' && <SectionTitle>✅ Record payment</SectionTitle>}
          {ticket.payment.paymentStatus !== 'Paid' && (
            <div style={{ marginBottom: 12 }}>
              <div style={grid2}>
                <div style={{ marginBottom: 10 }}>
                  <div style={{ fontSize:13.5, color:'#475569', marginBottom:4 }}>Payment mode</div>
                  <Select style={fw} value={payMode} onChange={setPayMode}>
                    {['UPI','NEFT','Cash','Cheque','Card'].map(m => <Select.Option key={m} value={m}>{m}</Select.Option>)}
                  </Select>
                </div>
                <div style={{ marginBottom: 10 }}>
                  <div style={{ fontSize:13.5, color:'#475569', marginBottom:4 }}>Transaction ID</div>
                  <Input placeholder="UTR / ref number" value={payRef} onChange={e => setPayRef(e.target.value)} />
                </div>
              </div>
              <Space>
                <Button type="primary" onClick={handleMarkPaid}>Mark as paid</Button>
                {ticket.payment.amount > 0 && (
                  <Button onClick={handlePayOnline}>Pay online ₹{ticket.payment.amount.toLocaleString('en-IN')}</Button>
                )}
              </Space>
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
          {documents.length === 0 && (
            <div style={{ background:'#fff7e6', border:'1px solid #ffd591', borderRadius:8, padding:'10px 14px', fontSize:14, color:'#92400e', marginBottom:14 }}>
              No documents attached yet.
            </div>
          )}
          {policyExpired && (
            <div style={{ fontSize:14, fontWeight:600, marginBottom:12, color: photoCount >= MIN_EXPIRED_PHOTOS ? '#166534' : '#b91c1c' }}>
              Insurance expired: {photoCount} of at least {MIN_EXPIRED_PHOTOS} vehicle photos
            </div>
          )}
          <div className="td-docs">
            {documents.map(doc => (
              <div key={doc.id} className="td-docrow">
                <Tag bordered={false} color="processing" style={{ margin: 0 }}>{FILE_KIND_LABEL[doc.type] ?? doc.type}</Tag>
                <span className="td-docname" title={doc.fileName}>{doc.fileName}</span>
                <span className="td-docsize">{doc.fileSizeBytes < 1048576 ? `${Math.max(1, Math.round(doc.fileSizeBytes / 1024))} KB` : `${(doc.fileSizeBytes / 1048576).toFixed(1)} MB`}</span>
                <Button size="small" disabled={false} onClick={() => viewDocument(doc)}>View</Button>
                {!isPartner && !closed && <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="Delete"
                  onClick={async () => {
                    try { await api.deleteDocument(ticket.id, doc.id); refetch(); } catch (e) { message.error(e instanceof Error ? e.message : 'Could not delete the file'); }
                  }} />}
              </div>
            ))}
          </div>
          <SectionTitle>⬆️ Add a document</SectionTitle>
          <div className="td-uploads">
            {fileKinds.map(type => (
              <Upload key={type} multiple={['VehiclePhoto', 'CardImage', 'Other'].includes(type)} beforeUpload={file => { queueUpload(file, type); return false; }}
                showUploadList={false} accept={`${type === 'VehiclePhoto' || type === 'CardImage' ? '.jpg,.jpeg,.png,.webp' : '.pdf,.jpg,.jpeg,.png,.doc,.docx'},${EXCEL_ACCEPT}`}>
                <div className="td-drop">
                  <UploadOutlined />
                  <b>{type === 'Other' ? 'Other image / document' : FILE_KIND_LABEL[type]}</b>
                  <small>{type === 'VehiclePhoto' || type === 'CardImage' ? 'JPG, PNG, WEBP, Excel' : 'PDF, JPG, PNG, DOC, Excel'} · max 10 MB</small>
                </div>
              </Upload>
            ))}
          </div>
        </div>
      ),
    },
    {
      // The full log is for admins; everyone else gets just the comments (the server sends them nothing more).
      key: 'activity', label: canAssign ? 'Activity log' : 'Comments',
      children: (
        <div>
          {canAssign && (
            <Checkbox checked={amountsOnly} onChange={(e) => setAmountsOnly(e.target.checked)} style={{ marginBottom: 14 }}>
              Amounts only (entered, changed, removed, sent)
            </Checkbox>
          )}
          {amountsOnly && !ticket.activityLog.some((l) => l.amount) && <div style={{ fontSize: 14, marginBottom: 12 }}>No amount changes recorded yet.</div>}
          {[...ticket.activityLog].reverse().filter((l) => !amountsOnly || l.amount).map(log => (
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
        {isInsurance && ticket.status === 'Resolved' && (
          <Button size="small" style={{ marginBottom: 12 }} onClick={() => void handleExpiry()}>Update policy expiry</Button>
        )}
        {!details && <div style={{ fontSize:15, color:'#111827', marginBottom:12 }}>Not filled in yet. Use Edit to add them.</div>}
        <VRow label="Cover Type" value={details?.newCoverType} />
        <VRow label="New IDV" value={details?.newIdv ? `₹${details.newIdv.toLocaleString('en-IN')}` : undefined} />
        <VRow label="Net Premium" value={`₹${(ticket.policy.netPremium ?? 0).toLocaleString('en-IN')}`} />
        <VRow label="GST (18%)" value={`₹${(ticket.policy.gst ?? 0).toLocaleString('en-IN')}`} />
        <VRow label="Total Premium" value={<strong>₹{(ticket.policy.totalPremium ?? 0).toLocaleString('en-IN')}</strong>} />
        <VRow label="Preferred Insurers" value={details?.preferredInsurers.join(', ') || undefined} />
        <VRow label="Add-ons" value={details?.addOns.join(', ') || undefined} />
        <VRow label="Voluntary Deductible" value={details?.voluntaryDeductible != null ? (details.voluntaryDeductible ? `₹${details.voluntaryDeductible}` : 'None') : undefined} />
        <VRow label="Discount" value={details?.discountPercent != null ? `${details.discountPercent}%` : undefined} />
        <VRow label="Accident Covers" value={details?.accidentCovers?.join(', ') || undefined} />
        <VRow label="Accessories Cover" value={details?.accessoryCovers?.join(', ') || undefined} />
        {(details?.vehicleType === 'Bike' || details?.vehicleType === 'Car') && <VRow label="Plan Duration" value={details.planDurationYears ? `${details.planDurationYears} Year` : undefined} />}
        <SectionTitle>👪 Nominee</SectionTitle>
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

  // General and Daily Activity work is never paid for, so there is nothing for a Payment tab to track. Insurance has its
  // payment in New Policy Details ("Payment collected").
  const noPayment = ticket.ticketType === 'General' || ticket.ticketType === 'DailyActivity';
  const allTabs = loanTabs ? [...loanTabs, ...viewTabs.filter((t) => t.key !== 'vehicle' && t.key !== 'insurance')] : isInsurance ? [viewTabs[0], { ...viewTabs[1], children: (<div>{viewTabs[1].children}{coverTab.children}</div>) }, premiumIntimationTab, premiumIntimationCustomerTab, ...viewTabs.slice(2, -1).filter((t) => t.key !== 'payment'), newPolicyTab, ...viewTabs.slice(-1)] : [detailsTab, ...viewTabs.filter((t) => t.key !== 'vehicle' && t.key !== 'insurance' && !(noPayment && t.key === 'payment'))];

  // What Askus earns, and the issued policy's staff form, are not for a partner.
  const tabs = isPartner ? allTabs.filter((t) => t.key !== premiumIntimationTab.key && t.key !== newPolicyTab.key) : allTabs;
  const partnerCanUse = (key: string) => isPartner && (key === 'documents' || key === 'activity');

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
          {!readOnly && <>
              <Button icon={<EyeOutlined />} disabled>View</Button>
              {ticket.ticketType !== 'NewInsurance' && (
              <Button icon={<EditOutlined />} disabled={closed} onClick={() => navigate(`/tickets/${ticket.id}/edit`)}>
                Edit
              </Button>
              )}
              <Select disabled={closed && !mayReopen} key={ticket.status} defaultValue={ticket.status} popupMatchSelectWidth={false} style={{ width: ticket.ticketType === 'DailyActivity' ? 210 : 175 }} onChange={v => setNewStatus(v)}>
                {STATUS_OPTS.filter(o => (lost ? ['Lost', 'Reopened'].includes(o.value) : o.value !== 'Lost' || !['General', 'DailyActivity'].includes(ticket.ticketType)) && (o.value !== 'Closed' || canAssign || ticket.status === 'Closed')).map(o => <Select.Option key={o.value} value={o.value}>{statusLabel(o.value, ticket.ticketType)}</Select.Option>)}
              </Select>
              <Button type="primary" disabled={closed && !mayReopen} onClick={handleStatusSave}>Save status</Button>
              <DeleteWorkItemButton id={ticket.id} number={ticket.ticketNumber} onDeleted={() => navigate('/tickets')}>Delete</DeleteWorkItemButton>
          </>}
        </div>
      </div>

      {readOnly && (
        <Alert type="info" showIcon style={{ marginBottom:14 }}
          message={isPartner ? 'The Askus team is working on this. You can add documents and comments here.'
            : `View only: this work item belongs to another team. Assigned to ${ticket.assignedToName ?? 'nobody yet'}.`} />
      )}

      {!readOnly && (closed || (ticket.status === 'Resolved' && isInsurance)) && (
        <Alert type="info" showIcon style={{ marginBottom:14 }}
          message={lost ? 'Lost: this customer did not go ahead. If they come back, change the status to Reopened, with a reason.' : closed ? `Closed and locked. ${canAssign ? 'Change the status to Reopened, with a reason, to correct something.' : 'Ask an Admin to reopen it if something has to be corrected.'}`
            : 'Resolved: the payment, the policy details, the vehicle number and the customer name are locked. Change the status to Reopened, with a reason, to correct them.'} />
      )}

      {/* ── Workflow ─────────────────────────────────────────────────── */}
      <Card style={{ marginBottom:14, borderRadius:10 }} styles={{ body:{ padding:'14px 20px' } }}>
        <WorkflowSteps current={ticket.status as TicketStatus} />
      </Card>

      {/* ── Main 2-column layout ────────────────────────────────────── */}
      <div className="td-layout">

        {/* LEFT — view tabs OR edit form */}
        <Card style={{ borderRadius:10 }}>
          <Tabs items={tabs.map((t) => ({ ...t, children: <ConfigProvider componentDisabled={((readOnly && !partnerCanUse(t.key)) || (closed && !['documents', 'activity'].includes(t.key))) || undefined}>{sectionize(t.children)}</ConfigProvider> }))} />
        </Card>

        {/* RIGHT — sidebar (always visible) */}
        <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
          <Card size="small" title="Work item info" style={{ borderRadius:10 }}>
            {[
              ['Status',      <StatusBadge status={ticket.status as TicketStatus} ticketType={ticket.ticketType} />],
              ...(ticket.cashback ? [['Cashback', cashbackText(ticket.cashback)] as [string, string]] : []),
              ['Priority',    <PriorityTag priority={ticket.priority} />],
              ['Assigned to', ticket.assignedToName ?? '—'],
              ...(ticket.ticketType === 'Insurance' ? [['Referred by', ticket.referredByName ?? 'Direct customer']] : []),
              ...(isInsurance && ticket.newPolicy?.expiryDate ? [['Policy expiry', <span key="expiry">{new Date(policyExpiry(ticket)).toLocaleDateString('en-GB')} <ExpiryTag date={policyExpiry(ticket)} /></span>] as [string, React.ReactNode]] : []),
              ['Due date',    ticket.dueDate ? new Date(ticket.dueDate).toLocaleDateString('en-IN') : '—'],
              ['Updated',     new Date(ticket.updatedAt).toLocaleDateString('en-IN')],
            ].map(([k, v]) => (
              <div key={k as string} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'5px 0', borderBottom:'1px solid #f5f5f5', fontSize:14 }}>
                <span style={{ color:'#111827' }}>{k}</span><span>{v}</span>
              </div>
            ))}
          </Card>

          <PolicyLinks ticket={ticket} canCreate={!isPartner} />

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
                <span style={{ color: oldExpiryDays <= 0 ? '#cf1322' : oldExpiryDays <= 30 ? '#d46b08' : undefined, fontWeight:600 }}>
                  {new Date(oldExpiry).toLocaleDateString('en-GB')}
                </span>
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', padding:'5px 0' }}>
                <span style={{ color:'#111827' }}>Previous amount</span>
                <span style={{ fontWeight:600 }}>{ticket.policy.lastInsuranceAmount ? `₹${ticket.policy.lastInsuranceAmount.toLocaleString('en-IN')}` : '—'}</span>
              </div>
            </div>
          </Card>

          </>}

          {!readOnly && <QuickActions ticket={ticket} onDone={refetch} />}
        </div>
      </div>
    </div>
  );
}
