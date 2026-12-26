import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import './styles/index.css';
import { initI18n } from './app/i18n';
import { router } from './app/routes';
import { installDevSession } from './app/devSession';

// Development harnesses that need the signed-in shell ask for it in the URL. Nothing here exists
// in a production build: `import.meta.env.DEV` is false there, so the branch never runs and the
// module behind the dynamic import is not shipped.
// The call is dead code in a production build (`import.meta.env.DEV` is replaced with false), so
// neither it nor the stub it lives in reaches the shipped bundle.
if (import.meta.env.DEV && window.location.hash.startsWith('#/dev/signed-in')) {
  installDevSession();
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element #root is missing from index.html');

void initI18n('ar').then(() => {
  createRoot(rootElement).render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
});
