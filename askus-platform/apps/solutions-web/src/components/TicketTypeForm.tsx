import React from 'react';
import { DatePicker, Form, Input, InputNumber, Select } from 'antd';
import type { TicketType } from '../types';

const labelStyle: React.CSSProperties = {
  fontSize: 11,
  color: '#666',
  marginBottom: 4,
  marginTop: 2,
  display: 'block',
};

const inputStyle: React.CSSProperties = {
  padding: '8px 12px',
  borderRadius: 7,
  border: '1px solid #e0e0e0',
  background: '#fff',
  fontSize: 12,
  color: '#111',
  width: '100%',
  boxSizing: 'border-box',
  outline: 'none',
};

const card: React.CSSProperties = {
  background: '#fff',
  borderRadius: 14,
  boxShadow: '0 2px 16px rgba(21,101,192,0.08)',
  padding: '20px 24px 8px',
  marginBottom: 16,
};

const cardTitle: React.CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  color: '#1565C0',
  letterSpacing: 0.3,
  marginBottom: 16,
  paddingBottom: 10,
  borderBottom: '1px solid #e8f0fe',
};

const grid2: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: '0 16px',
};

const fullWidth = { width: '100%' };

function InsuranceFields() {
  return (
    <div style={card}>
      <div style={cardTitle}>Current Insurance Details</div>
      <div style={grid2}>
        <Form.Item name="insurer" label="Insurer" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14 }}>
          <Select placeholder="Select insurer" style={fullWidth}>
            {['HDFC Ergo', 'Bajaj Allianz', 'ICICI Lombard', 'New India Assurance', 'Oriental Insurance', 'United India', 'Reliance General', 'Tata AIG'].map((i) => (
              <Select.Option key={i} value={i}>{i}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="policyType" label="Policy Type" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14 }}>
          <Select placeholder="Select policy type" style={fullWidth}>
            {['Comprehensive', 'ThirdParty', 'OwnDamage', 'ZeroDep', 'Bundled'].map((t) => (
              <Select.Option key={t} value={t}>{t}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="policyNumber" label="Policy Number" style={{ marginBottom: 14 }}>
          <Input placeholder="POL-00012345" style={inputStyle} />
        </Form.Item>

        <Form.Item name="idv" label="IDV (INR)" style={{ marginBottom: 14 }}>
          <InputNumber style={fullWidth} placeholder="920000" />
        </Form.Item>

        <Form.Item name="netPremium" label="Net Premium (INR)" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14 }}>
          <InputNumber style={fullWidth} placeholder="15000" />
        </Form.Item>

        <Form.Item name="ncb" label="NCB %" style={{ marginBottom: 14 }}>
          <Select placeholder="Select NCB" style={fullWidth}>
            {[0, 20, 25, 35, 45, 50].map((n) => (
              <Select.Option key={n} value={n}>{n}%</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="startDate" label="Start Date" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="expiryDate" label="Expiry Date (OD)" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="tpExpiryDate" label="TP Expiry Date" style={{ marginBottom: 14 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="claimMade" label="Claim Made in This Policy?" style={{ marginBottom: 14 }}>
          <Select allowClear placeholder="Select" style={fullWidth} options={['No', 'Yes'].map((v) => ({ value: v, label: v }))} />
        </Form.Item>

        <Form.Item name="ownershipTransfer" label="Used Vehicle / Ownership Transfer?" style={{ marginBottom: 14 }}>
          <Select allowClear placeholder="Select" style={fullWidth} options={['No', 'Yes'].map((v) => ({ value: v, label: v }))} />
        </Form.Item>

        <Form.Item name="insuranceStatus" label="Insurance Status" style={{ marginBottom: 14 }}>
          <Select placeholder="Select status" style={fullWidth}>
            {['Active', 'ExpiringSoon', 'Expired', 'NewPolicy'].map((s) => (
              <Select.Option key={s} value={s}>{s}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="lastInsuranceAmount" label="Current Insurance Amount (INR)" style={{ marginBottom: 14 }}>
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
        <Form.Item name="taxiQueryType" label="Query Type" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14 }}>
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

        <Form.Item name="taxiSeverity" label="Severity" style={{ marginBottom: 14 }}>
          <Select placeholder="Select severity" style={fullWidth}>
            {['Low', 'Medium', 'High', 'Critical'].map((s) => (
              <Select.Option key={s} value={s}>{s}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="taxiIssueSummary" label="Issue Summary" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="Describe the taxi app issue" />
        </Form.Item>

        <Form.Item name="taxiReporterName" label="Rider/Driver Name" style={{ marginBottom: 14 }}>
          <Input placeholder="Name" style={inputStyle} />
        </Form.Item>

        <Form.Item name="taxiReporterContact" label="Contact Number" style={{ marginBottom: 14 }}>
          <Input placeholder="Mobile number" style={inputStyle} />
        </Form.Item>

        <Form.Item name="taxiTripId" label="Trip ID" style={{ marginBottom: 14 }}>
          <Input placeholder="Trip reference" style={inputStyle} />
        </Form.Item>

        <Form.Item name="taxiExpectedResolution" label="Expected Resolution Date" style={{ marginBottom: 14 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="taxiRemarks" label="Remarks" style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="Additional notes" />
        </Form.Item>
      </div>
    </div>
  );
}

function GeneralFields() {
  return (
    <div style={card}>
      <div style={cardTitle}>General Details</div>
      <div style={grid2}>
        <Form.Item name="generalRequestCategory" label="Request Category" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14 }}>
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

        <Form.Item name="generalAssignedTeam" label="Assigned Team" style={{ marginBottom: 14 }}>
          <Input placeholder="Design, Accounts, Ops..." style={inputStyle} />
        </Form.Item>

        <Form.Item name="generalRequestTitle" label="Request Title" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input placeholder="Short title" style={inputStyle} />
        </Form.Item>

        <Form.Item name="generalRequestDescription" label="Request Description" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="Describe the request" />
        </Form.Item>

        <Form.Item name="generalRequestedBy" label="Requested By" style={{ marginBottom: 14 }}>
          <Input placeholder="Name" style={inputStyle} />
        </Form.Item>

        <Form.Item name="generalTargetDate" label="Target Date" style={{ marginBottom: 14 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="generalBudgetAmount" label="Budget (INR)" style={{ marginBottom: 14 }}>
          <InputNumber style={fullWidth} placeholder="0" />
        </Form.Item>

        <Form.Item name="generalRemarks" label="Remarks" style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="Additional remarks" />
        </Form.Item>
      </div>
    </div>
  );
}

function DailyActivityFields() {
  return (
    <div style={card}>
      <div style={cardTitle}>Daily Activity Details</div>
      <div style={grid2}>
        <Form.Item name="dailyEmployeeName" label="Employee Name" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14 }}>
          <Input placeholder="Employee name" style={inputStyle} />
        </Form.Item>

        <Form.Item name="dailyActivityDate" label="Activity Date" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="dailyTaskTitle" label="Task Title" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input placeholder="Short activity title" style={inputStyle} />
        </Form.Item>

        <Form.Item name="dailyTaskDescription" label="Task Description" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="What work was assigned" />
        </Form.Item>

        <Form.Item name="dailyExpectedCompletion" label="Expected Completion" style={{ marginBottom: 14 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="dailyActualCompletion" label="Actual Completion" style={{ marginBottom: 14 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="dailyWorkStatus" label="Work Status" style={{ marginBottom: 14 }}>
          <Select placeholder="Select status" style={fullWidth}>
            {[
              ['NotStarted', 'Not Started'],
              ['InProgress', 'In Progress'],
              ['Completed', 'Completed'],
              ['Blocked', 'Blocked'],
            ].map(([value, label]) => (
              <Select.Option key={value} value={value}>{label}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="dailyBlockers" label="Blockers" style={{ marginBottom: 14 }}>
          <Input placeholder="Dependencies or issues" style={inputStyle} />
        </Form.Item>

        <Form.Item name="dailyManagerNotes" label="Manager Notes" style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="Completion notes" />
        </Form.Item>
      </div>
    </div>
  );
}

function SupportFields() {
  return (
    <div style={card}>
      <div style={cardTitle}>Support Details</div>
      <div style={grid2}>
        <Form.Item name="supportChannel" label="Channel" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14 }}>
          <Select placeholder="Select channel" style={fullWidth}>
            {['Call', 'WhatsApp', 'Email', 'InPerson', 'Portal'].map((c) => (
              <Select.Option key={c} value={c}>{c}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="supportIssueCategory" label="Issue Category" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14 }}>
          <Select placeholder="Select category" style={fullWidth}>
            {[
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

        <Form.Item name="supportIssueSummary" label="Issue Summary" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="Describe the issue" />
        </Form.Item>

        <Form.Item name="supportReporterName" label="Reported By" style={{ marginBottom: 14 }}>
          <Input placeholder="Name" style={inputStyle} />
        </Form.Item>

        <Form.Item name="supportReporterContact" label="Contact" style={{ marginBottom: 14 }}>
          <Input placeholder="Mobile or email" style={inputStyle} />
        </Form.Item>

        <Form.Item name="supportSeverity" label="Severity" style={{ marginBottom: 14 }}>
          <Select placeholder="Select severity" style={fullWidth}>
            {['Low', 'Medium', 'High', 'Critical'].map((s) => (
              <Select.Option key={s} value={s}>{s}</Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item name="supportResolvedAt" label="Resolved At" style={{ marginBottom: 14 }}>
          <DatePicker style={fullWidth} format="DD/MM/YYYY" />
        </Form.Item>

        <Form.Item name="supportRootCause" label="Root Cause" style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={2} style={{ ...inputStyle, resize: 'none' }} placeholder="What caused this issue" />
        </Form.Item>

        <Form.Item name="supportResolutionNotes" label="Resolution Notes" style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="How it was resolved" />
        </Form.Item>
      </div>
    </div>
  );
}

function LoanFields() {
  return (
    <div style={card}>
      <div style={cardTitle}>Loan Details</div>
      <div style={grid2}>
        <Form.Item name="loanType" label="Loan Type" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 14 }}>
          <Select placeholder="Select loan type" style={fullWidth}
            options={['Personal', 'Home', 'Business', 'Vehicle', 'Education', 'Other'].map((v) => ({ value: v, label: v }))} />
        </Form.Item>
        <Form.Item name="loanAmount" label="Loan Amount (INR)" style={{ marginBottom: 14 }}>
          <InputNumber style={fullWidth} min={0} placeholder="500000" />
        </Form.Item>
        <Form.Item name="loanLender" label="Bank / Lender" style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input placeholder="Lender name" style={inputStyle} />
        </Form.Item>
        <Form.Item name="loanDescription" label="Description" style={{ marginBottom: 14, gridColumn: '1 / -1' }}>
          <Input.TextArea rows={3} style={{ ...inputStyle, resize: 'none' }} placeholder="What the customer needs" />
        </Form.Item>
      </div>
    </div>
  );
}

export function renderTicketTypeFields(ticketType: TicketType) {
  switch (ticketType) {
    case 'Insurance':
      return <InsuranceFields />;
    case 'O2Taxi':
      return <O2TaxiFields />;
    case 'Loans':
      return <LoanFields />;
    // Items made with the earlier separate form are view-only.
    case 'NewInsurance':
      return null;
    case 'General':
    case 'Payment':
      return <GeneralFields />;
    case 'DailyActivity':
    case 'Office':
      return <DailyActivityFields />;
    case 'Support':
    case 'Other':
      return <SupportFields />;
    default:
      return <InsuranceFields />;
  }
}
