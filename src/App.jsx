import React, { useEffect, useState } from 'react';
import { VotePage } from './pages/VotePage.jsx';
import { AdminPage } from './pages/AdminPage.jsx';

function resolveRoute(pathname) {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/admin' || clean.startsWith('/admin/')) return 'admin';
  return 'vote';
}

export function App() {
  const [route, setRoute] = useState(() => resolveRoute(window.location.pathname));

  useEffect(() => {
    const onPop = () => setRoute(resolveRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (to) => {
    if (window.location.pathname === to) return;
    window.history.pushState({}, '', to);
    setRoute(resolveRoute(to));
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  if (route === 'admin') {
    return <AdminPage onNavigate={navigate} />;
  }
  return <VotePage onNavigate={navigate} />;
}
