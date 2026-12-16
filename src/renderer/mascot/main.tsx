import React from 'react';
import ReactDOM from 'react-dom/client';
import '@renderer/styles/globals.css';
import '@renderer/shared/windowTypes';
import { MascotApp } from './MascotApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MascotApp />
  </React.StrictMode>
);
