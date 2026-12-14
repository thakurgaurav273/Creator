// Email templates (BUILD_SPEC §4 Email). Wording lives in code: a change goes through code review and bumps the
// version, which email_log records (admin "Wording changes go through code review and create a new version").
// Plain, honest copy: no "verified", no queue positions or wait times.

export interface Rendered {
  subject: string;
  text: string;
  html: string;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Builds the text and HTML bodies from paragraphs. A paragraph that is a URL becomes a link in HTML. */
function body(paragraphs: (string | null | undefined | false)[]): { text: string; html: string } {
  const ps = paragraphs.filter((p): p is string => typeof p === 'string' && p.length > 0);
  const text = ps.join('\n\n') + '\n';
  const html =
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#16130E">' +
    ps
      .map((p) =>
        /^https?:\/\/\S+$/.test(p)
          ? `<p><a href="${esc(p)}" style="color:#2A3BF5">${esc(p)}</a></p>`
          : `<p>${esc(p).replace(/\n/g, '<br>')}</p>`
      )
      .join('') +
    '</div>';
  return { text, html };
}

const signOff = (supportEmail: string, reference?: string) =>
  `Questions? Email ${supportEmail}${reference ? ` and mention your reference ${reference}` : ''}.\n\nThe Grovyn team`;

type Common = { supportEmail: string };

export const TEMPLATES = {
  application_received: {
    version: 1,
    render: (v: Common & { fullName: string; reference: string; confirmUrl: string }): Rendered => ({
      subject: `Confirm your email for your Grovyn application (${v.reference})`,
      ...body([
        `Hi ${v.fullName},`,
        `Thank you for applying to Grovyn. Your reference is ${v.reference}.`,
        'Please confirm your email address. A person from the Grovyn team reviews your application after that:',
        v.confirmUrl,
        'This link works for 24 hours. If you did not apply to Grovyn, you can ignore this email.',
        signOff(v.supportEmail, v.reference),
      ]),
    }),
  },
  application_status_link: {
    version: 1,
    render: (
      v: Common & { fullName: string; reference: string; statusUrl: string; confirmUrl: string | null; claimUrl: string | null }
    ): Rendered => ({
      subject: `Your Grovyn application (${v.reference})`,
      ...body([
        `Hi ${v.fullName},`,
        'Here is the link to see where your application is. It works for 24 hours:',
        v.statusUrl,
        v.confirmUrl ? 'You have not confirmed your email yet. Confirm it here so we can review your application:' : null,
        v.confirmUrl,
        v.claimUrl ? 'Your application is approved. Set up your account here:' : null,
        v.claimUrl,
        'If you did not ask for this link, you can ignore this email.',
        signOff(v.supportEmail, v.reference),
      ]),
    }),
  },
  application_info_requested: {
    version: 1,
    render: (v: Common & { fullName: string; reference: string; message: string; statusUrl: string }): Rendered => ({
      subject: `A few changes are needed on your Grovyn application (${v.reference})`,
      ...body([
        `Hi ${v.fullName},`,
        'A person from the Grovyn team looked at your application and needs a little more from you:',
        v.message,
        'You can reply and update your application here. The link works for 24 hours; you can ask for a new one on the Grovyn website.',
        v.statusUrl,
        signOff(v.supportEmail, v.reference),
      ]),
    }),
  },
  application_approved: {
    version: 1,
    render: (v: Common & { fullName: string; reference: string; claimUrl: string; expiresOn: string }): Rendered => ({
      subject: 'Your Grovyn application is approved',
      ...body([
        `Hi ${v.fullName},`,
        'Good news: your application is approved. Set a password to create your account:',
        v.claimUrl,
        `This link works until ${v.expiresOn}. Your profile is not public yet: you set it up first, and nothing goes public until you agree to publish it.`,
        signOff(v.supportEmail, v.reference),
      ]),
    }),
  },
  application_waiting: {
    version: 1,
    render: (v: Common & { fullName: string; reference: string }): Rendered => ({
      subject: 'Your Grovyn application is approved',
      ...body([
        `Hi ${v.fullName},`,
        'Good news: your application is approved.',
        'We are letting creators set up their accounts in small groups. We will email you the link to set up your account when it is your turn.',
        signOff(v.supportEmail, v.reference),
      ]),
    }),
  },
  application_rejected: {
    version: 1,
    render: (v: Common & { fullName: string; reference: string; message: string; reapplyFrom: string | null }): Rendered => ({
      subject: 'About your Grovyn application',
      ...body([
        `Hi ${v.fullName},`,
        'Thank you for applying to Grovyn. We could not approve your application this time. This is not a judgement of your talent.',
        v.message,
        v.reapplyFrom ? `You can apply again from ${v.reapplyFrom}.` : null,
        signOff(v.supportEmail, v.reference),
      ]),
    }),
  },
  password_reset: {
    version: 1,
    render: (v: Common & { resetUrl: string }): Rendered => ({
      subject: 'Reset your Grovyn password',
      ...body([
        'Someone asked to reset the password for your Grovyn account. Choose a new password here:',
        v.resetUrl,
        'This link works for 30 minutes and only once. If you did not ask for this, you can ignore this email; your password stays the same.',
        signOff(v.supportEmail),
      ]),
    }),
  },
  email_change_confirm: {
    version: 1,
    render: (v: Common & { confirmUrl: string }): Rendered => ({
      subject: 'Confirm your new email for Grovyn',
      ...body([
        'Confirm that this is the new email address for your Grovyn account:',
        v.confirmUrl,
        'This link works for 24 hours. If you did not ask for this, you can ignore this email.',
        signOff(v.supportEmail),
      ]),
    }),
  },
  email_changed_notice: {
    version: 1,
    render: (v: Common & { newEmailMasked: string }): Rendered => ({
      subject: 'Your Grovyn email address was changed',
      ...body([
        `The email address on your Grovyn account was changed to ${v.newEmailMasked}.`,
        `If you did not do this, email ${v.supportEmail} straight away.`,
        'The Grovyn team',
      ]),
    }),
  },
  profile_published: {
    version: 1,
    render: (v: Common & { displayName: string; profileUrl: string }): Rendered => ({
      subject: 'Your Grovyn profile is live',
      ...body([
        `Hi ${v.displayName},`,
        'The Grovyn team has reviewed your profile and it is now public. Anyone with the link can see it:',
        v.profileUrl,
        'You can change what is shown, or hide your profile, at any time from your workspace.',
        signOff(v.supportEmail),
      ]),
    }),
  },
  profile_changes_requested: {
    version: 1,
    render: (v: Common & { displayName: string; message: string; editUrl: string }): Rendered => ({
      subject: 'A few changes to your Grovyn profile',
      ...body([
        `Hi ${v.displayName},`,
        'The Grovyn team looked at your profile before it goes public and asks for a few changes:',
        v.message,
        'Make the changes and send it again from here:',
        v.editUrl,
        'Your profile stays private until it is approved.',
        signOff(v.supportEmail),
      ]),
    }),
  },
  staff_invite: {
    version: 1,
    render: (v: Common & { name: string; acceptUrl: string }): Rendered => ({
      subject: 'Your Grovyn console invitation',
      ...body([
        `Hi ${v.name},`,
        'You have been invited to the Grovyn console. Set a password and connect an authenticator app here:',
        v.acceptUrl,
        'This link works for 24 hours and only once.',
        signOff(v.supportEmail),
      ]),
    }),
  },
  /** A reminder the creator set for themself (§3G). It goes to the creator only: Grovyn never messages the brand. */
  invoice_reminder: {
    version: 1,
    render: (
      v: Common & {
        displayName: string;
        number: string;
        client: string;
        balance: string;
        dueOn: string;
        overdue: boolean;
        note: string | null;
        moneyUrl: string;
      }
    ): Rendered => ({
      subject: `Reminder: invoice ${v.number} for ${v.client}`,
      ...body([
        `Hi ${v.displayName},`,
        `You asked us to remind you about invoice ${v.number} for ${v.client}. ${v.balance} ${v.overdue ? 'was due on' : 'is due on'} ${v.dueOn}.`,
        v.note ? `Your note: ${v.note}` : null,
        'Grovyn does not message your client. You can copy a ready reminder text from the invoice in your workspace:',
        v.moneyUrl,
        signOff(v.supportEmail),
      ]),
    }),
  },
} as const;

export type TemplateKey = keyof typeof TEMPLATES;
export type TemplateVars<K extends TemplateKey> = Omit<Parameters<(typeof TEMPLATES)[K]['render']>[0], 'supportEmail'>;

export function render<K extends TemplateKey>(key: K, vars: TemplateVars<K>, supportEmail: string): Rendered {
  const t = TEMPLATES[key];
  return (t.render as (v: unknown) => Rendered)({ ...vars, supportEmail });
}
