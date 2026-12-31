import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Badge, Button, Card, Checkbox, Col, Empty, Form, Input, Modal, Popconfirm, Row, Segmented, Select, Space, Spin, Table, Tabs, Tag, Tooltip, Typography, message } from 'antd';
import { ApiOutlined, LeftOutlined, PlusOutlined, ReloadOutlined, RightOutlined, VideoCameraOutlined } from '@ant-design/icons';
import { useAppSelector } from '../store';
import { hasPermission, isAdminRole, roleLabel } from '../access';
import { activityApi } from '../api/activity';
import {
  calendarApi, TEAM_NAMES, teamLabel, WEEKDAY_LABELS,
  type CalendarProvider, type DayCell, type Grid, type GridRow, type MeetingItem, type MyEvents, type NowState, type RepeatKind, type TeamsView,
} from '../api/calendar';
import CalendarPage from './CalendarPage';
import CalendarJump, { CustomDates } from '../components/CalendarJump';
import { addDays, daysIn, MAX_DAYS_PER_CALL } from '../lib/calendarDates';
import { parseRenewalTitle, type RenewalTitle } from '../lib/renewalTitle';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const IST = 'Asia/Kolkata';

// ── date helpers: every date here is an India (IST) calendar day, written YYYY-MM-DD ──
const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(new Date());
const toUtc = (d: string) => new Date(`${d}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);
const mondayOf = (d: string) => addDays(d, -((toUtc(d).getUTCDay() + 6) % 7));
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const monthEnd = (d: string) => fmt(new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)));
const timeOf = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: IST, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
const dayLabel = (d: string, long = false) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short' }).format(toUtc(d));
/** Two days as a heading; the year is given when it is not this one. */
const rangeLabel = (from: string, to: string) => `${dayLabel(from)}${from.slice(0, 4) !== to.slice(0, 4) ? ` ${from.slice(0, 4)}` : ''} – ${dayLabel(to)}${to.slice(0, 4) !== todayIst().slice(0, 4) || from.slice(0, 4) !== to.slice(0, 4) ? ` ${to.slice(0, 4)}` : ''}`;
const monthDay = (d: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: '2-digit' }).format(toUtc(d));
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const NOW_TAG: Record<NowState, { label: string; color: string }> = {
  in_meeting: { label: 'In a meeting', color: 'geekblue' },
  on_leave: { label: 'On leave', color: 'blue' },
  working: { label: 'Working', color: 'green' },
  idle: { label: 'Idle', color: 'orange' },
  offline: { label: 'Offline', color: 'default' },
};
const STATUS_CODE: Record<string, { code: string; color: string }> = {
  Present: { code: 'P', color: 'green' }, Absent: { code: 'A', color: 'red' }, HalfDay: { code: 'HD', color: 'orange' },
  OnLeave: { code: 'L', color: 'blue' }, Holiday: { code: 'H', color: 'purple' }, WeekOff: { code: 'WO', color: 'default' },
};

type Detail = { person: string; ownerId: string; date: string; cell: DayCell | undefined };

/** A renewal in a day: just the vehicle number, and the rest once it is clicked. */
function RenewalBlock({ renewal, time }: { renewal: RenewalTitle; time: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button type="button" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open); }} // not the day's own click, which opens the whole day
      style={{ font: 'inherit', fontSize: 13, textAlign: 'left', width: '100%', padding: '1px 6px', border: 0, borderLeft: '3px solid #13c2c2', borderRadius: 4, background: '#f0f5ff', color: 'inherit', cursor: 'pointer', overflowWrap: 'anywhere' }}>
      <strong>{renewal.vehicle}</strong>
      {open && (
        <span style={{ display: 'block', paddingBottom: 3 }}>
          {renewal.customer}<br />
          {renewal.what} · {time}
          {renewal.expires && <><br />Policy expires {renewal.expires}</>}
        </span>
      )}
    </button>
  );
}

/** What one day holds, as small blocks. Approved leave is solid, pending leave is a lighter dashed block. */
function CellBlocks({ cell, compact }: { cell: DayCell | undefined; compact?: boolean }) {
  if (!cell) return null;
  const meetings = cell.meetings;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {cell.leave && (
        <div style={{
          fontSize: 13, padding: '1px 6px', borderRadius: 4,
          background: cell.leave.state === 'approved' ? '#1677ff' : '#e6f4ff', color: cell.leave.state === 'approved' ? '#fff' : '#1e40af',
          border: cell.leave.state === 'approved' ? '1px solid #1677ff' : '1px dashed #1677ff',
        }}>
          {compact ? 'Leave' : `${cell.leave.leaveType} leave${cell.leave.state === 'pending' ? ' (pending)' : ''}`}
        </div>
      )}
      {cell.status && !cell.leave && STATUS_CODE[cell.status.status] && (
        <Tag color={STATUS_CODE[cell.status.status].color} style={{ margin: 0, width: 'fit-content', fontSize: 13 }}>
          {STATUS_CODE[cell.status.status].code}
        </Tag>
      )}
      {meetings.slice(0, compact ? 1 : 3).map((m) => {
        const renewal = compact ? null : parseRenewalTitle(m.title);
        return renewal ? <RenewalBlock key={m.id} renewal={renewal} time={timeOf(m.start)} /> : (
        <div key={m.id} style={{ fontSize: 13, padding: '1px 6px', borderRadius: 4, background: m.private ? '#f0f0f0' : '#f0f5ff', borderLeft: `3px solid ${m.source === 'synced' ? '#2f54eb' : '#13c2c2'}`, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {m.meetingLink && <VideoCameraOutlined style={{ marginRight: 4 }} />}
          {compact ? `${meetings.length} mtg` : `${timeOf(m.start)} ${m.title}`}
        </div>
        );
      })}
      {!compact && meetings.length > 3 && <Typography.Text type="secondary" style={{ fontSize: 13 }}>+{meetings.length - 3} more</Typography.Text>}
    </div>
  );
}

// ───────────────────────────── connect calendar ─────────────────────────────

function ConnectCard({ data, reload }: { data: MyEvents; reload: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const providers: { key: CalendarProvider; label: string }[] = [{ key: 'google', label: 'Google' }, { key: 'microsoft', label: 'Microsoft' }];

  const connect = async (p: CalendarProvider) => {
    setBusy(p);
    try { window.location.href = (await calendarApi.connect(p)).authUrl; } catch (e) { message.error(errText(e)); setBusy(null); }
  };
  const sync = async () => {
    setBusy('sync');
    try {
      const r = await calendarApi.sync();
      const failed = r.results.filter((x) => x.error);
      if (failed.length) message.warning(failed.map((f) => `${f.provider}: ${f.error}`).join(' · '));
      else message.success(`Synced ${r.results.reduce((n, x) => n + (x.imported ?? 0), 0)} meetings`);
      reload();
    } catch (e) { message.error(errText(e)); } finally { setBusy(null); }
  };
  const disconnect = async (id: string) => {
    try { await calendarApi.disconnect(id); message.success('Calendar disconnected and its synced meetings removed'); reload(); } catch (e) { message.error(errText(e)); }
  };

  return (
    <Card size="small" title="Connected calendars" extra={data.connections.length > 0 && <Button size="small" icon={<ReloadOutlined />} loading={busy === 'sync'} onClick={sync}>Sync now</Button>}>
      {data.connections.length === 0 && (
        <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
          Connect your work calendar once and your meetings show up here automatically (refreshed every 20 minutes). Only the meeting title, time and attendees are read — never your email or inbox. You can still add meetings by hand without connecting.
        </Typography.Paragraph>
      )}
      <Space direction="vertical" style={{ width: '100%' }}>
        {data.connections.map((c) => (
          <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span>
              <Tag color={c.status === 'active' ? 'green' : c.status === 'revoked' ? 'red' : 'orange'}>{c.status}</Tag>
              <strong style={{ textTransform: 'capitalize' }}>{c.provider}</strong> {c.accountEmail && <Typography.Text type="secondary">· {c.accountEmail}</Typography.Text>}
              <br />
              <Typography.Text type="secondary" style={{ fontSize: 14 }}>{c.status === 'active' ? (c.lastSyncAt ? `Last synced ${new Date(c.lastSyncAt).toLocaleString('en-IN', { timeZone: IST })}` : 'Waiting for the first sync') : c.lastError}</Typography.Text>
            </span>
            <Space>
              {c.status !== 'active' && <Button size="small" type="primary" onClick={() => connect(c.provider)}>Reconnect</Button>}
              <Popconfirm title="Disconnect this calendar?" description="Meetings synced from it will be removed here (not from your calendar)." onConfirm={() => disconnect(c.id)}>
                <Button size="small" danger>Disconnect</Button>
              </Popconfirm>
            </Space>
          </div>
        ))}
        <Space wrap>
          {providers.filter((p) => !data.connections.some((c) => c.provider === p.key)).map((p) => (
            <Tooltip key={p.key} title={data.providers[p.key].configured ? '' : `${p.label} calendar is not set up on this server yet. Ask an admin to add the ${p.key.toUpperCase()}_CLIENT_ID and _CLIENT_SECRET settings.`}>
              <Button icon={<ApiOutlined />} loading={busy === p.key} disabled={!data.providers[p.key].configured} onClick={() => connect(p.key)}>
                Connect {p.label} calendar
              </Button>
            </Tooltip>
          ))}
        </Space>
      </Space>
    </Card>
  );
}

// ───────────────────────────── add meeting ─────────────────────────────

const ist = (local: string) => `${local}:00+05:30`; // <input type="datetime-local"> is read as India time

function AddMeetingModal({ open, date, staff, ownerId, onClose, onSaved }: {
  open: boolean; date: string; staff: { userId: string; name: string }[] | null; ownerId?: string; onClose: () => void; onSaved: () => void;
}) {
  const [title, setTitle] = useState('');
  const [start, setStart] = useState(`${date}T10:00`);
  const [duration, setDuration] = useState(30); // minutes; a meeting is at most 60
  const [priv, setPriv] = useState(false);
  const [who, setWho] = useState<string[]>(ownerId ? [ownerId] : []);
  const myId = useAppSelector((s) => s.auth.user?.id);
  const [link, setLink] = useState('');
  const [repeat, setRepeat] = useState<'none' | RepeatKind>('none');
  const [interval, setInterval_] = useState(1);
  const [weekDays, setWeekDays] = useState<number[]>([]);
  const [until, setUntil] = useState(date);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStart(`${date}T10:00`); setDuration(30); setTitle(''); setPriv(false); setWho(ownerId ? [ownerId] : []); setLink('');
    setRepeat('none'); setInterval_(1); setUntil(date);
    setWeekDays([new Date(`${date}T00:00:00Z`).getUTCDay()]);
  }, [open, date, ownerId]);

  const save = async () => {
    if (!title.trim()) return message.warning('Give the meeting a title');
    const meetingLink = link.trim();
    if (meetingLink && !/^https:\/\//i.test(meetingLink)) return message.warning('The meeting link must start with https://');
    if (repeat !== 'none') {
      if (until < start.slice(0, 10)) return message.warning('The repeat end date must be on or after the start date');
      if (repeat === 'weekly' && weekDays.length === 0) return message.warning('Pick at least one day of the week');
    }
    if (who.length > 50) return message.warning('Pick at most 50 people');
    // The meeting is yours if you are one of the people (or nobody is picked); otherwise the first person picked owns it.
    // Whoever creates the meeting is in it, so it is always on their own calendar too.
    const everyone = myId ? [myId, ...who.filter((id) => id !== myId)] : who;
    const owner = everyone[0];
    const others = everyone.filter((id) => id !== owner);
    setSaving(true);
    try {
      const r = await calendarApi.addMeeting({
        title: title.trim(), startTime: ist(start), endTime: new Date(new Date(ist(start)).getTime() + duration * 60_000).toISOString(), employeeId: owner, attendeeIds: others.length ? others : undefined, visibilityScope: priv ? 'private' : 'team',
        meetingLink: meetingLink || undefined,
        ...(repeat === 'none' ? {} : {
          repeat, repeatUntil: until, repeatInterval: repeat === 'weekdays' || repeat === 'monsat' ? undefined : interval,
          repeatWeekDays: repeat === 'weekly' ? weekDays : undefined,
        }),
      });
      message.success(r.occurrences > 1 ? `Added ${r.occurrences} meetings` : 'Meeting added');
      onSaved();
      onClose();
    } catch (e) { message.error(errText(e)); } finally { setSaving(false); }
  };

  const endsAt = start ? timeOf(new Date(new Date(ist(start)).getTime() + duration * 60_000).toISOString()) : '';
  const intervalUnit = repeat === 'weekly' ? 'week(s)' : repeat === 'monthly' ? 'month(s)' : 'day(s)';

  return (
    <Modal open={open} title="Add a meeting" onCancel={onClose} onOk={save} okText="Add meeting" confirmLoading={saving} destroyOnClose
      centered width={600} styles={{ body: { maxHeight: 'calc(100vh - 200px)', overflowY: 'auto', overflowX: 'hidden', padding: '12px 4px 0' } }}>
      <Form layout="vertical" component="div">
        {staff && (
          <Form.Item label={who.length > 1 ? `People (${who.length} selected)` : 'People'} htmlFor="meeting-people" extra="Pick one or more people. You are added to the meeting automatically.">
            <Select id="meeting-people" mode="multiple" style={{ width: '100%' }} value={who} onChange={setWho} placeholder="Search and select people" allowClear showSearch optionFilterProp="label"
              options={staff.map((s) => ({ value: s.userId, label: s.name }))} />
          </Form.Item>
        )}
        <Form.Item label="Title" htmlFor="meeting-title" required>
          <Input id="meeting-title" placeholder="What is the meeting about?" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
        </Form.Item>
        <Row gutter={12}>
          <Col xs={24} sm={12}>
            <Form.Item label="Starts" htmlFor="meeting-start" required>
              <Input id="meeting-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item label="Duration" htmlFor="meeting-duration" required extra={`Ends at ${endsAt}. A daily meeting keeps this length every day.`}>
              <Select id="meeting-duration" value={duration} onChange={setDuration} style={{ width: '100%' }}
                options={[15, 30, 45, 60].map((m) => ({ value: m, label: `${m} minutes` }))} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item label="Meeting link (optional)" htmlFor="meeting-link"
          extra={<a href="https://meet.new" target="_blank" rel="noopener noreferrer">Create a new Google Meet ↗ — then paste its link here</a>}>
          <Input id="meeting-link" type="url" placeholder="https:// Google Meet, Teams, Zoom..." value={link} maxLength={500} onChange={(e) => setLink(e.target.value)} />
        </Form.Item>
        <Row gutter={12}>
          <Col xs={24} sm={repeat === 'none' ? 24 : 10}>
            <Form.Item label="Repeat" htmlFor="meeting-repeat">
              <Select id="meeting-repeat" value={repeat} onChange={(v) => { setRepeat(v); if (v !== 'none' && until <= start.slice(0, 10)) setUntil(addDays(start.slice(0, 10), 28)); }} style={{ width: '100%' }} options={[
                { value: 'none', label: 'Does not repeat' },
                { value: 'daily', label: 'Daily' },
                { value: 'weekdays', label: 'Every weekday (Mon–Fri)' },
                { value: 'monsat', label: 'Monday to Saturday' },
                { value: 'weekly', label: 'Weekly' },
                { value: 'monthly', label: 'Monthly' },
              ]} />
            </Form.Item>
          </Col>
          {repeat !== 'none' && repeat !== 'weekdays' && repeat !== 'monsat' && (
            <Col xs={24} sm={6}>
              <Form.Item label={`Every (${intervalUnit})`} htmlFor="meeting-interval">
                <Input id="meeting-interval" type="number" min={1} max={12} value={interval} onChange={(e) => setInterval_(Math.min(12, Math.max(1, Number(e.target.value) || 1)))} />
              </Form.Item>
            </Col>
          )}
          {repeat !== 'none' && (
            <Col xs={24} sm={repeat === 'weekdays' || repeat === 'monsat' ? 14 : 8}>
              <Form.Item label="Until" htmlFor="meeting-until">
                <Input id="meeting-until" type="date" value={until} min={start.slice(0, 10)} onChange={(e) => setUntil(e.target.value)} />
              </Form.Item>
            </Col>
          )}
        </Row>
        {repeat === 'weekly' && (
          <Form.Item label="On these days">
            <Checkbox.Group value={weekDays} onChange={(v) => setWeekDays(v as number[])}
              options={WEEKDAY_LABELS.map((label, value) => ({ label, value }))} />
          </Form.Item>
        )}
        {repeat === 'monthly' && (
          <Typography.Paragraph type="secondary" style={{ fontSize: 14 }}>
            Repeats on day {start.slice(8, 10)} of the month (the last day of a shorter month).
          </Typography.Paragraph>
        )}
        <Form.Item style={{ marginBottom: 8 }}>
          <Checkbox checked={priv} onChange={(e) => setPriv(e.target.checked)}>Private — others see only "Busy"</Checkbox>
        </Form.Item>
        <Typography.Text type="secondary" style={{ fontSize: 14 }}>Times are India time (IST). A meeting can be at most 60 minutes long. A repeat creates one meeting per occurrence (up to 180).</Typography.Text>
      </Form>
    </Modal>
  );
}

// ───────────────────────────── day detail ─────────────────────────────

const sharedNote = (m: MeetingItem) => (m.attendees.length > 1 ? 'This removes it for everyone in the meeting.' : undefined);

/** Add or change the video-call link of one meeting you own (for a repeating meeting: this one, or this and all later). */
function LinkModal({ meeting, onClose, onSaved }: { meeting: MeetingItem | null; onClose: () => void; onSaved: () => void }) {
  const [link, setLink] = useState('');
  const [scope, setScope] = useState<'this' | 'following'>('following');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setLink(meeting?.meetingLink ?? ''); setScope('following'); }, [meeting]);
  if (!meeting) return null;
  const save = async () => {
    const v = link.trim();
    if (v && !/^https:\/\//i.test(v)) return message.warning('The link must start with https://');
    setSaving(true);
    try {
      const r = await calendarApi.updateMeeting(meeting.id, { meetingLink: v }, meeting.recurring ? scope : 'this');
      message.success(v ? (r.updated > 1 ? `Meet link added to ${r.updated} meetings` : 'Meet link added') : 'Link removed');
      onSaved(); onClose();
    } catch (e) { message.error(errText(e)); } finally { setSaving(false); }
  };
  return (
    <Modal open title="Google Meet link" onCancel={onClose} onOk={save} okText="Save link" confirmLoading={saving} destroyOnClose>
      <Space direction="vertical" style={{ width: '100%' }} size="middle">
        <Typography.Text>
          1. <a href="https://meet.new" target="_blank" rel="noopener noreferrer">Create a Google Meet ↗</a> (a new tab opens with a ready meeting link).<br />
          2. Copy that link and paste it below. Everyone invited gets a <strong>Join</strong> button.
        </Typography.Text>
        <Input autoFocus type="url" placeholder="https://meet.google.com/abc-defg-hij" value={link} maxLength={500} onChange={(e) => setLink(e.target.value)} onPressEnter={() => void save()} />
        {meeting.recurring && (
          <Segmented block value={scope} onChange={(v) => setScope(v as 'this' | 'following')}
            options={[{ label: 'This meeting only', value: 'this' }, { label: 'This + all later', value: 'following' }]} />
        )}
      </Space>
    </Modal>
  );
}

function DayModal({ detail, onClose, onChanged, onAdd }: { detail: Detail | null; onClose: () => void; onChanged: () => void; onAdd: () => void }) {
  const [linkFor, setLinkFor] = useState<MeetingItem | null>(null);
  if (!detail) return null;
  const { cell } = detail;
  const remove = async (m: MeetingItem, scope?: 'this' | 'following') => {
    try {
      const r = await calendarApi.deleteMeeting(m.id, scope) as { message?: string };
      message.success(r?.message || 'Meeting deleted');
      onChanged(); onClose();
    } catch (e) { message.error(errText(e)); }
  };
  return (
    <Modal open title={`${detail.person} · ${dayLabel(detail.date, true)}`} onCancel={onClose} footer={<Button icon={<PlusOutlined />} onClick={onAdd}>Add a meeting</Button>}>
      {!cell || (!cell.leave && !cell.status && cell.meetings.length === 0) ? <Empty description="Nothing on this day" /> : (
        <Space direction="vertical" style={{ width: '100%' }}>
          {cell.leave && <Alert type={cell.leave.state === 'approved' ? 'info' : 'warning'} showIcon message={`${cell.leave.leaveType} leave — ${cell.leave.state}`} description={`${cell.leave.from} to ${cell.leave.to}`} />}
          {cell.status && <div>Attendance: <Tag color={STATUS_CODE[cell.status.status]?.color}>{cell.status.status}</Tag>{cell.status.late > 0 && <Tag color="orange">{cell.status.late} min late</Tag>}</div>}
          {cell.meetings.map((m) => { const renewal = parseRenewalTitle(m.title); return (
            <Card key={m.id} size="small" title={<>{renewal ? renewal.vehicle : m.title} {m.private && <Tag>private</Tag>}</>} extra={<Tag color={m.source === 'synced' ? 'geekblue' : 'cyan'}>{m.source}</Tag>}>
              {renewal && <div>{renewal.customer}<br />{renewal.what}{renewal.expires && ` · Policy expires ${renewal.expires}`}</div>}
              <div>{timeOf(m.start)} – {timeOf(m.end)} IST</div>
              {m.attendees.length > 0 && <div style={{ marginTop: 4 }}><Typography.Text type="secondary">With: </Typography.Text>{m.attendees.map((a) => a.name || a.email).join(', ')}</div>}
              <Space style={{ marginTop: 8 }} size={[8, 8]} wrap>
                {m.meetingLink && (
                  <Button size="small" type="primary" icon={<VideoCameraOutlined />} href={m.meetingLink} target="_blank" rel="noopener noreferrer">
                    {/meet\.google\.com/i.test(m.meetingLink) ? 'Join Google Meet' : 'Join'}
                  </Button>
                )}
                {m.editable && m.source === 'manual' && (
                  <Button size="small" icon={<VideoCameraOutlined />} onClick={() => setLinkFor(m)}>{m.meetingLink ? 'Change link' : 'Add Meet link'}</Button>
                )}
                {m.editable && !m.recurring && (
                  <Popconfirm title="Delete this meeting?" description={sharedNote(m)} onConfirm={() => remove(m)}><Button size="small" danger>Delete</Button></Popconfirm>
                )}
                {m.editable && m.recurring && (
                  <>
                    <Popconfirm title="Delete just this one?" description={sharedNote(m)} onConfirm={() => remove(m, 'this')}><Button size="small" danger>Delete this</Button></Popconfirm>
                    <Popconfirm title="Delete this and every later meeting in this series?" description={sharedNote(m)} onConfirm={() => remove(m, 'following')}><Button size="small" danger>Delete this + later</Button></Popconfirm>
                  </>
                )}
              </Space>
            </Card>
          ); })}
        </Space>
      )}
      <LinkModal meeting={linkFor} onClose={() => setLinkFor(null)} onSaved={() => { onChanged(); onClose(); }} />
    </Modal>
  );
}

// ───────────────────────────── my calendar ─────────────────────────────

function MyCalendar({ staff }: { staff: { userId: string; name: string }[] | null }) {
  const me = useAppSelector((s) => s.auth.user);
  const [mode, setMode] = useState<'Week' | 'Month' | 'Custom'>('Week');
  const [anchor, setAnchor] = useState(todayIst());
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [data, setData] = useState<MyEvents | null>(null);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  const { from, to } = useMemo(() => {
    if (mode === 'Week') { const m = mondayOf(anchor); return { from: m, to: addDays(m, 6) }; }
    if (mode === 'Custom') return { from: mondayOf(custom.from), to: addDays(mondayOf(custom.to), 6) };
    return { from: mondayOf(monthStart(anchor)), to: addDays(mondayOf(monthEnd(anchor)), 6) };
  }, [mode, anchor, custom]);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await calendarApi.myEvents(from, to)); } catch (e) { message.error(errText(e)); } finally { setLoading(false); }
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);

  // The provider sends the person back here with ?connected=google or ?calendar_error=…
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('connected')) message.success(`${q.get('connected')} calendar connected — your meetings are syncing`);
    if (q.get('calendar_error')) message.error(q.get('calendar_error') as string);
    if (q.get('connected') || q.get('calendar_error')) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  const step = (n: number) => {
    if (mode === 'Custom') { const by = n * daysIn(custom.from, custom.to); setCustom({ from: addDays(custom.from, by), to: addDays(custom.to, by) }); return; }
    setAnchor(mode === 'Week' ? addDays(anchor, 7 * n) : addDays(monthStart(anchor), n > 0 ? 32 : -1));
  };
  const chooseMode = (next: 'Week' | 'Month' | 'Custom') => {
    // Custom starts from the days on the screen; leaving it goes to where they begin.
    if (next === 'Custom') setCustom(mode === 'Week' ? { from, to } : { from: monthStart(anchor), to: monthEnd(anchor) });
    else if (mode === 'Custom') setAnchor(custom.from);
    setMode(next);
  };
  const goTo = (d: string, next = mode === 'Custom' ? 'Week' as const : mode) => { setAnchor(d); setMode(next); };
  const today = todayIst();
  const label = mode === 'Week' ? rangeLabel(from, to) : mode === 'Custom' ? rangeLabel(custom.from, custom.to) : new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(toUtc(monthStart(anchor)));
  const weeks = data ? Array.from({ length: data.days.length / 7 }, (_, i) => data.days.slice(i * 7, i * 7 + 7)) : [];
  const myName = me?.name || 'Me';

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      {data && <ConnectCard data={data} reload={load} />}
      <Card size="small">
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <Space wrap>
            <Button aria-label="Earlier" icon={<LeftOutlined />} onClick={() => step(-1)} />
            <Button onClick={() => goTo(today)}>Today</Button>
            <Button aria-label="Later" icon={<RightOutlined />} onClick={() => step(1)} />
            <Typography.Text strong>{label}</Typography.Text>
          </Space>
          <Space wrap>
            {mode === 'Custom'
              ? <CustomDates from={custom.from} to={custom.to} maxDays={366} onChange={(a, b) => setCustom({ from: a, to: b })} />
              : <CalendarJump value={anchor} onDate={(d) => goTo(d)} onMonths={(d) => goTo(d, 'Month')} />}
            <Segmented options={['Week', 'Month', 'Custom']} value={mode} onChange={(v) => chooseMode(v as 'Week' | 'Month' | 'Custom')} />
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setAdding(today)}>Add meeting</Button>
          </Space>
        </div>
        <Spin spinning={loading}>
          <div style={{ overflowX: 'auto' }}>
            <div className={`cal-grid ${mode === 'Week' ? 'cal-week' : 'cal-month'}`} style={{ minWidth: 700 }}>
              <div className="cal-names" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4, marginBottom: 4 }}>
                {WEEKDAYS.map((w) => <Typography.Text key={w} type="secondary" style={{ textAlign: 'center', fontSize: 14 }}>{w}</Typography.Text>)}
              </div>
              {weeks.map((wk) => (
                <div key={wk[0]} className="cal-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4, marginBottom: 4 }}>
                  {wk.map((d, i) => {
                    const faded = mode === 'Month' ? d.slice(0, 7) !== anchor.slice(0, 7) : mode === 'Custom' && (d < custom.from || d > custom.to);
                    return (
                      <div key={d} className="cal-day" data-weekday={WEEKDAYS[i]} onClick={() => setDetail({ person: myName, ownerId: me?.id ?? '', date: d, cell: data?.cells[d] })}
                        style={{ minHeight: mode === 'Week' ? 150 : 92, padding: 6, border: d === today ? '2px solid #1677ff' : '1px solid #f0f0f0', borderRadius: 6, cursor: 'pointer', opacity: faded ? 0.45 : 1 }}>
                        <Typography.Text strong={d === today} style={{ fontSize: 14 }}>{mode === 'Custom' && (d === from || d.endsWith('-01')) ? monthDay(d) : +d.slice(8)}</Typography.Text>
                        <CellBlocks cell={data?.cells[d]} />
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </Spin>
        <Space size="large" style={{ marginTop: 8, fontSize: 14 }} wrap>
          <span><Badge color="#2f54eb" /> synced meeting</span>
          <span><Badge color="#13c2c2" /> manual meeting</span>
          <span><Badge color="#1677ff" /> approved leave</span>
          <span style={{ border: '1px dashed #1677ff', padding: '0 4px', borderRadius: 4, color: '#1e40af' }}>pending leave</span>
          <span>P present · A absent · HD half-day · L on leave · H holiday · WO week-off</span>
        </Space>
      </Card>
      <DayModal detail={detail} onClose={() => setDetail(null)} onChanged={load} onAdd={() => { if (detail) setAdding(detail.date); setDetail(null); }} />
      <AddMeetingModal open={adding !== null} date={adding ?? today} staff={staff} ownerId={undefined} onClose={() => setAdding(null)} onSaved={load} />
    </Space>
  );
}

// ───────────────────────────── team / org grid ─────────────────────────────

function GridView({ kind, staff }: { kind: 'team' | 'org'; staff: { userId: string; name: string }[] | null }) {
  const [team, setTeam] = useState<string | undefined>();
  const [anchor, setAnchor] = useState(mondayOf(todayIst()));
  const [length, setLength] = useState(7);
  const [grid, setGrid] = useState<Grid | null>(null);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [adding, setAdding] = useState<{ date: string; ownerId: string } | null>(null);
  const [teamOptions, setTeamOptions] = useState<string[]>([]);

  const from = anchor;
  const to = addDays(anchor, length - 1);
  const show = (a: string, b: string) => { setAnchor(a); setLength(daysIn(a, b)); };
  const showWeek = (d: string) => show(mondayOf(d), addDays(mondayOf(d), 6));
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const g = kind === 'org' ? await calendarApi.orgView(from, to, team) : await calendarApi.teamView(from, to, team);
      setGrid(g);
    } catch (e) { message.error(errText(e)); } finally { setLoading(false); }
  }, [kind, from, to, team]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (kind === 'org') setTeamOptions([...TEAM_NAMES]);
    else void calendarApi.teams().then((t) => setTeamOptions(t.teams.map((x) => x.team))).catch(() => undefined);
  }, [kind]);

  const today = todayIst();
  const columns = [
    {
      title: kind === 'org' ? 'Person' : 'Team member', dataIndex: 'employeeName', fixed: 'left' as const, width: 190,
      render: (_: unknown, r: GridRow) => (
        <div>
          <strong>{r.employeeName}</strong>
          <div style={{ fontSize: 13 }}><Typography.Text type="secondary">{roleLabel(r.role)}{r.teams.length ? ` · ${r.teams.map(teamLabel).join(', ')}` : ''}</Typography.Text></div>
        </div>
      ),
    },
    { title: 'Right now', width: 120, render: (_: unknown, r: GridRow) => <Tag color={NOW_TAG[r.now].color}>{NOW_TAG[r.now].label}</Tag> },
    ...(grid?.days ?? []).map((d) => ({
      title: <span style={{ color: d === today ? '#1e40af' : undefined }}>{dayLabel(d)}</span>, key: d, width: 120,
      onCell: (r: GridRow) => ({ onClick: () => setDetail({ person: r.employeeName, ownerId: r.userId, date: d, cell: r.cells[d] }), style: { cursor: 'pointer', verticalAlign: 'top' as const } }),
      render: (_: unknown, r: GridRow) => <CellBlocks cell={r.cells[d]} compact />,
    })),
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card size="small">
        <Space wrap>
          <Button aria-label="Earlier" icon={<LeftOutlined />} onClick={() => setAnchor(addDays(anchor, -length))} />
          <Button onClick={() => showWeek(today)}>This week</Button>
          <Button aria-label="Later" icon={<RightOutlined />} onClick={() => setAnchor(addDays(anchor, length))} />
          <Typography.Text strong>{rangeLabel(from, to)}</Typography.Text>
          <CalendarJump value={anchor} onDate={showWeek} onMonths={(d) => show(monthStart(d), monthEnd(d))} />
          <CustomDates from={from} to={to} maxDays={MAX_DAYS_PER_CALL} onChange={show} />
          <Select allowClear placeholder={kind === 'org' ? 'All teams / ventures' : 'All my teams'} style={{ minWidth: 200 }} value={team} onChange={setTeam}
            options={teamOptions.map((t) => ({ value: t, label: teamLabel(t) }))} />
          <Button icon={<ReloadOutlined />} onClick={load} />
        </Space>
        {kind === 'team' && grid && grid.rows.length <= 1 && (
          <Alert style={{ marginTop: 12 }} type="info" showIcon message="You are not in a team with other people yet." description="A Super Admin assigns people to teams under the Teams tab." />
        )}
      </Card>
      <Card size="small" bodyStyle={{ padding: 0 }}>
        <Table<GridRow> rowKey="userId" loading={loading} size="small" pagination={false} columns={columns} dataSource={grid?.rows ?? []} scroll={{ x: 'max-content' }} />
      </Card>
      <DayModal detail={detail} onClose={() => setDetail(null)} onChanged={load} onAdd={() => { if (detail) setAdding({ date: detail.date, ownerId: detail.ownerId }); setDetail(null); }} />
      <AddMeetingModal open={adding !== null} date={adding?.date ?? today} ownerId={adding?.ownerId} staff={staff} onClose={() => setAdding(null)} onSaved={load} />
    </Space>
  );
}

// ───────────────────────────── teams ─────────────────────────────

function TeamsTab({ isSuper }: { isSuper: boolean }) {
  const [data, setData] = useState<TeamsView | null>(null);
  const [adding, setAdding] = useState<Record<string, string | undefined>>({});
  const load = useCallback(async () => { try { setData(await calendarApi.teams()); } catch (e) { message.error(errText(e)); } }, []);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (team: string, userId: string, member: boolean) => {
    try { setData(await calendarApi.setMember(team, userId, member)); } catch (e) { message.error(errText(e)); }
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Alert type="info" showIcon message={isSuper ? 'Choose who belongs to each venture/team. Admins see the calendars of the teams they belong to.' : 'You can manage the teams you belong to. A Super Admin adds you to a team first.'} />
      {(data?.teams ?? []).map((t) => (
        <Card key={t.team} size="small" title={teamLabel(t.team)}>
          <Space wrap style={{ marginBottom: 8 }}>
            {t.members.length === 0 && <Typography.Text type="secondary">No members yet</Typography.Text>}
            {t.members.map((m) => (
              <Tag key={m.userId} closable onClose={(e) => { e.preventDefault(); void toggle(t.team, m.userId, false); }}>{m.name} · {roleLabel(m.role)}</Tag>
            ))}
          </Space>
          <Space>
            <Select showSearch optionFilterProp="label" style={{ minWidth: 240 }} placeholder="Add a person" value={adding[t.team]} onChange={(v) => setAdding({ ...adding, [t.team]: v })}
              options={(data?.staff ?? []).filter((s) => !t.members.some((m) => m.userId === s.userId)).map((s) => ({ value: s.userId, label: `${s.name} (${roleLabel(s.role)})` }))} />
            <Button disabled={!adding[t.team]} onClick={() => { void toggle(t.team, adding[t.team] as string, true); setAdding({ ...adding, [t.team]: undefined }); }}>Add</Button>
          </Space>
        </Card>
      ))}
      {data && data.teams.length === 0 && <Empty description="You are not in any team yet" />}
    </Space>
  );
}

// ───────────────────────────── page ─────────────────────────────

export default function UnifiedCalendarPage() {
  const me = useAppSelector((s) => s.auth.user);
  const isAdmin = isAdminRole(me?.role);
  const isSuper = me?.role === 'SuperAdmin';
  // Every employee and agent may see the active-staff roster (same list the "assign to" pickers use), so
  // anyone — not only an Admin — can invite other people to a meeting they create on their own calendar.
  const [staff, setStaff] = useState<{ userId: string; name: string }[] | null>(null);
  useEffect(() => { void activityApi.staff().then((list) => setStaff(list.map((s) => ({ userId: s.id, name: s.name })))).catch(() => undefined); }, []);

  const items = [
    { key: 'mine', label: 'My calendar', children: <MyCalendar staff={staff} /> },
    ...(isAdmin ? [{ key: 'team', label: 'Team view', children: <GridView kind="team" staff={staff} /> }] : []),
    ...(isSuper ? [{ key: 'org', label: 'Organisation view', children: <GridView kind="org" staff={staff} /> }] : []),
    ...(isAdmin ? [{ key: 'teams', label: 'Teams', children: <TeamsTab isSuper={isSuper} /> }] : []),
    ...(hasPermission(me, 'tickets') ? [{ key: 'expiry', label: 'Insurance expiry', children: <CalendarPage /> }] : []),
  ];

  return (
    <div style={{ padding: 16 }}>
      <Typography.Title level={4} style={{ marginTop: 0 }}>Calendar</Typography.Title>
      <Tabs items={items} destroyInactiveTabPane />
    </div>
  );
}
