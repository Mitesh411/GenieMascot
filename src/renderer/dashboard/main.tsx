import React from 'react';
import ReactDOM from 'react-dom/client';
import '@renderer/styles/globals.css';
import '@renderer/shared/windowTypes';
import { DashboardApp } from './DashboardApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <DashboardApp />
  </React.StrictMode>
);
