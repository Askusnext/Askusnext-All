import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import SiteChrome from '../components/SiteChrome';
import { BASE } from '../api/session';

/** The value sent to the API, and the short name used in links: /enquiry?service=cc-swipe */
const SERVICES = [
	{ value: 'Insurance', slug: 'insurance', label: 'Insurance' },
	{ value: 'Loans', slug: 'loan', label: 'Loan' },
	{ value: 'CCBillPayment', slug: 'cc-bill-payment', label: 'Credit Card Bill Payment' },
	{ value: 'CCSwipe', slug: 'cc-swipe', label: 'Credit Card Swipe' },
];
const SOURCES = ['instagram', 'facebook', 'youtube'];
/** The form is much taller than the thank-you message, so on a phone the message must be brought back into view. */
const showInView = (el: HTMLDivElement | null) => el?.scrollIntoView?.({ block: 'center' });

/** The form that Instagram, Facebook and YouTube links open. No sign-in needed. */
export default function EnquiryPage() {
	const [params] = useSearchParams();
	const [name, setName] = useState('');
	const [mobile, setMobile] = useState('');
	const [service, setService] = useState(() => SERVICES.find((s) => s.slug === params.get('service'))?.value ?? '');
	const [message, setMessage] = useState('');
	const [consent, setConsent] = useState(false);
	const [website, setWebsite] = useState('');
	const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
	const [error, setError] = useState('');
	const [reference, setReference] = useState('');

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setStatus('sending');
		setError('');
		const from = (params.get('utm_source') ?? '').toLowerCase();
		try {
			const res = await fetch(`${BASE}/public/enquiries`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name, mobile, service, message: message || undefined, consent, website: website || undefined,
					source: SOURCES.includes(from) ? from : 'other',
				}),
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				if (res.status === 429) throw new Error('Too many tries. Please wait a minute and try again.');
				throw new Error([body.message].flat().filter(Boolean).join(', ') || 'Could not send. Please try again.');
			}
			setReference(body.reference ?? '');
			setStatus('sent');
		} catch (err) {
			// fetch itself fails with a TypeError when the server cannot be reached.
			setError(err instanceof TypeError ? 'Could not send. Please check your connection and try again.' : (err as Error).message);
			setStatus('idle');
		}
	};

	return (
		<SiteChrome>
			<section className="sc-section">
				<h2 className="sc-title">Send an enquiry.</h2>
				<p className="sc-sub">Leave your name and mobile number, and our team will call you back.</p>
				<div className="sc-apply">
					{status === 'sent' ? (
						<div role="status" ref={showInView}>
							<h3>Thank you, we have received your enquiry.</h3>
							<p className="sc-apply-lead">{reference ? `Your reference number is ${reference}. ` : ''}Our team will contact you.</p>
						</div>
					) : (
						<form className="sc-apply-form" onSubmit={handleSubmit}>
							<input aria-label="Your name" placeholder="Your name" autoComplete="name" required minLength={2} maxLength={120}
								value={name} onChange={(e) => setName(e.target.value)} />
							<input aria-label="Mobile number" type="tel" inputMode="numeric" placeholder="10-digit mobile number" autoComplete="tel" required maxLength={16}
								value={mobile} onChange={(e) => setMobile(e.target.value)} />
							<select aria-label="Service" required value={service} onChange={(e) => setService(e.target.value)}>
								<option value="" disabled>Which service do you need?</option>
								{SERVICES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
							</select>
							<textarea aria-label="Message" placeholder="Message (optional). Do not enter card numbers, CVV, OTP or passwords." maxLength={500}
								value={message} onChange={(e) => setMessage(e.target.value)} />
							<input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: 'absolute', left: -9999, width: 1, height: 1 }}
								value={website} onChange={(e) => setWebsite(e.target.value)} />
							<label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14 }}>
								<input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ width: 18, height: 18, flex: 'none', padding: 0 }} />
								<span>I agree that Askus may call or message me on this number about my enquiry.</span>
							</label>
							{error && <p role="alert" style={{ color: '#b91c1c', fontSize: 14 }}>{error}</p>}
							<button type="submit" disabled={status === 'sending'}>{status === 'sending' ? 'Sending…' : 'Send enquiry'}</button>
						</form>
					)}
				</div>
			</section>
		</SiteChrome>
	);
}
