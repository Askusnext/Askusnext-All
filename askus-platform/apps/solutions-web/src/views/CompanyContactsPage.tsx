import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, AutoComplete, Button, Card, Checkbox, Empty, Form, Input, Modal, Popconfirm, Select, Space, Spin, Tag, Typography, message } from 'antd';
import { DeleteOutlined, EditOutlined, MailOutlined, PhoneOutlined, PlusOutlined, WhatsAppOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { COMPANY_TYPES, CONTACT_PURPOSES, companyContactsApi, type CompanyContact, type CompanyContactInput } from '../api/companyContacts';
import { isAdminRole } from '../access';
import { waNumber } from '../components/ShareLink';
import { GENERAL_INSURERS } from '../lib/insurers';
import { useAppSelector } from '../store';

const { Title, Text } = Typography;
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const options = (list: string[]) => list.map((v) => ({ value: v, label: v }));
const digits = (s: string) => s.replace(/\D/g, '');
/** WhatsApp works on mobile numbers only: a landline or a 1800 number gets no button. */
const whatsAppOf = (phone: string) => (/^[6-9]\d{9}$/.test(phone) ? waNumber(phone) : '');

/** Every word typed must be somewhere in the contact; a number also matches a phone typed with spaces. */
export function matches(c: CompanyContact, search: string) {
  const text = [c.name, c.role, c.company, c.companyType, c.email, c.phone, c.altPhone, c.branch, c.ourCode, c.notes, ...c.purposes].join(' ').toLowerCase();
  const number = digits(search);
  if (number.length >= 4 && !/[a-z]/i.test(search) && [c.phone, c.altPhone ?? ''].some((p) => p.includes(number.length > 10 ? number.slice(-10) : number))) return true;
  return search.toLowerCase().split(/\s+/).every((w) => text.includes(w));
}

const phoneRule = (label: string) => ({
  validator: async (_: unknown, v?: string) => {
    if (v && !/^\+?\d{8,14}$/.test(v.replace(/[\s().-]/g, ''))) throw new Error(`Enter a correct ${label}`);
  },
});

function ContactForm({ contact, companies, onClose, onSaved }: { contact: CompanyContact | null; companies: string[]; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<CompanyContactInput & { left?: boolean }>();
  const [saving, setSaving] = useState(false);
  const type = Form.useWatch('companyType', form);
  const known = [...new Set([...companies, ...(type === 'Insurance company' ? GENERAL_INSURERS : [])])].sort();

  const save = async ({ left, ...v }: CompanyContactInput & { left?: boolean }) => {
    setSaving(true);
    try {
      const body = { ...v, isActive: !left };
      await (contact ? companyContactsApi.update(contact.id, body) : companyContactsApi.create(body));
      message.success(contact ? 'Contact saved' : 'Contact added');
      onSaved();
    } catch (e) { message.error(errText(e), 6); } finally { setSaving(false); }
  };

  return (
    <Modal open title={contact ? 'Edit contact' : 'Add company contact'} onCancel={onClose} onOk={() => form.submit()} okText={contact ? 'Save' : 'Add contact'} confirmLoading={saving} maskClosable={false} width={640}>
      <Form form={form} layout="vertical" onFinish={(v) => void save(v)} scrollToFirstError
        initialValues={contact ? { ...contact, left: !contact.isActive } : { companyType: 'Insurance company' }}>
        <div className="contact-form">
          <Form.Item name="name" label="Name" rules={[{ required: true, whitespace: true, message: 'Enter the name' }]}><Input maxLength={80} placeholder="Praveen" /></Form.Item>
          <Form.Item name="role" label="Role" rules={[{ required: true, whitespace: true, message: 'Enter their role' }]}><Input maxLength={80} placeholder="Manager" /></Form.Item>
          <Form.Item name="companyType" label="Type of company" rules={[{ required: true, message: 'Choose the type' }]}><Select options={options(COMPANY_TYPES)} /></Form.Item>
          <Form.Item name="company" label="Company" rules={[{ required: true, whitespace: true, message: 'Enter the company' }]}>
            <AutoComplete maxLength={100} options={options(known)} filterOption={(q, o) => String(o?.value).toLowerCase().includes(q.toLowerCase())} placeholder="Oriental Insurance" />
          </Form.Item>
          <Form.Item name="phone" label="Phone" rules={[{ required: true, message: 'Enter the phone number' }, phoneRule('phone number')]}><Input type="tel" maxLength={20} placeholder="98765 43210" /></Form.Item>
          <Form.Item name="email" label="Email" rules={[{ required: true, message: 'Enter the email' }, { type: 'email', message: 'Enter a correct email' }]}><Input maxLength={120} placeholder="name@company.com" /></Form.Item>
          <Form.Item className="is-wide" name="purposes" label="Contact them for" rules={[{ required: true, message: 'Choose at least one' }]}>
            <Select mode="multiple" options={options(CONTACT_PURPOSES)} placeholder="Quotation, Claims…" />
          </Form.Item>
          <Form.Item name="altPhone" label="Second phone (optional)" rules={[phoneRule('second phone number')]}><Input type="tel" maxLength={20} /></Form.Item>
          <Form.Item name="branch" label="Branch / City (optional)"><Input maxLength={100} placeholder="Coimbatore" /></Form.Item>
          <Form.Item className="is-wide" name="ourCode" label="Our agent / partner code with them (optional)"><Input maxLength={40} /></Form.Item>
          <Form.Item className="is-wide" name="notes" label="Notes (optional)" extra="Best time to call, whom to go to next. Do not write passwords here."><Input.TextArea maxLength={1000} autoSize={{ minRows: 2, maxRows: 6 }} /></Form.Item>
        </div>
        {contact && <Form.Item name="left" valuePropName="checked" style={{ marginBottom: 0 }}><Checkbox>No longer there (left or moved)</Checkbox></Form.Item>}
      </Form>
    </Modal>
  );
}

function ContactCard({ c, canDelete, onEdit, onDelete }: { c: CompanyContact; canDelete: boolean; onEdit: () => void; onDelete: () => void }) {
  const wa = whatsAppOf(c.phone);
  return (
    <Card size="small" className={`contact-card${c.isActive ? '' : ' is-left'}`}>
      <div className="contact-head">
        <div>
          <strong>{c.name}</strong>
          <span>{c.role}</span>
        </div>
        <Space size={4}>
          <Button type="text" icon={<EditOutlined />} aria-label={`Edit ${c.name}`} onClick={onEdit} />
          {canDelete && (
            <Popconfirm title={`Delete ${c.name}?`} description="This cannot be undone." okText="Delete" okButtonProps={{ danger: true }} onConfirm={onDelete}>
              <Button type="text" danger icon={<DeleteOutlined />} aria-label={`Delete ${c.name}`} />
            </Popconfirm>
          )}
        </Space>
      </div>
      <div className="contact-company"><strong>{c.company}</strong>{c.branch && `, ${c.branch}`}<span>{c.companyType}</span></div>
      <div className="contact-tags">{!c.isActive && <Tag color="red">No longer there</Tag>}{c.purposes.map((p) => <Tag key={p} color="blue">{p}</Tag>)}</div>
      <div className="contact-lines">
        <a href={`tel:${c.phone}`}><PhoneOutlined /> {c.phone}</a>
        {c.altPhone && <a href={`tel:${c.altPhone}`}><PhoneOutlined /> {c.altPhone}</a>}
        {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer"><WhatsAppOutlined /> WhatsApp</a>}
        <a href={`mailto:${c.email}`}><MailOutlined /> {c.email}</a>
      </div>
      {c.ourCode && <div>Our code: <Text strong copyable>{c.ourCode}</Text></div>}
      {c.notes && <div className="contact-notes">{c.notes}</div>}
      <Text type="secondary" className="contact-by">{c.updatedByName ? `Changed by ${c.updatedByName}` : `Added by ${c.createdByName}`}, {dayjs(c.updatedAt).format('DD MMM YYYY')}</Text>
    </Card>
  );
}

/** Whom to call at the insurers, banks and other companies we work with, and for what. */
export default function CompanyContactsPage() {
  const canDelete = isAdminRole(useAppSelector((s) => s.auth.user)?.role);
  const [contacts, setContacts] = useState<CompanyContact[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [type, setType] = useState<string>();
  const [purpose, setPurpose] = useState<string>();
  const [showLeft, setShowLeft] = useState(false);
  const [editing, setEditing] = useState<CompanyContact | null | undefined>(undefined);

  const load = useCallback(async () => {
    try { setContacts(await companyContactsApi.list()); setError(''); } catch (e) { setError(errText(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => (contacts ?? []).filter((c) => (showLeft || c.isActive) && (!type || c.companyType === type) && (!purpose || c.purposes.includes(purpose)) && matches(c, search.trim())),
    [contacts, search, type, purpose, showLeft]);

  const remove = async (id: string) => {
    try { await companyContactsApi.remove(id); message.success('Contact deleted'); } catch (e) { message.error(errText(e), 6); }
    void load();
  };

  return (
    <div className="contacts-page">
      <div className="contacts-top">
        <div>
          <Title level={3} style={{ margin: 0 }}>Company Contacts</Title>
          <Text type="secondary">Whom to call at insurance companies, banks and others, and for what.</Text>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing(null)}>Add contact</Button>
      </div>
      <div className="contacts-filters">
        <Input type="search" placeholder="Search name, company, phone…" aria-label="Search contacts" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select allowClear placeholder="All companies" aria-label="Type of company" value={type} onChange={setType} options={options(COMPANY_TYPES)} />
        <Select allowClear placeholder="Any purpose" aria-label="Purpose" value={purpose} onChange={setPurpose} options={options(CONTACT_PURPOSES)} />
        <Checkbox checked={showLeft} onChange={(e) => setShowLeft(e.target.checked)}>Show people no longer there</Checkbox>
      </div>
      {error && <Alert type="error" showIcon style={{ marginBottom: 16 }} message="Could not load the contacts" description={error} action={<Button size="small" onClick={() => void load()}>Try again</Button>} />}
      {!contacts && !error && <Spin />}
      {contacts && !shown.length && <Empty description={contacts.length ? 'No contact matches' : 'No contacts yet. Add the first one.'} />}
      <div className="contacts-grid">
        {shown.map((c) => <ContactCard key={c.id} c={c} canDelete={canDelete} onEdit={() => setEditing(c)} onDelete={() => void remove(c.id)} />)}
      </div>
      {editing !== undefined && (
        <ContactForm contact={editing} companies={[...new Set((contacts ?? []).map((c) => c.company))]} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); void load(); }} />
      )}
    </div>
  );
}
