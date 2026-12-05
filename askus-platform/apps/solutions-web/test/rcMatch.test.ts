import { describe, expect, it } from 'vitest';
import { isOnDocument, notOnRc } from '../src/lib/rcMatch';

const rc = ['Regn No: TN 00 AB 1234', 'Engine No', 'ABC4H12345', 'Chassis No.MA1XX2ABCD5J12345'];

describe('RC number matching', () => {
  it('finds numbers however they are spaced or labelled', () => {
    expect(notOnRc({ vehicleRegNo: 'tn00ab1234', engineNo: 'ABC4H12345', chassisNo: 'MA1XX2ABCD5J12345' }, rc)).toEqual([]);
  });
  it('names the numbers that differ', () => {
    expect(notOnRc({ vehicleRegNo: 'TN00AB1235', engineNo: 'ABC4H12345', chassisNo: 'MA1XX2ABCD5J12346' }, rc)).toEqual(['Registration No.', 'Chassis No.']);
  });
  it('does not accept part of a number', () => {
    expect(isOnDocument('MA1XX2ABCD5J', rc)).toBe(false);
    expect(isOnDocument('12345', rc)).toBe(false);
  });
  it('forgives a letter O read for zero', () => {
    expect(isOnDocument('TN00AB1234', ['TNOOAB1234'])).toBe(true);
  });
});
