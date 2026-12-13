import { Link } from 'react-router-dom';
import SiteChrome from '../components/SiteChrome';

/** General privacy notice. It must keep matching what the application actually collects. */
export default function PrivacyPage() {
  return (
    <SiteChrome>
      <div style={{ maxWidth: 760, margin: '0 auto', padding: '32px 16px 48px' }}>
        <h1>Privacy policy</h1>
        <p>This explains how Askus Next Global Solutions Private Limited handles personal information.</p>
        <h2>What we collect</h2>
        <ul>
          <li>Contact details: name, mobile number, email and address.</li>
          <li>For insurance, loans and car services: vehicle and policy details, and the documents and photos you give us, which may include identity documents such as Aadhaar or PAN.</li>
          <li>For purchases: what you bought, the amount and the payment reference. Card, bank and UPI details are entered on the payment provider's page; we do not store them.</li>
          <li>Technical information needed to run and protect the website, and the sign-in data your browser keeps.</li>
        </ul>
        <h2>Why we use it</h2>
        <p>To provide the service you ask for, prepare quotations and applications, take payments, contact you about your request or renewal, prevent misuse, and meet legal duties.</p>
        <h2>Who receives it</h2>
        <p>Only those needed to provide the service: insurers and lenders for your request, payment providers, the services that host our systems and deliver messages, and authorities where the law requires it. We do not sell personal information.</p>
        <h2>Keeping and protecting it</h2>
        <p>We keep information for as long as the service or the law needs it. Access is limited to staff who need it, and documents are kept in private storage. No system is completely secure.</p>
        <h2>Your choices</h2>
        <p>You can ask to see, correct or delete your information, or to stop promotional messages. Some records must be kept where the law requires.</p>
        <h2>Contact</h2>
        <p><a href="mailto:contact@askussolutions.in">contact@askussolutions.in</a> · <a href="tel:+917358447586">73584 47586</a></p>
        <p><Link to="/terms">Terms of use</Link> · <Link to="/refund-policy">Refund and cancellation</Link></p>
      </div>
    </SiteChrome>
  );
}
