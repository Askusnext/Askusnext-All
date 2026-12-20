import { useEffect, useMemo, useState } from 'react';
import {
  Table, Button, Modal, Form, Input, InputNumber, Select, Tag, message,
  Space, Switch, Typography, Tooltip, Upload, Checkbox, Alert, Popconfirm, Radio,
} from 'antd';
import {
  PlusOutlined, EditOutlined, ReloadOutlined, UploadOutlined, FileSearchOutlined, CheckOutlined, CloseOutlined, DeleteOutlined, IdcardOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import {
  userApi, type ManagedUser, SUPER_ADMIN_EMAIL,
} from '../api/mockApi';
import { PERMISSION_OPTIONS, type UserRole } from '../types';
import { useAppSelector } from '../store';
import { presenceApi } from '../api/presence';
import { roleLabel } from '../access';
import { PARTNER_TIERS, inr, partnerLabel, tierFor } from '../lib/partnerPlan';

const { Title, Text } = Typography;

const ROLE_COLORS: Record<UserRole | 'Customer', string> = {
  SuperAdmin: 'gold',
  Customer: 'default',
  Admin: 'red',
  Employee: 'blue',
  Agent: 'green',
};

const ROLE_OPTIONS: { label: string; value: UserRole }[] = [
  { label: 'Admin', value: 'Admin' },
  { label: 'Employee', value: 'Employee' },
  { label: 'Askus Partner', value: 'Agent' },
];
const AADHAAR_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
const AADHAAR_MAX_BYTES = 5 * 1024 * 1024;
const PAN_PATTERN = /^[A-Za-z]{5}\d{4}[A-Za-z]$/;

// Same type/size rules as Aadhaar; returning false keeps the file local until the form is saved.
const beforeDocUpload = (label: string) => (file: File) => {
  if (!AADHAAR_TYPES.includes(file.type)) { message.error(`${label} must be a JPG, PNG or PDF`); return Upload.LIST_IGNORE; }
  if (file.size > AADHAAR_MAX_BYTES) { message.error('File must be 5 MB or smaller'); return Upload.LIST_IGNORE; }
  return false;
};

export default function UserManagementPage() {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ManagedUser | null>(null);
  const [saving, setSaving] = useState(false);
  // Full PAN details of the user being edited, fetched on demand (the list only carries a masked number).
  const [pan, setPan] = useState<{ panNumber: string | null; url: string | null; backUrl: string | null } | null>(null);
  const [form] = Form.useForm();
  const [approving, setApproving] = useState<ManagedUser | null>(null);
  const [approveForm] = Form.useForm();
  const approveRole = Form.useWatch('role', approveForm) as UserRole | undefined;
  const selectedRole = Form.useWatch('role', form) as UserRole | undefined;

  // Only Super Admin can create Admins; an Admin manages Employees and Agents.
  const isSuperAdmin = useAppSelector((s) => s.auth.user?.role) === 'SuperAdmin';
  const roleOptions = isSuperAdmin ? ROLE_OPTIONS : ROLE_OPTIONS.filter((r) => r.value !== 'Admin');

  const loadUsers = async () => {
    setLoading(true);
    try {
      setUsers(await userApi.list());
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadUsers(); }, []);

  // Super Admin only: the Admins an Employee/Agent can be assigned to.
  const [admins, setAdmins] = useState<{ id: string; name: string }[]>([]);
  const [assigning, setAssigning] = useState<string | null>(null);
  useEffect(() => {
    if (isSuperAdmin) presenceApi.admins().then(setAdmins).catch(() => undefined);
  }, [isSuperAdmin]);

  // The list changes only after the server confirms; until then the Select keeps showing the saved value.
  const changeAssignment = (u: ManagedUser, adminId: string | null) => {
    const to = adminId ? admins.find((a) => a.id === adminId)?.name ?? 'this Admin' : null;
    Modal.confirm({
      title: to ? `Assign ${u.name} to ${to}?` : `Remove ${u.name} from their Admin?`,
      content: to
        ? 'The Admin will see this person\'s presence and staff data. A previous Admin loses access immediately.'
        : 'No Admin will see this person any more. Only Super Admins will.',
      okText: to ? 'Assign' : 'Unassign',
      onOk: async () => {
        setAssigning(u.id);
        try {
          await presenceApi.assign(u.id, adminId);
          message.success(to ? `${u.name} now reports to ${to}` : `${u.name} is unassigned`);
          await loadUsers();
        } catch (err) {
          message.error(err instanceof Error ? err.message : 'Could not change the assignment');
        } finally {
          setAssigning(null);
        }
      },
    });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(u =>
      u.name.toLowerCase().includes(q) ||
      (u.email ?? '').toLowerCase().includes(q) ||
      u.mobile.toLowerCase().includes(q) ||
      (u.userCode ?? '').toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q),
    );
  }, [users, search]);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ role: 'Agent', permissions: [], partnerCategory: 'FREELANCER', experienceYears: 0 });
    setModalOpen(true);
  };

  const openEdit = (user: ManagedUser) => {
    setEditing(user);
    setPan(null);
    // Accounts made before first/last names existed have only a full name.
    const [first = '', ...rest] = user.name && user.name !== user.email && user.name !== user.mobile ? user.name.trim().split(/\s+/) : [];
    form.setFieldsValue({
      firstName: user.firstName ?? first,
      lastName: user.lastName ?? rest.join(' '),
      age: user.age ?? null,
      aadhaarFront: [],
      aadhaarBack: [],
      email: user.email,
      mobile: user.mobile.replace(/^\+91/, ''),
      role: user.role,
      partnerCategory: user.partnerCategory ?? 'FREELANCER',
      experienceYears: user.experienceYears ?? 0,
      permissions: user.permissions ?? [],
      panNumber: '',
      panImage: [],
    });
    setModalOpen(true);
    if (user.hasPan || user.panMasked) {
      userApi.panDetails(user.id)
        .then((d) => { setPan(d); form.setFieldsValue({ panNumber: d.panNumber ?? '' }); })
        .catch((err) => message.error(err instanceof Error ? err.message : 'Could not load PAN details'));
    }
  };

  const handleSave = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      if (editing) {
        await userApi.update(editing.id, {
          firstName: values.firstName.trim(),
          lastName: values.lastName.trim(),
          age: values.age ?? null,
          email: values.email.trim(),
          mobile: values.mobile,
          role: values.role,
          ...(values.role === 'Agent' ? { partnerCategory: values.partnerCategory, experienceYears: values.partnerCategory === 'EXPERIENCED' ? values.experienceYears ?? 0 : undefined } : {}),
          aadhaar: values.aadhaarFront?.[0]?.originFileObj as File | undefined,
          aadhaarBack: values.aadhaarBack?.[0]?.originFileObj as File | undefined,
        });
        if (values.role !== 'Admin') await userApi.setPermissions(editing.id, values.permissions ?? []);
        const newNumber = (values.panNumber ?? '').trim().toUpperCase();
        const newImage = values.panImage?.[0]?.originFileObj as File | undefined;
        const newBackImage = values.panBackImage?.[0]?.originFileObj as File | undefined;
        const numberChanged = !!newNumber && newNumber !== (pan?.panNumber ?? '');
        if (numberChanged || newImage || newBackImage) {
          await userApi.updatePan(editing.id, {
            panNumber: numberChanged ? newNumber : undefined,
            panImage: newImage,
            panBackImage: newBackImage,
          });
        }
        message.success('User updated');
      } else {
        await userApi.create({
          name: values.name,
          email: values.email,
          mobile: values.mobile,
          role: values.role,
          ...(values.role === 'Agent' ? { partnerCategory: values.partnerCategory, experienceYears: values.partnerCategory === 'EXPERIENCED' ? values.experienceYears ?? 0 : undefined } : {}),
          aadhaar: values.aadhaarFront?.[0]?.originFileObj as File | undefined,
          aadhaarBack: values.aadhaarBack?.[0]?.originFileObj as File | undefined,
          panNumber: values.panNumber,
          panImage: values.panImage?.[0]?.originFileObj as File | undefined,
          panBackImage: values.panBackImage?.[0]?.originFileObj as File | undefined,
          permissions: values.role === 'Admin' ? [] : values.permissions ?? [],
        });
        message.success(
          isSuperAdmin ? 'User created' : 'Sent to Super Admin for approval. They can sign in once approved.',
        );
      }
      setModalOpen(false);
      await loadUsers();
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const viewAadhaar = async (user: ManagedUser) => {
    try {
      const d = await userApi.aadhaarUrls(user.id);
      window.open(d.frontUrl, '_blank', 'noopener');
      if (d.backUrl) window.open(d.backUrl, '_blank', 'noopener');
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Could not open Aadhaar');
    }
  };

  const viewPan = async (user: ManagedUser) => {
    try {
      const d = await userApi.panDetails(user.id);
      if (!d.url) throw new Error('No PAN image uploaded');
      window.open(d.url, '_blank', 'noopener');
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Could not open PAN');
    }
  };

  const viewPanBack = async (user: ManagedUser) => {
    try {
      const d = await userApi.panDetails(user.id);
      if (!d.backUrl) throw new Error('No PAN back image uploaded');
      window.open(d.backUrl, '_blank', 'noopener');
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Could not open PAN');
    }
  };

  const removePan = async (user: ManagedUser) => {
    try {
      await userApi.deletePan(user.id);
      message.success('PAN number and image removed');
      setPan(null);
      form.setFieldsValue({ panNumber: '', panImage: [], panBackImage: [] });
      setEditing({ ...user, hasPan: false, panMasked: null });
      await loadUsers();
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Could not remove PAN');
    }
  };

  const handleReview = async (user: ManagedUser, approve: boolean) => {
    try {
      await userApi.review(user.id, approve);
      message.success(approve ? `${user.name} approved` : `${user.name} rejected`);
      await loadUsers();
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const isRequest = (u: ManagedUser) => u.approvalStatus === 'PENDING' && (u.role as string) === 'Customer';

  const openApprove = (u: ManagedUser) => {
    setApproving(u);
    approveForm.resetFields();
    approveForm.setFieldsValue({ role: 'Agent', permissions: [] });
  };

  const confirmApprove = async () => {
    if (!approving) return;
    const v = await approveForm.validateFields();
    setSaving(true);
    try {
      await userApi.review(approving.id, true, { role: v.role, permissions: v.role === 'Admin' ? [] : v.permissions ?? [] });
      message.success(`${approving.name} approved as ${roleLabel(v.role)}`);
      setApproving(null);
      await loadUsers();
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  const pendingCount = users.filter((u) => u.approvalStatus === 'PENDING').length;

  const handleToggleActive = async (user: ManagedUser, next: boolean) => {
    try {
      await userApi.setActive(user.id, next);
      message.success(next ? 'User activated' : 'User deactivated');
      await loadUsers();
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const columns: ColumnsType<ManagedUser> = [
    {
      title: 'Name',
      dataIndex: 'name',
      key: 'name',
      width: 200,
      render: (name: string, u) => (
        <Space direction="vertical" size={0}>
          <Text strong>{name}</Text>
          {u.email?.toLowerCase() === SUPER_ADMIN_EMAIL && (
            <Tag color="gold" style={{ marginTop: 2 }}>Super Admin</Tag>
          )}
        </Space>
      ),
    },
    { title: 'Code', dataIndex: 'userCode', key: 'userCode', width: 105, render: (c?: string | null) => (c ? <Text strong>{c}</Text> : <Text type="secondary">—</Text>) },
    { title: 'Age', dataIndex: 'age', key: 'age', width: 64, render: (age?: number | null) => age ?? <Text type="secondary">—</Text> },
    { title: 'Email', dataIndex: 'email', key: 'email', width: 250 },
    { title: 'Mobile', dataIndex: 'mobile', key: 'mobile', width: 145 },
    {
      title: 'PAN',
      key: 'pan',
      width: 110,
      render: (_, u) => u.panMasked ?? <Text type="secondary">—</Text>,
    },
    {
      title: 'Role',
      dataIndex: 'role',
      key: 'role',
      width: 140,
      filters: ROLE_OPTIONS.map(r => ({ text: r.label, value: r.value })),
      onFilter: (value, record) => record.role === value,
      render: (role: UserRole, u) => (
        <Space direction="vertical" size={2}>
          <Tag color={ROLE_COLORS[role]} style={{ margin: 0 }}>{roleLabel(role)}</Tag>
          {role === 'Agent' && <Text type="secondary" style={{ fontSize: 12.5 }}>{partnerLabel(u.partnerCategory ?? 'FREELANCER', u.experienceYears)}</Text>}
        </Space>
      ),
    },
    ...(isSuperAdmin
      ? [{
          title: 'Reports to',
          key: 'reportsTo',
          width: 210,
          render: (_: unknown, u: ManagedUser) =>
            (u.role === 'Employee' || u.role === 'Agent') && u.approvalStatus !== 'PENDING' && u.isActive ? (
              <Select
                size="small"
                style={{ minWidth: 170 }}
                data-testid={`assign-${u.id}`}
                loading={assigning === u.id}
                value={u.reportingAdminId ?? 'none'}
                onChange={(v) => changeAssignment(u, v === 'none' ? null : v)}
                options={[{ value: 'none', label: 'Unassigned' }, ...admins.map((a) => ({ value: a.id, label: a.name }))]}
              />
            ) : <Text type="secondary">—</Text>,
        }]
      : []),
    {
      title: 'Permissions',
      dataIndex: 'permissions',
      key: 'permissions',
      width: 220,
      render: (permissions: string[] | undefined, u) =>
        u.role === 'Admin' || u.role === 'SuperAdmin'
          ? <Text type="secondary">Full access</Text>
          : (permissions?.length
              ? permissions.map((p) => <Tag key={p}>{p}</Tag>)
              : <Text type="secondary">None</Text>),
    },
    {
      title: 'Status',
      dataIndex: 'isActive',
      key: 'isActive',
      width: 150,
      render: (isActive: boolean, u) => {
        if (u.approvalStatus === 'PENDING') return <Tag color="orange">{(u.role as string) === 'Customer' ? 'Access request' : 'Pending approval'}</Tag>;
        const isSuper = u.email?.toLowerCase() === SUPER_ADMIN_EMAIL;
        return (
          <Space wrap={false}>
            <Switch
              checked={isActive}
              disabled={isSuper}
              onChange={(next) => handleToggleActive(u, next)}
            />
            <Text type={isActive ? 'success' : 'secondary'} style={{ whiteSpace: 'nowrap' }}>
              {isActive ? 'Active' : 'Inactive'}
            </Text>
          </Space>
        );
      },
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 150,
      fixed: 'right' as const,
      render: (_, u) => (
        <Space>
          {u.approvalStatus === 'PENDING' && (isSuperAdmin || isRequest(u)) && (
            <>
              {isRequest(u)
                ? <Button size="small" type="primary" icon={<CheckOutlined />} onClick={() => openApprove(u)}>Review</Button>
                : (
                  <Popconfirm title={`Approve ${u.name}?`} okText="Approve" onConfirm={() => handleReview(u, true)}>
                    <Button size="small" type="primary" icon={<CheckOutlined />}>Approve</Button>
                  </Popconfirm>
                )}
              <Popconfirm title={`Reject ${u.name}?`} okText="Reject" okButtonProps={{ danger: true }} onConfirm={() => handleReview(u, false)}>
                <Button size="small" danger icon={<CloseOutlined />}>Reject</Button>
              </Popconfirm>
            </>
          )}
          <Tooltip title="Edit">
            <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(u)} />
          </Tooltip>
          <Tooltip title="View Aadhaar">
            <Button size="small" icon={<FileSearchOutlined />} disabled={!u.hasAadhaar} onClick={() => viewAadhaar(u)} />
          </Tooltip>
          <Tooltip title="View PAN">
            <Button size="small" icon={<IdcardOutlined />} disabled={!u.hasPan} onClick={() => viewPan(u)} />
          </Tooltip>
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: 32 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16, marginBottom: 20 }}>
        <div>
          <Title level={3} style={{ margin: 0 }}>User Management</Title>
          <Text type="secondary">
            Manage staff accounts and roles. Staff sign in with a one-time code sent to their email or mobile.
          </Text>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={loadUsers}>Refresh</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>Add User</Button>
        </Space>
      </div>

      {pendingCount > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={isSuperAdmin
            ? `${pendingCount} staff account${pendingCount > 1 ? 's' : ''} or request${pendingCount > 1 ? 's' : ''} waiting for review`
            : `${pendingCount} account${pendingCount > 1 ? 's' : ''} waiting for Super Admin approval`}
        />
      )}

      <Input.Search
        placeholder="Search by name, code, email, mobile or role"
        allowClear
        style={{ maxWidth: 360, marginBottom: 16 }}
        onChange={(e) => setSearch(e.target.value)}
      />

      <Table
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={filtered}
        scroll={{ x: 1500 }}
        pagination={{ pageSize: 10, showSizeChanger: false }}
      />

      <Modal
        title={`Approve ${approving?.name ?? ''}`}
        open={!!approving}
        onOk={confirmApprove}
        confirmLoading={saving}
        onCancel={() => setApproving(null)}
        okText="Approve"
        destroyOnClose
      >
        <Space direction="vertical" size={2} style={{ marginBottom: 16 }}>
          <Text type="secondary">{approving?.email ?? '—'} · {approving?.mobile || '—'}</Text>
          {approving?.hasAadhaar && (
            <Button size="small" icon={<FileSearchOutlined />} onClick={() => approving && viewAadhaar(approving)}>View Aadhaar</Button>
          )}
        </Space>
        <Form form={approveForm} layout="vertical">
          <Form.Item name="role" label="Role" rules={[{ required: true, message: 'Select a role' }]}>
            <Select options={roleOptions} />
          </Form.Item>
          {approveRole !== 'Admin' && (
            <Form.Item name="permissions" label="Permissions">
              <Checkbox.Group options={PERMISSION_OPTIONS.map((p) => ({ label: p.label, value: p.value }))} />
            </Form.Item>
          )}
        </Form>
      </Modal>

      {/* Create / Edit modal */}
      <Modal
        title={editing ? 'Edit User' : 'Add User'}
        open={modalOpen}
        onOk={handleSave}
        confirmLoading={saving}
        onCancel={() => setModalOpen(false)}
        okText={editing ? 'Save' : 'Create'}
        destroyOnClose
      >
        <Form form={form} layout="vertical" style={{ marginTop: 12 }}>
          {editing ? (
            <>
              <Form.Item
                name="firstName"
                label="First name"
                rules={[{ required: true, whitespace: true, message: 'Enter the first name' }, { transform: (v?: string) => v?.trim(), min: 3, message: 'First name must be at least 3 characters' }]}
              >
                <Input maxLength={60} placeholder="Enter First Name" />
              </Form.Item>
              <Form.Item name="lastName" label="Last name" rules={[{ required: true, whitespace: true, message: 'Enter the last name' }]}>
                <Input maxLength={60} placeholder="Enter Last Name" />
              </Form.Item>
              <Form.Item name="age" label="Age" rules={[{ type: 'integer', min: 18, max: 100, message: 'Age must be a whole number from 18 to 100' }]}>
                <InputNumber style={{ width: '100%' }} placeholder="Enter Age" />
              </Form.Item>
            </>
          ) : (
            <Form.Item
              name="name"
              label="Full name"
              rules={[{ required: true, message: 'Enter the full name' }]}
            >
              <Input placeholder="e.g. Priya Sharma" />
            </Form.Item>
          )}

          <Form.Item
            name="email"
            label="Email"
            extra={editing ? 'If you change the email or mobile, this person must verify both by OTP at the next sign-in.' : undefined}
            rules={[
              { required: true, message: 'Enter an email' },
              { type: 'email', message: 'Enter a valid email' },
            ]}
          >
            <Input placeholder="name@example.com" />
          </Form.Item>

          <Form.Item
            name="mobile"
            label="Mobile number"
            rules={[
              { required: true, message: 'Enter a mobile number' },
              { pattern: /^[6-9]\d{9}$/, message: 'Enter a valid 10-digit mobile' },
            ]}
          >
            <Input addonBefore="+91" maxLength={10} placeholder="10-digit number" />
          </Form.Item>

          <Form.Item
            name="role"
            label="Role"
            rules={[{ required: true, message: 'Select a role' }]}
          >
            <Select
              options={roleOptions}
              disabled={!!editing && editing.email?.toLowerCase() === SUPER_ADMIN_EMAIL}
            />
          </Form.Item>

          {/* An Askus Partner is a freelancer (no target) or an experienced partner whose years set the monthly target and basic pay. */}
          <Form.Item noStyle shouldUpdate={(a, b) => a.role !== b.role || a.partnerCategory !== b.partnerCategory || a.experienceYears !== b.experienceYears}>
            {({ getFieldValue }) => getFieldValue('role') === 'Agent' && (
              <div style={{ border: '1px solid #e8ecf2', borderRadius: 12, padding: '12px 14px 4px', marginBottom: 16, background: '#fafbfd' }}>
                <Form.Item name="partnerCategory" label="Partner type" style={{ marginBottom: 10 }}>
                  <Radio.Group optionType="button" buttonStyle="solid"
                    options={[{ value: 'FREELANCER', label: 'Freelancer' }, { value: 'EXPERIENCED', label: 'Experienced' }]} />
                </Form.Item>
                {getFieldValue('partnerCategory') === 'EXPERIENCED' && (
                  <Form.Item name="experienceYears" label="Years of experience" style={{ marginBottom: 10 }}
                    rules={[{ required: true, type: 'integer', min: 0, max: 60, message: 'Enter whole years, 0 to 60' }]}>
                    <InputNumber min={0} max={60} style={{ width: 160 }} addonAfter="years" />
                  </Form.Item>
                )}
                <div style={{ fontSize: 13.5, color: '#475569', marginBottom: 10 }}>
                  {getFieldValue('partnerCategory') === 'EXPERIENCED' ? (() => {
                    const t = tierFor(getFieldValue('experienceYears'));
                    return <><b>{t.label}</b>: basic pay {inr(t.basicPay)} a month, Motor target {inr(t.motorTarget)} a month. The other products' targets and the incentive rates are the same for everyone.</>;
                  })() : 'Freelancer: no monthly target and no basic pay. Earns the commission recorded on the business referred.'}
                </div>
              </div>
            )}
          </Form.Item>

          <>
              <Form.Item
                name="aadhaarFront"
                label={editing?.hasAadhaar ? 'Replace Aadhaar front page' : 'Aadhaar front page'}
                valuePropName="fileList"
                getValueFromEvent={(e) => e?.fileList}
                extra="JPG, PNG or PDF, up to 5 MB. Stored privately; only Admins can view it."
              >
                <Upload maxCount={1} accept=".jpg,.jpeg,.png,.pdf" beforeUpload={beforeDocUpload('Aadhaar front')}>
                  <Button icon={<UploadOutlined />}>Select file</Button>
                </Upload>
              </Form.Item>

              <Form.Item
                name="aadhaarBack"
                label={editing?.hasAadhaar ? 'Replace Aadhaar back page' : 'Aadhaar back page'}
                valuePropName="fileList"
                getValueFromEvent={(e) => e?.fileList}
                extra="JPG, PNG or PDF, up to 5 MB. Stored privately; only Admins can view it."
              >
                <Upload maxCount={1} accept=".jpg,.jpeg,.png,.pdf" beforeUpload={beforeDocUpload('Aadhaar back')}>
                  <Button icon={<UploadOutlined />}>Select file</Button>
                </Upload>
              </Form.Item>
          </>

          <Form.Item
            name="panNumber"
            label="PAN number"
            normalize={(v: string) => v?.toUpperCase()}
            rules={[
              { pattern: PAN_PATTERN, message: 'Enter a valid PAN (for example ABCDE1234F)' },
            ]}
            extra={editing && editing.hasPan ? 'Change the number and save to edit it.' : undefined}
          >
            <Input maxLength={10} placeholder="ABCDE1234F" style={{ textTransform: 'uppercase' }} />
          </Form.Item>

          <Form.Item
            name="panImage"
            label={editing && editing.hasPan ? 'Replace PAN front image' : 'PAN front image'}
            valuePropName="fileList"
            getValueFromEvent={(e) => e?.fileList}
            extra="JPG, PNG or PDF, up to 5 MB. Stored privately; only Admins can view it."
          >
            <Upload maxCount={1} accept=".jpg,.jpeg,.png,.pdf" beforeUpload={beforeDocUpload('PAN front')}>
              <Button icon={<UploadOutlined />}>Select file</Button>
            </Upload>
          </Form.Item>

          <Form.Item
            name="panBackImage"
            label={editing && editing.hasPan ? 'Replace PAN back image' : 'PAN back image'}
            valuePropName="fileList"
            getValueFromEvent={(e) => e?.fileList}
            extra="JPG, PNG or PDF, up to 5 MB. Stored privately; only Admins can view it."
          >
            <Upload maxCount={1} accept=".jpg,.jpeg,.png,.pdf" beforeUpload={beforeDocUpload('PAN back')}>
              <Button icon={<UploadOutlined />}>Select file</Button>
            </Upload>
          </Form.Item>

          {editing && (editing.hasPan || editing.panMasked) && (
            <Space style={{ marginBottom: 16 }}>
              <Button size="small" icon={<FileSearchOutlined />} disabled={!pan?.url} onClick={() => viewPan(editing)}>View PAN front</Button>
              <Button size="small" icon={<FileSearchOutlined />} disabled={!pan?.backUrl} onClick={() => viewPanBack(editing)}>View PAN back</Button>
              <Popconfirm
                title="Remove PAN number and image?"
                description="The stored PAN image is deleted permanently."
                okText="Remove"
                okButtonProps={{ danger: true }}
                onConfirm={() => removePan(editing)}
              >
                <Button size="small" danger icon={<DeleteOutlined />}>Remove PAN</Button>
              </Popconfirm>
            </Space>
          )}

          {selectedRole !== 'Admin' && (
            <Form.Item name="permissions" label="Permissions">
              <Checkbox.Group options={PERMISSION_OPTIONS.map((p) => ({ label: p.label, value: p.value }))} />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </div>
  );
}
