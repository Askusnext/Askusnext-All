import { expect, it } from 'vitest';
import { roleLabel } from '../src/access';
import { roleChoice, savedRole } from '../src/lib/partnerPlan';

it('saves both kinds of partner as one role, told apart by whether they have a target', () => {
  expect(savedRole('Agent', 4)).toEqual({ role: 'Agent', partnerCategory: 'EXPERIENCED', experienceYears: 4 });
  expect(savedRole('Freelancer', 4)).toEqual({ role: 'Agent', partnerCategory: 'FREELANCER' });
  expect(savedRole('Employee')).toEqual({ role: 'Employee' });
  // A partner saved before there were types has no target.
  expect([roleChoice('Agent', 'EXPERIENCED'), roleChoice('Agent', 'FREELANCER'), roleChoice('Agent', null), roleChoice('Admin')]).toEqual(['Agent', 'Freelancer', 'Freelancer', 'Admin']);
  expect([roleLabel('Agent', 'EXPERIENCED'), roleLabel('Agent', 'FREELANCER'), roleLabel('Agent')]).toEqual(['Askus Partner', 'Askus Partner - Freelancer', 'Askus Partner']);
});
