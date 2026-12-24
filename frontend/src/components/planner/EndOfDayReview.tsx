import { useState } from 'react';
import type { FormEvent } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { cn } from '../../utils/cn';
import { useEndOfDayReview } from './useEndOfDayReview';
import type { Decision, SaveResult } from './useEndOfDayReview';
import { MOOD_LABELS, NEXT_DAY_PROMPTS, REFLECTION_PROMPTS, REVIEW_TEMPLATES } from './eolTemplates';

export interface EndOfDayReviewProps {
  open: boolean;
  onClose: () => void;
  onComplete?: (result: SaveResult) => void;
}

const STEPS = ['Wins', 'Triage', 'Reflect', 'Tomorrow'] as const;

const DECISIONS: { value: Decision; label: string }[] = [
  { value: 'done', label: 'Done' },
  { value: 'tomorrow', label: 'Tomorrow' },
  { value: 'keep', label: 'Keep' },
  { value: 'drop', label: 'Drop' },
];

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function Scale({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (v: number) => void;
}) {
  return (
    <div role="group" aria-label={label} className="mb-3">
      <p className="mb-1 text-sm font-medium text-slate-800 dark:text-slate-200">{label}</p>
      <div className="flex gap-2">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            aria-label={`${label} ${n}${MOOD_LABELS[n] ? ` – ${MOOD_LABELS[n]}` : ''}`}
            onClick={() => onChange(n)}
            className={cn(
              'touch-manipulation h-11 w-11 rounded-lg border text-sm font-medium transition-colors',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600',
              value === n
                ? 'border-indigo-700 bg-indigo-700 text-white'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800',
            )}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

export function EndOfDayReview({ open, onClose, onComplete }: EndOfDayReviewProps) {
  const r = useEndOfDayReview(open);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState('');
  const [result, setResult] = useState<SaveResult | null>(null);

  const close = () => {
    setStep(0);
    setDraft('');
    setResult(null);
    onClose();
  };

  const submitFollowUp = (e: FormEvent) => {
    e.preventDefault();
    r.addFollowUp(draft);
    setDraft('');
  };

  const finish = async () => {
    const res = await r.save();
    setResult(res);
    onComplete?.(res);
  };

  const last = step === STEPS.length - 1;
  const dateLabel = new Date(`${r.today}T00:00:00`).toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  return (
    <Modal open={open} title={`End-of-day review · ${dateLabel}`} onClose={close} className="sm:max-w-2xl">
      {result ? (
        <div role="status" className="space-y-3 text-sm text-slate-800 dark:text-slate-200">
          <p className="text-base font-semibold">
            {result.ok ? 'Day wrapped up. Rest well!' : 'Review saved with some issues'}
          </p>
          <ul className="list-inside list-disc">
            <li>{result.updated} task(s) updated</li>
            <li>{result.created} follow-up(s) created for tomorrow</li>
            <li>{result.journalSaved ? 'Journal entry saved' : 'No journal entry saved'}</li>
          </ul>
          {result.failures.length > 0 && (
            <ul className="list-inside list-disc text-red-700 dark:text-red-400">
              {result.failures.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          )}
          <div className="flex justify-end">
            <Button onClick={close}>Close</Button>
          </div>
        </div>
      ) : (
        <div>
          <ol className="mb-4 flex gap-2" aria-label="Review steps">
            {STEPS.map((s, i) => (
              <li
                key={s}
                aria-current={i === step ? 'step' : undefined}
                className={cn(
                  'flex-1 rounded-full px-2 py-1 text-center text-xs font-medium',
                  i === step
                    ? 'bg-indigo-700 text-white'
                    : i < step
                      ? 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
                )}
              >
                {i + 1}. {s}
              </li>
            ))}
          </ol>

          {r.loading && <p role="status" className="py-8 text-center text-sm text-slate-600 dark:text-slate-300">Loading today&apos;s plan…</p>}
          {r.error && (
            <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
              {r.error}
            </p>
          )}

          {!r.loading && step === 0 && (
            <section aria-label="Completed today" className="space-y-4">
              <div>
                <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Completed ({r.completed.length})
                </h3>
                {r.completed.length === 0 ? (
                  <p className="text-sm text-slate-600 dark:text-slate-300">Nothing completed yet — that&apos;s okay, triage comes next.</p>
                ) : (
                  <ul className="space-y-1">
                    {r.completed.map((t) => (
                      <li key={t.id} className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                        ✓ {t.title}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Today&apos;s events ({r.events.length})
                </h3>
                {r.events.length === 0 ? (
                  <p className="text-sm text-slate-600 dark:text-slate-300">No events on the calendar today.</p>
                ) : (
                  <ul className="space-y-1">
                    {r.events.map((ev) => (
                      <li key={ev.id} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                        <span>{ev.title}</span>
                        <span className="text-slate-600 dark:text-slate-300">{ev.all_day ? 'All day' : fmtTime(ev.start_time)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}

          {!r.loading && step === 1 && (
            <section aria-label="Triage unfinished tasks">
              <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                Unfinished ({r.incomplete.length})
              </h3>
              {r.incomplete.length === 0 ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">All clear — no unfinished tasks for today.</p>
              ) : (
                <ul className="space-y-3">
                  {r.incomplete.map((t) => (
                    <li key={t.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                      <p className="mb-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                        {t.title}
                        {t.due_date && t.due_date < r.today && (
                          <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">overdue</span>
                        )}
                      </p>
                      <div role="radiogroup" aria-label={`Action for ${t.title}`} className="flex flex-wrap gap-2">
                        {DECISIONS.map((d) => (
                          <button
                            key={d.value}
                            type="button"
                            role="radio"
                            aria-checked={r.decisionFor(t.id) === d.value}
                            onClick={() => r.setDecision(t.id, d.value)}
                            className={cn(
                              'touch-manipulation min-h-[44px] rounded-lg border px-3 text-sm',
                              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600',
                              r.decisionFor(t.id) === d.value
                                ? 'border-indigo-700 bg-indigo-700 text-white'
                                : 'border-slate-300 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800',
                            )}
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {!r.loading && step === 2 && (
            <section aria-label="Reflection">
              <Scale label="Mood" value={r.mood} onChange={r.setMood} />
              <Scale label="Energy" value={r.energy} onChange={r.setEnergy} />
              <label htmlFor="eod-template" className="mb-1 block text-sm font-medium text-slate-800 dark:text-slate-200">
                Template
              </label>
              <select
                id="eod-template"
                value={r.templateId}
                onChange={(e) => r.applyTemplate(e.target.value)}
                className="mb-3 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {REVIEW_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} — {t.description}
                  </option>
                ))}
              </select>
              <div className="mb-2 flex flex-wrap gap-2" aria-label="Prompts">
                {REFLECTION_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => r.appendPrompt(p)}
                    className="touch-manipulation min-h-[44px] rounded-full bg-slate-100 px-3 text-xs text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100"
                  >
                    + {p}
                  </button>
                ))}
              </div>
              <label htmlFor="eod-reflection" className="mb-1 block text-sm font-medium text-slate-800 dark:text-slate-200">
                Reflection
              </label>
              <textarea
                id="eod-reflection"
                rows={8}
                value={r.reflection}
                onChange={(e) => r.setReflection(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <label className="mt-2 flex min-h-[44px] items-center gap-2 text-sm text-slate-800 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={r.saveJournal}
                  onChange={(e) => r.setSaveJournal(e.target.checked)}
                  className="h-4 w-4"
                />
                Save as a journal entry
              </label>
            </section>
          )}

          {!r.loading && step === 3 && (
            <section aria-label="Plan tomorrow">
              <ul className="mb-3 list-inside list-disc text-xs text-slate-600 dark:text-slate-300">
                {NEXT_DAY_PROMPTS.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              <form onSubmit={submitFollowUp} className="mb-3 flex gap-2">
                <label htmlFor="eod-followup" className="sr-only">
                  Follow-up task for tomorrow
                </label>
                <input
                  id="eod-followup"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Add a task for tomorrow…"
                  className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <Button type="submit" variant="secondary" disabled={!draft.trim()}>
                  Add
                </Button>
              </form>
              {r.followUps.length === 0 ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">No follow-ups yet.</p>
              ) : (
                <ul className="space-y-1">
                  {r.followUps.map((f) => (
                    <li key={f.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1 text-sm text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                      <span>{f.title}</span>
                      <Button variant="ghost" aria-label={`Remove ${f.title}`} onClick={() => r.removeFollowUp(f.id)}>
                        ✕
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <div className="mt-5 flex justify-between gap-2">
            <Button variant="ghost" onClick={() => (step === 0 ? close() : setStep(step - 1))}>
              {step === 0 ? 'Cancel' : 'Back'}
            </Button>
            {last ? (
              <Button onClick={finish} disabled={r.saving || r.loading}>
                {r.saving ? 'Saving…' : 'Finish review'}
              </Button>
            ) : (
              <Button onClick={() => setStep(step + 1)} disabled={r.loading}>
                Next
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

export default EndOfDayReview;
