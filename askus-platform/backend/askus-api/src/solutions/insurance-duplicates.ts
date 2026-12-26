import { EntityManager } from 'typeorm';

/** What tells one vehicle from another on an insurance work item. */
export interface VehicleIdentity {
  regNo?: unknown;
  chassis?: unknown;
  engine?: unknown;
  /** The work item being edited: it is not a duplicate of itself. */
  exceptTicketId?: string;
}

/** A vehicle gets one insurance work item in this many months. After that it is next year's renewal, and a new one may be created. */
export const REPEAT_AFTER_MONTHS = 9;
export const repeatCutoff = (now = new Date()) => { const d = new Date(now); d.setMonth(d.getMonth() - REPEAT_AFTER_MONTHS); return d; };

/** SQL for a vehicle, chassis or engine number without spaces, dashes and case: "TN 01 AB 1234" is "tn01ab1234". */
export const plainVehicleNo = (col: string) => `regexp_replace(upper(coalesce(${col}, '')), '[^A-Z0-9]', '', 'g')`;

/**
 * Insurance work items are created one at a time, across every server, so the duplicate check and the insert cannot be
 * interleaved with someone else's. Released when the transaction ends.
 */
export const lockInsuranceVehicles = (m: EntityManager) => m.query(`SELECT pg_advisory_xact_lock(hashtext('solutions.insurance-vehicles'))`);
