// 工具列圖示（24×24 線條 SVG）
const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  grip: svg('<circle cx="9" cy="6" r="1.2" fill="currentColor"/><circle cx="15" cy="6" r="1.2" fill="currentColor"/><circle cx="9" cy="12" r="1.2" fill="currentColor"/><circle cx="15" cy="12" r="1.2" fill="currentColor"/><circle cx="9" cy="18" r="1.2" fill="currentColor"/><circle cx="15" cy="18" r="1.2" fill="currentColor"/>'),
  collapse: svg('<path d="M15 6l-6 6 6 6"/>'),
  laser: svg('<circle cx="7" cy="17" r="3" fill="currentColor" stroke="none"/><path d="M9.5 14.5 19 5"/><path d="M14 4h6v6" opacity=".5"/>'),
  eraser: svg('<path d="M7 20h12"/><path d="M4.6 14.6 14 5.2a2 2 0 0 1 2.8 0l3.4 3.4a2 2 0 0 1 0 2.8L12 19.6H8.4L4.6 15.8a.85.85 0 0 1 0-1.2z"/><path d="M9 10.2l5.8 5.8"/>'),
  select: svg('<path d="M12 4c4.4 0 8 2.2 8 5s-3.6 5-8 5-8-2.2-8-5 3.6-5 8-5z" stroke-dasharray="3 2.6"/><path d="M7.5 13.2 6 20l3-2.4 2.4 3.6"/>'),
  text: svg('<path d="M5 6V4.5h14V6"/><path d="M12 4.5v15"/><path d="M9 19.5h6"/>'),
  image: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m20.5 16-5-5-8.5 8.5"/>'),
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  redo: svg('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  background: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M3.5 9.2h17M3.5 14.8h17M9.2 3.5v17M14.8 3.5v17" opacity=".55"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  hand: svg('<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5"/><path d="M14 10.5V5.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-.6a5 5 0 0 1-3.9-1.9L4.1 15a1.6 1.6 0 0 1 2.4-2.1L8 14.4"/>'),
  fingerDraw: svg('<path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12"/><path d="M11 12V9.5a1.5 1.5 0 0 1 3 0V13"/><path d="M14 12.5a1.5 1.5 0 0 1 3 0V15a5 5 0 0 1-5 5h-1.2a4.5 4.5 0 0 1-3.6-1.8L5 15.5"/><path d="M17 4.5 20 2M18.5 7.5 21.5 6" stroke-width="1.6"/>'),
  fit: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="8.5" y="8.5" width="7" height="7" rx="1"/>'),
  highlighter: svg('<path d="m9 15-2.5 5.5H4l1.8-4.2"/><path d="M9.2 15.2 6 12l8.8-8.8a2.2 2.2 0 0 1 3.1 0l.9.9a2.2 2.2 0 0 1 0 3.1z"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
};
