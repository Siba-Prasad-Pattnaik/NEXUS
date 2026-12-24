export interface ReviewTemplate {
  id: string;
  name: string;
  description: string;
  body: string;
}

export const REFLECTION_PROMPTS: string[] = [
  'What went well today?',
  'What drained my energy or slowed me down?',
  'What did I learn?',
  'What am I grateful for?',
  'What would I do differently?',
];

export const NEXT_DAY_PROMPTS: string[] = [
  'What is the one thing that must happen tomorrow?',
  'Which meeting or event needs preparation tonight?',
  'What can I delegate, defer or drop?',
];

export const REVIEW_TEMPLATES: ReviewTemplate[] = [
  {
    id: 'wins-lessons',
    name: 'Wins & lessons',
    description: 'Quick look at what worked and what to adjust.',
    body: '**Wins**\n- \n\n**Challenges**\n- \n\n**Lessons**\n- \n',
  },
  {
    id: 'start-stop-continue',
    name: 'Start / Stop / Continue',
    description: 'Decide on habits to adjust going forward.',
    body: '**Start**\n- \n\n**Stop**\n- \n\n**Continue**\n- \n',
  },
  {
    id: 'gratitude',
    name: 'Gratitude',
    description: 'End the day on a positive note.',
    body: 'Three things I am grateful for today:\n1. \n2. \n3. \n',
  },
  {
    id: 'free',
    name: 'Free write',
    description: 'A blank page.',
    body: '',
  },
];

export const MOOD_LABELS: Record<number, string> = {
  1: 'Rough',
  2: 'Low',
  3: 'Okay',
  4: 'Good',
  5: 'Great',
};

export interface JournalSummaryInput {
  date: string;
  reflection: string;
  completed: string[];
  carriedOver: string[];
  dropped: string[];
  followUps: string[];
}

function section(title: string, items: string[]): string {
  if (items.length === 0) return '';
  return `\n**${title}**\n${items.map((i) => `- ${i}`).join('\n')}\n`;
}

export function buildJournalContent(s: JournalSummaryInput): string {
  const parts = [
    `End-of-day review for ${s.date}`,
    section('Completed', s.completed),
    section('Moved to tomorrow', s.carriedOver),
    section('Dropped', s.dropped),
    section('Tomorrow\'s follow-ups', s.followUps),
    s.reflection.trim() ? `\n**Reflection**\n${s.reflection.trim()}\n` : '',
  ];
  return parts.join('\n').trim();
}
