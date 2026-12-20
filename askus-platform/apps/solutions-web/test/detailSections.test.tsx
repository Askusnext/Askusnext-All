import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SectionTitle, Sectioned, VRow } from '../src/components/DetailSections';

describe('work item tabs as coloured cards', () => {
  it('splits at each heading, puts the details in tiles and keeps other content in place', () => {
    const html = renderToStaticMarkup(
      <Sectioned>
        <div>
          <SectionTitle>🚗 Vehicle Details</SectionTitle>
          <VRow label="Fuel Type" value="Diesel" />
          <VRow label="Colour" value={undefined} />
          <button>Do it</button>
          {false}
          <SectionTitle>👤 Owner Details</SectionTitle>
          <VRow label="Address" value="18 Ganesh Nagar" />
        </div>
      </Sectioned>,
    );
    expect(html.match(/<section/g)).toHaveLength(2);
    expect(html).toContain('tone-blue');
    expect(html).toContain('tone-green');
    expect(html).toContain('Vehicle Details');
    expect(html).toContain('Diesel');
    expect(html).toContain('is-wide');
    expect(html.indexOf('Do it')).toBeGreaterThan(html.indexOf('Colour'));
    expect(html.indexOf('Do it')).toBeLessThan(html.indexOf('Owner Details'));
  });
});
