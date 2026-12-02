import type { ReceiptFile } from '@/data/model';

/**
 * What the customer has chosen so far on the way to sending a receipt: the
 * account they paid into, the transfer's reference and the file. Shared by the
 * steps (transfer, receipt, confirm), which are separate screens, and kept
 * while the app is open so going back a step loses nothing.
 */
export type ReceiptDraft = { methodId?: string; reference: string; file: ReceiptFile | null };

const drafts = new Map<string, ReceiptDraft>();

export const getDraft = (bookingId: string): ReceiptDraft => drafts.get(bookingId) ?? { reference: '', file: null };

export function setDraft(bookingId: string, patch: Partial<ReceiptDraft>): void {
  drafts.set(bookingId, { ...getDraft(bookingId), ...patch });
}

export const clearDraft = (bookingId: string): void => void drafts.delete(bookingId);

/** Enough to send: a reference, a file, or both. */
export const draftComplete = (d: ReceiptDraft): boolean => !!d.reference.trim() || !!d.file;
