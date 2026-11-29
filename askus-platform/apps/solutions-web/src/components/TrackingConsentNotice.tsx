import { useState } from 'react';
import { Button, Card, Checkbox, Space, Typography, message } from 'antd';
import { SafetyCertificateOutlined } from '@ant-design/icons';
import { attendanceApi } from '../api/attendance';

const { Title, Text, Paragraph } = Typography;

/** Shown before the first check-in (and again whenever the wording changes). Nothing is recorded until it is accepted. */
export default function TrackingConsentNotice({ version, onAccepted }: { version: string; onAccepted: () => void }) {
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);

  const accept = async () => {
    setBusy(true);
    try {
      await attendanceApi.consent(version);
      onAccepted();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Space align="start" size={12} style={{ marginBottom: 12 }}>
        <SafetyCertificateOutlined style={{ fontSize: 28, color: '#1e40af', marginTop: 4 }} />
        <div>
          <Title level={4} style={{ margin: 0 }}>Before you check in: location tracking</Title>
          <Text type="secondary">Location is required for attendance. Nothing is recorded until you accept.</Text>
        </div>
      </Space>
      <Paragraph style={{ marginBottom: 4 }}><b>What is recorded</b></Paragraph>
      <ul style={{ marginTop: 0 }}>
        <li>Your location when you <b>Check in</b>, <b>about every 30 seconds</b> while you are checked in, and when you <b>Check out</b>.</li>
        <li>Whether you were <b>active or idle</b> in this app (any mouse, keyboard or touch use in the last 5 minutes). Never what you typed, clicked or viewed.</li>
        <li>Your check-in and check-out times and total hours.</li>
      </ul>
      <Paragraph style={{ marginBottom: 4 }}><b>When</b></Paragraph>
      <ul style={{ marginTop: 0 }}>
        <li>Only while you are checked in and this app is open in your browser. <b>Nothing is recorded after you check out</b> or close the app.</li>
        <li>Tracking stops by itself <b>12 hours</b> after the first check-in of the day, even if you forget to check out.</li>
        <li>While it runs, every page shows a <b>“Location is being shared”</b> banner.</li>
      </ul>
      <Paragraph style={{ marginBottom: 4 }}><b>Who sees it, and why</b></Paragraph>
      <ul style={{ marginTop: 0 }}>
        <li>Admins responsible for you can see your status, hours and location while you are checked in.</li>
        <li>It is used to record attendance and working hours. Your tracked hours are added to your weekly timesheet.</li>
      </ul>
      <Paragraph>Your browser will also ask for permission to use your location. If you refuse, you cannot check in; ask your admin to mark your attendance instead.</Paragraph>
      <Checkbox checked={agree} onChange={(e) => setAgree(e.target.checked)}>I have read this and agree to my location and activity status being recorded while I am checked in.</Checkbox>
      <div style={{ marginTop: 12 }}>
        <Button type="primary" disabled={!agree} loading={busy} onClick={() => void accept()}>Accept and continue</Button>
      </div>
    </Card>
  );
}
