import { describe, expect, it } from 'vitest';
import { humanizeLabel } from './dom-extractor';

describe('Chrome extension DOM helper', () => {
  it('humanizes nested ATS bracket names cleanly', () => {
    expect(humanizeLabel('applicant[lead_attributes[first_name]]', 'fld_1')).toBe('First name');
    expect(
      humanizeLabel('applicant[lead_attributes][positions_attributes][][summary]', 'fld_2'),
    ).toBe('Summary');
    expect(humanizeLabel('phoneNumber', 'fld_3')).toBe('Phone Number');
    expect(humanizeLabel(undefined, 'fld_4')).toBe('fld_4');
  });
});
