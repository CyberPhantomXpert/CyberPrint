/**
 * CyberPrint Pay -- Cohesive Offline Duotone Vector Icon Registry
 * Zero-dependency inline 24x24 SVG icon module exposing window.CyberIcons.
 * Combines 1.85px crisp geometric outlines with subtle 14% duotone focal fills.
 */
(function (root) {
  'use strict';

  var DUO = 'fill="currentColor" fill-opacity="0.14" stroke="none"';

  var ICONS = {
    brandPrint:
      '<path ' + DUO + ' d="M7 3.5h10v5H7z"/>' +
      '<rect ' + DUO + ' x="3.5" y="9" width="17" height="7" rx="2"/>' +
      '<rect ' + DUO + ' x="6.5" y="14" width="11" height="6.5" rx="1"/>' +
      '<path d="M6.5 9V4.5A1.5 1.5 0 0 1 8 3h8a1.5 1.5 0 0 1 1.5 1.5V9"/>' +
      '<path d="M6.5 17H4.8A1.8 1.8 0 0 1 3 15.2v-4.4A1.8 1.8 0 0 1 4.8 9h14.4a1.8 1.8 0 0 1 1.8 1.8v4.4a1.8 1.8 0 0 1-1.8 1.8h-1.7"/>' +
      '<rect x="6.5" y="14" width="11" height="7" rx="1.2"/>' +
      '<path d="M9.5 17h5M9.5 19h3.2"/>' +
      '<circle cx="17.5" cy="11.5" r="0.85" fill="currentColor" stroke="none"/>',

    print:
      '<path ' + DUO + ' d="M4.8 9h14.4A1.8 1.8 0 0 1 21 10.8v4.4a1.8 1.8 0 0 1-1.8 1.8H17v-3H7v3H4.8A1.8 1.8 0 0 1 3 15.2v-4.4A1.8 1.8 0 0 1 4.8 9Z"/>' +
      '<path d="M7 9V4.3A1.3 1.3 0 0 1 8.3 3h7.4A1.3 1.3 0 0 1 17 4.3V9"/>' +
      '<path d="M7 17H4.8A1.8 1.8 0 0 1 3 15.2v-4.4A1.8 1.8 0 0 1 4.8 9h14.4a1.8 1.8 0 0 1 1.8 1.8v4.4a1.8 1.8 0 0 1-1.8 1.8H17"/>' +
      '<rect x="7" y="14" width="10" height="7" rx="1"/>' +
      '<path d="M10 17.5h4M17.5 11.5h.01"/>',

    sendPc:
      '<rect ' + DUO + ' x="3.5" y="4" width="17" height="11.5" rx="2"/>' +
      '<rect x="3.5" y="4" width="17" height="11.5" rx="2"/>' +
      '<path d="M8.5 19.5h7M12 15.5v4"/>' +
      '<path d="M12 12.5V6.8M9.4 9.4 12 6.8l2.6 2.6"/>',

    receivePc:
      '<path ' + DUO + ' d="M4 13h4.5l1.5 2h4l1.5-2H20v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-5Z"/>' +
      '<path d="M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>' +
      '<path d="M4 13h4.5l1.5 2h4l1.5-2H20"/>' +
      '<path d="M12 4v7.5M9 8.5l3 3 3-3"/>',

    toolsSpark:
      '<circle ' + DUO + ' cx="15.5" cy="8.5" r="4.8"/>' +
      '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.1-3.1a5.3 5.3 0 0 1-7 7l-6.4 6.4a2 2 0 1 1-2.8-2.8l6.4-6.4a5.3 5.3 0 0 1 7-7l-3.3 2.9Z"/>' +
      '<path d="M5.5 3v4M3.5 5h4"/>',

    docScan:
      '<rect ' + DUO + ' x="6.5" y="5.5" width="11" height="13" rx="1.4"/>' +
      '<path d="M4 8V5.2A1.2 1.2 0 0 1 5.2 4H8M16 4h2.8A1.2 1.2 0 0 1 20 5.2V8M20 16v2.8a1.2 1.2 0 0 1-1.2 1.2H16M8 20H5.2A1.2 1.2 0 0 1 4 18.8V16"/>' +
      '<path d="M5 12h14M8.5 8.5h7M8.5 15.5h5"/>',

    idCard:
      '<rect ' + DUO + ' x="2.5" y="5" width="19" height="14" rx="2.2"/>' +
      '<rect x="2.5" y="5" width="19" height="14" rx="2.2"/>' +
      '<circle cx="8.5" cy="10.4" r="1.6"/>' +
      '<path d="M5.8 15a2.8 2.8 0 0 1 5.4 0M14 10h4.5M14 13.5h3.5"/>',

    idCardPair:
      '<path ' + DUO + ' d="M7 9.5V5.3A1.8 1.8 0 0 1 8.8 3.5h10.9a1.8 1.8 0 0 1 1.8 1.8v7.4a1.8 1.8 0 0 1-1.8 1.8H17.5v-3.2A1.8 1.8 0 0 0 15.7 9.5H7Z"/>' +
      '<rect ' + DUO + ' x="2.5" y="9.5" width="15" height="11" rx="1.8"/>' +
      '<path d="M7 9.5V5.3A1.8 1.8 0 0 1 8.8 3.5h10.9a1.8 1.8 0 0 1 1.8 1.8v7.4a1.8 1.8 0 0 1-1.8 1.8H17.5M11 6.8h7"/>' +
      '<rect x="2.5" y="9.5" width="15" height="11" rx="1.8"/>' +
      '<circle cx="6.7" cy="13.7" r="1.25"/>' +
      '<path d="M4.9 17.5a2 2 0 0 1 3.6 0M10.8 13.3h4M10.8 16.5h3"/>',

    resizer:
      '<rect ' + DUO + ' x="7" y="7" width="10" height="10" rx="2"/>' +
      '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15"/>' +
      '<path d="M20 4l-5.5 5.5M14.5 5.5v4h4"/>' +
      '<path d="M4 20l5.5-5.5M9.5 18.5v-4h-4"/>',

    camera:
      '<path ' + DUO + ' d="M4 8.5a2 2 0 0 1 2-2h2l1.3-2h5.4l1.3 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9Z"/>' +
      '<path d="M4 8.5a2 2 0 0 1 2-2h2l1.3-2h5.4l1.3 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9Z"/>' +
      '<circle cx="12" cy="12.8" r="3.2"/>' +
      '<path d="M17.2 9.5h.01"/>',

    folderOpen:
      '<path ' + DUO + ' d="M3 17.6l1.4-5.8a1.8 1.8 0 0 1 1.7-1.3h13.7a1.4 1.4 0 0 1 1.35 1.78l-1.45 5.3A1.8 1.8 0 0 1 17.95 19H4.4A1.4 1.4 0 0 1 3 17.6Z"/>' +
      '<path d="M3 17.5v-11A1.5 1.5 0 0 1 4.5 5h4.3l1.7 2h7A1.5 1.5 0 0 1 19 8.5v2"/>' +
      '<path d="M3 17.6l1.4-5.8a1.8 1.8 0 0 1 1.7-1.3h13.7a1.4 1.4 0 0 1 1.35 1.78l-1.45 5.3A1.8 1.8 0 0 1 17.95 19H4.4A1.4 1.4 0 0 1 3 17.6Z"/>',

    uploadCloud:
      '<path ' + DUO + ' d="M6.8 17.5h10.7a4 4 0 0 0 .8-7.92A5.5 5.5 0 0 0 7.6 8.3a4.6 4.6 0 0 0-.8 9.2Z"/>' +
      '<path d="M8 17.5H6.8a4.6 4.6 0 0 1-.8-9.12 5.5 5.5 0 0 1 10.7-1.28A4 4 0 0 1 17.5 17.5H16"/>' +
      '<path d="M12 20v-8.5M8.8 14.5 12 11.3l3.2 3.2"/>',

    download:
      '<rect ' + DUO + ' x="4.5" y="15.5" width="15" height="4.5" rx="1.5"/>' +
      '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/>' +
      '<path d="M4.5 16.5v1.8A1.7 1.7 0 0 0 6.2 20h11.6a1.7 1.7 0 0 0 1.7-1.7v-1.8"/>',

    qrScan:
      '<rect ' + DUO + ' x="4" y="4" width="6.5" height="6.5" rx="1.2"/>' +
      '<rect ' + DUO + ' x="13.5" y="4" width="6.5" height="6.5" rx="1.2"/>' +
      '<rect ' + DUO + ' x="4" y="13.5" width="6.5" height="6.5" rx="1.2"/>' +
      '<rect x="4" y="4" width="6.5" height="6.5" rx="1.2"/>' +
      '<rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2"/>' +
      '<rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2"/>' +
      '<path d="M7.25 7.25h.01M16.75 7.25h.01M7.25 16.75h.01"/>' +
      '<path d="M14 14h2v2M14 19.5h2M19.5 14v2M17 17h2.5v2.5"/>',

    search:
      '<circle ' + DUO + ' cx="10.5" cy="10.5" r="6.5"/>' +
      '<circle cx="10.5" cy="10.5" r="6.5"/>' +
      '<path d="m15.3 15.3 4.7 4.7"/>',

    crop:
      '<rect ' + DUO + ' x="7" y="7" width="10" height="10" rx="0.5"/>' +
      '<path d="M7 3v12.5A1.5 1.5 0 0 0 8.5 17H21"/>' +
      '<path d="M3 7h12.5A1.5 1.5 0 0 1 17 8.5V21"/>',

    rotateLeft:
      '<rect ' + DUO + ' x="9" y="9" width="6" height="6" rx="1.3"/>' +
      '<path d="M6.7 17.3A7.5 7.5 0 1 0 5.4 8.45"/>' +
      '<path d="M5.4 4.45v4h4"/>',

    rotateRight:
      '<rect ' + DUO + ' x="9" y="9" width="6" height="6" rx="1.3"/>' +
      '<path d="M17.3 17.3A7.5 7.5 0 1 1 18.6 8.45"/>' +
      '<path d="M18.6 4.45v4h-4"/>',

    frameFull:
      '<rect ' + DUO + ' x="6.5" y="6.5" width="11" height="11" rx="1.5"/>' +
      '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/>',

    autoTarget:
      '<circle ' + DUO + ' cx="12" cy="12" r="4.5"/>' +
      '<circle cx="12" cy="12" r="7.5"/>' +
      '<circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>' +
      '<path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',

    sparkles:
      '<path ' + DUO + ' d="M10.5 3.5l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6 1.6-4.4Z"/>' +
      '<path d="M10.5 3.5l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6 1.6-4.4Z"/>' +
      '<path d="M18 14.5l.8 2.1 2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8.8-2.1Z"/>' +
      '<path d="M18.5 4.5v2M17.5 5.5h2"/>',

    bwXerox:
      '<path ' + DUO + ' d="M4 7.8A1.8 1.8 0 0 1 5.8 6h4.45v15H5.8A1.8 1.8 0 0 1 4 19.2V7.8Z"/>' +
      '<path d="M8.5 6V4.5A1.5 1.5 0 0 1 10 3h8.5A1.5 1.5 0 0 1 20 4.5v12a1.5 1.5 0 0 1-1.5 1.5H16.5"/>' +
      '<rect x="4" y="6" width="12.5" height="15" rx="1.8"/>' +
      '<path d="M7.5 10.5h5.5M7.5 14h5.5M7.5 17.5h3.5"/>',

    bwText:
      '<path ' + DUO + ' d="M5 4.8A1.8 1.8 0 0 1 6.8 3h6.7L19 8.5v10.7a1.8 1.8 0 0 1-1.8 1.8H6.8A1.8 1.8 0 0 1 5 19.2V4.8Z"/>' +
      '<path d="M5 4.8A1.8 1.8 0 0 1 6.8 3h6.7L19 8.5v10.7a1.8 1.8 0 0 1-1.8 1.8H6.8A1.8 1.8 0 0 1 5 19.2V4.8Z"/>' +
      '<path d="M13.5 3v4.2A1.3 1.3 0 0 0 14.8 8.5H19"/>' +
      '<path d="M8.5 11.2h7M12 11.2v6.6M10.2 17.8h3.6"/>',

    colorPalette:
      '<path ' + DUO + ' d="M12 3.5a8.5 8.5 0 0 0 0 17c1.4 0 2.2-.8 2.2-1.9 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3a1.6 1.6 0 0 1 1.6-1.6h1.9a4.3 4.3 0 0 0 4.3-4.3C21 6.7 16.9 3.5 12 3.5Z"/>' +
      '<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.4 0 2.2-.8 2.2-1.9 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3a1.6 1.6 0 0 1 1.6-1.6h1.9a4.3 4.3 0 0 0 4.3-4.3C21 6.7 16.9 3.5 12 3.5Z"/>' +
      '<circle cx="8" cy="11.5" r="0.9" fill="currentColor" stroke="none"/>' +
      '<circle cx="10.2" cy="7.8" r="0.9" fill="currentColor" stroke="none"/>' +
      '<circle cx="14.5" cy="7.5" r="0.9" fill="currentColor" stroke="none"/>' +
      '<circle cx="17.2" cy="10.5" r="0.9" fill="currentColor" stroke="none"/>',

    monochrome:
      '<path ' + DUO + ' d="M12 3.5a8.5 8.5 0 0 1 0 17V3.5Z"/>' +
      '<circle cx="12" cy="12" r="8.5"/>' +
      '<path d="M12 3.5v17M12 8.5l3.8-3.8M12 13.5l6.4-6.4M12 18.5l7.5-7.5"/>',

    aspectRatio:
      '<rect ' + DUO + ' x="3" y="5" width="18" height="14" rx="2"/>' +
      '<rect x="3" y="5" width="18" height="14" rx="2"/>' +
      '<path d="M6.8 11.5v-3h3M17.2 12.5v3h-3"/>',

    storeCounter:
      '<path ' + DUO + ' d="M4.5 4h15l1.5 5a3 2.6 0 0 1-6 0 3 2.6 0 0 1-6 0 3 2.6 0 0 1-6 0L4.5 4Z"/>' +
      '<path d="M4.5 4h15l1.5 5H3l1.5-5Z"/>' +
      '<path d="M3 9a3 2.6 0 0 0 6 0M9 9a3 2.6 0 0 0 6 0M15 9a3 2.6 0 0 0 6 0"/>' +
      '<path d="M4.5 11.6v7.9a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-7.9"/>' +
      '<path d="M9 20.5V15a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v5.5"/>',

    shieldLock:
      '<path ' + DUO + ' d="M12 3l7 3v5.5c0 4.5-3 8.2-7 9.5-4-1.3-7-5-7-9.5V6l7-3Z"/>' +
      '<path d="M12 3l7 3v5.5c0 4.5-3 8.2-7 9.5-4-1.3-7-5-7-9.5V6l7-3Z"/>' +
      '<rect x="9.2" y="11" width="5.6" height="4.2" rx="1"/>' +
      '<path d="M10.4 11V9.6a1.6 1.6 0 0 1 3.2 0V11"/>',

    lock:
      '<rect ' + DUO + ' x="5" y="10.5" width="14" height="9.5" rx="2"/>' +
      '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/>' +
      '<path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v1.8"/>',

    checkCircle:
      '<circle ' + DUO + ' cx="12" cy="12" r="9"/>' +
      '<circle cx="12" cy="12" r="9"/>' +
      '<path d="m8.5 12.2 2.3 2.3 4.7-4.8"/>',

    ban:
      '<circle ' + DUO + ' cx="12" cy="12" r="9"/>' +
      '<circle cx="12" cy="12" r="9"/>' +
      '<path d="m5.65 5.65 12.7 12.7"/>',

    plus:
      '<circle ' + DUO + ' cx="12" cy="12" r="7"/>' +
      '<path d="M12 5.5v13M5.5 12h13"/>',

    trash:
      '<path ' + DUO + ' d="M6.5 7.5h11l-.9 11.2a1.8 1.8 0 0 1-1.8 1.8H9.2a1.8 1.8 0 0 1-1.8-1.8L6.5 7.5Z"/>' +
      '<path d="M4.5 7.5h15"/>' +
      '<path d="M9 7.5V5.3A1.3 1.3 0 0 1 10.3 4h3.4A1.3 1.3 0 0 1 15 5.3v2.2"/>' +
      '<path d="M6.5 7.5l.9 11.2a1.8 1.8 0 0 0 1.8 1.8h5.6a1.8 1.8 0 0 0 1.8-1.8l.9-11.2"/>' +
      '<path d="M10.2 11.5v5M13.8 11.5v5"/>',

    copy:
      '<rect ' + DUO + ' x="8.5" y="8.5" width="11" height="11.5" rx="2"/>' +
      '<rect x="8.5" y="8.5" width="11" height="11.5" rx="2"/>' +
      '<path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',

    speakerOn:
      '<path ' + DUO + ' d="M4 9.5h3.8L12.5 5.5v13l-4.7-4H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z"/>' +
      '<path d="M4 9.5h3.8L12.5 5.5v13l-4.7-4H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z"/>' +
      '<path d="M15.8 9.2a4 4 0 0 1 0 5.6M18.3 6.8a7.4 7.4 0 0 1 0 10.4"/>',

    speakerOff:
      '<path ' + DUO + ' d="M4 9.5h3.8L12.5 5.5v13l-4.7-4H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z"/>' +
      '<path d="M4 9.5h3.8L12.5 5.5v13l-4.7-4H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z"/>' +
      '<path d="m16 9.5 4.5 5M20.5 9.5 16 14.5"/>',

    sliders:
      '<circle ' + DUO + ' cx="9" cy="6.5" r="2"/>' +
      '<circle ' + DUO + ' cx="15" cy="12" r="2"/>' +
      '<circle ' + DUO + ' cx="9.5" cy="17.5" r="2"/>' +
      '<path d="M4 6.5h3M11 6.5h9"/>' +
      '<circle cx="9" cy="6.5" r="2"/>' +
      '<path d="M4 12h9M17 12h3"/>' +
      '<circle cx="15" cy="12" r="2"/>' +
      '<path d="M4 17.5h3.5M11.5 17.5h8.5"/>' +
      '<circle cx="9.5" cy="17.5" r="2"/>',

    refresh:
      '<circle ' + DUO + ' cx="12" cy="12" r="4.5"/>' +
      '<path d="M5.2 9.6A7.2 7.2 0 0 1 18.8 9.6M18.8 5.8v3.8H15"/>' +
      '<path d="M18.8 14.4A7.2 7.2 0 0 1 5.2 14.4M5.2 18.2v-3.8H9"/>',

    logout:
      '<path ' + DUO + ' d="M4 5.8A1.8 1.8 0 0 1 5.8 4H11v16H5.8A1.8 1.8 0 0 1 4 18.2V5.8Z"/>' +
      '<path d="M11 4H5.8A1.8 1.8 0 0 0 4 5.8v12.4A1.8 1.8 0 0 0 5.8 20H11"/>' +
      '<path d="M10 12h10M16.5 8.5 20 12l-3.5 3.5"/>',

    bolt:
      '<path ' + DUO + ' d="M13 3L5.5 13.5H12L11 21l7.5-10.5H12L13 3Z"/>' +
      '<path d="M13 3L5.5 13.5H12L11 21l7.5-10.5H12L13 3Z"/>',

    cloud:
      '<path ' + DUO + ' d="M6.8 18.5h10.7a4 4 0 0 0 .8-7.92A5.5 5.5 0 0 0 7.6 9.3a4.6 4.6 0 0 0-.8 9.2Z"/>' +
      '<path d="M6.8 18.5h10.7a4 4 0 0 0 .8-7.92A5.5 5.5 0 0 0 7.6 9.3a4.6 4.6 0 0 0-.8 9.2Z"/>',

    arrowRight:
      '<circle ' + DUO + ' cx="12" cy="12" r="7"/>' +
      '<path d="M5 12h14M13.5 6.5 19 12l-5.5 5.5"/>',

    arrowLeft:
      '<circle ' + DUO + ' cx="12" cy="12" r="7"/>' +
      '<path d="M19 12H5M10.5 6.5 5 12l5.5 5.5"/>',

    close:
      '<circle ' + DUO + ' cx="12" cy="12" r="7"/>' +
      '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',

    filePdf:
      '<path ' + DUO + ' d="M5 4.8A1.8 1.8 0 0 1 6.8 3h7.2L19 8v11.2a1.8 1.8 0 0 1-1.8 1.8H6.8A1.8 1.8 0 0 1 5 19.2V4.8Z"/>' +
      '<path d="M5 4.8A1.8 1.8 0 0 1 6.8 3h7.2L19 8v11.2a1.8 1.8 0 0 1-1.8 1.8H6.8A1.8 1.8 0 0 1 5 19.2V4.8Z"/>' +
      '<path d="M14 3v3.8A1.2 1.2 0 0 0 15.2 8H19"/>' +
      '<path d="M12 10.5c-.8 2.2-2.2 4.7-3.3 6.2a.65.65 0 0 0 .55 1c1.5-.55 4-.55 5.5 0a.65.65 0 0 0 .55-1c-1.1-1.5-2.5-4-3.3-6.2Z"/>',

    fileImage:
      '<rect ' + DUO + ' x="3.5" y="4.5" width="17" height="15" rx="2.2"/>' +
      '<rect x="3.5" y="4.5" width="17" height="15" rx="2.2"/>' +
      '<circle cx="8.5" cy="9.5" r="1.4"/>' +
      '<path d="M4.5 17.5l4.2-4.2a1.1 1.1 0 0 1 1.6 0l2.1 2.1 1.6-1.6a1.1 1.1 0 0 1 1.6 0l3.4 3.4"/>',

    fileDoc:
      '<path ' + DUO + ' d="M5 4.8A1.8 1.8 0 0 1 6.8 3h7.2L19 8v11.2a1.8 1.8 0 0 1-1.8 1.8H6.8A1.8 1.8 0 0 1 5 19.2V4.8Z"/>' +
      '<path d="M5 4.8A1.8 1.8 0 0 1 6.8 3h7.2L19 8v11.2a1.8 1.8 0 0 1-1.8 1.8H6.8A1.8 1.8 0 0 1 5 19.2V4.8Z"/>' +
      '<path d="M14 3v3.8A1.2 1.2 0 0 0 15.2 8H19"/>' +
      '<path d="M8.5 11.2h4M8.5 14.3h7M8.5 17.4h7"/>',

    fileSheet:
      '<path ' + DUO + ' d="M5 4.8A1.8 1.8 0 0 1 6.8 3h7.2L19 8v11.2a1.8 1.8 0 0 1-1.8 1.8H6.8A1.8 1.8 0 0 1 5 19.2V4.8Z"/>' +
      '<path d="M5 4.8A1.8 1.8 0 0 1 6.8 3h7.2L19 8v11.2a1.8 1.8 0 0 1-1.8 1.8H6.8A1.8 1.8 0 0 1 5 19.2V4.8Z"/>' +
      '<path d="M14 3v3.8A1.2 1.2 0 0 0 15.2 8H19"/>' +
      '<rect x="8.2" y="11" width="7.6" height="6.6" rx="0.8"/>' +
      '<path d="M12 11v6.6M8.2 14.3h7.6"/>',

    fileArchive:
      '<path ' + DUO + ' d="M4.5 8h15v10a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2V8Z"/>' +
      '<rect x="3" y="4" width="18" height="4" rx="1"/>' +
      '<path d="M4.5 8v10a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8"/>' +
      '<path d="M10 12.5h4"/>',

    fileGeneric:
      '<path ' + DUO + ' d="M5 4.8A1.8 1.8 0 0 1 6.8 3h7.2L19 8v11.2a1.8 1.8 0 0 1-1.8 1.8H6.8A1.8 1.8 0 0 1 5 19.2V4.8Z"/>' +
      '<path d="M5 4.8A1.8 1.8 0 0 1 6.8 3h7.2L19 8v11.2a1.8 1.8 0 0 1-1.8 1.8H6.8A1.8 1.8 0 0 1 5 19.2V4.8Z"/>' +
      '<path d="M14 3v3.8A1.2 1.2 0 0 0 15.2 8H19"/>' +
      '<path d="M8.5 13h7M8.5 16.5h4.5"/>',

    passport:
      '<rect ' + DUO + ' x="4.5" y="3" width="15" height="18" rx="2"/>' +
      '<rect x="4.5" y="3" width="15" height="18" rx="2"/>' +
      '<circle cx="12" cy="9.5" r="2.7"/>' +
      '<path d="M7.5 17.5a4.8 4.8 0 0 1 9 0"/>',

    selfAttest:
      '<rect ' + DUO + ' x="4" y="3" width="14" height="18" rx="2"/>' +
      '<path d="M15.5 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5"/>' +
      '<circle cx="11" cy="8.5" r="2.2"/>' +
      '<path d="M7.5 14a3.8 3.8 0 0 1 7 0"/>' +
      '<path d="M13 18.8c.9-.9 1.6.7 2.5-.2.8-.8 1.4.4 2.4-.5l3.1-3.1a1.4 1.4 0 1 0-2-2l-3.1 3.1"/>',

    mergePdf:
      '<path ' + DUO + ' d="M4.5 5.5A1.5 1.5 0 0 1 6 4h7l4 4v10.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5V5.5Z"/>' +
      '<rect x="4" y="4" width="11" height="14" rx="1.6"/>' +
      '<path d="M9 18v1.5A1.5 1.5 0 0 0 10.5 21H18.5A1.5 1.5 0 0 0 20 19.5V8.5A1.5 1.5 0 0 0 18.5 7H15"/>' +
      '<path d="M7.2 11h4.6M9.5 8.7v4.6"/>',

    chevronDown:
      '<path d="m6 9 6 6 6-6"/>',

    home:
      '<path ' + DUO + ' d="M4.5 10.5 12 4l7.5 6.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19v-8.5Z"/>' +
      '<path d="M3.5 11 12 3.8 20.5 11"/>' +
      '<path d="M5.5 9.8V19a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9.8"/>' +
      '<path d="M9.8 20.5v-5.5a2.2 2.2 0 0 1 4.4 0v5.5"/>',

    serviceList:
      '<rect ' + DUO + ' x="4.5" y="3.5" width="15" height="17" rx="2"/>' +
      '<rect x="4.5" y="3.5" width="15" height="17" rx="2"/>' +
      '<path d="m8 9 1.4 1.4L12 7.8M8 14.5l1.4 1.4 2.6-2.6"/>' +
      '<path d="M13.5 9.2h3.5M13.5 14.8h3.5"/>',

    signature:
      '<path ' + DUO + ' d="M13.5 4.5 19.5 10.5 10.5 19.5H4.5V13.5l9-9Z"/>' +
      '<path d="M4 19.5c2-2.2 3.5.8 5.2-.8 1.2-1.1 2-.1 3-.8H20"/>' +
      '<path d="m14.8 4.8 4.4 4.4-8.2 8.2H6.6V13l8.2-8.2Z"/>'
  };

  var FILE_EXT_MAP = {
    pdf: 'filePdf',
    jpg: 'fileImage',
    jpeg: 'fileImage',
    png: 'fileImage',
    gif: 'fileImage',
    webp: 'fileImage',
    bmp: 'fileImage',
    svg: 'fileImage',
    heic: 'fileImage',
    heif: 'fileImage',
    tif: 'fileImage',
    tiff: 'fileImage',
    avif: 'fileImage',
    doc: 'fileDoc',
    docx: 'fileDoc',
    rtf: 'fileDoc',
    odt: 'fileDoc',
    txt: 'fileDoc',
    md: 'fileDoc',
    xls: 'fileSheet',
    xlsx: 'fileSheet',
    csv: 'fileSheet',
    ods: 'fileSheet',
    tsv: 'fileSheet',
    zip: 'fileArchive',
    rar: 'fileArchive',
    '7z': 'fileArchive',
    tar: 'fileArchive',
    gz: 'fileArchive',
    bz2: 'fileArchive'
  };

  var FILE_BADGE_THEMES = {
    filePdf: { bg: 'bg-rose-50', text: 'text-rose-600', border: 'border-rose-200' },
    fileImage: { bg: 'bg-sky-50', text: 'text-sky-600', border: 'border-sky-200' },
    fileDoc: { bg: 'bg-indigo-50', text: 'text-indigo-600', border: 'border-indigo-200' },
    fileSheet: { bg: 'bg-emerald-50', text: 'text-emerald-600', border: 'border-emerald-200' },
    fileArchive: { bg: 'bg-amber-50', text: 'text-amber-600', border: 'border-amber-200' },
    fileGeneric: { bg: 'bg-slate-100', text: 'text-slate-600', border: 'border-slate-200' }
  };

  var COLOR_TOKEN_RE = '(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|brand|white|black|transparent)';
  var BG_COLOR_RE = new RegExp('\\bbg-' + COLOR_TOKEN_RE + '\\b');
  var TEXT_COLOR_RE = new RegExp('\\btext-' + COLOR_TOKEN_RE + '\\b');
  var BORDER_COLOR_RE = new RegExp('\\bborder-' + COLOR_TOKEN_RE + '\\b');

  function escAttr(val) {
    return String(val == null ? '' : val).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function has(name) {
    return typeof name === 'string' && Object.prototype.hasOwnProperty.call(ICONS, name);
  }

  function list() {
    return Object.keys(ICONS);
  }

  function svg(name, cls) {
    var key = has(name) ? name : 'fileGeneric';
    var className = (typeof cls === 'string' && cls.trim()) ? cls.trim() : 'w-4 h-4';
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" class="' + escAttr(className) + '" ' +
      'viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      ICONS[key] +
      '</svg>'
    );
  }

  function extractExt(filename) {
    var name = String(filename || '').trim().toLowerCase();
    name = name.split('?')[0].split('#')[0];
    var slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
    if (slash >= 0) name = name.slice(slash + 1);
    var dot = name.lastIndexOf('.');
    if (dot <= 0 || dot === name.length - 1) return '';
    return name.slice(dot + 1);
  }

  function fileSvgName(filename) {
    var ext = extractExt(filename);
    if (ext && Object.prototype.hasOwnProperty.call(FILE_EXT_MAP, ext)) {
      return FILE_EXT_MAP[ext];
    }
    return 'fileGeneric';
  }

  function pickBadgeSvgSize(boxCls) {
    var m = boxCls.match(/\bw-(\d+)\b/);
    if (!m) return 'w-5 h-5';
    var n = parseInt(m[1], 10);
    if (n >= 11) return 'w-6 h-6';
    if (n >= 9) return 'w-5 h-5';
    if (n >= 7) return 'w-4 h-4';
    return 'w-3.5 h-3.5';
  }

  function fileBadge(filename, cls) {
    var iconKey = fileSvgName(filename);
    var theme = FILE_BADGE_THEMES[iconKey] || FILE_BADGE_THEMES.fileGeneric;
    var extra = (typeof cls === 'string' && cls.trim()) ? cls.trim() : '';
    var classes = ['inline-flex items-center justify-center shrink-0 border'];

    if (!BG_COLOR_RE.test(extra)) classes.push(theme.bg);
    if (!TEXT_COLOR_RE.test(extra)) classes.push(theme.text);
    if (!BORDER_COLOR_RE.test(extra)) classes.push(theme.border);

    if (!/\brounded-/.test(extra)) {
      classes.push('rounded-xl');
    }
    if (!/\bw-/.test(extra) && !/\bh-/.test(extra)) {
      classes.push('w-9 h-9');
    }
    if (extra) {
      classes.push(extra);
    }

    var fullCls = classes.join(' ');
    var svgSize = pickBadgeSvgSize(fullCls);
    return '<span class="' + escAttr(fullCls) + '" aria-hidden="true">' + svg(iconKey, svgSize) + '</span>';
  }

  var api = {
    svg: svg,
    fileSvgName: fileSvgName,
    fileBadge: fileBadge,
    has: has,
    list: list
  };

  if (root && typeof root === 'object') {
    root.CyberIcons = api;
  }
  if (typeof window !== 'undefined' && window !== root) {
    window.CyberIcons = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
