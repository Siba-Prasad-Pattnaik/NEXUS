import { useEffect } from 'react';
import { LiveAnnouncerProvider } from './components/ui/LiveAnnouncer';
import { applyTheme, useUIStore } from './store/uiStore';

export default function App() {
  const theme = useUIStore((s) => s.theme);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  return (
    <LiveAnnouncerProvider>
      <main className="flex min-h-screen items-center justify-center p-6">
        <section className="max-w-md rounded-2xl bg-white p-8 text-center shadow-card dark:bg-ink-800">
          <h1 className="font-display text-3xl font-bold text-primary-600">NEXUS</h1>
          <p className="mt-2 text-sm text-ink-600 dark:text-ink-100">
            Your unified calendar, tasks, habits and notes workspace.
          </p>
        </section>
      </main>
    </LiveAnnouncerProvider>
  );
}
