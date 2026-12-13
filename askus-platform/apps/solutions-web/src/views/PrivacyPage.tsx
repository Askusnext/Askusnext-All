import PolicyLayout from '../components/PolicyLayout';

/** General privacy notice. It must keep matching what the application actually collects. */
export default function PrivacyPage() {
  return (
    <PolicyLayout
      title="Privacy policy"
      summary="What personal information Askus Next Global Solutions Private Limited collects, why we need it, who receives it and the choices you have."
      highlights={[
        { heading: 'We do not sell your data', text: 'Your personal information is not sold to anyone.' },
        { heading: 'No card or UPI details stored', text: 'You enter them on the payment provider’s own page.' },
        { heading: 'You have a say', text: 'Ask us to see, correct or delete your information.' },
      ]}
      sections={[
        { id: 'collect', title: 'What we collect', body: <>
          <ul>
            <li><strong>Contact details:</strong> name, mobile number, email and address.</li>
            <li><strong>Insurance, loan and car service details:</strong> vehicle, policy and application information.</li>
            <li><strong>Documents and photos you give us:</strong> these may include identity documents such as Aadhaar or PAN.</li>
            <li><strong>Purchases:</strong> what you bought, the amount and the payment reference.</li>
            <li><strong>Technical information:</strong> what is needed to run and protect the website, and sign-in data kept in your browser.</li>
          </ul>
        </> },
        { id: 'how', title: 'How we get it', body: <>
          <ul>
            <li>From you, when you fill a form, upload a document, pay, call or write to us.</li>
            <li>From our staff, when they record a request you make in person or by phone.</li>
            <li>From payment providers, who tell us whether a payment succeeded.</li>
          </ul>
        </> },
        { id: 'why', title: 'Why we use it', body: <>
          <ul>
            <li>to provide the plan or service you ask for;</li>
            <li>to prepare quotations, renewals and applications;</li>
            <li>to take payments and keep records of them;</li>
            <li>to contact you about your request, renewal or payment;</li>
            <li>to prevent misuse and meet legal duties.</li>
          </ul>
        </> },
        { id: 'share', title: 'Who receives it', body: <>
          <p>Only those needed to provide the service:</p>
          <ul>
            <li>insurers and lenders, for your quotation, policy or application;</li>
            <li>payment providers, to take your payment;</li>
            <li>the services that host our systems, store files and deliver messages;</li>
            <li>government or legal authorities, where the law requires it.</li>
          </ul>
          <p className="pl-note">We do not sell personal information.</p>
        </> },
        { id: 'links', title: 'Private links', body: <p>A quotation we send you may open through a private link without signing in. Anyone who has the link can see that quotation until it expires, so share it only with people you trust.</p> },
        { id: 'keep', title: 'Keeping and protecting it', body: <>
          <p>We keep information for as long as the service or the law needs it. Access is limited to staff who need it for their work, and documents are kept in private storage.</p>
          <p>We work to protect your information, though no system can be completely secure.</p>
        </> },
        { id: 'choices', title: 'Your choices', body: <>
          <ul>
            <li>Ask what information we hold about you.</li>
            <li>Ask us to correct what is wrong.</li>
            <li>Ask us to delete it. Some records must be kept where the law requires.</li>
            <li>Ask us to stop promotional messages.</li>
          </ul>
          <p>Write to us using the contact details below. We may need to confirm who you are first.</p>
        </> },
        { id: 'changes', title: 'Changes to this policy', body: <p>We may update this policy when our services or the law change. The version on this page applies from the date shown at the top.</p> },
      ]}
    />
  );
}
