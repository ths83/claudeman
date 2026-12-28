// This file loads before the page appears, so that a saved color mode does not flash.
const mode = localStorage.getItem('mode');
if (mode === 'light' || mode === 'dark') document.documentElement.dataset.mode = mode;
