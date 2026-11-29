// SPDX-License-Identifier: GPL-3.0-only
import { useEffect } from 'react';
import type { Api } from './api/client';
import { DialogHost } from './containers/DialogHost';
import { Footer } from './containers/Footer';
import { Header } from './containers/Header';
import { ProfileList } from './containers/ProfileList';
import { ProfileView } from './containers/ProfileView';
import { t } from './locales';
import { useAppStore } from './stores/appStore';

export default function App({ api }: { api: Api }) {
  const ready = useAppStore((s) => !!s.info && !!s.draft);
  const start = useAppStore((s) => s.start);
  useEffect(() => void start(api), [api, start]);
  return (
    <>
      <Header />
      <main>
        {ready ? (
          <>
            <ProfileList />
            <ProfileView />
          </>
        ) : (
          <p className="loading">{t.app.loading}</p>
        )}
      </main>
      <Footer />
      <DialogHost />
    </>
  );
}
