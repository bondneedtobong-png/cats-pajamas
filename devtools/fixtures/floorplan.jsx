import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import FloorPlanPage from '../../src/booking/FloorPlanPage.jsx';
import { FeedbackProvider } from '../../src/ui/FeedbackProvider.jsx';
import '../../src/index.css';

// The legacy floorplan is tested here without remounting it on the real booking route.
createRoot(document.getElementById('root')).render(
  <BrowserRouter><FeedbackProvider><FloorPlanPage /></FeedbackProvider></BrowserRouter>
);
