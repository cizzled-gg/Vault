// The vault type catalogue: ~80 ready-made templates across 9 categories.
// A field is 'Label' (plain text) or 'Label|kind'. Kinds:
//   text email url phone date number multiline | secret pin secretml (hidden) | totp | select:A/B/C
// Users can also create their own types in Settings -> Types, and add free-form fields to any entry.

export const CATS = [
  { id: 'login',    name: 'Accounts & Logins', icon: '🔐', color: '#7c5cff' },
  { id: 'finance',  name: 'Finance',           icon: '💰', color: '#19c37d' },
  { id: 'identity', name: 'Identity & Docs',   icon: '🪪', color: '#ff7a59' },
  { id: 'devices',  name: 'Devices & Network', icon: '📡', color: '#18b6e8' },
  { id: 'dev',      name: 'Developer & Cloud', icon: '⌨️', color: '#f5b83d' },
  { id: 'health',   name: 'Health',            icon: '🩺', color: '#ff4d8d' },
  { id: 'home',     name: 'Home & Life',       icon: '🏡', color: '#9be15d' },
  { id: 'notes',    name: 'Notes & Memory',    icon: '📝', color: '#c77dff' },
  { id: 'security', name: 'Security & Locks',  icon: '🛡️', color: '#ff5252' },
];

export const FIELD_KINDS = ['text', 'secret', 'email', 'url', 'phone', 'date', 'number', 'multiline', 'secretml', 'pin', 'totp', 'select'];
export const HIDDEN_KINDS = new Set(['secret', 'secretml', 'pin']);
export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function parseField(spec) {
  const [label, kindRaw = 'text'] = spec.split('|');
  const [kind, opts] = kindRaw.split(':');
  const f = { k: slug(label), l: label, t: kind };
  if (opts) f.opts = opts.split('/');
  return f;
}
const T = (id, name, icon, cat, fields) => ({ id, name, icon, cat, fields: fields.map(parseField) });

export const TYPES = [
  // ---- Accounts & Logins ----
  T('login', 'Website Login', '🌐', 'login', ['Username', 'Email|email', 'Password|secret', 'Website|url', '2FA code|totp']),
  T('email', 'Email Account', '📧', 'login', ['Email address|email', 'Password|secret', 'IMAP / SMTP server', 'Recovery email|email', '2FA code|totp']),
  T('social', 'Social Media', '💬', 'login', ['Platform', 'Handle', 'Password|secret', 'Linked email|email', 'Linked phone|phone', '2FA code|totp']),
  T('app', 'App Account', '📱', 'login', ['App name', 'Username', 'Password|secret', 'Store link|url', '2FA code|totp']),
  T('gaming', 'Gaming Account', '🎮', 'login', ['Platform|select:Steam/Epic/PlayStation/Xbox/Nintendo/Mobile/Other', 'Username', 'Password|secret', 'Email|email', 'Friend code', '2FA code|totp']),
  T('streaming', 'Streaming Service', '📺', 'login', ['Service', 'Email|email', 'Password|secret', 'Plan', 'Price', 'Renewal date|date']),
  T('shop', 'Shopping Account', '🛒', 'login', ['Store', 'Username', 'Password|secret', 'Saved address|multiline', 'Website|url']),
  T('edu', 'School / University Portal', '🎓', 'login', ['Institution', 'Student ID', 'Username', 'Password|secret', 'Portal|url']),
  T('gov', 'Government Portal', '🏛️', 'login', ['Portal', 'Username', 'Password|secret', 'Registered phone|phone', 'Website|url', 'Security answer|secret']),
  T('work', 'Work / Corporate', '💼', 'login', ['Company', 'Employee ID', 'Username', 'Password|secret', 'SSO / VPN URL|url', '2FA code|totp']),
  T('otp', '2FA / Authenticator', '🔢', 'login', ['Issuer', 'Account', 'Secret or otpauth URI|totp', 'Backup codes|secretml']),
  T('recovery', 'Recovery Codes', '🆘', 'login', ['Service', 'Codes|secretml', 'Generated on|date']),
  T('secq', 'Security Questions', '❓', 'login', ['Service', 'Question 1', 'Answer 1|secret', 'Question 2', 'Answer 2|secret', 'Question 3', 'Answer 3|secret']),

  // ---- Finance ----
  T('bank', 'Bank Account', '🏦', 'finance', ['Bank', 'Account holder', 'Account number|secret', 'IFSC / SWIFT / Routing', 'Branch', 'Customer ID', 'Online banking user', 'Online password|secret', 'Transaction password|secret', 'Support phone|phone']),
  T('card', 'Payment Card', '💳', 'finance', ['Cardholder', 'Card number|secret', 'Expiry', 'CVV|pin', 'Card PIN|pin', 'Network|select:Visa/Mastercard/RuPay/Amex/JCB/Other', 'Issuer bank', 'Billing address|multiline']),
  T('upi', 'UPI / Digital Wallet', '📲', 'finance', ['Provider', 'Handle / UPI ID', 'Phone|phone', 'App PIN|pin', 'Password|secret']),
  T('exchange', 'Crypto Exchange', '📈', 'finance', ['Exchange', 'Email|email', 'Password|secret', '2FA code|totp', 'API key|secret', 'API secret|secret']),
  T('cryptowallet', 'Crypto Wallet', '₿', 'finance', ['Wallet app', 'Network / chain', 'Address', 'Seed phrase|secretml', 'Wallet password|secret', 'Derivation path']),
  T('seed', 'Seed Phrase / Private Key', '🗝️', 'finance', ['Purpose', 'Seed phrase|secretml', 'Passphrase (25th word)|secret', 'Private key|secretml']),
  T('broker', 'Brokerage / Demat', '📊', 'finance', ['Broker', 'Client ID', 'Password|secret', 'Trading PIN|pin', '2FA code|totp', 'Linked bank']),
  T('insurance', 'Insurance Policy', '🛡️', 'finance', ['Insurer', 'Policy number', 'Cover|select:Life/Health/Vehicle/Home/Travel/Other', 'Premium', 'Renewal date|date', 'Agent phone|phone', 'Portal user', 'Portal password|secret']),
  T('loan', 'Loan / EMI', '🧾', 'finance', ['Lender', 'Account number', 'Principal', 'EMI amount', 'Due day', 'End date|date', 'Portal user', 'Portal password|secret']),
  T('tax', 'Tax & Filing', '📑', 'finance', ['Tax ID (PAN / TIN)|secret', 'Portal user', 'Portal password|secret', 'Assessment year', 'Acknowledgement no.', 'Accountant contact']),
  T('giftcard', 'Gift Card / Voucher', '🎁', 'finance', ['Brand', 'Code|secret', 'PIN|pin', 'Balance', 'Expiry|date']),
  T('payroll', 'Salary / Payroll Portal', '💵', 'finance', ['Employer', 'Employee ID', 'Portal|url', 'Username', 'Password|secret', 'PF / pension number']),

  // ---- Identity & Docs ----
  T('id', 'National ID', '🪪', 'identity', ['Full name', 'ID number|secret', 'Issued by', 'Issue date|date', 'Expiry date|date']),
  T('passport', 'Passport', '🛂', 'identity', ['Full name', 'Passport number|secret', 'Country', 'Issue date|date', 'Expiry date|date', 'Place of issue', 'File number']),
  T('license', 'Driving License', '🚗', 'identity', ['Full name', 'License number|secret', 'Class', 'Issue date|date', 'Expiry date|date', 'Issuing authority']),
  T('visa', 'Visa / Residence Card', '🛬', 'identity', ['Country', 'Visa type', 'Card / visa number|secret', 'Valid from|date', 'Valid until|date', 'Sponsor', 'Status of residence']),
  T('birth', 'Birth / Marriage Certificate', '📜', 'identity', ['Document', 'Number|secret', 'Registered at', 'Date|date']),
  T('ssn', 'Social Security / Voter ID', '🗳️', 'identity', ['Type', 'Number|secret', 'Registered at']),
  T('cert', 'Education Certificate', '🎖️', 'identity', ['Degree', 'Institution', 'Roll number', 'Year', 'Verification URL|url']),
  T('membership', 'Membership Card', '🏷️', 'identity', ['Organisation', 'Member ID', 'Password|secret', 'Tier', 'Expiry|date']),

  // ---- Devices & Network ----
  T('wifi', 'Wi-Fi Network', '📶', 'devices', ['SSID', 'Password|secret', 'Security|select:WPA3/WPA2/WPA/WEP/Open', 'Router admin URL|url', 'Location']),
  T('router', 'Router / Modem', '🛜', 'devices', ['Model', 'Admin URL|url', 'Admin user', 'Admin password|secret', 'ISP account number', 'ISP support phone|phone', 'PPPoE user', 'PPPoE password|secret']),
  T('phone', 'Phone / Tablet', '📱', 'devices', ['Device name', 'Model', 'IMEI', 'Lock PIN|pin', 'Google / Apple ID|email', 'Account password|secret', 'Find-my-device URL|url', 'SIM PIN / PUK|pin']),
  T('pc', 'Computer / Laptop', '💻', 'devices', ['Device', 'OS|select:Windows/macOS/Linux/ChromeOS/Android/Other', 'Login user', 'Password|secret', 'Disk-encryption recovery key|secretml', 'BIOS password|secret', 'Serial number']),
  T('server', 'Server / SSH', '🖥️', 'devices', ['Host', 'Port|number', 'Username', 'Password|secret', 'Private key|secretml', 'Provider']),
  T('nas', 'NAS / Home Server', '🗄️', 'devices', ['Device', 'Address', 'Admin user', 'Admin password|secret', 'Share credentials|secretml']),
  T('vpn', 'VPN Account', '🔒', 'devices', ['Provider', 'Username', 'Password|secret', 'Config / key|secretml']),
  T('smarthome', 'Smart Home Device', '🏠', 'devices', ['Device', 'App', 'Account', 'Password|secret', 'Pairing code|secret']),
  T('software', 'Software License', '🔑', 'devices', ['Product', 'Licence key|secret', 'Registered email|email', 'Version', 'Purchase date|date', 'Seats|number']),

  // ---- Developer & Cloud ----
  T('api', 'API Key', '🔌', 'dev', ['Service', 'Key ID', 'Secret|secret', 'Endpoint|url', 'Scopes', 'Expires|date']),
  T('github', 'Git / GitHub Token', '🐙', 'dev', ['Username', 'Token|secret', 'Scopes', 'Expires|date', 'Repository|url', 'SSH key|secretml']),
  T('firebase', 'Firebase / Service Account', '🔥', 'dev', ['Project ID', 'Web API key', 'Database URL|url', 'Service account JSON|secretml', 'Admin email|email']),
  T('cloudflare', 'Cloudflare / Hosting', '☁️', 'dev', ['Account email|email', 'Password|secret', 'Global API key|secret', 'API token|secret', 'Account ID', 'Zone / domain']),
  T('cloud', 'AWS / GCP / Azure', '🌩️', 'dev', ['Provider|select:AWS/GCP/Azure/Oracle/Other', 'Account / project ID', 'Access key ID', 'Secret key|secret', 'Console URL|url', 'MFA|totp', 'Region']),
  T('domain', 'Domain & DNS', '🌍', 'dev', ['Domain', 'Registrar', 'Account email|email', 'Password|secret', 'Auth / EPP code|secret', 'Expiry|date', 'Nameservers|multiline']),
  T('database', 'Database', '🗃️', 'dev', ['Engine|select:PostgreSQL/MySQL/MongoDB/Redis/SQLite/Firebase/Other', 'Host', 'Port|number', 'Database', 'Username', 'Password|secret', 'Connection string|secret']),
  T('sshkey', 'SSH Key Pair', '🔐', 'dev', ['Name', 'Public key|multiline', 'Private key|secretml', 'Passphrase|secret', 'Used for']),
  T('pgp', 'PGP / GPG Key', '🧬', 'dev', ['Key ID', 'Fingerprint', 'Private key|secretml', 'Passphrase|secret', 'Revocation certificate|secretml', 'Expiry|date']),
  T('env', 'Environment (.env)', '🧪', 'dev', ['Project', 'Environment|select:dev/staging/production', 'Variables|secretml']),
  T('registry', 'Package Registry Token', '📦', 'dev', ['Registry|select:npm/PyPI/Docker Hub/crates.io/Maven/Other', 'Username', 'Token|secret', 'Scope', 'Expiry|date']),
  T('bot', 'Bot / Webhook Token', '🤖', 'dev', ['Service', 'Bot name', 'Token|secret', 'Webhook URL|secret', 'Channel']),
  T('tls', 'TLS Certificate', '📄', 'dev', ['Domain', 'Certificate|multiline', 'Private key|secretml', 'Expiry|date', 'CA']),

  // ---- Health ----
  T('medical', 'Medical Record', '🩺', 'health', ['Patient', 'Blood group', 'Conditions|multiline', 'Allergies|multiline', 'Doctor', 'Hospital', 'Record number']),
  T('rx', 'Prescription', '💊', 'health', ['Medicine', 'Dose', 'Schedule', 'Doctor', 'Start|date', 'End|date', 'Pharmacy']),
  T('vax', 'Vaccination Record', '💉', 'health', ['Vaccine', 'Date|date', 'Dose', 'Batch', 'Provider', 'Next due|date']),
  T('healthins', 'Health Insurance Card', '🏥', 'health', ['Insurer', 'Member ID|secret', 'Group', 'Policy number', 'Helpline|phone', 'Expiry|date']),
  T('emergency', 'Emergency Contact', '🚑', 'health', ['Name', 'Relation', 'Phone|phone', 'Alternate phone|phone', 'Address|multiline']),

  // ---- Home & Life ----
  T('lease', 'Home / Lease', '🏡', 'home', ['Property', 'Landlord', 'Rent', 'Deposit', 'Lease start|date', 'Lease end|date', 'Agreement number', 'Contact|phone']),
  T('utility', 'Utility Account', '💡', 'home', ['Provider', 'Consumer number', 'Portal user', 'Password|secret', 'Meter number', 'Support phone|phone']),
  T('vehicle', 'Vehicle', '🚙', 'home', ['Make / model', 'Registration number', 'Chassis / VIN', 'Insurance policy', 'Insurance expiry|date', 'Emission test expiry|date', 'Service due|date']),
  T('warranty', 'Purchase & Warranty', '🧾', 'home', ['Item', 'Store', 'Purchase date|date', 'Price', 'Warranty until|date', 'Serial number']),
  T('travel', 'Travel Booking', '✈️', 'home', ['Trip', 'Booking reference|secret', 'Airline / hotel', 'Dates', 'Seat', 'Contact|phone']),
  T('rewards', 'Rewards & Miles', '⭐', 'home', ['Programme', 'Member number', 'Password|secret', 'PIN|pin', 'Points']),
  T('pet', 'Pet', '🐾', 'home', ['Name', 'Species / breed', 'Microchip number', 'Vet', 'Vaccination due|date', 'Insurance']),
  T('subscription', 'Subscription Tracker', '🔁', 'home', ['Service', 'Cost', 'Cycle|select:Monthly/Yearly/Weekly/One-off', 'Next bill|date', 'Payment method', 'Cancel link|url']),

  // ---- Notes & Memory ----
  T('note', 'Secure Note', '📝', 'notes', ['Note|multiline']),
  T('diary', 'Private Journal', '📖', 'notes', ['Date|date', 'Mood|select:😄/🙂/😐/🙁/😢', 'Entry|secretml']),
  T('contact', 'Contact', '👤', 'notes', ['Name', 'Phone|phone', 'Email|email', 'Address|multiline', 'Birthday|date', 'Company']),
  T('checklist', 'Checklist', '✅', 'notes', ['Items|multiline']),
  T('will', 'Will & Legal Instructions', '⚖️', 'notes', ['Document', 'Location of original', 'Lawyer', 'Executor', 'Instructions|secretml']),
  T('idea', 'Idea / Draft', '💡', 'notes', ['Idea|multiline', 'Status|select:Spark/Drafting/Building/Done']),
  T('bookmark', 'Private Bookmark', '🔖', 'notes', ['URL|url', 'Description']),

  // ---- Security & Locks ----
  T('safe', 'Safe / Lock Combination', '🔒', 'security', ['Location', 'Combination|pin', 'Spare key location', 'Notes|multiline']),
  T('hwwallet', 'Hardware Wallet / Token', '🧊', 'security', ['Device', 'PIN|pin', 'Passphrase|secret', 'Seed backup location', 'Firmware / notes']),
  T('keyfile', 'Encryption Key', '🗝️', 'security', ['Purpose', 'Key|secretml', 'Algorithm', 'Created|date', 'Where used']),
  T('doorcode', 'Door / Alarm Codes', '🚪', 'security', ['Place', 'Door code|pin', 'Alarm code|pin', 'Notes|multiline']),
  T('file', 'Secret File', '📎', 'security', ['Description|multiline']),
];

export const TYPE_BY_ID = Object.fromEntries(TYPES.map((t) => [t.id, t]));

/** All types visible to a vault: built-ins + the user's own. */
export function allTypes(vault) {
  const custom = (vault && vault.customTypes) || [];
  return [...TYPES, ...custom.map((c) => ({ ...c, custom: true }))];
}
export function typeOf(vault, id) {
  return (vault && (vault.customTypes || []).find((t) => t.id === id)) || TYPE_BY_ID[id] || null;
}
export const catOf = (id) => CATS.find((c) => c.id === id) || { id, name: 'Custom', icon: '✨', color: '#8e8ea0' };

/** Template an entry is displayed with: the type's fields followed by user-added ones. */
export function fieldsFor(vault, entry) {
  const t = typeOf(vault, entry.type);
  const base = t ? t.fields : Object.keys(entry.fields || {}).map((k) => ({ k, l: k, t: 'text' }));
  const extra = (entry.extra || []).map((x) => ({ k: 'x:' + x.id, l: x.label, t: x.kind || 'text', extra: true, id: x.id }));
  return [...base, ...extra];
}
export function valueOf(entry, f) {
  if (f.extra) return ((entry.extra || []).find((x) => x.id === f.id) || {}).value || '';
  return (entry.fields || {})[f.k] || '';
}
