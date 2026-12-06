import { describe, expect, it } from 'vitest';
import { roleLabel } from '../src/access';

describe('role names on screen', () => {
  it('shows Agents as Askus Partners and keeps the stored value', () => {
    expect(roleLabel('Agent')).toBe('Askus Partner');
    expect(roleLabel('SuperAdmin')).toBe('Super Admin');
    expect(roleLabel('Admin')).toBe('Admin');
    expect(roleLabel('Employee')).toBe('Employee');
    expect(roleLabel(undefined)).toBe('');
  });
});
