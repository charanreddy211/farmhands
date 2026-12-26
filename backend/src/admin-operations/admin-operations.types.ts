export type RecordItem = {
  id: string;
  name: string;
  detail: string;
  category: string;
  status: string;
  date: string;
};

export const TICKET_STATUSES = ['open', 'in_progress', 'resolved'] as const;
export const REVIEW_STATUSES = ['pending', 'reviewing', 'resolved', 'dismissed'] as const;
export type TicketStatus = typeof TICKET_STATUSES[number];
export type ReviewStatus = typeof REVIEW_STATUSES[number];
