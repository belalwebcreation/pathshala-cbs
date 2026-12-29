import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/index.css';
import App from '@/App';
import { initNative } from '@/native/initNative';
import { captureAppAuthChallenge } from '@/native/appAuth';

captureAppAuthChallenge();
initNative();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
