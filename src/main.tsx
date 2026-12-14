import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@/styles/globals.css';
import { App } from '@/app/App';
import { envResult } from '@/config/env';
import { ConfigErrorScreen } from '@/features/errors/ConfigErrorScreen';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('index.html is missing the #root element.');
}

createRoot(container).render(
  <StrictMode>
    {envResult.ok ? (
      <App config={envResult.config} />
    ) : (
      <ConfigErrorScreen issues={envResult.issues} />
    )}
  </StrictMode>,
);
