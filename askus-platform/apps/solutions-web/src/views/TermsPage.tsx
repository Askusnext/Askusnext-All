import { Link } from 'react-router-dom';
import PolicyLayout from '../components/PolicyLayout';

/** General terms for the whole website and its services. */
export default function TermsPage() {
  return (
    <PolicyLayout
      title="Terms of use"
      summary="The rules for using this website and the services of Askus Next Global Solutions Private Limited. Please read them before you buy or apply for anything."
      highlights={[
        { heading: 'Clear prices', text: 'Amounts are in rupees, and GST is shown before you pay.' },
        { heading: 'No automatic charges', text: 'A plan is paid for one period at a time. Nothing renews by itself.' },
        { heading: 'A quotation is not a policy', text: 'Insurance and loans are decided by the insurer or lender.' },
      ]}
      sections={[
        { id: 'about', title: 'About these terms', body: <>
          <p>In these terms "Askus", "we" and "us" mean Askus Next Global Solutions Private Limited. "You" means the person or business using the website or a service.</p>
          <p>By using the website, buying a plan or sending us a request, you agree to these terms. If you act for a business, you confirm that you may accept them for it.</p>
        </> },
        { id: 'services', title: 'What we offer', body: <>
          <ul>
            <li><strong>Software and AI agents:</strong> Askus Software (CRM) and AskUs AI Agent plans.</li>
            <li><strong>Mobility and car care:</strong> O2 Taxi services and Askus Car Care plans.</li>
            <li><strong>Insurance assistance:</strong> quotations, renewals and help with claims.</li>
            <li><strong>Financial services assistance:</strong> help with loan and card related applications.</li>
          </ul>
          <p>What a particular plan includes is shown where it is offered. Services may depend on your location and on availability.</p>
        </> },
        { id: 'account', title: 'Your information and account', body: <>
          <p>You agree to:</p>
          <ul>
            <li>give correct, complete and current information, and documents that are genuine;</li>
            <li>keep your one-time codes, private links and sign-in to yourself;</li>
            <li>tell us at once if you think someone else has used them.</li>
          </ul>
          <p>Wrong information can delay a service, change a premium or make a policy or application invalid.</p>
        </> },
        { id: 'payment', title: 'Prices and payment', body: <>
          <ul>
            <li>Prices are in Indian rupees. Where GST applies, it is added and shown before you pay.</li>
            <li>Online payments are handled by a payment provider on its own secure page.</li>
            <li>A plan covers the period shown, such as one month or one year. To continue, you pay again.</li>
            <li>A payment counts once the payment provider confirms it.</li>
          </ul>
          <p>Refunds and cancellations are explained on the <Link to="/refund-policy">refund and cancellation</Link> page.</p>
        </> },
        { id: 'insurance', title: 'Insurance and loans', body: <>
          <p className="pl-note">A quotation is not a policy, and an application is not an approval.</p>
          <ul>
            <li>Cover, premium, exclusions and claims are decided by the insurer under its policy terms.</li>
            <li>Loan approval, interest and charges are decided by the lender.</li>
            <li>Figures in a quotation can change until the policy is issued.</li>
            <li>Read the insurer's policy wording or the lender's terms before you go ahead.</li>
          </ul>
        </> },
        { id: 'use', title: 'Acceptable use', body: <>
          <p>You must not:</p>
          <ul>
            <li>use the website for anything unlawful or fraudulent;</li>
            <li>try to reach data, accounts or areas that are not yours;</li>
            <li>send harmful code, or disrupt or overload the service;</li>
            <li>copy or collect other people's information from it.</li>
          </ul>
          <p>We may limit or stop access where these terms are broken.</p>
        </> },
        { id: 'content', title: 'Our name and content', body: <p>The Askus name, logo, text, design and software belong to Askus or their owners. You may use them to use our services, but may not copy, resell or reuse them without written permission.</p> },
        { id: 'liability', title: 'Availability and liability', body: <>
          <p>We take care to keep the website and services accurate and available, but cannot promise that they will never be interrupted or free of mistakes. Some parts depend on others, such as insurers, payment providers and telecom networks.</p>
          <p>Nothing in these terms removes a right you have under law.</p>
        </> },
        { id: 'changes', title: 'Changes and governing law', body: <p>We may update these terms. The version on this page applies from the date shown at the top. These terms are governed by the laws of India.</p> },
      ]}
    />
  );
}
