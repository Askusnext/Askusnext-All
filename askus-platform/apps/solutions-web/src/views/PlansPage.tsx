import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Button, Form, Input, Modal, Spin } from 'antd';
import SiteChrome from '../components/SiteChrome';
import { getPlans, orderPlan, orderStatus, type Plan } from '../api/products';
import { goToPayment } from '../api/quotationLink';

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** The price list, with a Pay button for each plan. */
export default function PlansPage() {
  const [query] = useSearchParams();
  const returned = query.get('paid');
  const [data, setData] = useState<Awaited<ReturnType<typeof getPlans>> | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Awaited<ReturnType<typeof orderStatus>> | null>(null);
  const [buying, setBuying] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [buyError, setBuyError] = useState('');

  useEffect(() => { getPlans().then(setData).catch(() => setError('Could not load the plans. Please try again.')); }, []);
  useEffect(() => {
    if (returned) orderStatus(returned).then(setResult).catch(() => setResult({ paid: false, amount: 0, plan: '' }));
  }, [returned]);

  const submit = async (v: { name: string; mobile: string; email: string }) => {
    if (!buying) return;
    setBusy(true);
    setBuyError('');
    try {
      goToPayment(await orderPlan({ planId: buying.id, ...v }));
    } catch (e) {
      setBuyError(e instanceof Error ? e.message : 'Could not start the payment.');
      setBusy(false);
    }
  };

  return (
    <SiteChrome>
      <div style={{ maxWidth: 1000, margin: '0 auto', padding: '32px 16px 48px' }}>
        <h1 style={{ marginBottom: 4 }}>Plans and pricing</h1>
        <p>All prices are plus GST{data ? ` (${data.gstPercent}%)` : ''}.</p>
        {result && (
          <Alert showIcon style={{ marginBottom: 16 }} type={result.paid ? 'success' : 'warning'}
            message={result.paid
              ? `Payment of ${inr(result.amount)} received for ${result.plan}. Thank you! We will contact you shortly.`
              : 'We have not received the payment yet. If money left your account, please do not pay again; contact Askus.'} />
        )}
        {error && <Alert type="error" showIcon message={error} />}
        {!data && !error && <Spin style={{ display: 'block', margin: '60px auto' }} />}
        {data && !data.online && <Alert type="info" showIcon style={{ marginBottom: 16 }} message="Online payment is coming soon. Please contact us to buy a plan." />}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 16 }}>
          {data?.plans.map((p) => (
            <section key={p.id} style={{ border: '1px solid #dbe5f4', borderRadius: 16, padding: 20, background: '#fff', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>{p.product}</h2>
              <strong>{p.plan}</strong>
              <div style={{ fontSize: 28, fontWeight: 800 }}>{inr(p.base)}<span style={{ fontSize: 15 }}> / {p.per}</span></div>
              <div>+ GST {inr(p.gst)} = <strong>{inr(p.total)}</strong></div>
              <ul style={{ paddingLeft: 18, margin: 0, flex: 1 }}>{p.includes.map((i) => <li key={i}>{i}</li>)}</ul>
              {data.online && <Button type="primary" size="large" onClick={() => { setBuyError(''); setBuying(p); }}>Pay {inr(p.total)}</Button>}
            </section>
          ))}
        </div>
        <p style={{ marginTop: 16 }}>Each payment covers one month or one year, as shown. Nothing is charged automatically afterwards. <Link to="/refund-policy">Refund and cancellation</Link></p>
      </div>
      <Modal open={!!buying} title={buying ? `${buying.product}: ${inr(buying.total)}` : ''} onCancel={() => !busy && setBuying(null)} footer={null} destroyOnClose>
        {buyError && <Alert type="error" showIcon message={buyError} style={{ marginBottom: 12 }} />}
        <Form layout="vertical" onFinish={submit} requiredMark={false}>
          <Form.Item name="name" label="Your name" rules={[{ required: true, min: 2, message: 'Enter your name' }]}><Input maxLength={80} autoComplete="name" /></Form.Item>
          <Form.Item name="mobile" label="Mobile number" rules={[{ required: true, pattern: /^[6-9]\d{9}$/, message: 'Enter a 10-digit mobile number' }]}><Input maxLength={10} inputMode="numeric" autoComplete="tel-national" /></Form.Item>
          <Form.Item name="email" label="Email" rules={[{ required: true, type: 'email', message: 'Enter your email' }]}><Input maxLength={120} autoComplete="email" /></Form.Item>
          <Button type="primary" htmlType="submit" loading={busy} block size="large">Continue to PayU</Button>
        </Form>
      </Modal>
    </SiteChrome>
  );
}
