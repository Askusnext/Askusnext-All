import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Alert, Spin } from 'antd';
import QuotationLetterpad from '../components/QuotationLetterpad';
import { publicQuotation } from '../api/quotationLink';

/** What a customer sees from the link sent to them. No sign-in and no staff navigation. */
export default function PublicQuotationPage() {
  const { token = '' } = useParams();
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
          <QuotationLetterpad data={data} />
          {data.pdfUrl && <p style={{ textAlign: 'center', marginTop: 16 }}><a href={data.pdfUrl}>Download as PDF</a></p>}
        </>
      )}
    </main>
  );
}
