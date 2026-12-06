/**
 * Tool/technology dictionary used by the OFFLINE extractor. A tool is only
 * reported when its name literally appears in the student's note — nothing is
 * guessed. Canonical display names are on the right.
 */
const ENTRIES: Array<[RegExp, string, string]> = [
  // [pattern, display name, category]
  [/\breact(\.js|js)?\b/i, 'React', 'Framework / Library'],
  [/\bnext\.?js\b/i, 'Next.js', 'Framework / Library'],
  [/\bvue(\.js)?\b/i, 'Vue.js', 'Framework / Library'],
  [/\bangular\b/i, 'Angular', 'Framework / Library'],
  [/\bsvelte\b/i, 'Svelte', 'Framework / Library'],
  [/\btailwind( css)?\b/i, 'Tailwind CSS', 'Framework / Library'],
  [/\bbootstrap\b/i, 'Bootstrap', 'Framework / Library'],
  [/\bjquery\b/i, 'jQuery', 'Framework / Library'],
  [/\blaravel\b/i, 'Laravel', 'Framework / Library'],
  [/\bdjango\b/i, 'Django', 'Framework / Library'],
  [/\bflask\b/i, 'Flask', 'Framework / Library'],
  [/\bexpress(\.js)?\b/i, 'Express', 'Framework / Library'],
  [/\bspring( boot)?\b/i, 'Spring Boot', 'Framework / Library'],
  [/\.net\b|\basp\.net\b/i, '.NET', 'Framework / Library'],
  [/\bflutter\b/i, 'Flutter', 'Framework / Library'],
  [/\breact native\b/i, 'React Native', 'Framework / Library'],
  [/\bjavascript\b/i, 'JavaScript', 'Programming Language'],
  [/\btypescript\b/i, 'TypeScript', 'Programming Language'],
  [/\bpython\b/i, 'Python', 'Programming Language'],
  [/\bjava\b(?!script)/i, 'Java', 'Programming Language'],
  [/\bc#|\bcsharp\b/i, 'C#', 'Programming Language'],
  [/\bc\+\+/i, 'C++', 'Programming Language'],
  [/\bphp\b/i, 'PHP', 'Programming Language'],
  [/\bkotlin\b/i, 'Kotlin', 'Programming Language'],
  [/\bswift\b/i, 'Swift', 'Programming Language'],
  [/\bdart\b/i, 'Dart', 'Programming Language'],
  [/\bgo(lang)?\b(?= (code|language|service|api))/i, 'Go', 'Programming Language'],
  [/\bhtml5?\b/i, 'HTML', 'Markup / Styling'],
  [/\bcss3?\b(?! issues?)/i, 'CSS', 'Markup / Styling'],
  [/\bsass|scss\b/i, 'Sass', 'Markup / Styling'],
  [/\bsql\b(?! queries)/i, 'SQL', 'Database'],
  [/\bmysql\b/i, 'MySQL', 'Database'],
  [/\bpostgres(ql)?\b/i, 'PostgreSQL', 'Database'],
  [/\bsqlite\b/i, 'SQLite', 'Database'],
  [/\bmongo(db)?\b/i, 'MongoDB', 'Database'],
  [/\bfirebase\b/i, 'Firebase', 'Platform / Service'],
  [/\bsupabase\b/i, 'Supabase', 'Platform / Service'],
  [/\bphpmyadmin\b/i, 'phpMyAdmin', 'Database Tool'],
  [/\bxampp\b/i, 'XAMPP', 'Development Tool'],
  [/\bvs ?code\b|\bvisual studio code\b/i, 'Visual Studio Code', 'Development Tool'],
  [/\bvisual studio\b(?! code)/i, 'Visual Studio', 'Development Tool'],
  [/\bintellij\b/i, 'IntelliJ IDEA', 'Development Tool'],
  [/\bandroid studio\b/i, 'Android Studio', 'Development Tool'],
  [/\bgit\b(?!hub|lab)/i, 'Git', 'Version Control'],
  [/\bgithub\b/i, 'GitHub', 'Version Control'],
  [/\bgitlab\b/i, 'GitLab', 'Version Control'],
  [/\bbitbucket\b/i, 'Bitbucket', 'Version Control'],
  [/\bpostman\b/i, 'Postman', 'Testing Tool'],
  [/\bjest\b/i, 'Jest', 'Testing Tool'],
  [/\bselenium\b/i, 'Selenium', 'Testing Tool'],
  [/\bcypress\b/i, 'Cypress', 'Testing Tool'],
  [/\bplaywright\b/i, 'Playwright', 'Testing Tool'],
  [/\bdocker\b/i, 'Docker', 'DevOps'],
  [/\bkubernetes\b/i, 'Kubernetes', 'DevOps'],
  [/\baws\b|\bamazon web services\b/i, 'AWS', 'Cloud Platform'],
  [/\bazure\b/i, 'Microsoft Azure', 'Cloud Platform'],
  [/\bgoogle cloud\b|\bgcp\b/i, 'Google Cloud', 'Cloud Platform'],
  [/\bvercel\b/i, 'Vercel', 'Cloud Platform'],
  [/\bnetlify\b/i, 'Netlify', 'Cloud Platform'],
  [/\bnode(\.js|js)?\b/i, 'Node.js', 'Runtime'],
  [/\bnpm\b/i, 'npm', 'Development Tool'],
  [/\bvite\b/i, 'Vite', 'Development Tool'],
  [/\bfigma\b/i, 'Figma', 'Design Tool'],
  [/\bcanva\b/i, 'Canva', 'Design Tool'],
  [/\bphotoshop\b/i, 'Adobe Photoshop', 'Design Tool'],
  [/\billustrator\b/i, 'Adobe Illustrator', 'Design Tool'],
  [/\bwordpress\b/i, 'WordPress', 'Platform / Service'],
  [/\bshopify\b/i, 'Shopify', 'Platform / Service'],
  [/\bjira\b/i, 'Jira', 'Project Management'],
  [/\btrello\b/i, 'Trello', 'Project Management'],
  [/\basana\b/i, 'Asana', 'Project Management'],
  [/\bclickup\b/i, 'ClickUp', 'Project Management'],
  [/\bnotion\b/i, 'Notion', 'Productivity'],
  [/\bslack\b/i, 'Slack', 'Communication'],
  [/\bmicrosoft teams\b|\bms teams\b/i, 'Microsoft Teams', 'Communication'],
  [/\bzoom\b/i, 'Zoom', 'Communication'],
  [/\bgoogle meet\b/i, 'Google Meet', 'Communication'],
  [/\bexcel\b/i, 'Microsoft Excel', 'Productivity'],
  [/\bms word\b|\bmicrosoft word\b/i, 'Microsoft Word', 'Productivity'],
  [/\bpowerpoint\b/i, 'Microsoft PowerPoint', 'Productivity'],
  [/\bgoogle sheets\b/i, 'Google Sheets', 'Productivity'],
  [/\bgoogle docs\b/i, 'Google Docs', 'Productivity'],
  [/\bgoogle drive\b/i, 'Google Drive', 'Productivity'],
  [/\blinux\b|\bubuntu\b/i, 'Linux', 'Operating System'],
  [/\bchrome devtools\b|\bdevtools\b/i, 'Chrome DevTools', 'Development Tool'],
  [/\brest(ful)? api\b/i, 'REST API', 'Concept / Protocol'],
  [/\bgraphql\b/i, 'GraphQL', 'Concept / Protocol'],
  [/\bchatgpt\b/i, 'ChatGPT', 'AI Tool'],
  [/\bclaude\b/i, 'Claude', 'AI Tool'],
  [/\bcopilot\b/i, 'GitHub Copilot', 'AI Tool'],
];

export function detectTools(text: string): string[] {
  const found: string[] = [];
  for (const [re, name] of ENTRIES) {
    if (re.test(text) && !found.includes(name)) found.push(name);
  }
  // Avoid "Java" when only "JavaScript" is present, "Git" when only "GitHub".
  return found;
}

export function toolCategory(name: string): string {
  const e = ENTRIES.find(([, n]) => n.toLowerCase() === name.toLowerCase());
  return e ? e[2] : '';
}

export function properNounSet(extra: string[] = []): Set<string> {
  const s = new Set<string>();
  for (const [, n] of ENTRIES) s.add(n.toLowerCase().split(/\s/)[0]);
  for (const e of extra) s.add(e.toLowerCase().split(/\s/)[0]);
  return s;
}

export const SOFT_SKILL_RE = /\b(communicat\w*|teamwork|collaborat\w*|time management|coordinat\w*|professional\w*|punctual\w*|documentation|feedback|meeting|presentation|responsib\w*|initiative|adapt\w*|patience|attention to detail|work ethic|independen\w*|asking questions|asked (my )?(supervisor|mentor|team))\b/i;
