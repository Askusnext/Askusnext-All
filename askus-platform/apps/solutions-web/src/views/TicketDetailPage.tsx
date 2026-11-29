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
import { typeLabel } from '../components/workItemTypes';
import { FILE_KIND_LABEL, MIN_EXPIRED_PHOTOS, openWorkItemFile, uploadWorkItemFile, type WorkItemFileKind } from '../api/workItemFiles';
import AssigneeSelect from '../components/AssigneeSelect';
import { isAdminRole } from '../access';
import { useAppSelector } from '../store';
import type { Dayjs } from 'dayjs';

const STATUS_OPTS = STATUS_OPTIONS;

/* ── tiny reusable view row ──────────────────────────────────────────── */
function VRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ display:'flex', padding:'7px 0', borderBottom:'1px solid #f0f0f0', gap:8 }}>
      <span style={{ fontSize:12, color:'#475569', minWidth:140, flexShrink:0 }}>{label}</span>
      <span style={{ fontSize:12, fontWeight:500, color:'#222', flex:1 }}>{value ?? '—'}</span>
    </div>
  );
}

/* ── section header used in edit mode ───────────────────────────────── */
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize:12, fontWeight:700, color:'#1565C0', letterSpacing:0.3,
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

  /* mode */
  const [editMode, setEditMode] = useState(false);
  const [editForm] = Form.useForm();

  /* status-only quick update */
  const [newStatus, setNewStatus] = useState('');
  const { mutate: updateStatus, loading: statusSaving } = useMutation(api.updateTicketStatus);

  /* full ticket save */
  const { mutate: saveTicket, loading: saving } = useMutation(api.updateTicket);

  /* comment */
  const [comment, setComment] = useState('');
  const { mutate: addCommentFn, loading: commenting } = useMutation(api.addComment);

  /* ── guards ─────────────────────────────────────────────────────── */
  if (loading) return <Spin size="large" style={{ display:'block', margin:'80px auto' }} />;
  if (!ticket) return <div style={{ padding:40, color:'#475569' }}>Work item not found</div>;

  const expiryDays = Math.ceil((new Date(ticket.policy.expiryDate).getTime() - Date.now()) / 86400000);
  const isInsurance = ticket.ticketType === 'Insurance';
  // The saved details of a non-insurance item, whichever kind it is.
  const typeData = (ticket.newInsuranceTicketData ?? ticket.loanTicketData ?? ticket.dailyActivityTicketData ?? ticket.generalTicketData ?? ticket.supportTicketData ?? ticket.o2TaxiTicketData) as Record<string, unknown> | null | undefined;
  const fieldName = (k: string) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
  const hasIns = ticket.documents.some(d => d.type === 'Insurance');
  const fileKinds: WorkItemFileKind[] = ticket.ticketType === 'Insurance' ? ['Insurance']
    : ticket.ticketType === 'NewInsurance' ? ['RC', 'Aadhaar', 'PAN', 'VehiclePhoto'] : ['Other'];
  const photoCount = ticket.documents.filter(d => d.type === 'VehiclePhoto').length;
  const quote = ticket.newInsuranceTicketData;
  const policyExpired = !!quote?.previousExpiry && quote.vehicleStatus !== 'New vehicle' && dayjs(quote.previousExpiry).isBefore(dayjs(), 'day');

  /* ── enter edit mode: pre-fill form ────────────────────────────── */
  const enterEdit = () => {
    const [makePart, ...modelParts] = (ticket.vehicleName ?? '').split(' ');
    editForm.setFieldsValue({
      vehicleRegNo:    ticket.vehicleRegNo,
      make:            makePart ?? '',
      model:           modelParts.join(' '),
      year:            (ticket as any).year ?? '',
      fuelType:        (ticket as any).fuelType ?? '',
      colour:          (ticket as any).colour ?? '',
      chassisNo:       (ticket as any).chassisNo ?? '',
      engineNo:        (ticket as any).engineNo ?? '',
      ownerName:       ticket.customerName,
      mobile:          ticket.customerMobile,
      address:         (ticket as any).address ?? '',
      insurer:         ticket.policy.insurer,
      policyType:      ticket.policy.policyType,
      policyNumber:    ticket.policy.policyNumber,
      idv:             ticket.policy.idv,
      netPremium:      ticket.policy.netPremium,
      ncb:             ticket.policy.ncbPercent,
      startDate:       ticket.policy.startDate  ? dayjs(ticket.policy.startDate)  : undefined,
      expiryDate:      ticket.policy.expiryDate ? dayjs(ticket.policy.expiryDate) : undefined,
      renewalDate:     ticket.policy.renewalDate ? dayjs(ticket.policy.renewalDate) : undefined,
      insuranceStatus: ticket.policy.insuranceStatus,
      lastInsuranceAmount: ticket.policy.lastInsuranceAmount,
      priority:        ticket.priority,
      status:          ticket.status,
      assignedToId:    ticket.assignedToId ?? undefined,
      ticketType:      ticket.ticketType ?? 'Insurance',
      dueDate:         ticket.dueDate ? dayjs(ticket.dueDate) : undefined,
      notes:           ticket.internalNotes ?? '',
    });
    setEditMode(true);
  };

  /* ── save edited ticket ─────────────────────────────────────────── */
  const handleSave = async (vals: Record<string, unknown>) => {
    const startDate  = (vals.startDate  as Dayjs)?.format('YYYY-MM-DD') ?? ticket.policy.startDate;
    const expiryDate = (vals.expiryDate as Dayjs)?.format('YYYY-MM-DD') ?? ticket.policy.expiryDate;
    const net = (vals.netPremium as number) ?? ticket.policy.netPremium;

    const payload: Partial<Ticket> = {
      title:          `${vals.vehicleRegNo ?? ticket.vehicleRegNo} — ${vals.insurer ?? ticket.policy.insurer}`,
      ticketType:     vals.ticketType as Ticket['ticketType'],
      priority:       vals.priority as Ticket['priority'],
      status:         vals.status   as Ticket['status'],
      vehicleRegNo:   vals.vehicleRegNo as string,
      vehicleName:    `${vals.make ?? ''} ${vals.model ?? ''}`.trim(),
      customerName:   vals.ownerName as string,
      customerMobile: vals.mobile    as string,
      internalNotes:  vals.notes     as string,
      policy: {
        ...ticket.policy,
        insurer:         vals.insurer as string,
        policyType:      vals.policyType as Ticket['policy']['policyType'],
        policyNumber:    vals.policyNumber as string,
        idv:             vals.idv as number,
        netPremium:      net,
        gst:             Math.round(net * 0.18),
        totalPremium:    Math.round(net * 1.18),
        ncbPercent:      vals.ncb as number ?? 0,
        startDate, expiryDate,
        renewalDate:     (vals.renewalDate as Dayjs)?.format('YYYY-MM-DD'),
        insuranceStatus: vals.insuranceStatus as Ticket['policy']['insuranceStatus'],
        lastInsuranceAmount: (vals.lastInsuranceAmount as number | null) ?? undefined,
      },
    };

    if (canAssign) payload.assignedToId = ((vals.assignedToId as string | undefined) ?? null) as string;

    const updated = await saveTicket(ticket.id, payload);
    if (updated) {
      message.success('Work item updated successfully!');
      setEditMode(false);
      refetch();
    }
  };

  const handleStatusSave = async () => {
    await updateStatus(ticket.id, newStatus || ticket.status);
    message.success('Status updated');
    refetch();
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
    await api.updatePayment(ticket.id, { paymentStatus: 'Paid', paymentMode: 'UPI' });
    message.success('Payment marked as paid');
    refetch();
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
  const fl: React.CSSProperties = { fontSize: 11, color: '#666' };
  const grid2: React.CSSProperties = { display:'grid', gridTemplateColumns:'1fr 1fr', gap:'0 16px' };

  /* ── VIEW-mode tab content ──────────────────────────────────────── */
  const viewTabs = [
    {
      key: 'vehicle', label: 'Vehicle',
      children: (
        <div>
          <SectionTitle>🚗 Vehicle Details</SectionTitle>
          <VRow label="Registration No." value={<strong>{ticket.vehicleRegNo}</strong>} />
          <VRow label="Work Item Type" value={ticket.ticketType} />
          <VRow label="Vehicle" value={ticket.vehicleName} />
          <VRow label="Year" value={(ticket as any).year} />
          <VRow label="Fuel Type" value={(ticket as any).fuelType} />
          <VRow label="Colour" value={(ticket as any).colour} />
          <VRow label="Chassis No." value={(ticket as any).chassisNo} />
          <VRow label="Engine No." value={(ticket as any).engineNo} />
          <div style={{ marginTop:14 }}>
            <SectionTitle>👤 Owner Details</SectionTitle>
          </div>
          <VRow label="Owner Name" value={ticket.customerName} />
          <VRow label="Mobile" value={ticket.customerMobile} />
          <VRow label="Address" value={(ticket as any).address} />
        </div>
      ),
    },
    {
      key: 'insurance', label: 'Current Insurance',
      children: (
        <div>
          <SectionTitle>🛡️ Current Insurance Details</SectionTitle>
          <VRow label="Insurer" value={<strong>{ticket.policy.insurer}</strong>} />
          <VRow label="Policy Type" value={ticket.policy.policyType} />
          <VRow label="Policy No." value={ticket.policy.policyNumber} />
          <VRow label="IDV" value={ticket.policy.idv ? `₹${ticket.policy.idv.toLocaleString('en-IN')}` : undefined} />
          <VRow label="Net Premium" value={`₹${ticket.policy.netPremium.toLocaleString('en-IN')}`} />
          <VRow label="GST (18%)" value={`₹${ticket.policy.gst.toLocaleString('en-IN')}`} />
          <VRow label="Total Premium" value={<strong>₹{ticket.policy.totalPremium.toLocaleString('en-IN')}</strong>} />
          <VRow label="NCB %" value={`${ticket.policy.ncbPercent}%`} />
          <VRow label="Current Insurance Amount" value={ticket.policy.lastInsuranceAmount ? `₹${ticket.policy.lastInsuranceAmount.toLocaleString('en-IN')}` : undefined} />
          <VRow label="Start Date" value={new Date(ticket.policy.startDate).toLocaleDateString('en-IN')} />
          <VRow label="Expiry Date" value={
            <span style={{ color: expiryDays <= 0 ? '#cf1322' : expiryDays <= 30 ? '#d46b08' : undefined, fontWeight: expiryDays <= 30 ? 600 : 400 }}>
              {new Date(ticket.policy.expiryDate).toLocaleDateString('en-IN')}
              {expiryDays <= 0 ? ' (Expired)' : expiryDays <= 30 ? ` · ${expiryDays}d left` : ''}
            </span>
          } />
          <VRow label="Renewal Date" value={ticket.policy.renewalDate ? new Date(ticket.policy.renewalDate).toLocaleDateString('en-IN') : undefined} />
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
          <VRow label="Mode" value={ticket.payment.paymentMode} />
          <VRow label="Transaction ID" value={ticket.payment.transactionId} />
          <VRow label="Paid On" value={ticket.payment.paidAt ? new Date(ticket.payment.paidAt).toLocaleDateString('en-IN') : undefined} />

          {ticket.payment.paymentStatus === 'Pending' && (
            <div style={{ marginTop:16, background:'#fafafa', border:'1px solid #f0f0f0', borderRadius:8, padding:14 }}>
              <div style={{ fontWeight:500, fontSize:13, marginBottom:12 }}>Record payment</div>
              <div style={{ ...grid2, marginBottom:10 }}>
                <div>
                  <div style={{ fontSize:12, color:'#475569', marginBottom:4 }}>Payment mode</div>
                  <Select style={fw} defaultValue="UPI">
                    {['UPI','NEFT','Cash','Cheque','Card'].map(m => <Select.Option key={m} value={m}>{m}</Select.Option>)}
                  </Select>
                </div>
                <div>
                  <div style={{ fontSize:12, color:'#475569', marginBottom:4 }}>Transaction ID</div>
                  <Input placeholder="UTR / ref number" />
                </div>
              </div>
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
            <div style={{ background:'#fff7e6', border:'1px solid #ffd591', borderRadius:8, padding:'10px 14px', fontSize:12, color:'#92400e', marginBottom:14 }}>
              No documents attached yet.
            </div>
          )}
          {policyExpired && (
            <div style={{ fontSize:12, fontWeight:600, marginBottom:12, color: photoCount >= MIN_EXPIRED_PHOTOS ? '#166534' : '#b91c1c' }}>
              Insurance expired: {photoCount} of at least {MIN_EXPIRED_PHOTOS} vehicle photos
            </div>
          )}
          {ticket.documents.map(doc => (
            <div key={doc.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 12px', background:'#f8f8f8', borderRadius:8, marginBottom:8 }}>
              <Tag color="blue">{FILE_KIND_LABEL[doc.type] ?? doc.type}</Tag>
              <span style={{ flex:1, fontSize:12 }}>{doc.fileName}</span>
              <span style={{ fontSize:11, color:'#475569' }}>{(doc.fileSizeBytes/1024/1024).toFixed(1)} MB</span>
              <Button size="small" onClick={() => viewDocument(doc)}>View</Button>
              <Button size="small" danger icon={<DeleteOutlined />}
                onClick={async () => { await api.deleteDocument(ticket.id, doc.id); refetch(); }} />
            </div>
          ))}
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginTop:14 }}>
            {fileKinds.map(type => (
              <Upload key={type} multiple={type === 'VehiclePhoto'} beforeUpload={file => { handleUpload(file, type); return false; }}
                showUploadList={false} accept={type === 'VehiclePhoto' ? '.jpg,.jpeg,.png,.webp' : '.pdf,.jpg,.jpeg,.png'}>
                <div style={{ border:'1.5px dashed #c5d8f5', borderRadius:10, padding:'18px 16px', textAlign:'center', cursor:'pointer', background:'#f4f8ff' }}>
                  <UploadOutlined style={{ fontSize:20, color:'#1565C0', marginBottom:6 }} />
                  <div style={{ fontSize:12, color:'#1565C0' }}>Upload {FILE_KIND_LABEL[type]}</div>
                  <div style={{ fontSize:11, color:'#475569' }}>{type === 'VehiclePhoto' ? 'JPG · PNG · WEBP' : 'PDF · JPG · PNG'} · max 10 MB</div>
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
                <div style={{ fontSize:12 }}><strong>{log.performedByName}</strong> {log.action}</div>
                {log.note && <div style={{ fontSize:12, color:'#666', background:'#f8f8f8', padding:'6px 10px', borderRadius:6, marginTop:4 }}>{log.note}</div>}
                <div style={{ fontSize:11, color:'#475569', marginTop:3 }}>{new Date(log.createdAt).toLocaleString('en-IN')}</div>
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
  const tabs = isInsurance ? viewTabs : [detailsTab, ...viewTabs.filter((t) => t.key !== 'vehicle' && t.key !== 'insurance')];

  /* ── EDIT-mode inline form ──────────────────────────────────────── */
  const editContent = (
    <Form form={editForm} layout="vertical" onFinish={handleSave}>
      {/* Vehicle */}
      <SectionTitle>🚗 Vehicle Details</SectionTitle>
      <div style={grid2}>
        <Form.Item name="vehicleRegNo" label={<span style={fl}>Registration No. *</span>} rules={[{ required:true }]} style={{ marginBottom:12 }}>
          <Input style={fw} />
        </Form.Item>
        <Form.Item name="make" label={<span style={fl}>Make</span>} style={{ marginBottom:12 }}>
          <Input style={fw} />
        </Form.Item>
        <Form.Item name="model" label={<span style={fl}>Model</span>} style={{ marginBottom:12 }}>
          <Input style={fw} />
        </Form.Item>
        <Form.Item name="year" label={<span style={fl}>Year</span>} style={{ marginBottom:12 }}>
          <Input style={fw} />
        </Form.Item>
        <Form.Item name="fuelType" label={<span style={fl}>Fuel Type</span>} style={{ marginBottom:12 }}>
          <Select style={fw}>
            {['Petrol','Diesel','Electric','CNG','Hybrid'].map(f => <Select.Option key={f} value={f}>{f}</Select.Option>)}
          </Select>
        </Form.Item>
        <Form.Item name="colour" label={<span style={fl}>Colour</span>} style={{ marginBottom:12 }}>
          <Input style={fw} />
        </Form.Item>
        <Form.Item name="chassisNo" label={<span style={fl}>Chassis No.</span>} style={{ marginBottom:12 }}>
          <Input style={fw} />
        </Form.Item>
        <Form.Item name="engineNo" label={<span style={fl}>Engine No.</span>} style={{ marginBottom:12 }}>
          <Input style={fw} />
        </Form.Item>
      </div>

      {/* Owner */}
      <SectionTitle>👤 Owner Details</SectionTitle>
      <div style={grid2}>
        <Form.Item name="ownerName" label={<span style={fl}>Owner Name *</span>} rules={[{ required:true }]} style={{ marginBottom:12 }}>
          <Input style={fw} />
        </Form.Item>
        <Form.Item name="mobile" label={<span style={fl}>Mobile *</span>} rules={[{ required:true }]} style={{ marginBottom:12 }}>
          <Input style={fw} />
        </Form.Item>
        <Form.Item name="address" label={<span style={fl}>Address</span>} style={{ marginBottom:12, gridColumn:'1/-1' }}>
          <Input style={fw} />
        </Form.Item>
      </div>

      {/* Insurance */}
      <SectionTitle>🛡️ Current Insurance Details</SectionTitle>
      <div style={grid2}>
        <Form.Item name="insurer" label={<span style={fl}>Insurer *</span>} rules={[{ required:true }]} style={{ marginBottom:12 }}>
          <Select style={fw}>
            {['HDFC Ergo','Bajaj Allianz','ICICI Lombard','New India Assurance','Oriental Insurance','United India','Reliance General','Tata AIG'].map(i => <Select.Option key={i} value={i}>{i}</Select.Option>)}
          </Select>
        </Form.Item>
        <Form.Item name="policyType" label={<span style={fl}>Policy Type *</span>} rules={[{ required:true }]} style={{ marginBottom:12 }}>
          <Select style={fw}>
            {['Comprehensive','ThirdParty','OwnDamage','ZeroDep'].map(t => <Select.Option key={t} value={t}>{t}</Select.Option>)}
          </Select>
        </Form.Item>
        <Form.Item name="policyNumber" label={<span style={fl}>Policy Number</span>} style={{ marginBottom:12 }}>
          <Input style={fw} />
        </Form.Item>
        <Form.Item name="idv" label={<span style={fl}>IDV (₹)</span>} style={{ marginBottom:12 }}>
          <InputNumber style={fw} formatter={v => `₹ ${v}`.replace(/\B(?=(\d{3})+(?!\d))/g,',')} />
        </Form.Item>
        <Form.Item name="netPremium" label={<span style={fl}>Net Premium (₹) *</span>} rules={[{ required:true }]} style={{ marginBottom:12 }}>
          <InputNumber style={fw} formatter={v => `₹ ${v}`} />
        </Form.Item>
        <Form.Item name="ncb" label={<span style={fl}>NCB %</span>} style={{ marginBottom:12 }}>
          <Select style={fw}>
            {[0,20,25,35,45,50].map(n => <Select.Option key={n} value={n}>{n}%</Select.Option>)}
          </Select>
        </Form.Item>
        <Form.Item name="startDate" label={<span style={fl}>Start Date *</span>} rules={[{ required:true }]} style={{ marginBottom:12 }}>
          <DatePicker style={fw} format="DD/MM/YYYY" />
        </Form.Item>
        <Form.Item name="expiryDate" label={<span style={fl}>Expiry Date *</span>} rules={[{ required:true }]} style={{ marginBottom:12 }}>
          <DatePicker style={fw} format="DD/MM/YYYY" />
        </Form.Item>
        <Form.Item name="renewalDate" label={<span style={fl}>Renewal Date</span>} style={{ marginBottom:12 }}>
          <DatePicker style={fw} format="DD/MM/YYYY" />
        </Form.Item>
        <Form.Item name="insuranceStatus" label={<span style={fl}>Insurance Status</span>} style={{ marginBottom:12 }}>
          <Select style={fw}>
            {['Active','ExpiringSoon','Expired','NewPolicy'].map(s => <Select.Option key={s} value={s}>{s}</Select.Option>)}
          </Select>
        </Form.Item>
      </div>

      <div style={grid2}>
        <Form.Item name="lastInsuranceAmount" label={<span style={fl}>Current Insurance Amount (₹)</span>} style={{ marginBottom:12 }}>
          <InputNumber style={fw} min={0} placeholder="Optional" />
        </Form.Item>
      </div>

      {/* Ticket settings */}
      <SectionTitle>⚙️ Work Item Settings</SectionTitle>
      <div style={grid2}>
        <Form.Item name="ticketType" label={<span style={fl}>Work Item Type</span>} rules={[{ required:true }]} style={{ marginBottom:12 }}>
          <Select style={fw}>
            {['Insurance','O2Taxi','General','DailyActivity','Support','Loans','NewInsurance'].map(p => <Select.Option key={p} value={p}>{typeLabel(p)}</Select.Option>)}
          </Select>
        </Form.Item>
        <Form.Item name="priority" label={<span style={fl}>Priority</span>} style={{ marginBottom:12 }}>
          <Select style={fw}>
            {['High','Medium','Low'].map(p => <Select.Option key={p} value={p}>{p}</Select.Option>)}
          </Select>
        </Form.Item>
        <Form.Item name="status" label={<span style={fl}>Status</span>} style={{ marginBottom:12 }}>
          <Select style={fw}>
            {STATUS_OPTS.map(o => <Select.Option key={o.value} value={o.value}>{o.label}</Select.Option>)}
          </Select>
        </Form.Item>
        {canAssign && (
        <Form.Item name="assignedToId" label={<span style={fl}>Assigned To</span>} style={{ marginBottom:12 }}>
          <AssigneeSelect style={fw} />
        </Form.Item>
        )}
        <Form.Item name="dueDate" label={<span style={fl}>Due Date</span>} style={{ marginBottom:12 }}>
          <DatePicker style={fw} format="DD/MM/YYYY" />
        </Form.Item>
      </div>

      {/* Notes */}
      <SectionTitle>📝 Internal Notes</SectionTitle>
      <Form.Item name="notes" style={{ marginBottom:12 }}>
        <Input.TextArea rows={3} style={{ resize:'none', width:'100%' }} placeholder="Notes for the team…" />
      </Form.Item>
    </Form>
  );

  /* ═══════════════════════════════════════════════════════════════════ */
  return (
    <div>
      {/* ── Header ──────────────────────────────────────────────────── */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
          <Button onClick={() => navigate('/tickets')}>← Back</Button>
          <div>
            <h2 style={{ margin:0, fontSize:18 }}>{ticket.ticketNumber} · {ticket.title}</h2>
            <p style={{ margin:0, color:'#475569', fontSize:12 }}>
              Created {new Date(ticket.createdAt).toLocaleDateString('en-IN')}
              {editMode && <span style={{ marginLeft:10, color:'#1565C0', fontWeight:600 }}>✏️ Edit Mode</span>}
            </p>
          </div>
        </div>

        <div style={{ display:'flex', gap:8, alignItems:'center' }}>
          {editMode ? (
            <>
              <Button icon={<CloseOutlined />} onClick={() => setEditMode(false)}>Cancel</Button>
              <Button type="primary" icon={<SaveOutlined />} loading={saving}
                onClick={() => editForm.submit()}>
                Save Changes
              </Button>
            </>
          ) : (
            <>
              <Button icon={<EyeOutlined />} disabled>View</Button>
              <Button icon={<EditOutlined />} onClick={isInsurance ? enterEdit : () => navigate(`/tickets/${ticket.id}/edit`)}>
                Edit
              </Button>
              <Select defaultValue={ticket.status} style={{ width:140 }} onChange={v => setNewStatus(v)}>
                {STATUS_OPTS.map(o => <Select.Option key={o.value} value={o.value}>{o.label}</Select.Option>)}
              </Select>
              <Button type="primary" loading={statusSaving} onClick={handleStatusSave}>Save status</Button>
            </>
          )}
        </div>
      </div>

      {/* ── Workflow ─────────────────────────────────────────────────── */}
      <Card style={{ marginBottom:14, borderRadius:10 }} styles={{ body:{ padding:'14px 20px' } }}>
        <WorkflowSteps current={ticket.status as TicketStatus} />
      </Card>

      {/* ── Main 2-column layout ────────────────────────────────────── */}
      <div style={{ display:'grid', gridTemplateColumns:'1fr 260px', gap:14 }}>

        {/* LEFT — view tabs OR edit form */}
        <Card style={{ borderRadius:10 }}>
          {editMode
            ? editContent
            : <Tabs items={tabs} />
          }
        </Card>

        {/* RIGHT — sidebar (always visible) */}
        <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
          <Card size="small" title="Work item info" style={{ borderRadius:10 }}>
            {[
              ['Status',      <StatusBadge status={ticket.status as TicketStatus} />],
              ['Priority',    <PriorityTag priority={ticket.priority} />],
              ['Assigned to', ticket.assignedToName ?? '—'],
              ['Due date',    ticket.dueDate ? new Date(ticket.dueDate).toLocaleDateString('en-IN') : '—'],
              ['Updated',     new Date(ticket.updatedAt).toLocaleDateString('en-IN')],
            ].map(([k, v]) => (
              <div key={k as string} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'5px 0', borderBottom:'1px solid #f5f5f5', fontSize:12 }}>
                <span style={{ color:'#475569' }}>{k}</span><span>{v}</span>
              </div>
            ))}
          </Card>

          {isInsurance && <>
          <Card size="small" title="Documents" style={{ borderRadius:10 }}>
            <DocStatus has={hasIns} label="Current insurance copy" />
          </Card>

          <Card size="small" title="Current insurance status" style={{ borderRadius:10 }}>
            <div style={{ fontSize:12 }}>
              <div style={{ display:'flex', justifyContent:'space-between', padding:'5px 0', borderBottom:'1px solid #f5f5f5' }}>
                <span style={{ color:'#475569' }}>Status</span>
                <InsuranceStatusTag status={ticket.policy.insuranceStatus} />
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', padding:'5px 0', borderBottom:'1px solid #f5f5f5' }}>
                <span style={{ color:'#475569' }}>Expiry</span>
                <span style={{ color: expiryDays <= 0 ? '#cf1322' : expiryDays <= 30 ? '#d46b08' : undefined, fontWeight:600 }}>
                  {new Date(ticket.policy.expiryDate).toLocaleDateString('en-IN')}
                </span>
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', padding:'5px 0' }}>
                <span style={{ color:'#475569' }}>Current amount</span>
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
