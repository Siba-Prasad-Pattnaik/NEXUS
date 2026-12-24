import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { applyTheme, useUIStore } from './store/uiStore';
import './styles/index.css';

applyTheme(useUIStore.getState().theme);

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
