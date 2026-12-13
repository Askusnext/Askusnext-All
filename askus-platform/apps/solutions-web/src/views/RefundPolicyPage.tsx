import { Link } from 'react-router-dom';
import SiteChrome from '../components/SiteChrome';

/**
 * Refunds and cancellation. No time limits or charges are stated here because none have been decided; add them when
 * they are.
 */
export default function RefundPolicyPage() {
  return (
    <SiteChrome>
      <div style={{ maxWidth: 760, margin: '0 auto', padding: '32px 16px 48px' }}>
        <h1>Refund and cancellation</h1>
        <h2>How to ask</h2>
        <p>Write to <a href="mailto:contact@askussolutions.in">contact@askussolutions.in</a> or call <a href="tel:+917358447586">73584 47586</a>. Tell us your name, the mobile number used, the transaction ID, and why you want to cancel.</p>
        <h2>Software, AI Agent and Car Care plans</h2>
        <p>We review each request and tell you whether it is approved. An approved refund is sent back to the payment method you paid with; your bank decides how soon it shows.</p>
        <h2>Paid twice, or paid but not confirmed</h2>
        <p>If you were charged more than once, or money left your account without a confirmation, contact us. Do not pay again. An amount charged in error is returned to you.</p>
        <h2>Insurance premiums</h2>
        <p>Cancelling an insurance policy and any refund of its premium follow that insurer's policy terms. We will help you with the request.</p>
        <p><Link to="/plans">See plans and pricing</Link></p>
      </div>
    </SiteChrome>
  );
}
