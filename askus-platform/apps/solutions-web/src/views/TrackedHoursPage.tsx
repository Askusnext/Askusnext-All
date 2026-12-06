import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, DatePicker, Space, Table, Tabs, Tag, Typography } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { attendanceApi, minutesLabel, type HoursDay, type HoursReport, type HoursRow } from '../api/attendance';
import LiveTrackingPanel from '../components/LiveTrackingPanel';
import { roleLabel } from '../access';

const { Title, Text } = Typography;

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const hoursText = (m: number) => (m ? minutesLabel(m) : '—');

function Report() {
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().startOf('month'), dayjs()]);
  const [report, setReport] = useState<HoursReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setReport(await attendanceApi.hours(range[0].format('YYYY-MM-DD'), range[1].format('YYYY-MM-DD')));
      setError('');
    } catch (e) {
      setReport(null);
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
  }, [range]);
  useEffect(() => { void load(); }, [load]);

  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <Space wrap>
        <DatePicker.RangePicker
          value={range}
          allowClear={false}
          disabledDate={(d) => d.isAfter(dayjs(), 'day')}
          onChange={(v) => v?.[0] && v[1] && setRange([v[0], v[1]] as unknown as [Dayjs, Dayjs])}
        />
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>Refresh</Button>
      </Space>
      {error && <Alert type="error" showIcon message="Could not load work hours" description={error} />}
      <Table<HoursRow>
        rowKey="userId" size="small" loading={loading} dataSource={report?.rows ?? []} pagination={false} scroll={{ x: 640 }}
        columns={[
          { title: 'Staff', render: (_, r) => <><b>{r.employeeName}</b> <Tag>{roleLabel(r.role)}</Tag></> },
          { title: 'Days', dataIndex: 'daysTracked', align: 'right' },
          { title: 'Tracked time', dataIndex: 'trackedMinutes', render: hoursText },
          { title: 'Work hours', dataIndex: 'workMinutes', render: (m: number) => <b>{hoursText(m)}</b> },
          { title: 'Short days', dataIndex: 'shortDays', align: 'right', render: (n: number) => (n ? <Tag color="orange">{n}</Tag> : 0) },
        ]}
        expandable={{
          rowExpandable: (r) => r.days.length > 0,
          expandedRowRender: (r) => (
            <Table<HoursDay>
              rowKey="day" size="small" dataSource={r.days} pagination={false}
              columns={[
                { title: 'Date', dataIndex: 'day', render: (d: string) => dayjs(d).format('ddd, DD MMM') },
                { title: 'First tracked', dataIndex: 'firstStartedAt', render: clock },
                { title: 'Last tracked', render: (_, d) => (d.running ? <Tag color="green">Running now</Tag> : clock(d.lastSeenAt)) },
                { title: 'Tracked time', dataIndex: 'trackedMinutes', render: hoursText },
                { title: 'Work hours', dataIndex: 'workMinutes', render: hoursText },
                { title: 'Short by', dataIndex: 'shortMinutes', render: (m: number) => (m ? <Tag color="orange">{minutesLabel(m)}</Tag> : '—') },
              ]}
            />
          ),
        }}
      />
      {report && (
        <Text type="secondary" style={{ fontSize: 12 }}>
          A full day is {minutesLabel(report.requiredMinutes)} of work. Work hours are the tracked time less lunch and break (45 minutes, taken off after the first 5 hours).
          Time when the app was closed or the signal was lost is not counted.
        </Text>
      )}
    </Space>
  );
}

/** For Super Admin (everyone) and Admins (their team): the hours the server has tracked from check-ins. */
export default function TrackedHoursPage() {
  return (
    <div>
      <Title level={3}>Work hours</Title>
      <Tabs
        items={[
          { key: 'live', label: 'Live', children: <LiveTrackingPanel /> },
          { key: 'report', label: 'Hours report', children: <Report /> },
        ]}
      />
    </div>
  );
}
