import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Alert, Spin } from 'antd';
import QuotationLetterpad from '../components/QuotationLetterpad';
import { paymentStatus, publicQuotation, startPayment } from '../api/quotationLink';

/** What a customer sees from the link sent to them. No sign-in and no staff navigation. */
export default function PublicQuotationPage() {
  const { token = '' } = useParams();
  // Set when the customer tapped one company in the PDF.
  const [query] = useSearchParams();
  const wanted = query.get('open');
  const initialOpen = wanted && /^\d+$/.test(wanted) ? Number(wanted) : undefined;
  const [data, setData] = useState<Awaited<ReturnType<typeof publicQuotation>> | null>(null);
  const [error, setError] = useState('');
  const [payError, setPayError] = useState('');
  // Set when the customer comes back from the payment page.
  const returned = query.get('paid');
  const [payment, setPayment] = useState<Awaited<ReturnType<typeof paymentStatus>> | null>(null);

  useEffect(() => {
    if (returned) paymentStatus(token, returned).then(setPayment).catch(() => setPayment({ paid: false }));
  }, [token, returned]);

  const pay = (row: number) => {
    setPayError('');
    return startPayment(token, row)
      .then(({ url }) => { window.location.href = url; })
      .catch((e) => { setPayError(e instanceof Error ? e.message : 'Could not start the payment.'); throw e; });
  };

  useEffect(() => {
    publicQuotation(token).then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the quotation.'));
  }, [token]);

  return (
    <main style={{ maxWidth: 900, margin: '0 auto', padding: '12px 8px 32px' }}>
      {error && <Alert type="error" showIcon message={error} />}
      {!data && !error && <Spin style={{ display: 'block', margin: '80px auto' }} />}
      {data && (
        <>
          {payment && (
            <Alert showIcon style={{ marginBottom: 12 }} type={payment.paid ? 'success' : 'warning'}
              message={payment.paid
                ? `Payment of ₹${(payment.amount ?? 0).toLocaleString('en-IN')} received${payment.insurer ? ` for ${payment.insurer}` : ''}. Thank you!`
                : 'We have not received the payment yet. If money left your account, please do not pay again; contact Askus.'} />
          )}
          {payError && <Alert showIcon type="error" style={{ marginBottom: 12 }} message={payError} />}
          <QuotationLetterpad data={{ ...data, paid: data.paid || !!payment?.paid }} initialOpen={initialOpen} onPay={pay} />
          {data.pdfUrl && <p style={{ textAlign: 'center', marginTop: 16 }}><a href={data.pdfUrl}>Download as PDF</a></p>}
        </>
      )}
    </main>
  );
}
