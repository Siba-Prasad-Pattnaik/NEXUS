import { useCallback, useEffect, useMemo, useState } from 'react';
import { addDaysISO, plannerApi, toISODate } from '../../api/planner';
import type { PlannerTask } from '../../api/planner';
import type { CalendarEvent } from '../../types/calendar';
import { REVIEW_TEMPLATES, buildJournalContent } from './eolTemplates';

export type Decision = 'done' | 'tomorrow' | 'keep' | 'drop';

export interface FollowUp {
  id: string;
  title: string;
}

export interface SaveResult {
  ok: boolean;
  failures: string[];
  updated: number;
  created: number;
  journalSaved: boolean;
}

export function useEndOfDayReview(open: boolean) {
  const today = useMemo(() => toISODate(new Date()), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const tomorrow = useMemo(() => addDaysISO(today, 1), [today]);

  const [tasks, setTasks] = useState<PlannerTask[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [mood, setMood] = useState<number | null>(null);
  const [energy, setEnergy] = useState<number | null>(null);
  const [templateId, setTemplateId] = useState<string>(REVIEW_TEMPLATES[0].id);
  const [reflection, setReflection] = useState<string>(REVIEW_TEMPLATES[0].body);
  const [saveJournal, setSaveJournal] = useState(true);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    setError(null);
    setDecisions({});
    setFollowUps([]);
    setMood(null);
    setEnergy(null);
    setTemplateId(REVIEW_TEMPLATES[0].id);
    setReflection(REVIEW_TEMPLATES[0].body);
    Promise.all([plannerApi.listTasks(), plannerApi.listEvents(today)])
      .then(([t, e]) => {
        if (!alive) return;
        setTasks(t);
        setEvents(e);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : 'Could not load today\'s plan.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, today]);

  const completed = useMemo(
    () =>
      tasks.filter(
        (t) => t.status === 'done' && (t.completed_at ? t.completed_at.slice(0, 10) === today : t.due_date === today),
      ),
    [tasks, today],
  );

  const incomplete = useMemo(
    () =>
      tasks.filter(
        (t) => (t.status === 'todo' || t.status === 'in_progress') && t.due_date !== null && t.due_date <= today,
      ),
    [tasks, today],
  );

  const setDecision = useCallback((id: string, d: Decision) => {
    setDecisions((prev) => ({ ...prev, [id]: d }));
  }, []);

  const decisionFor = useCallback((id: string): Decision => decisions[id] ?? 'keep', [decisions]);

  const applyTemplate = useCallback((id: string) => {
    const tpl = REVIEW_TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    setTemplateId(id);
    setReflection(tpl.body);
  }, []);

  const appendPrompt = useCallback((prompt: string) => {
    setReflection((prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}${prompt}\n`);
  }, []);

  const addFollowUp = useCallback((title: string) => {
    const t = title.trim();
    if (!t) return;
    setFollowUps((prev) => [...prev, { id: `${Date.now()}-${prev.length}`, title: t }]);
  }, []);

  const removeFollowUp = useCallback((id: string) => {
    setFollowUps((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const save = useCallback(async (): Promise<SaveResult> => {
    setSaving(true);
    const failures: string[] = [];
    let updated = 0;
    let created = 0;
    let journalSaved = false;
    try {
      for (const t of incomplete) {
        const d = decisions[t.id] ?? 'keep';
        if (d === 'keep') continue;
        try {
          if (d === 'done') await plannerApi.updateTask(t.id, { status: 'done' });
          else if (d === 'tomorrow') await plannerApi.updateTask(t.id, { due_date: tomorrow });
          else await plannerApi.updateTask(t.id, { status: 'cancelled' });
          updated += 1;
        } catch {
          failures.push(`Could not update "${t.title}"`);
        }
      }
      for (const f of followUps) {
        try {
          await plannerApi.createTask({ title: f.title, due_date: tomorrow });
          created += 1;
        } catch {
          failures.push(`Could not create follow-up "${f.title}"`);
        }
      }
      if (saveJournal) {
        const doneNow = incomplete.filter((t) => decisions[t.id] === 'done').map((t) => t.title);
        try {
          await plannerApi.createJournalEntry({
            title: `End-of-day review — ${today}`,
            entry_date: today,
            mood,
            energy_level: energy,
            tags: ['end-of-day', 'review'],
            content: buildJournalContent({
              date: today,
              reflection,
              completed: [...completed.map((t) => t.title), ...doneNow],
              carriedOver: incomplete.filter((t) => decisions[t.id] === 'tomorrow').map((t) => t.title),
              dropped: incomplete.filter((t) => decisions[t.id] === 'drop').map((t) => t.title),
              followUps: followUps.map((f) => f.title),
            }),
          });
          journalSaved = true;
        } catch {
          failures.push('Could not save journal entry');
        }
      }
    } finally {
      setSaving(false);
    }
    return { ok: failures.length === 0, failures, updated, created, journalSaved };
  }, [incomplete, decisions, followUps, saveJournal, tomorrow, today, mood, energy, reflection, completed]);

  return {
    today,
    tomorrow,
    tasks,
    events,
    completed,
    incomplete,
    loading,
    error,
    saving,
    decisionFor,
    setDecision,
    followUps,
    addFollowUp,
    removeFollowUp,
    mood,
    setMood,
    energy,
    setEnergy,
    templateId,
    applyTemplate,
    reflection,
    setReflection,
    appendPrompt,
    saveJournal,
    setSaveJournal,
    save,
  };
}
