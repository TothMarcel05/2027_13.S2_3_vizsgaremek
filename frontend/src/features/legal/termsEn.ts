import type { TermsSection } from './terms'

/** English translation of the Terms of Service. The Hungarian text in `terms.ts` prevails (section 3). */
export const TERMS_TITLE_EN = 'Terms of Service'

export const TERMS_SECTIONS_EN: TermsSection[] = [
  {
    title: '1. Service provider details',
    paragraphs: ['The operator of the Okligon platform (hereinafter: the Provider):'],
    items: [
      'Name: Okligon Platform (Demo Operator)',
      'Registered address: 1051 Budapest, Példa utca 1., Hungary',
      'Company registration / registry number: 01-00-000000',
      'Tax number: 00000000-0-00',
      'Electronic contact: support@okligon.app',
      'Hosting provider: Okligon Cloud Hosting Kft., 1117 Budapest, Tárhely köz 2., Hungary',
    ],
  },
  {
    title: '2. Definitions',
    paragraphs: ['For the purposes of these Terms:'],
    items: [
      'Platform: the Okligon web-based team collaboration and project management application.',
      'User: a natural person who registers an account on the Platform.',
      'Workspace: a separate collaboration space created by Users.',
      'Project: an organisational unit of tasks, members and files within a Workspace.',
      'Content: every file, folder, task, comment, message and calendar entry uploaded or created by the User.',
      'Owner: the User who uploaded or created a file or folder.',
    ],
  },
  {
    title: '3. Scope and acceptance of the Terms',
    paragraphs: [
      'These Terms govern the legal relationship between the Provider and the User arising from use of the Platform. The contract is concluded upon registration, for an indefinite period.',
      'Registration requires the User to expressly accept the Terms on the registration form. The Platform records the time of acceptance and the version accepted. No account can be created without acceptance.',
      'The Terms are available in Hungarian and English. In the event of any discrepancy between the two versions, the Hungarian version prevails. The Provider does not file the contract as a separate document; the currently effective text is available on the Platform.',
    ],
  },
  {
    title: '4. Content of the service',
    paragraphs: ['The Platform provides, among other things, the following features:'],
    items: [
      'management of workspaces, projects, tasks and comments;',
      'role-based access control;',
      'uploading, previewing, sharing, moving and downloading files and folders (up to approx. 29 MB per file);',
      'chat rooms and direct messages;',
      'calendar and deadline reminders;',
      'real-time in-app notifications and the emails needed for the account to work.',
    ],
  },
  {
    title: '5. Registration and account security',
    paragraphs: [
      'The User must provide accurate and up-to-date information, keep their password secret, and report any unauthorised access without delay. The User is responsible for actions performed through their account, unless access occurred for a reason not attributable to them.',
      'The Platform also allows two-factor authentication to be enabled and signed-in sessions to be revoked.',
      'Persons under 16 may use the Platform only with the consent of their legal representative.',
    ],
  },
  {
    title: '6. Obligations of the User',
    paragraphs: ['It is prohibited to use the Platform in any unlawful manner, in particular:'],
    items: [
      'uploading or sharing unlawful content or content infringing the copyright, personality or other rights of another person;',
      'uploading malicious code, circumventing the security of the Platform or disrupting its operation;',
      'harassing or deceiving other Users, or flooding them with unsolicited messages or notifications;',
      'automated access that places a disproportionate load on the service;',
      'acting without authorisation on behalf of another person.',
    ],
  },
  {
    title: '7. Content, permissions and intellectual property',
    paragraphs: [
      'Rights in the Content belong to the User or the original rightsholder. The User grants the Provider a non-exclusive licence, limited to what is necessary to provide the service (storage, backup, display, transmission).',
      'The Owner has full control over their own files and folders (viewing, editing, renaming, moving, sharing, permission management, deletion and restoration) for as long as they are a member of the relevant Workspace or Project.',
      'Workspace and Project administrators may, in line with their roles, access shared Content and manage members and permissions.',
      'The Platform software, branding and name are the intellectual property of the Provider or the relevant rightsholders and may not be used without the Provider\'s permission.',
    ],
  },
  {
    title: '8. Deletion, trash and retention',
    paragraphs: [
      'Deleted items go to the trash, from where they can be restored for 30 days; after that they may be permanently deleted. Permanently deleted data cannot be recovered.',
      'The User must keep their own backup copies of important Content.',
    ],
  },
  {
    title: '9. Notifications',
    paragraphs: [
      'The Platform sends notifications about events affecting the account or access (invitations, role changes, task assignments, file or folder sharing), new chat messages, upcoming deadlines, and broadcast messages sent by authorised Project members. Chat room notifications can be muted per room.',
    ],
  },
  {
    title: '10. Data protection',
    paragraphs: [
      'The Provider processes personal data in accordance with Regulation (EU) 2016/679 of the European Parliament and of the Council (GDPR) and Hungarian Act CXII of 2011 (Infotv.). To operate the account, the Platform processes, among other things, the username, email address, an irreversible hash of the password, session and log data, and the Content provided by the User.',
      'The detailed rules of data processing (legal bases, retention periods, processors) are set out in the separate Privacy Policy, which is available on the Platform and on request at support@okligon.app.',
      'The User may request access to, rectification or erasure of their data or restriction of its processing, may object to the processing, and may lodge a complaint with the Hungarian National Authority for Data Protection and Freedom of Information (NAIH).',
    ],
  },
  {
    title: '11. Availability and liability',
    paragraphs: [
      'The Provider strives for continuous and secure operation but does not guarantee uninterrupted or error-free service. The service may be temporarily suspended due to maintenance, troubleshooting or force majeure.',
      'To the extent permitted by law, the Provider excludes liability for indirect damages and loss of profit. This limitation does not apply to liability for intentional breach or for breach causing harm to life, bodily integrity or health, and does not affect the mandatory rights of consumers.',
      'Deadline reminders and other notifications are convenience features; their absence does not relieve the User of the obligation to meet deadlines.',
    ],
  },
  {
    title: '12. Termination and account suspension',
    paragraphs: [
      'The User may delete their account at any time in the account settings or by sending a request to the Provider.',
      'Upon account deletion, the User\'s personal data and remaining Content are permanently erased, subject to statutory retention obligations.',
      'In the event of a serious or repeated breach of the Terms, or a security risk, the Provider may suspend the account or terminate the contract with immediate effect, notifying the User.',
    ],
  },
  {
    title: '13. Amendment of the Terms',
    paragraphs: [
      'The Provider may amend the Terms. Users will be informed on the Platform at least 15 days before the amendment takes effect. If the User does not accept the amendment, they may terminate the contract free of charge.',
    ],
  },
  {
    title: '14. Complaints, disputes and governing law',
    paragraphs: [
      'Complaints may be submitted using the contact details given in section 1; the Provider will respond substantively within 30 days.',
      'Consumers may turn to the conciliation body competent for their place of residence or initiate consumer protection authority proceedings.',
      'These Terms are governed by Hungarian law, in particular Act V of 2013 on the Civil Code and Act CVIII of 2001 on electronic commerce services.',
    ],
  },
]
