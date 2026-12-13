// Input schemas for every form in the web app. Messages are the exact legacy strings (FRONTEND_CONTRACT §1–§3).
// Field order is the order the legacy UI validated in, so the first error shown is the same.
// These become the request DTO schemas of the matching endpoints in P2–P7.
import { z } from 'zod';
import { HTTPS_URL, HTTP_OR_HTTPS } from './enums';

const str = z.string();
const trimmed = (msg: string, min = 1) => str.trim().min(min, msg);
const optionalText = str.trim().optional().default('');
const EMAIL_LP = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EMAIL_DIR = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_IN = /^(\+91)?[6-9]\d{9}$/;
const PHONE_INTL = /^\+\d{8,15}$/;
export const stripPhone = (v: string): string => v.replace(/[\s-]/g, '');
export const isValidPhone = (v: string): boolean => {
  const p = stripPhone(v);
  return !p || PHONE_IN.test(p) || PHONE_INTL.test(p);
};

/** Legacy Instagram normalisation (landing L873). Returns '' for empty, null for invalid. */
export function normaliseInstagram(v: string): string | null {
  const s = v.trim();
  if (!s) return '';
  const m = s.match(/instagram\.com\/([A-Za-z0-9._]{1,30})/i);
  if (m && m[1]) return m[1].toLowerCase();
  const h = s.replace(/^@/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(h) ? h.toLowerCase() : null;
}

/* ---------- Landing ---------- */
export const applyStep1Schema = z.object({
  fullName: trimmed('Please enter your full name.', 2),
  email: str.trim().regex(EMAIL_LP, 'Please enter a valid email address.'),
  category: trimmed('Please choose a category.'),
});
export const applyStep2Schema = z
  .object({
    location: trimmed('Please choose where you are based.'),
    city: optionalText,
    instagram: str.default(''),
    otherLink: str.trim().default(''),
    intro: str.max(300).default(''),
    phone: str.default(''),
    ageConfirmed: z.boolean(),
    consent: z.boolean(),
    website_hp: str.default(''),
  })
  .superRefine((v, ctx) => {
    const ig = normaliseInstagram(v.instagram);
    if (ig === null)
      ctx.addIssue({
        code: 'custom',
        path: ['instagram'],
        message: "That doesn't look like an Instagram handle. Use letters, numbers, dots or underscores.",
      });
    if (v.otherLink && !/^https?:\/\/\S+\.\S+/.test(v.otherLink))
      ctx.addIssue({ code: 'custom', path: ['otherLink'], message: 'Please enter a full link starting with https://' });
    else if (ig === '' && !v.otherLink)
      ctx.addIssue({
        code: 'custom',
        path: ['otherLink'],
        message: 'Please add your Instagram handle or one link to your work.',
      });
    if (!isValidPhone(v.phone))
      ctx.addIssue({ code: 'custom', path: ['phone'], message: 'Please enter a valid phone number, or leave it empty.' });
    if (!v.ageConfirmed)
      ctx.addIssue({
        code: 'custom',
        path: ['ageConfirmed'],
        message: 'Grovyn is currently open to creators aged 18 and over.',
      });
    if (!v.consent)
      ctx.addIssue({ code: 'custom', path: ['consent'], message: 'Please agree so we can review your application.' });
  });

export const brandRequirementSchema = z
  .object({
    name: trimmed('Please enter your name.', 2),
    company: trimmed('Please enter your business or brand name.', 2),
    email: str.trim().regex(EMAIL_LP, 'Please enter a valid email address.'),
    phone: str.default(''),
    website: optionalText,
    city: trimmed('Please enter your city.', 2),
    industry: trimmed('Please choose your industry.'),
    creatorCategory: trimmed('Please choose the creators you need.'),
    budget: trimmed('Please choose a budget range.'),
    timeline: trimmed('Please choose when you need this.'),
    message: str.trim().min(20, 'Please describe what you need (at least 20 characters).').max(1500),
    consent: z.boolean(),
    website_hp: str.default(''),
  })
  .superRefine((v, ctx) => {
    if (!isValidPhone(v.phone))
      ctx.addIssue({ code: 'custom', path: ['phone'], message: 'Please enter a valid phone number, or leave it empty.' });
    if (!v.consent)
      ctx.addIssue({
        code: 'custom',
        path: ['consent'],
        message: 'Please agree so we can share your requirement with creators.',
      });
  });

/** Directory enquiry (one schema with the landing form, Q22 default; messages from DIR L378–410). */
export const directoryEnquirySchema = z.object({
  name: trimmed('Add your name.', 2),
  company: trimmed('Add your business or brand name.'),
  email: str.trim().regex(EMAIL_DIR, 'Add a valid email so the team can reply.'),
  phone: str.default(''),
  website: optionalText,
  city: trimmed('Add your city.', 2),
  industry: trimmed('Choose your industry.'),
  creatorCategory: trimmed('Choose the creators you need.'),
  budget: trimmed('Choose a budget range.'),
  timeline: trimmed('Choose when you need this.'),
  message: str.trim().min(20, 'Tell us a little more about what you need (at least 20 characters).').max(1500),
  consent: z.literal(true, { error: 'Please agree so we can share your enquiry with the creators.' }),
  website_hp: str.default(''),
});

/* ---------- Auth and applicant pages (Q18, Q20) ---------- */
export const loginSchema = z.object({
  email: str.trim().regex(EMAIL_LP, 'Please enter a valid email address.'),
  password: str.min(1, 'Please enter your password.'),
});
export const passwordSchema = str.min(10, 'Use at least 10 characters.');
export const claimSchema = z
  .object({ password: passwordSchema, confirm: str })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'The two passwords do not match.' });
export const forgotPasswordSchema = z.object({
  email: str.trim().regex(EMAIL_LP, 'Please enter a valid email address.'),
});
export const statusLinkSchema = forgotPasswordSchema;

/* ---------- Workspace ---------- */
export const gateResubmitSchema = z.object({
  name: trimmed('Add your creator name.'),
  city: trimmed('Add your city or town.'),
  link: str.trim().regex(HTTPS_URL, 'Add a public link to your work starting with https://'),
  note: optionalText,
});
export const taskSchema = z.object({ t: trimmed('Describe the task.'), due: str.default('') });
export const logEnquirySchema = z.object({
  brand: trimmed('Add the brand name.'),
  src: str,
  value: str.default(''),
  what: optionalText,
  msg: optionalText,
});
export const setupCallSchema = z.object({
  mode: str,
  time: str,
  phone: str.refine((v) => {
    const p = stripPhone(v);
    return PHONE_IN.test(p) || PHONE_INTL.test(p);
  }, 'Add a valid phone or WhatsApp number so we can reach you.'),
  note: optionalText,
});
export const feedbackSchema = z.object({
  k: str,
  m: str.trim().min(5, 'Write a few words so we understand.').max(1500),
  ok: z.boolean(),
});
export const dealNewSchema = z.object({
  brand: trimmed('Add the brand name.'),
  stage: str,
  next: str.default(''),
  title: optionalText,
  value: str.default(''),
});
export const dealEditSchema = z.object({
  stage: str.optional(),
  next: str.optional(),
  title: str,
  value: str.default(''),
  services: str.default(''),
  notes: str.default(''),
});
export const conversationSchema = z.object({
  type: str,
  next: str.default(''),
  t: trimmed('Write a short note about what happened.'),
});
export const namedLinkSchema = z.object({
  n: trimmed('Add a name and a full link starting with https://'),
  u: str.trim().regex(HTTP_OR_HTTPS, 'Add a name and a full link starting with https://'),
});
export const wonSchema = z
  .object({
    value: str,
    title: str,
    dels: str.default(''),
    due: str.default(''),
    pub: str.default(''),
    adv: str,
    days: str.default(''),
    scope: str.default(''),
    months: str.default(''),
    bitem: str.default(''),
    bval: str.default(''),
    advinv: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.value === '')
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'Add the agreed fee. Use 0 if it is barter only.' });
    else if ((Number(v.value) || 0) === 0 && !v.bitem.trim())
      ctx.addIssue({ code: 'custom', path: ['bitem'], message: 'For a barter-only deal, add what you will receive.' });
  });
export const brandNewSchema = z.object({ n: trimmed('Add the brand name.'), i: optionalText, c: optionalText, s: str });
export const brandEditSchema = z.object({ rel: str, source: str, industry: str, city: str, notes: str });
export const contactSchema = z
  .object({ n: str.trim(), ch: str, v: str.trim() })
  .refine((v) => v.n && v.v, { path: ['n'], message: 'Add a name and a number, email or handle.' });
export const collabOverviewSchema = z.object({ brief: str, cst: str, clink: str });
export const deliverableAddSchema = z.object({
  t: trimmed('Describe the deliverable.'),
  qty: str.default('1'),
  due: str.default(''),
  pub: str.default(''),
  pl: str,
  rmax: str.default('1'),
});
export const changeRequestSchema = z.object({ t: trimmed('Write what they asked for.') });
export const termsSchema = z.object({
  scope: str,
  start: str,
  months: str,
  excl: str,
  exclUntil: str,
  adv: str,
  days: str,
});
export const barterSchema = z.object({
  item: trimmed('Add what you received, or use Remove.'),
  value: str.default(''),
  rec: z.boolean(),
});
export const planSchema = z.object({
  t: trimmed('Add a title.'),
  st: str,
  pl: str,
  date: str.default(''),
  c: str.default(''),
  cap: str.default(''),
  ref: str.default(''),
});
export const invoiceSchema = z
  .object({
    b: str.default(''),
    client: str.trim().default(''),
    c: str.default(''),
    desc: str.trim(),
    amt: str,
    due: str,
    gst: str,
    tds: str.default('0'),
  })
  .superRefine((v, ctx) => {
    if (!v.b && !v.client)
      ctx.addIssue({ code: 'custom', path: ['b'], message: 'Choose a client or type their name.' });
    else if (!v.desc) ctx.addIssue({ code: 'custom', path: ['desc'], message: 'Add a description.' });
    else if (!(Number(v.amt) > 0)) ctx.addIssue({ code: 'custom', path: ['amt'], message: 'Add the amount.' });
    else if (!v.due) ctx.addIssue({ code: 'custom', path: ['due'], message: 'Add a due date.' });
  });
export const paymentSchema = (balance: number, balanceLabel: string) =>
  z
    .object({ a: str, at: str, mode: str })
    .superRefine((v, ctx) => {
      const a = Number(v.a);
      if (!(a > 0)) ctx.addIssue({ code: 'custom', path: ['a'], message: 'Add the amount received.' });
      else if (a > balance)
        ctx.addIssue({ code: 'custom', path: ['a'], message: 'That is more than the balance of ' + balanceLabel + '.' });
    });
export const expenseSchema = z
  .object({ t: str.trim(), a: str, c: str.default('') })
  .refine((v) => v.t && Number(v.a) > 0, { path: ['t'], message: 'Add a description and amount.' });
export const connectSchema = z.object({ note: str.max(200).default('') });
export const collabRequestSchema = z.object({
  type: str,
  idea: str.trim().min(10, 'Describe your idea in a sentence or two.').max(600),
  when: optionalText,
  budget: str,
});
export const reportSchema = z.object({ r: str, d: str.default(''), block: z.boolean().default(false) });
export const workSchema = z
  .object({
    kind: str,
    url: str.trim(),
    title: str.trim().max(100),
    views: str.default(''),
    rec: str.default(''),
    feat: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (!v.title || !HTTP_OR_HTTPS.test(v.url))
      ctx.addIssue({ code: 'custom', path: ['url'], message: 'Add a full link starting with https:// and a title.' });
    else if (v.views && !v.rec)
      ctx.addIssue({ code: 'custom', path: ['rec'], message: 'Add the date you recorded the views.' });
  });
export const bioLinkSchema = z.object({
  t: trimmed('Add the button text.').max(60),
  u: str.trim().regex(HTTPS_URL, 'Use a full link starting with https://'),
});
export const serviceSchema = z.object({ n: trimmed('Name the service.'), from: str.default(''), d: str.default('') });
export const audienceSchema = z.object({ rows: str, src: str, at: str });
export const invoicingSettingsSchema = z
  .object({
    prefix: str,
    payDays: str,
    upi: str.trim(),
    holder: str.trim(),
    bank: str.trim(),
    acct: str.transform((v) => v.replace(/\s/g, '')),
    ifsc: str.transform((v) => v.trim().toUpperCase()),
    pan: str.transform((v) => v.trim().toUpperCase()),
    gstin: str.transform((v) => v.trim().toUpperCase()),
    gstReg: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.upi && !/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(v.upi))
      ctx.addIssue({
        code: 'custom',
        path: ['upi'],
        message: 'That UPI ID does not look right. It should look like name@bank.',
      });
    else if (v.acct && !/^\d{9,18}$/.test(v.acct))
      ctx.addIssue({ code: 'custom', path: ['acct'], message: 'Account number should be 9 to 18 digits.' });
    else if (v.acct && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v.ifsc))
      ctx.addIssue({ code: 'custom', path: ['ifsc'], message: 'Add a valid 11-character IFSC for bank transfers.' });
    else if (v.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v.pan))
      ctx.addIssue({ code: 'custom', path: ['pan'], message: 'PAN should look like ABCDE1234F.' });
    else if (v.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(v.gstin))
      ctx.addIssue({ code: 'custom', path: ['gstin'], message: 'GSTIN should be 15 characters.' });
  });
export const automationSurveySchema = z
  .object({ o: z.array(str), more: str.default('') })
  .refine((v) => v.o.length > 0 || v.more.trim(), { path: ['o'], message: 'Pick at least one option or tell us more.' });

export type ZodIssueList = { path: PropertyKey[]; message: string }[];
/** First error message of a failed parse, in schema order (the legacy UI showed one message at a time). */
export function firstError(result: { success: boolean; error?: { issues: ZodIssueList } }): string | null {
  return result.success ? null : (result.error?.issues[0]?.message ?? null);
}
