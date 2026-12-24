import React from 'react';
import ReactDOM from 'react-dom/client';
import '@renderer/styles/globals.css';
import '@renderer/shared/windowTypes';
import { BubbleApp } from './BubbleApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BubbleApp />
  </React.StrictMode>
);
