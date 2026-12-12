import type {
  ApplicationRecord,
  AppStatus,
  AuditRecord,
  ConsoleState,
  CreatorProfileStatus,
  CreatorRecord,
  LeadRecord,
  LeadStatus,
  MailRecord,
  MailStatus,
  StaffMember,
} from '../types';
import { CATS, DAY, H, TPL, W } from '../utils/helpers';

export function createInitialState(now: Date): ConsoleState {
  const hAgo = (n: number) => new Date(now.getTime() - n * H);
  const dIn = (n: number) => new Date(now.getTime() + n * DAY);

  const LOCS = [
    'Raipur',
    'Bhilai',
    'Durg',
    'Bilaspur',
    'Jagdalpur',
    'Bastar',
    'Korba',
    'Raigarh',
    'Surguja',
    'Another district in Chhattisgarh',
    'Outside Chhattisgarh',
  ];

  const NAMES = [
    'Kabir Sahu',
    'Meera Tandon',
    'Rohan Dewangan',
    'Ishita Patel',
    'Aditya Sinha',
    'Sana Qureshi',
    'Vikram Netam',
    'Pooja Chandrakar',
    'Nikhil Agrawal',
    'Tanvi Mishra',
    'Arjun Thakur',
    'Riya Banjare',
    'Dev Kashyap',
    'Aarohi Verma',
    'Neel Markam',
    'Zoya Khan',
  ];

  const AST: AppStatus[] = [
    'SUBMITTED',
    'SUBMITTED',
    'SUBMITTED',
    'SUBMITTED',
    'SUBMITTED',
    'UNDER_REVIEW',
    'UNDER_REVIEW',
    'UNDER_REVIEW',
    'INFO_REQUESTED',
    'INFO_REQUESTED',
    'APPROVED',
    'APPROVED',
    'REJECTED',
    'APPROVED',
    'APPROVED',
    'APPROVED',
  ];

  const HRS = [3, 9, 20, 31, 55, 14, 26, 70, 40, 96, 120, 150, 160, 340, 500, 620];

  const INTRO = [
    'Short Reels on home cooking and tiffin ideas.',
    'Wedding and portrait photography across Bilaspur.',
    'Travel vlogs from Bastar waterfalls and villages.',
    'Indie folk covers in Chhattisgarhi and Hindi.',
    'Tech explainers for first-time smartphone users.',
    'Street fashion lookbooks on a student budget.',
    'Fitness routines for busy parents.',
    'Short films and behind-the-scenes edits.',
    'Watercolour illustrations of local festivals.',
    'Stand-up clips and sketch comedy in Hinglish.',
    'Study tips and career videos for students.',
    'Food walks around Durg and Bhilai.',
    'Tribal art and craft documentation.',
    'Home-style recipes and food photography.',
    'Waterfalls, villages and food of Bastar.',
    'Budget street fashion.',
  ];

  const staff: StaffMember[] = [
    {
      id: 1,
      name: 'Neha',
      email: 'neha@grovyn.example',
      roles: ['SUPER_ADMIN'],
      mfa: true,
      last: hAgo(0.2),
      status: 'ACTIVE',
      sessions: [
        { dev: 'Chrome on macOS · Raipur', at: hAgo(0.2), cur: true },
        { dev: 'Safari on iPhone · Raipur', at: hAgo(20) },
      ],
    },
    {
      id: 2,
      name: 'Sakshi',
      email: 'sakshi@grovyn.example',
      roles: ['REVIEWER'],
      mfa: true,
      last: hAgo(3),
      status: 'ACTIVE',
      sessions: [{ dev: 'Chrome on Windows · Bhilai', at: hAgo(3) }],
    },
    {
      id: 3,
      name: 'Arpit',
      email: 'arpit@grovyn.example',
      roles: ['LEAD_MANAGER'],
      mfa: true,
      last: hAgo(20),
      status: 'ACTIVE',
      sessions: [],
    },
    {
      id: 4,
      name: 'Imran',
      email: 'imran@grovyn.example',
      roles: ['SUPPORT'],
      mfa: false,
      last: null,
      status: 'ACTIVE',
      sessions: [],
    },
  ];

  const apps: ApplicationRecord[] = NAMES.map((n, i) => {
    const s = AST[i];
    const f = n.split(' ')[0].toLowerCase();
    const hist = [{ t: 'Submitted', at: hAgo(HRS[i]), by: 'Applicant' }];
    if (s === 'APPROVED' || s === 'REJECTED') {
      hist.push({
        t: W(s) + (s === 'REJECTED' ? ' · reason: insufficient portfolio' : ''),
        at: hAgo(HRS[i] - 30),
        by: 'Neha',
      });
    }
    return {
      id: i + 1,
      ref:
        'GRV-A-' +
        (4100 + i * 137).toString(36).toUpperCase() +
        '-' +
        (9300 + i * 71).toString(36).toUpperCase(),
      name: n,
      email: `${f}@example.com`,
      cat: CATS[(i * 3) % 13],
      loc: LOCS[i % LOCS.length],
      ig: `${f}.creates`,
      link: i % 3 === 0 ? `youtube.com/@${f}creates` : '',
      intro: INTRO[i],
      status: s,
      at: hAgo(HRS[i]),
      verified: i !== 2 && i !== 6,
      assignee: s === 'UNDER_REVIEW' || s === 'INFO_REQUESTED' ? 'Sakshi' : '',
      decided: s === 'APPROVED' || s === 'REJECTED' ? hAgo(HRS[i] - 30) : null,
      dup: i === 4,
      rub: {},
      notes: [],
      hist,
    };
  });

  apps[8].info = {
    q: 'Please share 3 recent pieces of your photography work.',
    a: 'Added links to a portfolio site and two Reels.',
    at: hAgo(6),
  };
  apps[9].info = {
    q: 'Could you confirm the YouTube channel is yours?',
    a: '',
    at: hAgo(50),
  };

  const PUB: [string, string, string, string, CreatorProfileStatus, number | null][] = [
    ['Aarohi Verma', 'aarohi-cooks', 'Food and Culinary', 'Raipur', 'PUBLISHED', 13],
    ['Meera Tandon', 'meera-frames', 'Photography', 'Bilaspur', 'PUBLISHED', 1],
    ['Arjun Thakur', 'arjun-teaches', 'Education', 'Raipur', 'PUBLISHED', 10],
    ['Neel Markam', 'neel-in-bastar', 'Travel and Tourism', 'Jagdalpur', 'IN_REVIEW', 14],
    ['Zoya Khan', 'zoya-styles', 'Fashion and Style', 'Bhilai', 'PUBLISHED', 15],
    ['Om Patel', 'om-films', 'Film and Production', 'Durg', 'PUBLISHED', null],
    ['Kriti Sen', 'kriti-sketches', 'Art and Illustration', 'Raigarh', 'PUBLISHED', null],
    ['Harsh Yadav', 'harsh-lifts', 'Fitness and Wellness', 'Korba', 'DRAFT', null],
    ['Lata Dhruw', 'lata-sings', 'Music', 'Bilaspur', 'CHANGES_REQUESTED', null],
    ['Rahul Sahu', 'rahul-eats-cg', 'Food and Culinary', 'Bhilai', 'PUBLISHED', null],
    ['Sana Iqbal', 'sana-travels', 'Travel and Tourism', 'Raipur', 'PUBLISHED', null],
    ['Dev Rathore', 'dev-codes', 'Technology', 'Raipur', 'PUBLISHED', null],
  ];

  const COMPLETE = [100, 92, 85, 70, 100, 88, 76, 40, 64, 90, 82, 95];
  const HEADLINES = [
    'Home-style recipes and street food',
    'Portraits and weddings',
    'Career videos for students',
    'Waterfalls, villages and food of Bastar',
    'Budget street fashion',
    'Short films, ads and music videos',
    'Festival watercolours',
    'Strength training for beginners',
    'Folk songs, new arrangements',
    'Food walks in Durg and Bhilai',
    'Weekend trips around Raipur',
    'Coding basics in Hindi',
  ];

  const creators: CreatorRecord[] = PUB.map((p, i) => ({
    id: i + 1,
    cid: `CR-${String(1001 + i)}`,
    name: p[0],
    slug: p[1],
    cat: p[2],
    city: p[3],
    status: p[4],
    appId: p[5],
    featured: i < 3,
    user: i === 9 ? 'SUSPENDED' : 'ACTIVE',
    emailAt: hAgo(900 - i * 30),
    reviewed: p[4] === 'PUBLISHED' ? { by: 'Sakshi', at: hAgo(700 - i * 30) } : null,
    publishedAt: p[4] === 'PUBLISHED' ? hAgo(690 - i * 30) : null,
    complete: COMPLETE[i],
    socials: [
      {
        p: 'Instagram',
        h: `@${p[1].replace(/-/g, '.')}`,
        ver: i % 4 === 0 ? { m: 'Code placed in bio', by: 'Sakshi', at: hAgo(600) } : null,
      },
      { p: 'YouTube', h: p[0], ver: null },
    ],
    edits:
      i === 5
        ? [
            {
              f: 'Headline',
              from: 'Short films',
              to: 'Short films, ads and music videos',
              at: hAgo(10),
            },
            { f: 'Rates visibility', from: 'Private', to: 'Public', at: hAgo(10) },
          ]
        : [],
    headline: HEADLINES[i],
    joined: hAgo(720 - i * 30),
    notes: [],
    hist: [{ t: 'Profile created', at: hAgo(720 - i * 30), by: 'System' }],
  }));

  const BIZ: [string, string, string, string, string, string, string, string][] = [
    ['Spicebox Kitchens', 'spicebox.example', 'Restaurant', 'Food and Culinary', 'Raipur', '₹25k to ₹1L', 'Next 2 weeks', 'Website form'],
    ['Riverbend Homestays', 'riverbend.example', 'Hospitality', 'Travel and Tourism', 'Jagdalpur', 'Under ₹25k', 'January', 'Website form'],
    ['Kosa Weaves Studio', 'kosaweaves.example', 'Fashion retail', 'Fashion and Style', 'Raigarh', '₹25k to ₹1L', 'Before festive season', 'Referral'],
    ['Brew & Bastar Café', 'brewbastar.example', 'Café', 'Food and Culinary', 'Raipur', 'Under ₹25k', 'This month', 'Website form'],
    ['Northpeak Fitness', 'northpeak.example', 'Fitness', 'Fitness and Wellness', 'Bhilai', 'Not sure', 'Flexible', 'Email'],
    ['Pixelpaddy Agency', 'pixelpaddy.example', 'Agency', 'Photography', 'Anywhere in Chhattisgarh', '₹1L to ₹5L', 'Ongoing', 'Website form'],
    ['Sargam Events', 'sargam.example', 'Events', 'Music', 'Bilaspur', 'Under ₹25k', 'Last weekend', 'Website form'],
    ['Greenleaf Organics', 'greenleaf.example', 'Packaged food', 'Food and Culinary', 'Anywhere in India', '₹25k to ₹1L', 'Before Makar Sankranti', 'Website form'],
    ['Urban Cart Raipur', 'urbancart.example', 'Quick commerce', 'Lifestyle', 'Raipur', '₹1L to ₹5L', 'Launch in 3 weeks', 'Referral'],
    ['Spicebox Kitchens', 'spicebox.example', 'Restaurant', 'Food and Culinary', 'Bhilai', 'Under ₹25k', 'January', 'Website form'],
  ];

  const LST: LeadStatus[] = [
    'NEW',
    'NEW',
    'NEW',
    'REVIEWING',
    'CONTACTED',
    'QUALIFIED',
    'IN_DISCUSSION',
    'CONVERTED',
    'NOT_QUALIFIED',
    'NEW',
  ];
  const LH = [2, 18, 30, 52, 80, 120, 160, 300, 260, 5];
  const MSG = [
    'Winter menu launch, need 2 to 3 food creators in Raipur.',
    'Weekend food and travel trail near Chitrakote.',
    'Festive saree collection shoot with 2 creators.',
    'New menu photos and a launch Reel.',
    'Gym opening campaign with fitness creators.',
    'Sourcing photographers for client shoots across Chhattisgarh.',
    'Folk music evening coverage.',
    'Millet recipe series.',
    'Quick-commerce launch, needs 10 lifestyle creators.',
    'Second outlet opening in Bhilai.',
  ];
  const CONTACTS = ['Marketing team', 'Owner', 'Founder', 'Brand manager', 'Partner'];

  const leads: LeadRecord[] = BIZ.map((b, i) => ({
    id: i + 1,
    ref:
      'GRV-B-' +
      (2100 + i * 53).toString(36).toUpperCase() +
      '-' +
      (7700 + i * 31).toString(36).toUpperCase(),
    biz: b[0],
    domain: b[1],
    industry: b[2],
    cat: b[3],
    loc: b[4],
    budget: b[5],
    cur: 'INR',
    timeline: b[6],
    source: b[7],
    contact: CONTACTS[i % 5],
    email: `hello@${b[1]}`,
    phone: i % 2 ? '' : `+91 9XXXX XXX${10 + i}`,
    website: `https://${b[1]}`,
    status: LST[i],
    owner: i < 2 || i === 9 ? '' : ['Arpit', 'Neha', 'Arpit'][i % 3],
    follow: i > 2 && i < 8 ? dIn([-2, 0, 1, 3, -1][i % 5]) : null,
    at: hAgo(LH[i]),
    msg: MSG[i],
    notes: [],
    routed:
      i === 7
        ? [
            { c: 'Aarohi Verma', at: hAgo(200) },
            { c: 'Rahul Sahu', at: hAgo(200) },
          ]
        : [],
    hist: [{ t: `Enquiry received via ${b[7]}`, at: hAgo(LH[i]), by: 'System' }],
  }));

  const cases = [
    {
      id: 1,
      ref: 'TS-0004',
      type: 'Impersonation',
      sev: 'HIGH' as const,
      subject: `Applicant GRV-A ${apps[4].name}`,
      reporter: 'Internal review',
      owner: 'Neha',
      status: 'INVESTIGATING' as const,
      at: hAgo(30),
      ev: ['https://instagram.com/example-original', 'Screenshot of matching bio'],
      notes: [],
      decision: null,
    },
    {
      id: 2,
      ref: 'TS-0005',
      type: 'Stolen content',
      sev: 'MEDIUM' as const,
      subject: 'Creator om-films',
      reporter: 'Another creator',
      owner: '',
      status: 'OPEN' as const,
      at: hAgo(8),
      ev: ['https://youtube.com/example-video'],
      notes: [],
      decision: null,
    },
    {
      id: 3,
      ref: 'TS-0006',
      type: 'Suspicious enquiry',
      sev: 'HIGH' as const,
      subject: 'Brand enquiry GRV-B (unknown sender)',
      reporter: 'Creator aarohi-cooks',
      owner: 'Arpit',
      status: 'OPEN' as const,
      at: hAgo(3),
      ev: ['Asked for a registration fee upfront'],
      notes: [],
      decision: null,
    },
    {
      id: 4,
      ref: 'TS-0002',
      type: 'Fake portfolio claim',
      sev: 'LOW' as const,
      subject: 'Creator kriti-sketches',
      reporter: 'Brand',
      owner: 'Sakshi',
      status: 'DISMISSED' as const,
      at: hAgo(400),
      ev: [],
      notes: [],
      decision: {
        a: 'No action',
        r: 'Creator showed original files.',
        by: 'Sakshi',
        at: hAgo(380),
      },
    },
  ];

  const privacy = [
    {
      id: 1,
      ref: 'PR-0003',
      type: 'EXPORT' as const,
      email: 'ishita@example.com',
      at: hAgo(30),
      status: 'OPEN' as const,
      idCheck: 'Pending',
      owner: '',
      hold: '',
      res: '',
    },
    {
      id: 2,
      ref: 'PR-0002',
      type: 'DELETE' as const,
      email: 'dev@example.com',
      at: hAgo(130),
      status: 'IN_PROGRESS' as const,
      idCheck: 'Confirmed by email link',
      owner: 'Neha',
      hold: 'Invoice records kept for the legally required period',
      res: '',
    },
    {
      id: 3,
      ref: 'PR-0001',
      type: 'CORRECT' as const,
      email: 'tanvi@example.com',
      at: hAgo(400),
      status: 'COMPLETED' as const,
      idCheck: 'Confirmed by email link',
      owner: 'Neha',
      hold: '',
      res: 'Updated city from Durg to Bhilai.',
    },
  ];

  const mail: MailRecord[] = [];
  for (let k = 0; k < 16; k++) {
    const t = TPL[k % TPL.length][0];
    const status: MailStatus =
      k === 3
        ? 'FAILED'
        : k === 9
          ? 'BOUNCED'
          : k === 12
            ? 'COMPLAINED'
            : k === 14
              ? 'SKIPPED'
              : 'SENT';
    mail.push({
      id: k + 1,
      tpl: t,
      v: TPL[k % TPL.length][1],
      to:
        k % 5 === 4
          ? 'team@grovyn.example'
          : `${NAMES[k % NAMES.length].split(' ')[0].toLowerCase()}@example.com`,
      status,
      at: hAgo(k * 2.7 + 0.5),
      att: k === 3 ? 5 : 1,
      err:
        k === 3
          ? 'Provider timeout after 5 attempts'
          : k === 9
            ? 'Mailbox does not exist'
            : k === 12
              ? 'Marked as spam by recipient'
              : '',
      rec: k % 5 === 4 ? '' : 'Application',
    });
  }

  const AA: [string, string, string][] = [
    ['auth.login', 'Neha', 'Auth'],
    ['application.approve', 'Neha', 'Decisions'],
    ['application.request_info', 'Sakshi', 'Decisions'],
    ['enquiry.update', 'Arpit', 'Enquiries'],
    ['profile.publish', 'Sakshi', 'Decisions'],
    ['auth.login_failed', 'unknown', 'Auth'],
    ['application.reject', 'Neha', 'Decisions'],
    ['settings.update', 'Neha', 'Settings'],
    ['privacy.request_update', 'Neha', 'Privacy'],
    ['creator.export', 'Neha', 'Exports'],
    ['auth.mfa_enrolled', 'Arpit', 'Auth'],
    ['role.change', 'Neha', 'Team'],
    ['email.retry', 'Neha', 'Settings'],
    ['enquiry.route', 'Arpit', 'Enquiries'],
  ];

  const audit: AuditRecord[] = [];
  for (let z = 0; z < 24; z++) {
    const a = AA[z % AA.length];
    audit.push({
      at: hAgo(z * 2.1 + 0.2),
      actor: a[1],
      action: a[0],
      cat: a[2],
      subject:
        a[2] === 'Enquiries'
          ? leads[z % 10].ref
          : a[2] === 'Decisions'
            ? apps[z % 16].ref
            : a[2] === 'Auth'
              ? 'staff session'
              : a[2] === 'Privacy'
                ? 'PR-0002'
                : a[2] === 'Team'
                  ? 'Imran'
                  : a[0] === 'creator.export'
                    ? 'creators (filtered, 12 rows)'
                    : 'platform_settings',
      ip: `ip·${(7800 + z * 13).toString(16)}`,
    });
  }

  const logins = [
    { who: 'Neha', at: hAgo(0.2), ok: true, dev: 'Chrome on macOS' },
    { who: 'Sakshi', at: hAgo(3), ok: true, dev: 'Chrome on Windows' },
    { who: 'unknown (neha@…)', at: hAgo(9), ok: false, dev: 'Wrong code, 1 attempt' },
    { who: 'Arpit', at: hAgo(20), ok: true, dev: 'Safari on iPad' },
  ];

  const cats = CATS.map((c) => ({
    label: c,
    active: true,
    subs:
      c === 'Food and Culinary'
        ? ['Recipes', 'Street food', 'Restaurant reviews']
        : c === 'Photography'
          ? ['Weddings', 'Portraits', 'Product']
          : [],
  }));

  const locs = [
    'Raipur',
    'Durg',
    'Bilaspur',
    'Bastar',
    'Korba',
    'Raigarh',
    'Surguja',
    'Rajnandgaon',
    'Dhamtari',
    'Mahasamund',
    'Janjgir-Champa',
    'Kanker',
  ].map((l, i) => ({ name: l, active: i < 7 }));

  return {
    apps,
    creators,
    leads,
    cases,
    privacy,
    mail,
    audit,
    logins,
    staff,
    rubric: [
      "Work samples open and look like the applicant's own",
      'Category and location make sense',
      'Content fits the community guidelines',
      'No signs of impersonation or a duplicate account',
    ],
    reasons: {
      INSUFFICIENT_PORTFOLIO:
        'We would love to see more of your recent work. Please reapply with links to at least 3 recent pieces.',
      UNVERIFIABLE_IDENTITY:
        'We could not confirm that the links you shared belong to you. You can reapply with links we can check.',
      INAPPROPRIATE_CONTENT: 'Your content does not fit our community guidelines.',
      DUPLICATE: 'You already have another application or profile with us.',
      OUT_OF_SCOPE: 'Your work does not fit the creator categories we support right now.',
      UNDER_AGE: 'Grovyn is currently open to creators aged 18 and over.',
      OTHER: '',
    },
    infoT: [
      'Please share 3 recent pieces of your work: links to posts, videos or a portfolio.',
      'Could you confirm the account is yours? Add the code we sent to your Instagram bio for a day.',
      'Which city or district are you based in? The location on your application is unclear.',
    ],
    cats,
    locs,
    guidelines:
      'Grovyn welcomes creators of every size. Profiles must show your own work, use accurate information and respect others. No hate, harassment, sexual content involving minors, or misleading claims about verification or results.',
    set: {
      applications: true,
      onboarding: true,
      waitingRoom: true,
      maxSessions: 50,
      perMinute: 20,
      perHour: 400,
      batch: 10,
      cooldown: 30,
      ageCheck: false,
      profileReview: true,
    },
  };
}
