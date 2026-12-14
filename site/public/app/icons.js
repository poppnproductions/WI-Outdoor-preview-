// Wisconsin Outdoors original icon set (line icons, 24x24, currentColor). Also used as the neutral Free-listing art.
const p = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
export const ICON = {
  home: p('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>'),
  map: p('<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>'),
  post: p('<path d="M12 5v14M5 12h14"/>'),
  events: p('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  more: p('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  search: p('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  user: p('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>'),
  bell: p('<path d="M6 16V11a6 6 0 1112 0v5l2 2H4z"/><path d="M10 21h4"/>'),
  msg: p('<path d="M4 5h16v11H8l-4 4z"/>'),
  fish: p('<path d="M3 12c3-5 9-6 14-2l4-3v10l-4-3c-5 4-11 3-14-2z"/><circle cx="15" cy="11" r=".8" fill="currentColor"/>'),
  hunt: p('<path d="M12 21v-6M7 4c0 3 2 5 5 5s5-2 5-5"/><path d="M5 3l2 3M19 3l-2 3M4 7l3 1M20 7l-3 1"/><path d="M9 11c0 3 1 4 3 4s3-1 3-4"/>'),
  camp: p('<path d="M3 20L12 5l9 15z"/><path d="M12 5v15M9 20l3-5 3 5"/>'),
  cabin: p('<path d="M3 11l9-6 9 6"/><path d="M5 10v10h14V10"/><path d="M5 13h14M5 16h14"/><path d="M10 20v-3h4v3"/>'),
  lake: p('<path d="M3 15c2 0 2-1.5 4.5-1.5S10 15 12 15s2.5-1.5 4.5-1.5S19 15 21 15"/><path d="M3 19c2 0 2-1.5 4.5-1.5S10 19 12 19s2.5-1.5 4.5-1.5S19 19 21 19"/><path d="M8 11l4-6 4 6"/>'),
  north: p('<path d="M7 20l5-16 5 16"/><path d="M4 20l4-9 4 9M12 20l4-9 4 9"/>'),
  trail: p('<path d="M5 21c4-3 2-6 6-8s5-5 3-9"/><circle cx="5" cy="21" r="1"/><path d="M17 4h3v3"/>'),
  park: p('<path d="M12 3l5 8h-3l4 6H6l4-6H7z"/><path d="M12 17v4"/>'),
  boat: p('<path d="M3 15h18l-3 5H6z"/><path d="M12 15V4l6 9"/><path d="M12 6l-5 7"/>'),
  paddle: p('<path d="M4 20L20 4"/><ellipse cx="18" cy="6" rx="2" ry="4" transform="rotate(45 18 6)"/><path d="M3 17c3 0 6 2 9 2s6-2 9-2"/>'),
  atv: p('<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M6 14l3-5h6l3 5M9 9V6h4"/>'),
  snow: p('<path d="M12 3v18M4 7.5l16 9M20 7.5l-16 9"/><path d="M9 4l3 2 3-2M9 20l3-2 3 2"/>'),
  food: p('<path d="M6 3v7a2 2 0 004 0V3M8 10v11"/><path d="M15 21V3c3 1 4 4 4 8h-4"/>'),
  shop: p('<path d="M4 9l2-5h12l2 5"/><path d="M4 9h16v11H4z"/><path d="M9 20v-6h6v6"/>'),
  guide: p('<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>'),
  range: p('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'),
  bait: p('<path d="M12 3v8a4 4 0 11-4 4"/><circle cx="12" cy="3" r="1"/>'),
  biz: p('<path d="M3 21h18M5 21V8l7-4 7 4v13"/><path d="M9 21v-5h6v5M9 11h.01M15 11h.01"/>'),
  public: p('<path d="M4 20V6l8-3 8 3v14"/><path d="M8 20v-6h8v6"/><path d="M4 10h16"/>'),
  tools: p('<path d="M14 7l3-3 3 3-3 3M3 21l8-8"/><path d="M9 3a4 4 0 015 5L8 14H4v-4z"/>'),
  games: p('<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3"/><circle cx="16" cy="11.5" r=".9" fill="currentColor"/><circle cx="18" cy="13.5" r=".9" fill="currentColor"/>'),
  award: p('<circle cx="12" cy="9" r="6"/><path d="M9 14l-2 7 5-3 5 3-2-7"/>'),
  heart: p('<path d="M12 20s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.5-7 10-7 10z"/>'),
  flag: p('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
  sun: p('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  pin: p('<path d="M12 21s-7-6.5-7-12a7 7 0 0114 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>'),
  pack: p('<path d="M7 7h10l1 14H6z"/><path d="M9 7V5a3 3 0 016 0v2M9 13h6"/>'),
  access: p('<circle cx="12" cy="4" r="2"/><path d="M12 7v6h5l2 6M12 13l-3 7M7 10h10"/>'),
  rules: p('<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>'),
  book: p('<path d="M4 4h7a3 3 0 013 3v13a2 2 0 00-2-2H4z"/><path d="M20 4h-4a3 3 0 00-3 3"/><path d="M20 4v14h-6"/>'),
  live: p('<circle cx="12" cy="12" r="3"/><path d="M6.3 6.3a8 8 0 000 11.4M17.7 6.3a8 8 0 010 11.4"/>'),
  kids: p('<circle cx="9" cy="6" r="2.5"/><circle cx="16" cy="8" r="2"/><path d="M5 20l1-7h6l1 7M13 20l1-5h4l1 5"/>'),
  vet: p('<path d="M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 15.6 7.1 18.2 8 12.7 4 8.8l5.5-.8z"/>'),
  save: p('<path d="M6 3h12v18l-6-4-6 4z"/>'),
  share: p('<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 11l7.6-4M8.2 13l7.6 4"/>'),
  dir: p('<path d="M12 2l3 7h-6z"/><path d="M12 9v13"/>'),
  close: p('<path d="M6 6l12 12M18 6L6 18"/>'),
  check: p('<path d="M5 12l4 4 10-10"/>'),
  warn: p('<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>'),
};
// Business categories → icon (Free listings use exactly one of these, chosen from this approved set).
export const CATEGORY_ICONS = ['fish', 'bait', 'hunt', 'range', 'camp', 'cabin', 'boat', 'paddle', 'trail', 'park', 'atv', 'snow', 'food', 'shop', 'guide', 'lake', 'north', 'biz'];
export function categoryIcon(cat = '', chosen = '') {
  if (chosen && CATEGORY_ICONS.includes(chosen)) return chosen;
  const c = String(cat).toLowerCase();
  if (/bait|tackle/.test(c)) return 'bait';
  if (/archery|range|shoot|gun|firearm/.test(c)) return 'range';
  if (/hunt|taxiderm|deer/.test(c)) return 'hunt';
  if (/fish|charter|angl/.test(c)) return 'fish';
  if (/marina|boat|launch/.test(c)) return 'boat';
  if (/kayak|canoe|paddl|outfit/.test(c)) return 'paddle';
  if (/camp|rv/.test(c)) return 'camp';
  if (/cabin|lodg|resort|motel|hotel|stay|airbnb/.test(c)) return 'cabin';
  if (/trail|hik/.test(c)) return 'trail';
  if (/atv|utv|powersport/.test(c)) return 'atv';
  if (/snow/.test(c)) return 'snow';
  if (/restaur|food|bar|grill|cafe|supper|brew/.test(c)) return 'food';
  if (/guide/.test(c)) return 'guide';
  if (/shop|store|gear|sport|outdoor/.test(c)) return 'shop';
  if (/park/.test(c)) return 'park';
  return 'biz';
}
export const LAYER_INFO = {
  park: ['Parks', 'park', '#5a7d2b'], camp: ['Camping', 'camp', '#7a5a2b'], campground: ['Campgrounds & RV', 'camp', '#7a5a2b'], hunting: ['Public hunting', 'hunt', '#6b4f8f'],
  water: ['Lakes & rivers', 'lake', '#2f6f8f'], boat: ['Boat access', 'boat', '#24607d'], trail: ['Trails', 'trail', '#3e7d3a'], atv: ['ATV/UTV', 'atv', '#555'],
  snowmobile: ['Snowmobile', 'snow', '#4a6fa5'], range: ['Shooting & archery', 'range', '#a8420a'], fish: ['Fishing', 'fish', '#2f6f8f'], business: ['Businesses', 'biz', '#e8631c'],
};
