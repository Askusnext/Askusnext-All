import { Link } from 'react-router-dom';
import PolicyLayout from '../components/PolicyLayout';

/**
 * Refunds and cancellation. No time limits or charges are stated here because none have been decided; add them when
 * they are.
 */
export default function RefundPolicyPage() {
  return (
    <PolicyLayout
      title="Refund and cancellation"
      summary="How to cancel a plan, ask for your money back, and what to do if a payment went wrong."
      highlights={[
        { heading: 'Charged twice?', text: 'An amount charged in error is returned to you.' },
        { heading: 'Same way you paid', text: 'Approved refunds go back to the payment method you used.' },
        { heading: 'No automatic renewal', text: 'To stop a plan, simply do not pay for the next period.' },
      ]}
      sections={[
        { id: 'plans', title: 'Software, AI Agent and Car Care plans', body: <>
          <p>A plan is paid for one period at a time and is not charged again automatically. If you want to cancel a period you have already paid for, ask us.</p>
          <p>We review each request, including how much of the service has already been used, and tell you whether it is approved and for how much.</p>
        </> },
        { id: 'ask', title: 'How to ask for a refund', body: <>
          <p>Write or call us with:</p>
          <ul>
            <li>your name and the mobile number used for the purchase;</li>
            <li>the plan you bought and the date you paid;</li>
            <li>the transaction ID from your payment confirmation;</li>
            <li>why you want to cancel.</li>
          </ul>
        </> },
        { id: 'refund', title: 'How the money comes back', body: <>
          <p>An approved refund is sent back to the payment method you paid with, through the payment provider. Your bank or card company decides how soon it shows in your account.</p>
          <p className="pl-note">We never ask for your OTP, PIN or card number to send a refund.</p>
        </> },
        { id: 'failed', title: 'Failed or duplicate payments', body: <>
          <ul>
            <li>If money left your account but you got no confirmation, do not pay again. Contact us with the transaction ID.</li>
            <li>If you were charged more than once for the same thing, the extra amount is returned.</li>
            <li>If a payment failed and the money was debited, banks usually reverse it on their own; contact us if it does not come back.</li>
          </ul>
        </> },
        { id: 'service', title: 'If we cannot provide the service', body: <p>If Askus cannot provide a service you have paid for, we will offer you another suitable arrangement or return the amount for the part not provided.</p> },
        { id: 'insurance', title: 'Insurance premiums', body: <>
          <p>Cancelling an insurance policy, and any refund of its premium, follow that insurer's policy terms. The insurer decides the amount, which may be less than you paid.</p>
          <p>We will help you make the request. See also our <Link to="/terms">terms of use</Link>.</p>
        </> },
      ]}
    />
  );
}
