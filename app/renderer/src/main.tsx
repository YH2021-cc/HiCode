import React from 'react';
import { createRoot } from 'react-dom/client';
import 'highlight.js/styles/github.css';
import './styles.css';
import './theme-v2.css';
import App from './App';
import './workspace.css';
import './reference.css';
import './controls.css';
import './peripherals.css';
import ErrorBoundary from './components/ErrorBoundary';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
import './parameter-layout.css';
import './interrupts.css';
import './property-editor.css';
import './motion.css';
import './interaction.css';
import './motion';
import './sounds';
