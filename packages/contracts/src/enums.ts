// Exact UI strings from the legacy workspace (FRONTEND_CONTRACT §2.3) and their API enum values.
// The UI shows the labels; the API stores the UPPER_SNAKE values (ADR-004, ADR-009).

export const STAGES = ['Lead', 'Pitched', 'Talking', 'Negotiating', 'Won', 'Lost'] as const;
export type Stage = (typeof STAGES)[number];
export const ACTIVE_STAGES = ['Lead', 'Pitched', 'Talking', 'Negotiating'] as const satisfies readonly Stage[];
export const isActiveStage = (s: Stage): boolean => (ACTIVE_STAGES as readonly Stage[]).includes(s);

export const SOURCES = [
  'Instagram DM',
  'WhatsApp',
  'Email',
  'Phone',
  'Grovyn enquiry',
  'Referral',
  'Event',
  'My pitch',
] as const;
export type Source = (typeof SOURCES)[number];

export const RELATIONSHIPS = ['New', 'Active', 'Past client', 'Paused', 'Do not work with'] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];

export const COLLAB_STATUSES = ['Not started', 'In production', 'Waiting on brand', 'Completed', 'Cancelled'] as const;
export type CollabStatus = (typeof COLLAB_STATUSES)[number];

export const DELIVERABLE_STATUSES = [
  'To do',
  'In progress',
  'Submitted',
  'Changes requested',
  'Approved',
  'Published',
] as const;
export type DeliverableStatus = (typeof DELIVERABLE_STATUSES)[number];

export const CONTRACT_STATUSES = [
  'Not discussed',
  'Agreed on WhatsApp',
  'Agreed by email',
  'Draft sent',
  'Signed',
] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const CONTENT_PLATFORMS = [
  'Instagram',
  'YouTube',
  'Facebook',
  'Delivery apps',
  'Website',
  'On location',
  'Other',
] as const;
export type ContentPlatform = (typeof CONTENT_PLATFORMS)[number];

export const PLAN_STAGES = ['Ideas', 'Drafting', 'Scheduled', 'Published'] as const;
export type PlanStage = (typeof PLAN_STAGES)[number];

export const COLLAB_REQUEST_TYPES = [
  'Collab Reel or video',
  'Joint shoot',
  'Guest appearance',
  'Event or meetup',
  'Other',
] as const;
export type CollabRequestType = (typeof COLLAB_REQUEST_TYPES)[number];

export const COLLAB_REQUEST_BUDGETS = [
  'No budget, just for fun',
  'We split costs',
  'A brand is paying',
  'I will pay you',
] as const;
export type CollabRequestBudget = (typeof COLLAB_REQUEST_BUDGETS)[number];

/** Task kinds that are grouped as "New for you" on Today. */
export const NETWORK_TASK_KINDS = ['Connection', 'Collab request', 'Brand enquiry'] as const;

export const AVAILABILITY = ['Open to work', 'Limited availability', 'Not available right now'] as const;
export type Availability = (typeof AVAILABILITY)[number];
export const AVAILABILITY_API = {
  'Open to work': 'OPEN',
  'Limited availability': 'LIMITED',
  'Not available right now': 'NOT_AVAILABLE',
} as const satisfies Record<Availability, string>;

export const OPEN_TO = ['Paid', 'Barter', 'Affiliate', 'Events', 'Creator collaborations'] as const;
export const FORMATS = ['Reels', 'Short video', 'Long video', 'Photos', 'Stories', 'Podcast'] as const;

export const ACTIVITY_TYPES = ['Message', 'Call', 'Email', 'Meeting', 'Proposal sent', 'They replied'] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
export type SystemActivityType = 'Enquiry received' | 'Enquiry accepted' | 'Follow-up' | 'Won' | 'Lost';

export const LOST_REASONS = [
  'Budget too low',
  'No reply',
  'They chose someone else',
  'Timing did not work',
  'Not the right fit',
  'Other',
] as const;

export const ENQUIRY_DECLINE_REASONS = [
  'Not available on those dates',
  'Budget too low',
  'Not the right fit for my work',
  'Other',
] as const;

export const IN_APP_REPORT_REASONS = [
  'Fake or impersonated profile',
  'Spam requests',
  'Harassment',
  'Asked for money upfront',
  'Asked for personal documents',
  'Inappropriate content',
  'Something else',
] as const;

export const PUBLIC_REPORT_REASONS = [
  'Fake or impersonated profile',
  'Stolen content',
  'Misleading figures or claims',
  'Inappropriate content',
  'Something else',
] as const;

export const PAYMENT_MODES = ['UPI', 'Bank transfer', 'Cash', 'Cheque', 'Other'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const CONTACT_CHANNELS = ['WhatsApp', 'Email', 'Phone', 'Instagram'] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];

export const WORK_KINDS = ['Reel', 'YouTube', 'Photo', 'Link'] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

export const FEEDBACK_KINDS = ['An idea', 'Something is broken', 'Something is confusing', 'I love this'] as const;
export const SETUP_CALL_MODES = ['Phone call', 'WhatsApp video', 'In person in Raipur'] as const;
export const SETUP_CALL_TIMES = ['Morning', 'Afternoon', 'Evening'] as const;

export const AUTOMATION_SURVEY_OPTIONS = [
  'Replying to common questions',
  'Sending my media kit to brands',
  'Reminders to post',
  'Tracking brand mentions',
  'Something else',
] as const;

export const VISIBILITY_LABELS = [
  'Listed in the creator directory',
  'Allow brand enquiries',
  'Allow connection requests',
  'Allow collaboration requests',
  'Show my languages',
  'Show audience figures',
  'Show previous brand collaborations',
  'Show Founding Creator badge',
] as const;
export type VisibilityLabel = (typeof VISIBILITY_LABELS)[number];

export const NOTIFICATION_TYPES = [
  'Brand enquiries routed by Grovyn',
  'Connection and collaboration requests',
  'Follow-up reminders',
  'Deadlines, revisions and publish dates',
  'Invoice due and overdue',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const TILE_COLOURS = ['#FF4A1C', '#D6FF3F', '#AEB6FF', '#FFD3C5', '#DDE1FF', '#EDE6D6'] as const;
export const MAX_BIO_LINKS = 10;
export const MAX_FEATURED_WORK = 6;

/** Full https URL with a dot in the host (legacy WS L234). */
export const HTTPS_URL = /^https:\/\/[^\s.]+\.\S+/;
/** Legacy deal/reference links accept http too (WS L1763). */
export const HTTP_OR_HTTPS = /^https?:\/\//;
