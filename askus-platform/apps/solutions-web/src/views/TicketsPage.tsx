import React, { useEffect, useState } from 'react';
import { policyExpiry } from '../lib/policyExpiry';
import { insurerOptions } from '../lib/insurers';
import { Card, Select, Button, Input, Tag, Spin, Tabs, DatePicker } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTickets } from '../hooks';
import { apiClient } from '../api/api';
import { activityApi, type StaffMember } from '../api/activity';
import { NAV_ITEMS, canOpen, canUseDocuments, isAdminRole } from '../access';
import AttendancePage from './AttendancePage';
import PendingWorkPage from './PendingWorkPage';
import { useAppSelector } from '../store';
import { StatusBadge, PriorityTag, ExpiryTag, STATUS_OPTIONS, STATUS_COLOR } from '../components/shared';
import type { TicketStatus, Priority } from '../types';
import DeleteWorkItemButton from '../components/DeleteWorkItemButton';
import MonthlyExcelButton from '../components/MonthlyExcelButton';
import NewWorkItemButton from '../components/NewWorkItemButton';
import { WORK_ITEM_TYPES, typeLabel } from '../components/workItemTypes';

export default function TicketsPage() {
  const navigate = useNavigate();
  const role = useAppSelector((s) => s.auth.user?.role);
  const isAdmin = isAdminRole(role);
  const user = useAppSelector((s) => s.auth.user);
  // Attendance and Pending Work are tabs here too, each with its own page instead of the list.
  const pages = NAV_ITEMS.filter((i) => i.workItemsTab && canOpen(user, i)).map((i) => i.workItemsTab);
  // Dashboard tiles link here with ?type= and ?status= to open a pre-filtered list.
  const [params, setParams] = useSearchParams();
  const asked = params.get('type') || 'all';
  const initialType = ['PendingWork', 'Attendance'].includes(asked) && !pages.includes(asked) ? 'all' : asked;
  const [activeTab, setActiveTab] = useState<string>(initialType);
  const [filters, setFilters] = useState({ search:'', status: params.get('status') || '', priority:'', insurer:'', ticketType: initialType === 'all' || pages.includes(initialType) ? '' : initialType, createdById:'', assignedToId:'', activityDate:'', page:1, pageSize:20 });
  // Daily Activity is listed only on its own tab, never mixed into All Work Items.
  // Closed work is left out until it is searched for (or the status "Closed" is chosen); the server decides which.
  const { data, loading, refetch } = useTickets(
    { ...filters, hideClosed: true, ...(activeTab === 'all' && !filters.ticketType ? { excludeType: 'DailyActivity' } : {}) }
  );
  const set = (k: string, v: string) => setFilters(f => ({ ...f, [k]: v, page:1 }));
  // Tabs and the "Work item type" select both drive the same server-side filter, so every tab's
  // count and pagination come straight from the backend instead of being re-filtered client-side.
  const showTab = (key: string) => { setActiveTab(key); set('ticketType', key === 'all' || pages.includes(key) ? '' : key); if (key !== 'DailyActivity') set('activityDate', ''); };
  // The tab is kept in the address, so a link opens it and Back returns to it.
  const selectTab = (key: string) => { showTab(key); setParams(key === 'all' ? {} : { type: key }, { replace: true }); };
  useEffect(() => { if (initialType !== activeTab) showTab(initialType); }, [initialType]); // eslint-disable-line react-hooks/exhaustive-deps
  const ownPage = pages.includes(activeTab);
  const daily = activeTab === 'DailyActivity';
  // These two are created only from their own tab, not from the global "New work item" menu.
  const isCcTab = activeTab === 'CCBillPayment' || activeTab === 'CCSwipe';

  // Who created each item, for the "Created by" filter — an Admin's own staff list, same as the dashboard's.
  // `staff` is everyone who can hold a work item, for the "Assigned to" filter.
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string; role: string }[]>([]);
  useEffect(() => {
    if (!isAdmin) return;
    apiClient.getDashboardUsers().then(setPeople).catch(() => setPeople([]));
    activityApi.staff().then(setStaff).catch(() => setStaff([]));
  }, [isAdmin]);

  return (
    <div>
      <div style={{ display:'flex', justifyContent:'space-between', flexWrap:'wrap', gap:12, marginBottom:16 }}>
        <div>
          <h2 style={{ margin:0 }}>Work Items</h2>
          {!ownPage && <p style={{ margin:0, color:'#111827', fontSize:15 }}>{data?.total ?? 0} work items</p>}
        </div>
        <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
          <Button onClick={() => navigate('/tickets/drafts')}>Drafts</Button>
          {/* Staff only, as on the server: an Employee's file holds their own work items. */}
          {canUseDocuments(role) && <MonthlyExcelButton title={isAdmin ? undefined : 'My work items created in'} />}
          {isCcTab ? (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate(`/tickets/new?type=${activeTab}`)}>
              New {typeLabel(activeTab)} work item
            </Button>
          ) : (
            <NewWorkItemButton />
          )}
        </div>
      </div>

      <Card style={{ marginBottom:14, borderRadius:10 }} styles={{ body:{ padding:'0' } }}>
        <Tabs
          className="wi-tabs"
          activeKey={activeTab}
          onChange={selectTab}
          items={[
            { key: 'all', label: '📋 All Work Items', children: null },
            { key: 'Insurance', label: '🛡️ Insurance', children: null },
            { key: 'Loans', label: '🏦 Loans', children: null },
            { key: 'CCBillPayment', label: '💳 CC Bill Payment', children: null },
            { key: 'CCSwipe', label: '💳 CC Swipe', children: null },
            { key: 'O2Taxi', label: '🚕 O2 Taxi', children: null },
            { key: 'General', label: '📌 General', children: null },
            { key: 'DailyActivity', label: '📅 Daily Activity', children: null },
            { key: 'Support', label: '🛠️ Support', children: null },
            ...(pages.includes('PendingWork') ? [{ key: 'PendingWork', label: '✅ Pending Work', children: null }] : []),
            ...(pages.includes('Attendance') ? [{ key: 'Attendance', label: '🕘 Attendance', children: null }] : []),
          ]}
          style={{ padding: '0 20px' }}
        />
      </Card>

      {activeTab === 'PendingWork' && ownPage && <PendingWorkPage attendance={pages.includes('Attendance')} />}
      {activeTab === 'Attendance' && ownPage && <AttendancePage />}
      {!ownPage && <>
      <Card style={{ marginBottom:14, borderRadius:10 }} styles={{ body:{ padding:'12px 16px' } }}>
        <div className="m-filters" style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
          <Input.Search placeholder={daily ? 'Search task title, description or notes…' : 'Vehicle number, owner or work item no. (finds closed ones too)'} style={{ flex:1, minWidth:200 }} allowClear
            onSearch={v => set('search', v)} />
          {daily && (
            <DatePicker placeholder="Activity date" format="DD/MM/YYYY" style={{ width:160 }} onChange={d => set('activityDate', d ? d.format('YYYY-MM-DD') : '')} />
          )}
          <Select placeholder="Status" allowClear style={{ width:130 }} value={filters.status || undefined} onChange={v => set('status', v ?? '')}>
            {STATUS_OPTIONS.map(s => <Select.Option key={s.value} value={s.value}>{s.label}</Select.Option>)}
          </Select>
          <Select placeholder="Priority" allowClear style={{ width:110 }} onChange={v => set('priority', v ?? '')}>
            {['Critical','High','Medium','Low'].map(p => <Select.Option key={p} value={p}>{p}</Select.Option>)}
          </Select>
          {activeTab === 'all' && (
            <Select placeholder="Work item type" allowClear style={{ width:150 }} onChange={v => set('ticketType', v ?? '')}>
              {[...WORK_ITEM_TYPES.map(t => t.value).filter(v => v !== 'DailyActivity'), 'O2Taxi'].map(i =>
                <Select.Option key={i} value={i}>{typeLabel(i)}</Select.Option>)}
            </Select>
          )}
          {activeTab === 'Insurance' && (
            <Select placeholder="Insurer" allowClear showSearch style={{ width:150 }} onChange={v => set('insurer', v ?? '')} options={insurerOptions('Other')} />
          )}
          {isAdmin && (
            <Select placeholder="Created by" allowClear showSearch optionFilterProp="label" style={{ width:170 }}
              onChange={v => set('createdById', v ?? '')}
              options={people.map(p => ({ value: p.id, label: p.name }))} />
          )}
          {isAdmin && (
            <Select placeholder="Assigned to" allowClear showSearch optionFilterProp="label" style={{ width:170 }}
              onChange={v => set('assignedToId', v ?? '')}
              options={staff.map(p => ({ value: p.id, label: p.name }))} />
          )}
        </div>
        {!daily && (
          <div style={{ marginTop:8, fontSize:13, color:'#64748b' }}>
            Closed work items are not listed here. To open one, search its vehicle number.
          </div>
        )}
        {daily && (
          <div style={{ marginTop:8, fontSize:13, color:'#64748b' }}>
            Completed activities from earlier weeks leave this list every Sunday. Search, pick an activity date or choose the status "Closed" to find them.
          </div>
        )}
      </Card>

      <Card style={{ borderRadius:10 }} styles={{ body:{ padding:0 } }}>
        {loading ? <Spin style={{ display:'block', margin:40, textAlign:'center' }} /> : (
          <div style={{ overflowX:'auto' }}>
          <table className="wi-table" style={{ width:'100%', borderCollapse:'collapse' }}>
            <thead>
              <tr style={{ background:'#f8fafc', borderBottom:'1px solid #e2e8f0' }}>
                {['Work Item','Type','Details','Created by',...(isAdmin ? ['Assigned to'] : []),'Insurer','Expiry','Status','Priority','Actions'].map(h => (
                  <th key={h} style={{ padding:'10px 8px', textAlign:'left', fontSize:13, fontWeight:800, color:'#1e293b', textTransform:'uppercase', letterSpacing:0 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(data?.data ?? []).map(t => {
                const tone = STATUS_COLOR[t.status as TicketStatus] ?? '#94a3b8';
                const tint = `${tone}12`;
                return (
                <tr key={t.id} style={{ borderBottom:'1px solid #f0f0f0', borderLeft:`6px solid ${tone}`, background: tint, cursor:'pointer' }}
                  onMouseEnter={e => (e.currentTarget as HTMLTableRowElement).style.background=`${tone}26`}
                  onMouseLeave={e => (e.currentTarget as HTMLTableRowElement).style.background=tint}
                  onClick={() => navigate(`/tickets/${t.id}`)}>
                  <td className="wi-number" style={{ padding:'10px 8px' }}>
                    <span style={{ color:'#1d4ed8', fontWeight:800, fontSize:14 }}>{t.ticketNumber}</span>
                  </td>
                  <td className="wi-type" style={{ padding:'10px 8px', fontWeight:600, fontSize:14, color:'#1e293b' }}>
                    {typeLabel(t.ticketType)}{t.vehicleType ? <div style={{ fontSize:13, fontWeight:600, color:'#111827' }}>{t.vehicleType}</div> : null}
                    {['Endorsement', 'Claim'].includes(t.supportTicketData?.issueCategory ?? '') && <div style={{ fontSize:13, fontWeight:600, color:'#111827' }}>{t.supportTicketData?.issueCategory}</div>}
                  </td>
                  <td className="wi-details" style={{ padding:'10px 8px' }}>
                    <div style={{ fontWeight:700, fontSize:14, color:'#0f172a' }}>{t.vehicleRegNo ? [t.vehicleRegNo, t.vehicleName].filter(Boolean).join(' · ') : t.title}</div>
                    <div style={{ fontSize:13, color:'#111827', fontWeight:500 }}>{t.ticketType === 'DailyActivity' && t.dailyActivityTicketData?.activityDate
                      ? new Date(t.dailyActivityTicketData.activityDate).toLocaleDateString('en-GB') : t.customerName}</div>
                  </td>
                  <td className={`wi-by${t.createdByName ? '' : ' wi-empty'}`} data-label="By" style={{ padding:'10px 8px', fontSize:14, fontWeight:600, color:'#111827' }}>{t.createdByName || '—'}</td>
                  {isAdmin && <td className="wi-assigned" data-label="Assigned to" style={{ padding:'10px 8px', fontSize:14, fontWeight:600, color:'#111827' }}>{t.assignedToName || 'Nobody yet'}</td>}
                  <td className={`wi-insurer${t.policy?.insurer ? '' : ' wi-empty'}`} data-label="Insurer" style={{ padding:'10px 8px', fontSize:14, fontWeight:600, color:'#111827' }}>{t.policy?.insurer || '—'}</td>
                  <td className={`wi-expiry${policyExpiry(t) ? '' : ' wi-empty'}`} style={{ padding:'10px 8px' }}>
                    {policyExpiry(t) ? <><ExpiryTag date={policyExpiry(t)} /><div style={{ marginTop:4, fontSize:13 }}>{new Date(policyExpiry(t)).toLocaleDateString('en-GB')}</div></> : '—'}
                  </td>
                  <td className="wi-status" style={{ padding:'10px 8px' }}><StatusBadge status={t.status as TicketStatus} ticketType={t.ticketType} /></td>
                  <td className="wi-priority" style={{ padding:'10px 8px' }}><PriorityTag priority={t.priority as Priority} /></td>
                  <td className="wi-actions" style={{ padding:'10px 8px' }} onClick={e => e.stopPropagation()}>
                    <div style={{ display:'flex', gap:5 }}>
                      <Button className={t.canEdit === false ? undefined : 'wi-view'} size="small" onClick={() => navigate(`/tickets/${t.id}`)}>View</Button>
                      {t.canEdit !== false && <>
                        <Button size="small" type="primary"
                          onClick={() => navigate(`/tickets/${t.id}`)}>Edit</Button>
                        <DeleteWorkItemButton size="small" id={t.id} number={t.ticketNumber} onDeleted={refetch} />
                      </>}
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
        <div style={{ padding:'12px 16px', display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:8, borderTop:'1px solid #f0f0f0' }}>
          <span style={{ fontSize:14, color:'#111827' }}>Showing {data?.data.length ?? 0} of {data?.total ?? 0}</span>
          <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
            <Button size="small" disabled={filters.page <= 1} onClick={() => setFilters(f => ({ ...f, page:f.page-1 }))}>← Prev</Button>
            <Button size="small" disabled={(filters.page * filters.pageSize) >= (data?.total ?? 0)}
              onClick={() => setFilters(f => ({ ...f, page:f.page+1 }))}>Next →</Button>
          </div>
        </div>
      </Card>
      </>}
    </div>
  );
}
