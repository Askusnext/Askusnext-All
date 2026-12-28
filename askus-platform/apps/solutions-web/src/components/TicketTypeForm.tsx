import React from 'react';
import { DatePicker, Form, Input, InputNumber, Radio, Select } from 'antd';
import dayjs from 'dayjs';
import type { TicketType } from '../types';
import { insurerOptions } from '../lib/insurers';
import PolicyLinkField from './PolicyLinkField';
import DocumentsUpload from './DocumentsUpload';
import FileField from './FileField';

const labelStyle: React.CSSProperties = {
  fontSize: 13,
  color: '#111827',
  marginBottom: 4,
  marginTop: 2,
  display: 'block',
};

const inputStyle: React.CSSProperties = {
  padding: '8px 12px',
  borderRadius: 7,
  border: '1px solid #e0e0e0',
  background: '#fff',
  fontSize: 14,
  color: '#111',
  width: '100%',
  boxSizing: 'border-box',
  outline: 'none',
};

const card: React.CSSProperties = {
  background: '#fff',
  borderRadius: 18,
  border: '1px solid #e9edf3',
  boxShadow: '0 1px 2px rgba(15,23,42,.04), 0 12px 28px -20px rgba(15,23,42,.25)',
  padding: '18px clamp(16px, 3vw, 24px) 6px',
  marginBottom: 11,
};

const cardTitle: React.CSSProperties = {
  fontSize: 14.5,
  fontWeight: 800,
  color: '#0f172a',
  letterSpacing: '-0.01em',
  marginBottom: 11,
  paddingBottom: 10,
  borderBottom: '1px dashed #e2e8f0',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
};

const grid2: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: '0 18px',
};

const fullWidth = { width: '100%' };

// Insurance work items take Net Premium in the New Cover section, as it is the new quote amount.
function InsuranceFields({ withPremium = false, settled = false }: { withPremium?: boolean; settled?: boolean }) {
  return (
    <div className="tf-card tone-purple" style={card}>
      <div style={cardTitle}><span className="workspace-module-icon">🛡️</span>Previous Insurance Details</div>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px 14px', marginBottom: 14 }}>
        <span style={{ fontWeight: 600 }}>Are these dummy values?</span>
        <Form.Item name="dummyValues" noStyle>
          <Radio.Group optionType="button" buttonStyle="solid" options={[{ value: 'Yes', label: 'Yes' }, { value: 'No', label: 'No' }]} />
        </Form.Item>
        <span style={{ color: '#64748b', fontSize: 13 }}>Choose Yes if the details below are placeholders, not the customer's real policy.</span>
      </div>
      <div style={grid2}>
        <Form.Item name="insurer" label="Insurer" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11 }}>
          <Select showSearch placeholder="Select insurer" style={fullWidth} options={insurerOptions('Other')} />
        </Form.Item>

        <Form.Item name="policyType" label="Policy Type" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11 }}>
          <Select placeholder="Select policy type" style={fullWidth}>
            {['Comprehensive', 'ThirdParty', 'OwnDamage', 'ZeroDep', 'Bundled'].map((t) => (
              <Select.Option key={t} value={t}>{t}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="policyNumber" label="Policy Number" style={{ marginBottom: 11 }}>
          <Input placeholder="POL-00012345" style={inputStyle} />
        </Form.Item>

        <Form.Item name="idv" label="IDV (INR)" style={{ marginBottom: 11 }}>
          <InputNumber style={fullWidth} placeholder="920000" />
        </Form.Item>

        {withPremium && (
        <Form.Item name="netPremium" label="Net Premium (INR)" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11 }}>
          <InputNumber style={fullWidth} placeholder="15000" />
        </Form.Item>
        )}

        <Form.Item name="ncb" label="NCB %" style={{ marginBottom: 11 }}>
          <Select placeholder="Select NCB" style={fullWidth}>
            {[0, 20, 25, 35, 45, 50].map((n) => (
              <Select.Option key={n} value={n}>{n}%</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="startDate" label="Start Date" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="expiryDate" label="Expiry Date (OD)" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11 }}>
          <DatePicker disabled={settled} style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="tpExpiryDate" label="TP Expiry Date" style={{ marginBottom: 11 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="claimMade" label="Claim Made in This Policy?" style={{ marginBottom: 11 }}>
          <Select allowClear placeholder="Select" style={fullWidth} options={['No', 'Yes'].map((v) => ({ value: v, label: v }))} />
        </Form.Item>

        <Form.Item name="ownershipTransfer" label="Used Vehicle / Ownership Transfer?" style={{ marginBottom: 11 }}>
          <Select allowClear placeholder="Select" style={fullWidth} options={['No', 'Yes'].map((v) => ({ value: v, label: v }))} />
        </Form.Item>

        <Form.Item name="insuranceStatus" label="Insurance Status" style={{ marginBottom: 11 }}>
          <Select placeholder="Select status" style={fullWidth}>
            {['Active', 'ExpiringSoon', 'Expired', 'NewPolicy'].map((s) => (
              <Select.Option key={s} value={s}>{s}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="lastInsuranceAmount" label="Previous Insurance Amount (INR)" style={{ marginBottom: 11 }}>
          <InputNumber style={fullWidth} min={0} placeholder="Optional" />
        </Form.Item>
      </div>
    </div>
  );
}

function O2TaxiFields() {
  return (
    <div style={card}>
      <div style={cardTitle}>O2 Taxi Query Details</div>
      <div style={grid2}>
        <Form.Item name="taxiQueryType" label="Query Type" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11 }}>
          <Select placeholder="Select query type" style={fullWidth}>
            {[
              ['BookingIssue', 'Booking Issue'],
              ['PaymentIssue', 'Payment Issue'],
              ['TripIssue', 'Trip Issue'],
              ['DriverIssue', 'Driver Issue'],
              ['AppIssue', 'App Issue'],
              ['Other', 'Other'],
            ].map(([value, label]) => (
              <Select.Option key={value} value={value}>{label}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="taxiSeverity" label="Severity" style={{ marginBottom: 11 }}>
          <Select placeholder="Select severity" style={fullWidth}>
            {['Low', 'Medium', 'High', 'Critical'].map((s) => (
              <Select.Option key={s} value={s}>{s}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="taxiIssueSummary" label="Issue Summary" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="Describe the taxi app issue" />
        </Form.Item>

        <Form.Item name="taxiReporterName" label="Rider/Driver Name" style={{ marginBottom: 11 }}>
          <Input placeholder="Name" style={inputStyle} />
        </Form.Item>

        <Form.Item name="taxiReporterContact" label="Contact Number" style={{ marginBottom: 11 }}>
          <Input placeholder="Mobile number" style={inputStyle} />
        </Form.Item>

        <Form.Item name="taxiTripId" label="Trip ID" style={{ marginBottom: 11 }}>
          <Input placeholder="Trip reference" style={inputStyle} />
        </Form.Item>

        <Form.Item name="taxiExpectedResolution" label="Expected Resolution Date" style={{ marginBottom: 11 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="taxiRemarks" label="Remarks" style={{ marginBottom: 11, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="Additional notes" />
        </Form.Item>
      </div>
    </div>
  );
}

/** These work items collect their supporting files on the create form itself. */
export const collectsDocumentsInline = (type: TicketType) => ['General', 'Payment', 'DailyActivity', 'Office', 'Support', 'Other'].includes(type);

function GeneralFields({ isEdit }: { isEdit: boolean }) {
  return (
    <div style={card}>
      <div style={cardTitle}>General Details</div>
      <div style={grid2}>
        <Form.Item name="generalRequestCategory" label="Request Category" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11 }}>
          <Select placeholder="Select category" style={fullWidth}>
            {[
              ['PaymentFollowup', 'Payment Follow-up'],
              ['CompanyLogo', 'Company Logo Creation'],
              ['AdminTask', 'Admin Task'],
              ['DocumentTask', 'Document Task'],
              ['Other', 'Other'],
            ].map(([value, label]) => (
              <Select.Option key={value} value={value}>{label}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="generalRequestTitle" label="Request Title" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11, gridColumn: '1 / -1' }}>
          <Input placeholder="Short title" style={inputStyle} />
        </Form.Item>

        <Form.Item name="generalRequestDescription" label="Request Description" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="Describe the request" />
        </Form.Item>

        <Form.Item name="generalRequestedBy" label="Requested By" style={{ marginBottom: 11 }}>
          <Input placeholder="Name" style={inputStyle} />
        </Form.Item>

        <Form.Item name="generalBudgetAmount" label="Budget (INR)" style={{ marginBottom: 11 }}>
          <InputNumber style={fullWidth} placeholder="0" />
        </Form.Item>

        {!isEdit && <DocumentsUpload />}
      </div>
    </div>
  );
}

function DailyActivityFields({ isEdit }: { isEdit: boolean }) {
  return (
    <div style={card}>
      <div style={cardTitle}>Daily Activity Details</div>
      <div style={grid2}>
        <Form.Item name="dailyActivityDate" label="Activity Date" initialValue={isEdit ? undefined : dayjs()} rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="dailyTaskTitle" label="Task Title" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11, gridColumn: '1 / -1' }}>
          <Input placeholder="Short activity title" style={inputStyle} />
        </Form.Item>

        <Form.Item name="dailyTaskDescription" label="Task Description" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="What work was assigned" />
        </Form.Item>

        {isEdit && (
          <Form.Item name="dailyBlockers" label="Blockers" style={{ marginBottom: 11 }}>
            <Input placeholder="Dependencies or issues" style={inputStyle} />
          </Form.Item>
        )}

        {!isEdit && <DocumentsUpload />}
      </div>
    </div>
  );
}

const SUMMARY_HINT: Record<string, string> = {
  Endorsement: 'What has to change in the policy: name, address, vehicle number, loan / hypothecation, NCB…',
  Claim: 'What happened, when and where, and the garage if known',
};

function SupportFields({ isEdit, linksPolicy }: { isEdit: boolean; linksPolicy: boolean }) {
  const category = Form.useWatch('supportIssueCategory', Form.useFormInstance()) as string | undefined;
  return (
    <div style={card}>
      <div style={cardTitle}>Support Details</div>
      <div style={grid2}>
        <Form.Item name="supportIssueCategory" label="Issue Category" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11 }}>
          <Select placeholder="Select category" style={fullWidth}>
            {[
              ...(linksPolicy ? [['Endorsement', 'Endorsement'], ['Claim', 'Claim']] : []),
              ['Technical', 'Technical'],
              ['CustomerQuery', 'Customer Query'],
              ['PaymentSupport', 'Payment Support'],
              ['PolicySupport', 'Policy Support'],
              ['Other', 'Other'],
            ].map(([value, label]) => (
              <Select.Option key={value} value={value}>{label}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="supportChannel" label="Channel" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11 }}>
          <Select placeholder="Select channel" style={fullWidth}>
            {['Call', 'WhatsApp', 'Email', 'InPerson', 'Portal'].map((c) => (
              <Select.Option key={c} value={c}>{c}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        {linksPolicy && <PolicyLinkField required={category === 'Endorsement' || category === 'Claim'} inputStyle={inputStyle} />}
        <Form.Item name="supportIssueSummary" label="Issue Summary" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 11, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder={SUMMARY_HINT[category ?? ''] ?? 'Describe the issue'} />
        </Form.Item>

        <Form.Item name="supportReporterName" label="Reported By" style={{ marginBottom: 11 }}>
          <Input placeholder="Name" style={inputStyle} />
        </Form.Item>

        <Form.Item name="supportReporterContact" label="Contact" style={{ marginBottom: 11 }}>
          <Input placeholder="Mobile or email" style={inputStyle} />
        </Form.Item>

        {isEdit && (
          <Form.Item name="supportRootCause" label="Root Cause" style={{ marginBottom: 11, gridColumn: '1 / -1' }}>
            <Input.TextArea rows={2} style={{ ...inputStyle, resize: 'none' }} placeholder="What caused this issue" />
          </Form.Item>
        )}

        {isEdit && (
          <Form.Item name="supportResolutionNotes" label="Resolution Notes" style={{ marginBottom: 11, gridColumn: '1 / -1' }}>
            <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="How it was resolved" />
          </Form.Item>
        )}

        {!isEdit && <DocumentsUpload />}
      </div>
    </div>
  );
}

/** One form for both credit card work items. It asks for the last 4 digits only, never the full number, CVV or OTP. */
function CreditCardFields({ isSwipe, isEdit }: { isSwipe: boolean; isEdit: boolean }) {
  const form = Form.useFormInstance();
  const amount = Form.useWatch('ccAmount', form) as number | undefined;
  const percent = Form.useWatch('ccChargePercent', form) as number | undefined;
  const charge = amount != null && percent != null ? Math.round(amount * percent) / 100 : null;
  const required = [{ required: true, message: 'Required' }];
  return (
    <div style={card}>
      <div style={cardTitle}>{isSwipe ? 'Credit Card Swipe Details' : 'Credit Card Bill Payment Details'}</div>
      <div style={grid2}>
        <Form.Item name="ccBank" label="Card Bank" rules={required} style={{ marginBottom: 11 }}>
          <Input maxLength={80} placeholder="HDFC Bank" style={inputStyle} />
        </Form.Item>
        <Form.Item name="ccLast4" label="Card Last 4 Digits" style={{ marginBottom: 11 }}
          rules={[...required, { pattern: /^\d{4}$/, message: 'Enter only the last 4 digits' }]}
          extra="Never enter the full card number, CVV or OTP.">
          <Input maxLength={4} inputMode="numeric" autoComplete="off" placeholder="1234" style={inputStyle} />
        </Form.Item>
        <Form.Item name="ccAmount" label={isSwipe ? 'Swipe Amount (₹)' : 'Bill Amount (₹)'} rules={required} style={{ marginBottom: 11 }}>
          <InputNumber min={1} max={100000000} precision={2} style={fullWidth} />
        </Form.Item>
        <Form.Item name="ccChargePercent" label="Charge (%)" rules={required} style={{ marginBottom: 11 }}
          extra={charge == null ? undefined : `Charge amount: ₹${charge.toLocaleString('en-IN')}`}>
          <InputNumber min={0} max={100} precision={2} style={fullWidth} />
        </Form.Item>
        {!isSwipe && (
          <Form.Item name="ccBillDueDate" label="Bill Due Date" rules={required} style={{ marginBottom: 11 }}>
            <DatePicker style={fullWidth} format="DD/MM/YYYY" />
          </Form.Item>
        )}
        {isSwipe && (
          <>
            <Form.Item name="ccSwipeMachine" label="Swipe Machine" style={{ marginBottom: 11 }}>
              <Input maxLength={80} placeholder="Machine name or ID" style={inputStyle} />
            </Form.Item>
            <Form.Item name="ccSwipeMode" label="Swipe Mode" rules={required} style={{ marginBottom: 11 }}>
              <Select placeholder="Select mode" style={fullWidth}
                options={['POS Machine', 'Payment Link', 'QR', 'Online Gateway', 'Other'].map((v) => ({ value: v, label: v }))} />
            </Form.Item>
          </>
        )}
      </div>
      {/* Both are required before the work item can be created. While editing, files are managed on the Documents tab. */}
      {!isEdit && (
        <div style={{ marginTop: 6, paddingTop: 12, borderTop: '1px solid #f0f0f0' }}>
          <div style={cardTitle}>📎 Required documents</div>
          <div style={grid2}>
            <FileField name="docAadhaar" label="Aadhaar (front and back)" min={1} max={2} style={{ marginBottom: 11 }} />
            <FileField name="docCardImage" label="Credit card photo (front and back)" min={1} max={2} photos style={{ marginBottom: 11 }} />
          </div>
          <div style={{ fontSize: 13, color: '#111827' }}>Take the photos with your phone camera or pick them from the gallery. Do not photograph the CVV.</div>
        </div>
      )}
    </div>
  );
}

export function renderTicketTypeFields(ticketType: TicketType, isEdit = false, settled = false) {
  switch (ticketType) {
    case 'Insurance':
      return <InsuranceFields settled={settled} />;
    case 'O2Taxi':
      return <O2TaxiFields />;
    // The loan application is a page of its own (LoanDetailsFields).
    case 'Loans':
      return null;
    // Items made with the earlier separate form are view-only.
    case 'NewInsurance':
      return null;
    case 'General':
    case 'Payment':
      return <GeneralFields isEdit={isEdit} />;
    case 'DailyActivity':
    case 'Office':
      return <DailyActivityFields isEdit={isEdit} />;
    case 'CCBillPayment':
    case 'CCSwipe':
      return <CreditCardFields key={ticketType} isSwipe={ticketType === 'CCSwipe'} isEdit={isEdit} />;
    case 'Support':
    case 'Other':
      return <SupportFields isEdit={isEdit} linksPolicy={ticketType === 'Support'} />;
    default:
      return <InsuranceFields withPremium />;
  }
}
