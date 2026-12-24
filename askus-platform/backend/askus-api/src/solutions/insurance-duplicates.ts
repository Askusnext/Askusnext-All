import { EntityManager } from 'typeorm';

/** What tells one vehicle from another on an insurance work item. */
export interface VehicleIdentity {
  regNo?: unknown;
  chassis?: unknown;
  engine?: unknown;
  /** The work item being edited: it is not a duplicate of itself. */
  exceptTicketId?: string;
}

/** SQL for a vehicle, chassis or engine number without spaces, dashes and case: "TN 01 AB 1234" is "tn01ab1234". */
export const plainVehicleNo = (col: string) => `regexp_replace(upper(coalesce(${col}, '')), '[^A-Z0-9]', '', 'g')`;

/**
 * Insurance work items are created one at a time, across every server, so the duplicate check and the insert cannot be
 * interleaved with someone else's. Released when the transaction ends.
 */
export const lockInsuranceVehicles = (m: EntityManager) => m.query(`SELECT pg_advisory_xact_lock(hashtext('solutions.insurance-vehicles'))`);
