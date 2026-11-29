const wrench = '<path d="M21 4.5 18 7.6l-2-.6-.6-2L18.5 2A5.5 5.5 0 0 0 12 8.6l-8.1 8.1a2.4 2.4 0 1 0 3.4 3.4l8.1-8.1A5.5 5.5 0 0 0 21 4.5Z"/>';
const gear = `<g transform="translate(12 12)" fill="currentColor" stroke-width="1">
  <path fill-rule="evenodd" d="m4.4 0 1.2.3.4 1.2 1.2.6 1.2-.4.9.9-.4 1.2.6 1.2 1.2.4v1.3l-1.2.4-.6 1.2.4 1.2-.9.9-1.2-.4-1.2.6-.4 1.2H4.4L4 10.6l-1.2-.6-1.2.4-.9-.9.4-1.2-.6-1.2L0 6.7V5.4l1.1-.4.6-1.2-.4-1.2.9-.9 1.2.4L4 1.2 4.4 0ZM5.2 3.8a2.1 2.1 0 1 0 0 4.2 2.1 2.1 0 0 0 0-4.2Z"/>
</g>`;

const paths = {
  rack: '<path d="M3 19v-5h18v5M5 19v-5m14 5v-5M7 6v5m5-5v5m5-5v5M5 6h4m1 0h4m1 0h4"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5m8 4.5v9"/>',
  front: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 19V9h8v10m-4-10v5"/>',
  reset: '<path d="M3 12a9 9 0 1 1 3 6.7M3 5v7h7"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  probe: '<path d="M9 3h6v8H9zM12 11v6"/><circle cx="12" cy="19" r="2"/>',
  menu: '<path d="M5 6h14M5 12h14M5 18h14"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.8 8.6a2.4 2.4 0 1 1 3.6 2.7c-1.4.8-1.4 1.3-1.4 2.5m0 2.8h.01"/>',
  power: '<path d="M12 3v5m-5.3-3a8 8 0 1 0 10.6 0"/>',
  unlock: '<rect x="5" y="10" width="13" height="10" rx="2"/><path d="M9 10V7a4 4 0 0 1 7-2.6M12 14v2"/>',
  slow: '<path d="M5 13a6 6 0 0 1 12 0c-1.5 2-4 3-6 3s-4.5-1-6-3Zm12 0 3-3 2 1v2l-5 1M5 13l-3-1m6 3-1 4m7-4 2 4"/>',
  swivel: '<path d="M8 3h8v9l-4 4-4-4zM8 7h8m-4 9-4 4m0-4 3 3m-5 2h.01"/>',
  stylus: '<path d="M12 3v16m-6-6h12m-6 2-3 3"/><circle cx="6" cy="13" r="1"/><circle cx="18" cy="13" r="1"/><circle cx="12" cy="19" r="1"/><circle cx="9" cy="18" r="1"/>',
  point: '<path d="M10 3h4v9h-4zM12 12v4m-6 3h12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3M19 5l-3 3m-8 8-3 3"/>',
  speaker: '<path d="M3 9h4l5-4v14l-5-4H3zM15 9a4 4 0 0 1 0 6m2.8-8a7 7 0 0 1 0 10"/>',
  knob: '<path d="m2 15 3-7 3 11 4-14 4 13 3-10 3 7"/>',
  stop: '<path d="m7 4-3 3v10l3 3h10l3-3V7l-3-3z"/><path d="M12 7v6m0 3h.01"/>',
  target: '<circle cx="12" cy="12" r="7"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
  cross: '<path d="M6 6l12 12M18 6 6 18"/>',
  mobile: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M17.5 11v2M6 9v6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
  document: '<path d="M6 3h8l4 4v14H6zM14 3v5h4m-9 4h6m-6 4h6"/>',
  folder: '<path d="M3 7h7l2 2h9l-2 10H3zM3 7V5h7l2 2h7v2"/>',
  save: '<path d="M4 4h14l2 2v14H4zM8 4v6h8V4M8 20v-6h8v6"/>',
  plane: '<path d="m3 15 8-8 10 3-8 8zM8 15l8-7m-5 8 7-7"/>',
  height: '<path d="M7 4v16m-3-3 3 3 3-3M4 7l3-3 3 3m4-3h7m-7 16h7m-7-8h4"/>',
  range: '<path d="M5 7h14M5 17h14M12 8v8m-3-5 3-3 3 3m-6 2 3 3 3-3"/>',
  top: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 7v10M7 12h10"/><circle cx="12" cy="12" r="3"/>',
  play: '<path d="M7 4v16l13-8z"/>',
  report: '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M8 16v-4m4 4V8m4 8v-6"/>',
  tree: '<path d="M5 4v16m0-13h5m-5 5h13m-13 5h9"/><circle cx="13" cy="7" r="2"/><circle cx="20" cy="12" r="2"/><circle cx="16" cy="17" r="2"/>',
  axes: '<path d="M5 19V4m-2 2 2-2 2 2M5 19h15m-2-2 2 2-2 2M5 19 16 8m-4 0h4v4"/>',
  wrench,
  planSheet: '<path d="M4 3h10l4 4v6M4 3v18h8M14 3v5h4M7 8h4m-4 4h6m-6 4h4"/><path d="m17 13 1-1 2 1 .2 1.3 1.3.7v2.4l-1.3.7-.2 1.4-2 1-1.2-.7-1.3.3-1.7-1.6.4-1.4-.5-1.2 1.3-1.9 1.3.1Z"/><circle cx="18" cy="16.5" r="1.15"/>',
  toleranceFrame: '<rect x="3" y="6" width="18" height="12" rx="1"/><path d="M10 6v12m6-12v12M5 14l3-4m4 2h2m-1-1v2m5-1h1"/>',
  featureSolids: '<path d="m6 4 4 10c0 1-2 2-4 2s-4-1-4-2L6 4ZM13 5v6c0 1 1.8 2 4 2s4-1 4-2V5"/><ellipse cx="17" cy="5" rx="4" ry="2"/><circle cx="13.5" cy="17.5" r="3.5"/>',
  alignmentSettings: `<path d="M4 19V7h-2l3.8-5 3.8 5h-2v9h4.1v3z" fill="currentColor" stroke="none"/>${gear}`,
  rotarySettings: `<path d="M3 12c0-4 2.1-6.3 6-7m-3-2 3 2-2 3"/><path d="M18 11a6.8 6.8 0 1 0-8.2 8.3M11 7v11M6 13h12"/>${gear}`,
  clearanceSettings: `<path d="M3 8h12v12H3zM3 8l5-5h12l-5 5m5-5v9m-12-9v12l-5 5m5-5h3" stroke-dasharray="1 2"/>${gear}`,
  reportSettings: `<path d="M6 5H3v16h10m6-10V5h-3M6 3h10v4H6zM6 17h6"/><path d="M11 9v3h3a3 3 0 1 1-3-3Z"/>${gear}`,
  featureEditor: '<path d="m6 4 3.5 8L4 15l-2-1L6 4Zm5 5V5m8 0v6.5"/><ellipse cx="15" cy="5" rx="4" ry="2"/><path d="M12 18.8a3.9 3.9 0 1 1 4-5.6m-1.5 7.3L20.8 14l1.5 1.5-6.4 6.4-2 .5z"/>',
  strategySettings: '<path d="M3.5 8.7C1 8.5 1 5 3.8 4.8a3.1 3.1 0 0 1 5.7 0c2.7 0 3 3.4.2 4v3.4H3.5zm.3 1.6h5.7m3.6 2.7V7m7.7 0v6.5m-6.3-1.3a4.2 4.2 0 1 0 4.2 6.7"/><ellipse cx="17" cy="7" rx="3.8" ry="2"/><circle cx="17" cy="17.5" r="4"/>',
  temperatureSettings: `<path d="M10 13.2V5a2 2 0 1 0-4 0v8.2a4.5 4.5 0 1 0 4 0Z"/><path d="M8 9v7"/><circle cx="8" cy="17.2" r="1.7" fill="currentColor"/><g transform="translate(0 -10)">${gear}</g>`,
  machineSettings: `<path d="M3 4h13v10H3zM1.5 14h16l-2 3H3.5zM7 11V7h5m-2 0v3"/><g transform="translate(9 8) scale(.63)">${wrench}</g>`,
  stylusSettings: `<path d="M7 3v13m0-9h6m-6 5-3 4"/><circle cx="14" cy="7" r="1.8" fill="#bd4054" stroke="#bd4054"/><circle cx="7" cy="18" r="1.8" fill="#bd4054" stroke="#bd4054"/><g transform="translate(9 8) scale(.63)">${wrench}</g>`,
};

export function icon(name, extra = '') {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${paths[name]}</svg>`;
}
