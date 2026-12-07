import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { Welcome } from './ui/Welcome';
import { designMode } from './model/presets';

const recording = new URLSearchParams(location.search).has('record');
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {designMode() || recording || location.hash ? <App /> : <Welcome />}
  </StrictMode>,
);
