import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Alert, Spin } from 'antd';
import QuotationLetterpad from '../components/QuotationLetterpad';
import { publicQuotation } from '../api/quotationLink';

/** What a customer sees from the link sent to them. No sign-in and no staff navigation. */
export default function PublicQuotationPage() {
  const { token = '' } = useParams();
  // Set when the customer tapped one company in the PDF.
  const [query] = useSearchParams();
  const wanted = query.get('open');
  const initialOpen = wanted && /^\d+$/.test(wanted) ? Number(wanted) : undefined;
  const [data, setData] = useState<Awaited<ReturnType<typeof publicQuotation>> | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    publicQuotation(token).then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the quotation.'));
  }, [token]);

  return (
    <main style={{ maxWidth: 900, margin: '0 auto', padding: '12px 8px 32px' }}>
      {error && <Alert type="error" showIcon message={error} />}
      {!data && !error && <Spin style={{ display: 'block', margin: '80px auto' }} />}
      {data && (
        <>
          <QuotationLetterpad data={data} initialOpen={initialOpen} />
          {data.pdfUrl && <p style={{ textAlign: 'center', marginTop: 16 }}><a href={data.pdfUrl}>Download as PDF</a></p>}
        </>
      )}
    </main>
  );
}
