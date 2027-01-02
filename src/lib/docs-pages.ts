// The table of contents of /docs. The pages take their titles and sections from here, so a link can never lead to a
// heading that is not there. tests/docs.test.ts compares this list with the pages.

export interface DocsPage { slug: string; title: string; /** What stands in the list of all pages. */ line: string; for: 'start' | 'creator' | 'player'; sections: readonly { id: string; title: string }[] }

export const DOCS = [
  { slug: '', title: 'Start here', line: 'What Ploot is, and where to go next.', for: 'start', sections: [
    { id: 'idea', title: 'The idea' }, { id: 'quick', title: 'From nothing to a live game' }, { id: 'pages', title: 'All pages' }, { id: 'site', title: 'What else is on the site' },
  ] },
  { slug: 'launch', title: 'Launch a game', line: 'Every field of the launch, step by step, with pictures.', for: 'creator', sections: [
    { id: 'before', title: 'What you need' }, { id: 'coin', title: 'Step 1: your coin' }, { id: 'game', title: 'Step 2: your game' }, { id: 'rules', title: 'Step 3: your rules' }, { id: 'sign', title: 'Sign and go live' }, { id: 'first-hour', title: 'The first hour' },
  ] },
  { slug: 'describe', title: 'Describe your game', line: 'What to write so that the AI builds what you mean, with examples to copy.', for: 'creator', sections: [
    { id: 'parts', title: 'Four things to say' }, { id: 'better', title: 'From weak to strong' }, { id: 'examples', title: 'One example for every kind of game' }, { id: 'blocks', title: 'Building blocks' }, { id: 'questions', title: 'The AI asks back' }, { id: 'limits', title: 'What it cannot do' },
  ] },
  { slug: 'rules', title: 'Rules and rewards', line: 'Let players earn the coin: rules, contests, events and match prizes.', for: 'creator', sections: [
    { id: 'sentence', title: 'A rule is a sentence' }, { id: 'examples', title: 'Rules to copy' }, { id: 'coins', title: 'Rules that pay coins' }, { id: 'contests', title: 'Contests' }, { id: 'events', title: 'Events' }, { id: 'recipes', title: 'Three complete setups' },
  ] },
  { slug: 'holders', title: 'Holders, shop and treasury', line: 'Perks for people who hold, things to buy, and where the money of the game goes.', for: 'creator', sections: [
    { id: 'tiers', title: 'A ladder for holders' }, { id: 'groups', title: 'Other kinds of players' }, { id: 'shop', title: 'The shop' }, { id: 'treasury', title: 'Divide the treasury' }, { id: 'buybacks', title: 'Buybacks' },
  ] },
  { slug: 'studio', title: 'Direct the AI', line: 'Change your game after the launch, set limits, test versions and let the world grow.', for: 'creator', sections: [
    { id: 'say', title: 'Say what should change' }, { id: 'plan', title: 'The plan' }, { id: 'care', title: 'How careful, and for how much' }, { id: 'look', title: 'See a version before players do' }, { id: 'locks', title: 'Locks and tests' }, { id: 'repairs', title: 'Repairs' }, { id: 'grow', title: 'A world that grows by itself' },
  ] },
  { slug: 'together', title: 'Playing together', line: 'Teams, duels, last one standing, lobbies and chat.', for: 'creator', sections: [
    { id: 'which', title: 'What each game can do' }, { id: 'try', title: 'Try it with others first' }, { id: 'ask', title: 'Switch it on' }, { id: 'lobbies', title: 'Public and private lobbies' }, { id: 'prize', title: 'A prize for the winner' }, { id: 'chat', title: 'Chat' },
  ] },
  { slug: 'money', title: 'Fees and costs', line: 'What a trade pays, what a build costs, and what a launch costs.', for: 'creator', sections: [
    { id: 'fee', title: 'The fee on every trade' }, { id: 'example', title: 'What that means in dollars' }, { id: 'build', title: 'What each build step costs' }, { id: 'curve', title: 'From launch to the open market' },
  ] },
  { slug: 'earn', title: 'Earn by playing', line: 'For players: how to earn a coin, when it is paid, and why a run may not count.', for: 'player', sections: [
    { id: 'first', title: 'Your first run that counts' }, { id: 'ways', title: 'Three ways to earn' }, { id: 'paid', title: 'When you are paid' }, { id: 'not', title: 'Why a run may not count' }, { id: 'clip', title: 'A video of your best moment' }, { id: 'page', title: 'Your player page' }, { id: 'safe', title: 'Stay safe' },
  ] },
  { slug: 'help', title: 'Questions and fixes', line: 'Short answers when something is unclear or does not work.', for: 'player', sections: [
    { id: 'launching', title: 'Launching' }, { id: 'building', title: 'Building' }, { id: 'playing', title: 'Playing and earning' }, { id: 'words', title: 'Words we use' },
  ] },
] as const satisfies readonly DocsPage[]

export type DocsSlug = (typeof DOCS)[number]['slug']
export const docsPath = (slug: DocsSlug, section?: string) => `/docs${slug && `/${slug}`}${section ? `#${section}` : ''}`
export const docsPage = (slug: DocsSlug): DocsPage => DOCS.find((p) => p.slug === slug)!
export const DOCS_FOR: Record<DocsPage['for'], string> = { start: 'Start', creator: 'For creators', player: 'For players' }
