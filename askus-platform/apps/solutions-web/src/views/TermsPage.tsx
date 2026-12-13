import { Link } from 'react-router-dom';
import SiteChrome from '../components/SiteChrome';

/** General terms for the whole website and its services. */
export default function TermsPage() {
  return (
    <SiteChrome>
      <div style={{ maxWidth: 760, margin: '0 auto', padding: '32px 16px 48px' }}>
        <h1>Terms of use</h1>
        <p>These terms apply to this website and the services of Askus Next Global Solutions Private Limited ("Askus", "we"). By using them you agree to these terms.</p>
        <h2>Our services</h2>
        <p>We offer software, AI agents, mobility, car care, insurance assistance and financial services assistance. What a particular plan or service includes is shown where it is offered.</p>
        <h2>Your information</h2>
        <p>Give correct and complete information. If you have an account or receive a one-time code or a private link, keep it to yourself.</p>
        <h2>Prices and payment</h2>
        <p>Prices are shown in Indian rupees. Where GST applies it is shown before you pay. Online payments are processed by a payment provider. A plan is bought for the period shown; nothing is charged again automatically.</p>
        <h2>Insurance and loans</h2>
        <p>A quotation is not a policy and an application is not an approval. Cover, premium, exclusions and claims are decided by the insurer under its policy terms; loans are decided by the lender.</p>
        <h2>Acceptable use</h2>
        <p>Do not misuse the website: no unlawful activity, no attempt to reach data or areas that are not yours, and nothing that disrupts the service.</p>
        <h2>Content</h2>
        <p>The Askus name, logo, text and software belong to Askus or their owners and may not be copied without permission.</p>
        <h2>Liability</h2>
        <p>We take care to keep the service accurate and available but cannot promise it will never be interrupted or free of mistakes. Nothing here removes a right you have under law.</p>
        <h2>Changes and law</h2>
        <p>We may update these terms; the version on this page applies. Indian law applies.</p>
        <h2>Contact</h2>
        <p><a href="mailto:contact@askussolutions.in">contact@askussolutions.in</a> · <a href="tel:+917358447586">73584 47586</a></p>
        <p><Link to="/privacy">Privacy policy</Link> · <Link to="/refund-policy">Refund and cancellation</Link></p>
      </div>
    </SiteChrome>
  );
}
